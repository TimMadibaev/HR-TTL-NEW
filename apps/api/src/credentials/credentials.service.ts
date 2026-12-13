import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser, ConfirmCredentialPrintJobRequest, CreateCredentialPrintJobRequest, CreateEmployeeIdCardRequest,
  CredentialPrintJob,EmployeePhotoConsent,EmployeeIdCard,OrganizationNode,PublicEmployeeIdCard,
  RecordEmployeePhotoConsent } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { DocumentsService } from '../documents/documents.service';
import { OrganizationService } from '../organization/organization.service';
import { cardTokenHash, decryptCardToken, encryptCardToken, newCardToken } from './card-token.crypto';

type CardRow={id:string;employee_id:string;employee_code:string;status:EmployeeIdCard['status'];issue_date:string;
  valid_until:string;full_name_ru:string;full_name_tg:string;position_ru:string;position_tg:string;
  department_ru:string;department_tg:string;public_token_ciphertext:string|null;published_at:Date|null;
  revoked_at:Date|null;revoke_reason:string|null;created_at:Date};
type JobRow={id:string;card_id:string;employee_id:string;template_id:string;template_sha256:string;copies:number;
  employee_full_name:string;
  status:CredentialPrintJob['status'];claimed_by:string|null;pdf_sha256:string|null;pdf_bytes:number|null;
  error_code:string|null;created_at:Date;claimed_at:Date|null;completed_at:Date|null;pdf_expires_at:Date|null;
  printed_copies:number|null;printer_name:string|null;operator_notes:string|null;confirmed_by_display_name:string|null;
  confirmed_at:Date|null};
type JobScopeRow=JobRow & {primary_position_id:string|null};

function pathToPosition(id:string,nodes:OrganizationNode[],path:OrganizationNode[]=[]):OrganizationNode[]|null {
  for (const node of nodes) { const next=[...path,node];if (node.id===id) return node.kind==='position'?next:null;
    const found=pathToPosition(id,node.children,next);if (found) return found; }
  return null;
}

@Injectable()
export class CredentialsService {
  constructor(private readonly db:DatabaseService,private readonly access:AccessService,
    private readonly documents:DocumentsService,private readonly organization:OrganizationService) {}

  private async photoSnapshot(employeeId:string):Promise<{documentId:string;sha256:string;mime:string}|null>{
    const result=await this.db.pool.query<{document_id:string;sha256:string;mime_type:string}>(`SELECT d.id document_id,d.sha256,d.mime_type
      FROM employee_documents d WHERE d.employee_id=$1 AND d.document_type='photo' AND d.status='clean'
      AND COALESCE((SELECT decision='grant' FROM employee_photo_consent_events c WHERE c.employee_id=$1
        ORDER BY c.recorded_at DESC,c.id DESC LIMIT 1),false)=true
      ORDER BY d.created_at DESC,d.id DESC LIMIT 1`,[employeeId]);
    const row=result.rows[0];return row?{documentId:row.document_id,sha256:row.sha256,mime:row.mime_type}:null;
  }

  private async employeeScope(employeeId:string,user:AuthUser,client?:PoolClient):Promise<{status:string;fullName:string;
    primary:{positionId:string;positionName:string}}> {
    const query=client ?? this.db.pool;
    const employee=await query.query<{status:string;full_name:string;position_id:string|null;position_name:string|null}>(
      `SELECT e.status,concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS full_name,
       a.position_id,coalesce(current_position.name,a.position_name) AS position_name
       FROM employees e LEFT JOIN LATERAL (
         SELECT a.position_id,a.position_name FROM appointments a
         JOIN personnel_change_drafts d ON d.id=a.draft_id
         WHERE a.employee_id=e.id AND a.kind='primary' AND (a.status IN ('active','ended')
           OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected'))
         ORDER BY (a.status='active') DESC,(a.status='planned') DESC,a.effective_from DESC,a.id DESC LIMIT 1
       ) a ON true LEFT JOIN organization_nodes current_position ON current_position.id=a.position_id
       WHERE e.id=$1`,[employeeId]);
    if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
    const row=employee.rows[0]!;const ids=row.position_id?[row.position_id]:[];
    if (!this.access.canView(await this.access.context(user),'work',ids,false,
      !(user.role==='department_manager' && row.status==='terminated'))) throw new ForbiddenException('Нет доступа к удостоверениям сотрудника');
    if (!row.position_id || !row.position_name) throw new ConflictException('Действующая основная должность не найдена');
    return {status:row.status,fullName:row.full_name,primary:{positionId:row.position_id,positionName:row.position_name}};
  }

