import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { credentialPrintResultMetadataSchema } from '@ttl-hr/contracts';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { DocumentsService } from '../documents/documents.service';
import { cardTokenHash, newCardToken } from '../credentials/card-token.crypto';

type ResultMetadata=z.infer<typeof credentialPrintResultMetadataSchema>;

@Injectable()
export class PrintAgentService {
  constructor(private readonly db:DatabaseService,private readonly documents:DocumentsService) {}

  async next(agentId:string,canReadPhotos:boolean):Promise<{status:'empty'}|{job:{id:string;status:'claimed';template_id:string;
    template_sha256:string;copies:number;fields:Record<string,string>;photo:null|{
      download_url:string;download_token:string;sha256:string;extension:'jpg'|'png'}}}> {
    const client=await this.db.pool.connect();
    try { await client.query('BEGIN');
      const invalid=await client.query<{id:string;card_id:string}>(`UPDATE credential_print_jobs j SET status='cancelled',updated_at=now()
        FROM employee_id_cards c WHERE j.card_id=c.id AND j.status='queued'
          AND (c.status<>'published' OR c.valid_until<(now() AT TIME ZONE 'Asia/Dushanbe')::date)
        RETURNING j.id,j.card_id`);
      for (const row of invalid.rows) await client.query(`INSERT INTO credential_audit_events
        (card_id,job_id,agent_id,event_type,reason) VALUES ($1,$2,$3,'job_cancelled','Удостоверение недействительно')`,
      [row.card_id,row.id,agentId]);
      type ClaimRow={id:string;card_id:string;employee_id:string;template_id:string;template_sha256:string;copies:number;
        fields_snapshot:Record<string,string>;photo_document_id:string|null;photo_sha256:string|null;photo_mime:string|null;
        photo_consumed_at:Date|null;consent_granted:boolean};
      const select=`SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,j.fields_snapshot,
        j.photo_document_id,j.photo_consumed_at,d.sha256 photo_sha256,d.mime_type photo_mime,
        COALESCE((SELECT decision='grant' FROM employee_photo_consent_events consent
          WHERE consent.employee_id=j.employee_id ORDER BY consent.recorded_at DESC,consent.id DESC LIMIT 1),false) consent_granted
        FROM credential_print_jobs j JOIN employee_id_cards c ON c.id=j.card_id
        JOIN credential_templates t ON t.id=j.template_id AND t.status='approved' AND t.sha256=j.template_sha256
        LEFT JOIN employee_documents d ON d.id=j.photo_document_id AND d.employee_id=j.employee_id
          AND d.document_type='photo' AND d.status='clean'`;
      const existing=await client.query<ClaimRow>(`${select}
        WHERE j.status IN ('claimed','rendering') AND j.claimed_by=$1 AND c.status='published'
        FOR UPDATE OF j`,[agentId]);
      const selected=existing.rowCount?existing:await client.query<ClaimRow>(`${select}
        WHERE j.status='queued' AND c.status='published' AND c.valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date
        ORDER BY j.created_at,j.id FOR UPDATE OF j SKIP LOCKED LIMIT 1`);
      const row=selected.rows[0];
      if (!row) {await client.query('COMMIT');return {status:'empty'};}
      const hasPhoto=Boolean(canReadPhotos&&row.photo_document_id&&row.photo_sha256&&row.photo_mime&&row.consent_granted&&
        !row.photo_consumed_at);
      const photoToken=hasPhoto?newCardToken():null;
      if (!existing.rowCount) {
        await client.query(`UPDATE credential_print_jobs SET status='claimed',claimed_by=$2,claimed_at=now(),updated_at=now(),
          photo_token_hash=$3::char(64),photo_expires_at=CASE WHEN $3::char(64) IS NULL THEN NULL ELSE now()+interval '10 minutes' END,
          photo_consumed_at=NULL WHERE id=$1`,[row.id,agentId,photoToken?cardTokenHash(photoToken):null]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,agent_id,event_type)
          VALUES ($1,$2,$3,'job_claimed')`,[row.card_id,row.id,agentId]);
      }else await client.query(`UPDATE credential_print_jobs SET photo_token_hash=$2::char(64),
        photo_expires_at=CASE WHEN $2::char(64) IS NULL THEN NULL ELSE now()+interval '10 minutes' END,
        updated_at=now() WHERE id=$1`,[row.id,photoToken?cardTokenHash(photoToken):null]);
      await client.query('COMMIT');
      return {job:{id:row.id,status:'claimed',template_id:row.template_id,template_sha256:row.template_sha256,
        copies:Number(row.copies),fields:row.fields_snapshot,photo:photoToken&&row.photo_sha256&&row.photo_mime?{
          download_url:`${getConfig().appOrigin}/api/v1/print-agent/jobs/${row.id}/photo`,download_token:photoToken,
          sha256:row.photo_sha256,extension:row.photo_mime==='image/png'?'png':'jpg'}:null}};
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }

  async photo(jobId:string,token:string,agentId:string):Promise<{content:Buffer;mime:string}>{
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw new NotFoundException('Фотография недоступна');
    const client=await this.db.pool.connect();let result:{content:Buffer;mime:string}|null=null;
    try{
      await client.query('BEGIN');
      const found=await client.query<{employee_id:string;photo_document_id:string;card_id:string}>(`SELECT
        j.employee_id,j.photo_document_id,j.card_id FROM credential_print_jobs j
        WHERE j.id=$1 AND j.claimed_by=$2 AND j.status IN ('claimed','rendering')
          AND j.photo_token_hash=$3 AND j.photo_expires_at>now() AND j.photo_consumed_at IS NULL
          AND COALESCE((SELECT decision='grant' FROM employee_photo_consent_events c WHERE c.employee_id=j.employee_id
            ORDER BY c.recorded_at DESC,c.id DESC LIMIT 1),false)=true FOR UPDATE OF j`,
      [jobId,agentId,cardTokenHash(token)]);
      const row=found.rows[0];if(!row)throw new NotFoundException('Фотография недоступна или ссылка уже использована');
      const file=await this.documents.readCleanPhoto(row.employee_id,row.photo_document_id);
      result={content:file.content,mime:file.mime};
      await client.query('UPDATE credential_print_jobs SET photo_consumed_at=now(),updated_at=now() WHERE id=$1',[jobId]);
      await client.query(`INSERT INTO credential_audit_events(card_id,job_id,agent_id,event_type)
        VALUES ($1,$2,$3,'photo_downloaded')`,[row.card_id,jobId,agentId]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    if(!result)throw new NotFoundException('Фотография недоступна');return result;
  }

  async beginRendering(jobId:string,agentId:string):Promise<{accepted:true;status:'rendering'}> {
    const client=await this.db.pool.connect();let rejection:string|null=null;
    try {await client.query('BEGIN');
      const locked=await client.query<{status:string;claimed_by:string|null;card_id:string;card_valid:boolean;
        template_status:string|null;registered_sha256:string|null;template_sha256:string}>(`SELECT
          j.status,j.claimed_by,j.card_id,
          (c.status='published' AND c.valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date) card_valid,
          t.status template_status,
          t.sha256 registered_sha256,j.template_sha256
        FROM credential_print_jobs j
        JOIN employee_id_cards c ON c.id=j.card_id
        LEFT JOIN credential_templates t ON t.id=j.template_id
        WHERE j.id=$1 FOR UPDATE OF j`,[jobId]);
      if (!locked.rowCount) throw new NotFoundException('Задание печати не найдено');const current=locked.rows[0]!;
      if (current.claimed_by!==agentId || !['claimed','rendering'].includes(current.status)) {
        throw new ConflictException('Задание не закреплено за этим агентом');
      }
      if (current.status==='rendering') {await client.query('COMMIT');return {accepted:true,status:'rendering'};}
      if (!current.card_valid) rejection='CREDENTIAL_INVALID';
      else if (current.template_status!=='approved' || current.registered_sha256!==current.template_sha256) rejection='TEMPLATE_INVALID';
      if (rejection) {
        await client.query("UPDATE credential_print_jobs SET status='cancelled',error_code=$2,updated_at=now() WHERE id=$1",
          [jobId,rejection]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,agent_id,event_type,reason)
          VALUES ($1,$2,$3,'job_cancelled',$4)`,[current.card_id,jobId,agentId,rejection]);
      } else {
        await client.query("UPDATE credential_print_jobs SET status='rendering',updated_at=now() WHERE id=$1",[jobId]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,agent_id,event_type)
          VALUES ($1,$2,$3,'job_rendering')`,[current.card_id,jobId,agentId]);
      }
      await client.query('COMMIT');
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
    if (rejection) throw new ConflictException(rejection==='CREDENTIAL_INVALID'
      ?'Удостоверение стало недействительным до начала рендеринга':'Утверждённый шаблон изменён или отозван');
    return {accepted:true,status:'rendering'};
  }

  async result(jobId:string,agentId:string,metadata:ResultMetadata,pdf?:Buffer):Promise<{accepted:true;status:string}> {
    if (metadata.job_id!==jobId) throw new BadRequestException('Идентификатор результата не совпадает с заданием');
    if (metadata.status==='pdf_ready' && (!pdf || !metadata.pdf_sha256 || !metadata.pdf_bytes)) {
      throw new BadRequestException('Для готового результата требуется PDF и его контрольные данные');
    }
    if (metadata.status==='failed' && pdf) throw new BadRequestException('При ошибке PDF не принимается');
    if (Math.abs(Date.now()-new Date(metadata.completed_at).getTime())>86_400_000) {
      throw new BadRequestException('Время завершения результата выходит за допустимый диапазон');
    }
    let finalPath:string|undefined;let tempPath:string|undefined;
    let pdfSha:string|undefined;
    if (pdf) {
      if (pdf.length>10_485_760 || pdf.length<5 || pdf.subarray(0,5).toString('ascii')!=='%PDF-') throw new BadRequestException('Недопустимый PDF');
      pdfSha=createHash('sha256').update(pdf).digest('hex');
      if (pdfSha!==metadata.pdf_sha256 || pdf.length!==metadata.pdf_bytes) throw new BadRequestException('Контрольные данные PDF не совпадают');
    }
    const client=await this.db.pool.connect();
    try {await client.query('BEGIN');
      const locked=await client.query<{status:string;claimed_by:string|null;pdf_sha256:string|null;pdf_bytes:number|null;card_id:string}>(
        'SELECT status,claimed_by,pdf_sha256,pdf_bytes,card_id FROM credential_print_jobs WHERE id=$1 FOR UPDATE',[jobId]);
      if (!locked.rowCount) throw new NotFoundException('Задание печати не найдено');const current=locked.rows[0]!;
      if (current.status==='pdf_ready' && metadata.status==='pdf_ready' && current.pdf_sha256===metadata.pdf_sha256
        && current.pdf_bytes===metadata.pdf_bytes) {await client.query('COMMIT');return {accepted:true,status:'pdf_ready'};}
      if (current.claimed_by!==agentId || !['claimed','rendering'].includes(current.status)) throw new ConflictException('Задание не закреплено за этим агентом');
      if (metadata.status==='failed') {
        await client.query(`UPDATE credential_print_jobs SET status='failed',agent_version=$2,error_code='AGENT_RENDER_FAILED',
          completed_at=$3,updated_at=now() WHERE id=$1`,[jobId,metadata.agent_version,metadata.completed_at]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,agent_id,event_type,reason)
          VALUES ($1,$2,$3,'job_failed','AGENT_RENDER_FAILED')`,[current.card_id,jobId,agentId]);
      } else {
        const folder=join(getConfig().privateDocumentRoot,'print-jobs');await mkdir(folder,{recursive:true});
        finalPath=join(folder,`${jobId}.pdf`);tempPath=join(folder,`.${jobId}.${randomUUID()}.tmp`);
        await writeFile(tempPath,pdf!,{flag:'wx'});await rename(tempPath,finalPath);tempPath=undefined;
        await client.query(`UPDATE credential_print_jobs SET status='pdf_ready',agent_version=$2,pdf_sha256=$3,pdf_bytes=$4,
          pdf_path=$5,pdf_expires_at=now()+interval '24 hours',completed_at=$6,updated_at=now() WHERE id=$1`,
        [jobId,metadata.agent_version,pdfSha,metadata.pdf_bytes,finalPath,metadata.completed_at]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,agent_id,event_type)
          VALUES ($1,$2,$3,'job_pdf_ready')`,[current.card_id,jobId,agentId]);
      }
      await client.query('COMMIT');return {accepted:true,status:metadata.status};
    } catch(error) {await client.query('ROLLBACK');if(finalPath) await rm(finalPath,{force:true});throw error;}
    finally {client.release();if(tempPath) await rm(tempPath,{force:true});}
  }
}
