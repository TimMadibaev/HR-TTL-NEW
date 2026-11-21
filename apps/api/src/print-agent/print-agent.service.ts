import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import { credentialPrintResultMetadataSchema } from '@ttl-hr/contracts';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

type ResultMetadata=z.infer<typeof credentialPrintResultMetadataSchema>;

@Injectable()
export class PrintAgentService {
  constructor(private readonly db:DatabaseService) {}

  async next(agentId:string):Promise<{status:'empty'}|{job:{id:string;status:'claimed';template_id:string;
    template_sha256:string;copies:number;fields:Record<string,string>;photo:null}}> {
    const client=await this.db.pool.connect();
    try { await client.query('BEGIN');
      const invalid=await client.query<{id:string;card_id:string}>(`UPDATE credential_print_jobs j SET status='cancelled',updated_at=now()
        FROM employee_id_cards c WHERE j.card_id=c.id AND j.status='queued'
          AND (c.status<>'published' OR c.valid_until<(now() AT TIME ZONE 'Asia/Dushanbe')::date)
        RETURNING j.id,j.card_id`);
      for (const row of invalid.rows) await client.query(`INSERT INTO credential_audit_events
        (card_id,job_id,agent_id,event_type,reason) VALUES ($1,$2,$3,'job_cancelled','Удостоверение недействительно')`,
      [row.card_id,row.id,agentId]);
      const existing=await client.query<{id:string;card_id:string;template_id:string;template_sha256:string;copies:number;
        fields_snapshot:Record<string,string>}>(`SELECT j.id,j.card_id,j.template_id,j.template_sha256,j.copies,j.fields_snapshot
        FROM credential_print_jobs j JOIN employee_id_cards c ON c.id=j.card_id
        JOIN credential_templates t ON t.id=j.template_id AND t.status='approved' AND t.sha256=j.template_sha256
        WHERE j.status IN ('claimed','rendering') AND j.claimed_by=$1 AND c.status='published'
        FOR UPDATE OF j`,[agentId]);
      const selected=existing.rowCount?existing:await client.query<{id:string;card_id:string;template_id:string;template_sha256:string;copies:number;
        fields_snapshot:Record<string,string>}>(`SELECT j.id,j.card_id,j.template_id,j.template_sha256,j.copies,j.fields_snapshot
        FROM credential_print_jobs j JOIN employee_id_cards c ON c.id=j.card_id
        JOIN credential_templates t ON t.id=j.template_id AND t.status='approved' AND t.sha256=j.template_sha256
        WHERE j.status='queued' AND c.status='published' AND c.valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date
        ORDER BY j.created_at,j.id FOR UPDATE OF j SKIP LOCKED LIMIT 1`);
      const row=selected.rows[0];
      if (!row) {await client.query('COMMIT');return {status:'empty'};}
      if (!existing.rowCount) {
        await client.query("UPDATE credential_print_jobs SET status='claimed',claimed_by=$2,claimed_at=now(),updated_at=now() WHERE id=$1",
          [row.id,agentId]);
        await client.query(`INSERT INTO credential_audit_events (card_id,job_id,agent_id,event_type)
          VALUES ($1,$2,$3,'job_claimed')`,[row.card_id,row.id,agentId]);
      }
      await client.query('COMMIT');
      return {job:{id:row.id,status:'claimed',template_id:row.template_id,template_sha256:row.template_sha256,
        copies:Number(row.copies),fields:row.fields_snapshot,photo:null}};
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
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