  private card(row:CardRow,showUrl:boolean):EmployeeIdCard {
    const token=showUrl?decryptCardToken(getConfig().piiKey,row.id,row.public_token_ciphertext):null;
    return {id:row.id,employeeId:row.employee_id,employeeCode:row.employee_code,status:row.status,
      issueDate:row.issue_date,validUntil:row.valid_until,fullNameRu:row.full_name_ru,fullNameTg:row.full_name_tg,
      positionRu:row.position_ru,positionTg:row.position_tg,departmentRu:row.department_ru,departmentTg:row.department_tg,
      publicUrl:token?`${getConfig().appOrigin}/api/v1/public/id-cards/${token}`:null,
      publishedAt:row.published_at?.toISOString() ?? null,revokedAt:row.revoked_at?.toISOString() ?? null,
      revokeReason:row.revoke_reason,createdAt:row.created_at.toISOString()};
  }

  private mapJob(row:JobRow):CredentialPrintJob {
    return {id:row.id,cardId:row.card_id,employeeId:row.employee_id,templateId:row.template_id,
      templateSha256:row.template_sha256,employeeFullName:row.employee_full_name,copies:Number(row.copies),status:row.status,agentId:row.claimed_by,
      pdfSha256:row.pdf_sha256,pdfBytes:row.pdf_bytes,errorCode:row.error_code,createdAt:row.created_at.toISOString(),
      claimedAt:row.claimed_at?.toISOString() ?? null,completedAt:row.completed_at?.toISOString() ?? null,
      pdfExpiresAt:row.pdf_expires_at?.toISOString() ?? null,printedCopies:row.printed_copies===null?null:Number(row.printed_copies),
      printerName:row.printer_name,operatorNotes:row.operator_notes,confirmedByDisplayName:row.confirmed_by_display_name,
      confirmedAt:row.confirmed_at?.toISOString() ?? null};
  }

  private jobSelect(where:string):string { return `SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,
    concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,j.status,j.claimed_by,j.pdf_sha256,
    j.pdf_bytes,j.error_code,j.created_at,j.claimed_at,j.completed_at,j.pdf_expires_at,j.printed_copies,j.printer_name,
    j.operator_notes,u.display_name AS confirmed_by_display_name,j.confirmed_at
    FROM credential_print_jobs j JOIN employees e ON e.id=j.employee_id
    LEFT JOIN users u ON u.id=j.confirmed_by ${where}`; }

  async templates(user:AuthUser):Promise<{items:Array<{id:string;version:string;pdfPreset:string}>}> {
    if (!['platform_admin','hr_admin','hr_specialist'].includes(user.role)) {
      throw new ForbiddenException('Шаблоны печати доступны кадровику');
    }
    const result=await this.db.pool.query<{id:string;version:string;pdf_preset:string}>(
      "SELECT id,version,pdf_preset FROM credential_templates WHERE status='approved' ORDER BY id");
    return {items:result.rows.map((row)=>({id:row.id,version:row.version,pdfPreset:row.pdf_preset}))};
  }

  async cards(employeeId:string,user:AuthUser):Promise<{items:EmployeeIdCard[]}> {
    await this.employeeScope(employeeId,user);
    const result=await this.db.pool.query<CardRow>(`SELECT id,employee_id,employee_code,status,issue_date::text,valid_until::text,
      full_name_ru,full_name_tg,position_ru,position_tg,department_ru,department_tg,public_token_ciphertext,
      published_at,revoked_at,revoke_reason,created_at FROM employee_id_cards WHERE employee_id=$1 ORDER BY created_at DESC,id`,[employeeId]);
    const showUrl=['platform_admin','hr_admin','hr_specialist'].includes(user.role);
    return {items:result.rows.map((row)=>this.card(row,showUrl))};
  }

  async createCard(employeeId:string,input:CreateEmployeeIdCardRequest,user:AuthUser):Promise<EmployeeIdCard> {
    const employee=await this.employeeScope(employeeId,user);
    await this.access.assertCanCreateDraft(user,[employee.primary.positionId]);
    if (employee.status!=='active') throw new ConflictException('Удостоверение можно создать только действующему сотруднику');
    const path=pathToPosition(employee.primary.positionId,(await this.organization.tree()).roots);
    if (!path) throw new BadRequestException('Должность отсутствует в утверждённой структуре');
    const department=path.slice(0,-1).reverse().find((node)=>node.kind==='unit');
    if (!department) throw new BadRequestException('Подразделение должности не определено');
    const id=randomUUID();const client=await this.db.pool.connect();
    try {await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(19802619,hashtext(lower($1::text)))',[input.employeeCode]);
    const used=await client.query(`SELECT 1 FROM employee_id_cards WHERE lower(employee_code)=lower($1)
      AND employee_id<>$2 LIMIT 1`,[input.employeeCode,employeeId]);
    if (used.rowCount) throw new ConflictException('Этот табельный код уже закреплён за другим сотрудником');
    const result=await client.query<CardRow>(`INSERT INTO employee_id_cards
      (id,employee_id,employee_code,status,issue_date,valid_until,full_name_ru,full_name_tg,position_ru,position_tg,
       department_ru,department_tg,created_by) VALUES ($1,$2,$3,'draft',$4,$5,$6,$7,$8,$9,$10,$11,$12)
      RETURNING id,employee_id,employee_code,status,issue_date::text,valid_until::text,full_name_ru,full_name_tg,
       position_ru,position_tg,department_ru,department_tg,public_token_ciphertext,published_at,revoked_at,revoke_reason,created_at`,
    [id,employeeId,input.employeeCode,input.issueDate,input.validUntil,employee.fullName,input.fullNameTg,
      employee.primary.positionName,input.positionTg,department.name,input.departmentTg,user.id]);
    await client.query(`INSERT INTO credential_audit_events (card_id,actor_user_id,event_type) VALUES ($1,$2,'card_drafted')`,[id,user.id]);
    await client.query('COMMIT');return this.card(result.rows[0]!,true);
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }

  async publishCard(id:string,user:AuthUser):Promise<EmployeeIdCard> {
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const found=await client.query<CardRow>(`SELECT id,employee_id,employee_code,status,issue_date::text,valid_until::text,
        full_name_ru,full_name_tg,position_ru,position_tg,department_ru,department_tg,public_token_ciphertext,
        published_at,revoked_at,revoke_reason,created_at FROM employee_id_cards WHERE id=$1 FOR UPDATE`,[id]);
      if (!found.rowCount) throw new NotFoundException('Удостоверение не найдено');
      const scope=await this.employeeScope(found.rows[0]!.employee_id,user,client);await this.access.assertCanCreateDraft(user,[scope.primary.positionId]);
      if (scope.status!=='active') throw new ConflictException('Сотрудник не является действующим');
      if (found.rows[0]!.status!=='draft') throw new ConflictException('Опубликовать можно только черновик удостоверения');
      const today=(await client.query<{date:string}>("SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS date")).rows[0]!.date;
      if (found.rows[0]!.valid_until<today) throw new ConflictException('Срок действия удостоверения уже истёк');
      const old=await client.query<{id:string}>(`UPDATE employee_id_cards SET status='revoked',revoked_at=now(),
        revoke_reason='Перевыпуск удостоверения',updated_at=now() WHERE employee_id=$1 AND status='published' RETURNING id`,
      [found.rows[0]!.employee_id]);
      for (const previous of old.rows) await client.query(`INSERT INTO credential_audit_events
        (card_id,actor_user_id,event_type,reason) VALUES ($1,$2,'card_revoked','Перевыпуск удостоверения')`,[previous.id,user.id]);
      const token=newCardToken();
      const updated=await client.query<CardRow>(`UPDATE employee_id_cards SET status='published',public_token_hash=$2,
        public_token_ciphertext=$3,published_at=now(),updated_at=now() WHERE id=$1 RETURNING id,employee_id,employee_code,
        status,issue_date::text,valid_until::text,full_name_ru,full_name_tg,position_ru,position_tg,department_ru,
        department_tg,public_token_ciphertext,published_at,revoked_at,revoke_reason,created_at`,
      [id,cardTokenHash(token),encryptCardToken(getConfig().piiKey,id,token)]);
      await client.query(`INSERT INTO credential_audit_events (card_id,actor_user_id,event_type) VALUES ($1,$2,'card_published')`,[id,user.id]);
      await client.query('COMMIT');return this.card(updated.rows[0]!,true);
    } catch(error) { await client.query('ROLLBACK');throw error; }
    finally { client.release(); }
  }

  async revokeCard(id:string,reason:string,user:AuthUser):Promise<EmployeeIdCard> {
    const existing=await this.db.pool.query<{employee_id:string}>('SELECT employee_id FROM employee_id_cards WHERE id=$1',[id]);
    if (!existing.rowCount) throw new NotFoundException('Удостоверение не найдено');
    const scope=await this.employeeScope(existing.rows[0]!.employee_id,user);await this.access.assertCanCreateDraft(user,[scope.primary.positionId]);
    const client=await this.db.pool.connect();
    try { await client.query('BEGIN');
      const updated=await client.query<CardRow>(`UPDATE employee_id_cards SET status='revoked',revoked_at=now(),
        revoke_reason=$2,updated_at=now() WHERE id=$1 AND status IN ('draft','published') RETURNING id,employee_id,
        employee_code,status,issue_date::text,valid_until::text,full_name_ru,full_name_tg,position_ru,position_tg,
        department_ru,department_tg,public_token_ciphertext,published_at,revoked_at,revoke_reason,created_at`,[id,reason]);
      if (!updated.rowCount) throw new ConflictException('Удостоверение уже недействительно');
      const cancelled=await client.query<{id:string}>(`UPDATE credential_print_jobs SET status='cancelled',updated_at=now()
        WHERE card_id=$1 AND status IN ('queued','claimed','rendering','pdf_ready') RETURNING id`,[id]);
      for (const job of cancelled.rows) await client.query(`INSERT INTO credential_audit_events
        (card_id,job_id,actor_user_id,event_type,reason) VALUES ($1,$2,$3,'job_cancelled',$4)`,[id,job.id,user.id,reason]);
      await client.query(`INSERT INTO credential_audit_events (card_id,actor_user_id,event_type,reason)
        VALUES ($1,$2,'card_revoked',$3)`,[id,user.id,reason]);await client.query('COMMIT');
      return this.card(updated.rows[0]!,true);
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }

  async publicCard(token:string):Promise<PublicEmployeeIdCard|null> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const result=await this.db.pool.query<CardRow>(`SELECT id,employee_id,employee_code,status,issue_date::text,valid_until::text,
      full_name_ru,full_name_tg,position_ru,position_tg,department_ru,department_tg,public_token_ciphertext,published_at,
      revoked_at,revoke_reason,created_at FROM employee_id_cards WHERE public_token_hash=$1 AND status='published'
      AND valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date`,[cardTokenHash(token)]);
    const row=result.rows[0];if (!row) return null;
    const photo=await this.photoSnapshot(row.employee_id);
    return {valid:true,fullName:row.full_name_ru,position:row.position_ru,department:row.department_ru,
      employeeCode:row.employee_code,validUntil:row.valid_until,
      photoUrl:photo?`${getConfig().appOrigin}/api/v1/public/id-cards/${token}/photo`:null};
  }

  async publicPhoto(token:string):Promise<{content:Buffer;mime:string}|null>{
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
    const card=await this.db.pool.query<{employee_id:string}>(`SELECT employee_id FROM employee_id_cards
      WHERE public_token_hash=$1 AND status='published' AND valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date`,
    [cardTokenHash(token)]);
    const employeeId=card.rows[0]?.employee_id;if(!employeeId)return null;
    const photo=await this.photoSnapshot(employeeId);if(!photo)return null;
    const file=await this.documents.readCleanPhoto(employeeId,photo.documentId);
    return {content:file.content,mime:file.mime};
  }

  async photoConsent(employeeId:string,user:AuthUser):Promise<EmployeePhotoConsent>{
    await this.documents.assertPhotoAccess(employeeId,user);
    const [event,photo]=await Promise.all([
      this.db.pool.query<{decision:'grant'|'revoke';basis:string;recorded_at:Date;actor_name:string;
        evidence_document_id:string|null}>(`SELECT c.decision,c.basis,c.recorded_at,u.display_name actor_name,c.evidence_document_id
        FROM employee_photo_consent_events c JOIN users u ON u.id=c.actor_id WHERE c.employee_id=$1
        ORDER BY c.recorded_at DESC,c.id DESC LIMIT 1`,[employeeId]),
      this.db.pool.query(`SELECT 1 FROM employee_documents WHERE employee_id=$1 AND document_type='photo' AND status='clean' LIMIT 1`,[employeeId]),
    ]);
    const row=event.rows[0];return {employeeId,active:row?.decision==='grant',basis:row?.basis??null,
      recordedAt:row?.recorded_at.toISOString()??null,actorName:row?.actor_name??null,
      evidenceDocumentId:row?.evidence_document_id??null,hasPublishablePhoto:Boolean(photo.rowCount)};
  }

  async recordPhotoConsent(employeeId:string,input:RecordEmployeePhotoConsent,user:AuthUser):Promise<EmployeePhotoConsent>{
    await this.documents.assertPhotoAccess(employeeId,user,true);
    if(input.decision==='grant'){
      const photo=await this.db.pool.query(`SELECT 1 FROM employee_documents WHERE employee_id=$1
        AND document_type='photo' AND status='clean' LIMIT 1`,[employeeId]);
      if(!photo.rowCount)throw new ConflictException('Сначала загрузите и дождитесь проверки фотографии');
    }
    if(input.evidenceDocumentId){
      const evidence=await this.db.pool.query(`SELECT 1 FROM employee_documents WHERE id=$1 AND employee_id=$2
        AND status='clean'`,[input.evidenceDocumentId,employeeId]);
      if(!evidence.rowCount)throw new BadRequestException('Подтверждающий документ недоступен');
    }
    const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`INSERT INTO employee_photo_consent_events
        (id,employee_id,decision,basis,evidence_document_id,actor_id) VALUES ($1,$2,$3,$4,$5,$6)`,
      [randomUUID(),employeeId,input.decision,input.basis,input.evidenceDocumentId??null,user.id]);
      if(input.decision==='revoke')await client.query(`UPDATE credential_print_jobs SET photo_document_id=NULL,
        photo_token_hash=NULL,photo_expires_at=NULL,photo_consumed_at=NULL,updated_at=now()
        WHERE employee_id=$1 AND status IN ('queued','claimed','rendering')`,[employeeId]);
      await client.query(`INSERT INTO credential_audit_events(actor_user_id,event_type,reason)
        VALUES ($1,$2,$3)`,[user.id,input.decision==='grant'?'photo_consent_granted':'photo_consent_revoked',input.basis]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    return this.photoConsent(employeeId,user);
  }

  async createJob(input:CreateCredentialPrintJobRequest,user:AuthUser):Promise<CredentialPrintJob> {
    const card=await this.db.pool.query<CardRow>(`SELECT id,employee_id,employee_code,status,issue_date::text,valid_until::text,
      full_name_ru,full_name_tg,position_ru,position_tg,department_ru,department_tg,public_token_ciphertext,published_at,
      revoked_at,revoke_reason,created_at FROM employee_id_cards WHERE id=$1`,[input.cardId]);
    if (!card.rowCount) throw new NotFoundException('Удостоверение не найдено');
    const row=card.rows[0]!;const scope=await this.employeeScope(row.employee_id,user);await this.access.assertCanCreateDraft(user,[scope.primary.positionId]);
    if (row.status!=='published') throw new ConflictException('Печатать можно только опубликованное удостоверение');
    const token=decryptCardToken(getConfig().piiKey,row.id,row.public_token_ciphertext);
    if (!token) throw new ConflictException('Публичный код удостоверения недоступен');
    const template=await this.db.pool.query<{sha256:string}>("SELECT sha256 FROM credential_templates WHERE id=$1 AND status='approved'",[input.templateId]);
    if (!template.rowCount) throw new BadRequestException('Выберите утверждённый шаблон печати');
    const existing=await this.db.pool.query<JobRow>(this.jobSelect('WHERE j.created_by=$1 AND j.idempotency_key=$2'),[user.id,input.idempotencyKey]);
    if (existing.rowCount) return this.mapJob(existing.rows[0]!);
    const id=randomUUID();const publicUrl=`${getConfig().appOrigin}/api/v1/public/id-cards/${token}`;
    const photo=await this.photoSnapshot(row.employee_id);
    const fields={'ttl.ru.employee_code':row.employee_code,'ttl.ru.full_name':row.full_name_ru,
      'ttl.ru.position':row.position_ru,'ttl.ru.department':row.department_ru,'ttl.ru.issue_date':row.issue_date,
      'ttl.ru.valid_until':row.valid_until,'ttl.ru.qr_url':publicUrl,'ttl.tg.employee_code':row.employee_code,
      'ttl.tg.full_name':row.full_name_tg,'ttl.tg.position':row.position_tg,'ttl.tg.department':row.department_tg,
      'ttl.tg.issue_date':row.issue_date,'ttl.tg.valid_until':row.valid_until,'ttl.tg.qr_url':publicUrl};
    const created=await this.db.pool.query<JobRow>(`WITH created AS (INSERT INTO credential_print_jobs
      (id,card_id,employee_id,template_id,template_sha256,idempotency_key,copies,fields_snapshot,status,created_by,photo_document_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'queued',$9,$10) RETURNING *)
      SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,j.status,j.claimed_by,j.pdf_sha256,
      j.pdf_bytes,j.error_code,j.created_at,j.claimed_at,j.completed_at,j.pdf_expires_at,j.printed_copies,j.printer_name,
      j.operator_notes,NULL::text AS confirmed_by_display_name,j.confirmed_at
      FROM created j JOIN employees e ON e.id=j.employee_id`,
    [id,row.id,row.employee_id,input.templateId,template.rows[0]!.sha256,input.idempotencyKey,input.copies,fields,user.id,
      photo?.documentId??null]);
    await this.db.pool.query(`INSERT INTO credential_audit_events (card_id,job_id,actor_user_id,event_type)
      VALUES ($1,$2,$3,'job_queued')`,[row.id,id,user.id]);return this.mapJob(created.rows[0]!);
  }

  async job(id:string,user:AuthUser):Promise<CredentialPrintJob> {
    const result=await this.db.pool.query<JobRow>(this.jobSelect('WHERE j.id=$1'),[id]);
    if (!result.rowCount) throw new NotFoundException('Задание печати не найдено');await this.employeeScope(result.rows[0]!.employee_id,user);
    return this.mapJob(result.rows[0]!);
  }

  async jobs(user:AuthUser,status?:CredentialPrintJob['status']):Promise<{items:CredentialPrintJob[]}> {
    if (!['platform_admin','hr_admin','hr_specialist'].includes(user.role)) throw new ForbiddenException('Очередь печати доступна кадровой службе');
    const context=await this.access.context(user);
    const params:unknown[]=[];let condition='';
    if (status) {params.push(status);condition='WHERE j.status=$1';}
    const result=await this.db.pool.query<JobScopeRow>(`SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,j.status,j.claimed_by,j.pdf_sha256,
      j.pdf_bytes,j.error_code,j.created_at,j.claimed_at,j.completed_at,j.pdf_expires_at,j.printed_copies,j.printer_name,
      j.operator_notes,u.display_name AS confirmed_by_display_name,j.confirmed_at,scope.primary_position_id
      FROM credential_print_jobs j JOIN employees e ON e.id=j.employee_id LEFT JOIN users u ON u.id=j.confirmed_by
      LEFT JOIN LATERAL (SELECT a.position_id AS primary_position_id FROM appointments a WHERE a.employee_id=j.employee_id
        AND a.kind='primary' ORDER BY (a.status='active') DESC,a.effective_from DESC,a.id DESC LIMIT 1) scope ON true
      ${condition}
      ORDER BY j.created_at DESC,j.id DESC LIMIT 500`,params);
    const visible=result.rows.filter((row)=>this.access.canView(context,'work',row.primary_position_id?[row.primary_position_id]:[]));
    return {items:visible.map((row)=>this.mapJob(row))};
  }

  async jobPdf(id:string,user:AuthUser):Promise<Buffer> {
    await this.job(id,user);
    const result=await this.db.pool.query<{pdf_path:string|null;pdf_sha256:string|null;pdf_bytes:number|null}>(
      `SELECT j.pdf_path,j.pdf_sha256,j.pdf_bytes FROM credential_print_jobs j
       JOIN employee_id_cards c ON c.id=j.card_id
       WHERE j.id=$1 AND j.status IN ('pdf_ready','operator_confirmed') AND j.pdf_expires_at>now()
         AND c.status='published' AND c.valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date`,[id]);
    const row=result.rows[0];if (!row?.pdf_path || !row.pdf_sha256 || !row.pdf_bytes) throw new NotFoundException('PDF недоступен или срок хранения истёк');
    const expected=resolve(join(getConfig().privateDocumentRoot,'print-jobs',`${id}.pdf`));
    if (resolve(row.pdf_path)!==expected) throw new ConflictException('Путь PDF не прошёл проверку безопасности');
    const buffer=await readFile(expected).catch(()=>null);
    if (!buffer || buffer.length!==row.pdf_bytes || createHash('sha256').update(buffer).digest('hex')!==row.pdf_sha256) {
      throw new ConflictException('Целостность PDF нарушена');
    }
    return buffer;
  }

  async cancelJob(id:string,user:AuthUser):Promise<CredentialPrintJob> {
    const current=await this.job(id,user);const scope=await this.employeeScope(current.employeeId,user);
    await this.access.assertCanCreateDraft(user,[scope.primary.positionId]);
    const updated=await this.db.pool.query<JobRow>(`WITH changed AS (UPDATE credential_print_jobs SET status='cancelled',updated_at=now()
      WHERE id=$1 AND status='queued' RETURNING *)
      SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,j.status,j.claimed_by,j.pdf_sha256,
      j.pdf_bytes,j.error_code,j.created_at,j.claimed_at,j.completed_at,j.pdf_expires_at,j.printed_copies,j.printer_name,
      j.operator_notes,NULL::text AS confirmed_by_display_name,j.confirmed_at FROM changed j JOIN employees e ON e.id=j.employee_id`,[id]);
    if (!updated.rowCount) throw new ConflictException('Отменить можно только задание в очереди');
    await this.db.pool.query(`INSERT INTO credential_audit_events (card_id,job_id,actor_user_id,event_type)
      VALUES ($1,$2,$3,'job_cancelled')`,[current.cardId,id,user.id]);return this.mapJob(updated.rows[0]!);
  }

  async confirmJob(id:string,input:ConfirmCredentialPrintJobRequest,user:AuthUser):Promise<CredentialPrintJob> {
    const current=await this.job(id,user);const scope=await this.employeeScope(current.employeeId,user);
    await this.access.assertCanCreateDraft(user,[scope.primary.positionId]);
    if (input.printedCopies>current.copies) throw new BadRequestException('Напечатанных экземпляров не может быть больше заказанных');
    const client=await this.db.pool.connect();
    try {await client.query('BEGIN');
      const updated=await client.query<JobRow>(`WITH changed AS (UPDATE credential_print_jobs j SET
        status='operator_confirmed',printed_copies=$2,printer_name=$3,operator_notes=$4,confirmed_by=$5,confirmed_at=now(),updated_at=now()
        FROM employee_id_cards c,employees active_employee WHERE j.id=$1 AND j.card_id=c.id AND j.employee_id=active_employee.id
          AND j.status='pdf_ready' AND j.pdf_expires_at>now() AND c.status='published'
          AND c.valid_until>=(now() AT TIME ZONE 'Asia/Dushanbe')::date AND active_employee.status='active' RETURNING j.*)
        SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,
        concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,j.status,j.claimed_by,j.pdf_sha256,
        j.pdf_bytes,j.error_code,j.created_at,j.claimed_at,j.completed_at,j.pdf_expires_at,j.printed_copies,j.printer_name,
        j.operator_notes,u.display_name AS confirmed_by_display_name,j.confirmed_at FROM changed j JOIN employees e ON e.id=j.employee_id
        LEFT JOIN users u ON u.id=j.confirmed_by`,[id,input.printedCopies,input.printerName,input.notes ?? null,user.id]);
      if (!updated.rowCount) throw new ConflictException('Подтвердить можно только готовый PDF действующего удостоверения до окончания срока хранения');
      await client.query(`INSERT INTO credential_audit_events (card_id,job_id,actor_user_id,event_type,reason)
        VALUES ($1,$2,$3,'job_operator_confirmed',$4)`,[current.cardId,id,user.id,input.notes ?? null]);
      await client.query('COMMIT');return this.mapJob(updated.rows[0]!);
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }

  async rejectJob(id:string,reason:string,user:AuthUser):Promise<CredentialPrintJob> {
    const current=await this.job(id,user);const scope=await this.employeeScope(current.employeeId,user);
    await this.access.assertCanCreateDraft(user,[scope.primary.positionId]);
    const client=await this.db.pool.connect();
    try {await client.query('BEGIN');
      const updated=await client.query<JobRow>(`WITH changed AS (UPDATE credential_print_jobs SET
        status='operator_rejected',operator_notes=$2,confirmed_by=$3,confirmed_at=now(),updated_at=now()
        WHERE id=$1 AND status='pdf_ready' AND pdf_expires_at>now() RETURNING *)
        SELECT j.id,j.card_id,j.employee_id,j.template_id,j.template_sha256,j.copies,
        concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,j.status,j.claimed_by,j.pdf_sha256,
        j.pdf_bytes,j.error_code,j.created_at,j.claimed_at,j.completed_at,j.pdf_expires_at,j.printed_copies,j.printer_name,
        j.operator_notes,u.display_name AS confirmed_by_display_name,j.confirmed_at FROM changed j JOIN employees e ON e.id=j.employee_id
        LEFT JOIN users u ON u.id=j.confirmed_by`,[id,reason,user.id]);
      if (!updated.rowCount) throw new ConflictException('Отклонить можно только готовый PDF до окончания срока хранения');
      await client.query(`INSERT INTO credential_audit_events (card_id,job_id,actor_user_id,event_type,reason)
        VALUES ($1,$2,$3,'job_operator_rejected',$4)`,[current.cardId,id,user.id,reason]);
      await client.query('COMMIT');return this.mapJob(updated.rows[0]!);
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }
}
