import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
  OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser, EmployeeDocument } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { scanWithClamd } from './clamd';
import { validateUpload } from './file-validation';

const MAX_BYTES=20*1024*1024;
type DocumentType='contract'|'order'|'identity'|'photo'|'other';
type DocumentRow={id:string;employee_id:string;document_type:DocumentType;original_name:string;mime_type:string;
  byte_size:number;sha256:string;storage_name:string;status:EmployeeDocument['status'];version:number;
  expires_on:string|null;created_at:Date;scan_attempts:number;next_scan_at:Date|null;uploaded_by:string};

function publicDocument(row:DocumentRow):EmployeeDocument {
  return {id:row.id,employeeId:row.employee_id,documentType:row.document_type,originalName:row.original_name,
    mimeType:row.mime_type,byteSize:row.byte_size,sha256:row.sha256,status:row.status,version:row.version,
    expiresOn:row.expires_on,createdAt:row.created_at.toISOString(),scanAttempts:row.scan_attempts,
    nextScanAt:row.next_scan_at?.toISOString() ?? null};
}

@Injectable()
export class DocumentsService implements OnModuleInit, OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private retryRunning=false;
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  onModuleInit():void {
    if (!getConfig().backgroundJobsEnabled) return;
    this.timer=setInterval(()=>{void this.retryDue().catch((error:unknown)=>process.stderr.write(
      `Document retry failed: ${error instanceof Error ? error.message : 'unknown'}\n`));},60_000);
    this.timer.unref();
    void this.retryDue().catch((error:unknown)=>process.stderr.write(
      `Document retry failed: ${error instanceof Error ? error.message : 'unknown'}\n`));
  }
  onModuleDestroy():void { if(this.timer) clearInterval(this.timer); }

  private async authorize(employeeId:string,user:AuthUser,write=false):Promise<void> {
    if (write) await this.access.assertCanPerform(user,'employee_documents.manage',
      'Нет права добавлять и изменять документы сотрудника');
    const employee=await this.db.pool.query<{status:string}>('SELECT status FROM employees WHERE id=$1',[employeeId]);
    if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
    const assignments=await this.db.pool.query<{position_id:string}>(`SELECT a.position_id FROM appointments a
      JOIN personnel_change_drafts d ON d.id=a.draft_id
      JOIN employees e ON e.id=a.employee_id WHERE a.employee_id=$1
        AND (a.status='active' OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
          OR (e.status='terminated' AND a.status='ended'))`,[employeeId]);
    const context=await this.access.context(user);
    const managerScope=!(user.role==='department_manager' && employee.rows[0]!.status==='terminated');
    if (!this.access.canView(context,'sensitive',assignments.rows.map((row)=>row.position_id),false,managerScope)) {
      throw new ForbiddenException('Нет доступа к документам сотрудника');
    }
  }

  async assertUploadAccess(employeeId:string,user:AuthUser):Promise<void> {
    await this.authorize(employeeId,user,true);
  }

  async assertPhotoAccess(employeeId:string,user:AuthUser,write=false):Promise<void>{
    if(write) await this.access.assertCanPerform(user,'employee_documents.manage',
      'Нет права добавлять и изменять фотографию сотрудника');
    const employee=await this.db.pool.query<{status:string}>('SELECT status FROM employees WHERE id=$1',[employeeId]);
    if(!employee.rowCount)throw new NotFoundException('Сотрудник не найден');
    const assignments=await this.db.pool.query<{position_id:string}>(`SELECT a.position_id FROM appointments a
      JOIN personnel_change_drafts d ON d.id=a.draft_id JOIN employees e ON e.id=a.employee_id
      WHERE a.employee_id=$1 AND (a.status='active' OR
        (a.status='planned' AND d.type='hire' AND d.status<>'rejected') OR
        (e.status='terminated' AND a.status='ended'))`,[employeeId]);
    const context=await this.access.context(user);
    const managerScope=!(user.role==='department_manager'&&employee.rows[0]!.status==='terminated');
    if(!this.access.canView(context,'work',assignments.rows.map((row)=>row.position_id),false,managerScope))
      throw new ForbiddenException('Нет доступа к фотографии сотрудника');
  }

  private async row(employeeId:string,id:string):Promise<DocumentRow> {
    const result=await this.db.pool.query<DocumentRow>(`SELECT id,employee_id,document_type,original_name,mime_type,
      byte_size,sha256,storage_name,status,version,expires_on::text,created_at,
      scan_attempts,next_scan_at,uploaded_by FROM employee_documents
      WHERE id=$1 AND employee_id=$2`,[id,employeeId]);
    if (!result.rowCount) throw new NotFoundException('Документ не найден');
    return result.rows[0]!;
  }

  async list(employeeId:string,user:AuthUser):Promise<{items:EmployeeDocument[]}> {
    await this.authorize(employeeId,user);
    const rows=await this.db.pool.query<DocumentRow>(`SELECT id,employee_id,document_type,original_name,mime_type,
      byte_size,sha256,storage_name,status,version,expires_on::text,created_at,
      scan_attempts,next_scan_at,uploaded_by FROM employee_documents
      WHERE employee_id=$1 ORDER BY created_at DESC,id DESC`,[employeeId]);
    return {items:rows.rows.map(publicDocument)};
  }

  async upload(employeeId:string,user:AuthUser,input:{name:string;mime:string;type:DocumentType;expiresOn:string|null;content:Buffer}):Promise<EmployeeDocument> {
    await this.authorize(employeeId,user,true);
    const maxBytes=input.type==='photo'?5*1024*1024:MAX_BYTES;
    if (!input.content.length || input.content.length>maxBytes) throw new BadRequestException(input.type==='photo'
      ?'Размер фотографии должен быть от 1 байта до 5 МБ':'Размер документа должен быть от 1 байта до 20 МБ');
    const mime=validateUpload(input.name,input.mime,input.content);
    if(input.type==='photo'&&!['image/jpeg','image/png'].includes(mime)){
      throw new BadRequestException('Фотография должна быть в формате JPG или PNG');
    }
    const config=getConfig();
    const id=randomUUID(),storageName=randomUUID();
    const quarantine=join(config.privateDocumentRoot,'quarantine');
    const clean=join(config.privateDocumentRoot,'clean');
    await mkdir(quarantine,{recursive:true,mode:0o700});
    await mkdir(clean,{recursive:true,mode:0o700});
    const quarantinePath=join(quarantine,storageName);
    await writeFile(quarantinePath,input.content,{flag:'wx',mode:0o600});
    const sha256=createHash('sha256').update(input.content).digest('hex');
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO employee_documents
        (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,expires_on,uploaded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10)`,
      [id,employeeId,input.type,input.name,mime,input.content.length,sha256,storageName,input.expiresOn,user.id]);
      await client.query(`INSERT INTO document_audit_events(document_id,actor_id,event_type)
        VALUES ($1,$2,'uploaded')`,[id,user.id]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); await unlink(quarantinePath).catch(()=>undefined); throw error; }
    finally { client.release(); }
    let status:'clean'|'infected'|'error';
    try {
      status=await scanWithClamd(input.content,config.clamdHost,config.clamdPort);
      if (status==='clean') await rename(quarantinePath,join(clean,storageName));
    } catch { status='error'; }
    const scanClient=await this.db.pool.connect();
    try {
      await scanClient.query('BEGIN');
      await this.recordScan(scanClient,id,status,1);
      await scanClient.query('COMMIT');
    } catch(error) { await scanClient.query('ROLLBACK'); throw error; }
    finally { scanClient.release(); }
    if (status==='clean' && input.type==='photo') await this.archivePreviousPhotos(employeeId,id,user.id);
    return publicDocument(await this.row(employeeId,id));
  }

  private async archivePreviousPhotos(employeeId:string,currentId:string,actorId:string):Promise<void> {
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const archived=await client.query<{id:string}>(`UPDATE employee_documents SET status='archived',
        archived_at=now(),archived_by=$3 WHERE employee_id=$1 AND document_type='photo' AND id<>$2
        AND status='clean' RETURNING id`,[employeeId,currentId,actorId]);
      for(const photo of archived.rows) await client.query(`INSERT INTO document_audit_events
        (document_id,actor_id,event_type,reason) VALUES ($1,$2,'archived','Заменена новой фотографией')`,
      [photo.id,actorId]);
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  private async recordScan(client:PoolClient,id:string,status:'clean'|'infected'|'error',attempt:number):Promise<void> {
    const nextScanAt=status==='error' && attempt<3 ? attempt===1 ? 1 : 5 : null;
    const updated=await client.query(`UPDATE employee_documents SET status=$2,scanned_at=now(),scan_attempts=$3,
      next_scan_at=CASE WHEN $4::integer IS NULL THEN NULL ELSE now()+($4::integer * interval '1 minute') END
      WHERE id=$1 AND status<>'archived'`,[id,status,attempt,nextScanAt]);
    if (!updated.rowCount) return;
    await client.query(`INSERT INTO document_audit_events(document_id,actor_id,event_type)
      VALUES ($1,NULL,$2)`,[id,`scan_${status}`]);
    if (status==='error' && attempt>=3) {
      await client.query(`INSERT INTO document_scan_alerts(document_id) VALUES ($1)
        ON CONFLICT (document_id) DO NOTHING`,[id]);
    } else if (status==='clean' || status==='infected') {
      await client.query('UPDATE document_scan_alerts SET resolved_at=now() WHERE document_id=$1 AND resolved_at IS NULL',[id]);
    }
  }

  private async rescan(row:DocumentRow):Promise<'clean'|'infected'|'error'> {
    const config=getConfig();
    const cleanPath=join(config.privateDocumentRoot,'clean',row.storage_name);
    const quarantinePath=join(config.privateDocumentRoot,'quarantine',row.storage_name);
    try {
      let cleanAlready=false;
      try { cleanAlready=(await stat(cleanPath)).isFile(); } catch { /* File is still in quarantine. */ }
      const path=cleanAlready ? cleanPath : quarantinePath;
      const info=await stat(path);
      if (!info.isFile() || info.size!==row.byte_size || info.size>MAX_BYTES) throw new Error('Invalid document size');
      const content=await readFile(path);
      if (createHash('sha256').update(content).digest('hex')!==row.sha256) throw new Error('Document hash mismatch');
      validateUpload(row.original_name,row.mime_type,content);
      if (cleanAlready) return 'clean';
      const status=await scanWithClamd(content,config.clamdHost,config.clamdPort);
      if (status==='clean') await rename(quarantinePath,cleanPath);
      return status;
    } catch { return 'error'; }
  }

  async retryDue():Promise<number> {
    if (!getConfig().backgroundJobsEnabled || this.retryRunning) return 0;
    this.retryRunning=true;
    let processed=0;
    try {
      for (let index=0;index<5;index++) {
        const client=await this.db.pool.connect();
        let found=false;
        try {
          await client.query('BEGIN');
          const due=await client.query<DocumentRow>(`SELECT id,employee_id,document_type,original_name,mime_type,
            byte_size,sha256,storage_name,status,version,expires_on::text,created_at,
            scan_attempts,next_scan_at,uploaded_by FROM employee_documents
            WHERE (status='error' AND scan_attempts<3 AND next_scan_at<=now())
              OR (status='pending' AND scan_attempts<3 AND created_at<now()-interval '2 minutes')
            ORDER BY coalesce(next_scan_at,created_at),id FOR UPDATE SKIP LOCKED LIMIT 1`);
          const row=due.rows[0];
          if (row) {
            found=true;
            await this.recordScan(client,row.id,await this.rescan(row),row.scan_attempts+1);
            processed++;
          }
          await client.query('COMMIT');
        } catch(error) { await client.query('ROLLBACK'); throw error; }
        finally { client.release(); }
        if (!found) break;
      }
    } finally { this.retryRunning=false; }
    return processed;
  }

  async alerts(user:AuthUser):Promise<{items:Array<{documentId:string;employeeId:string;employeeFullName:string;
    originalName:string;scanAttempts:number;createdAt:string}>}> {
    this.access.assertAdmin(user);
    const rows=await this.db.pool.query<{document_id:string;employee_id:string;employee_full_name:string;
      original_name:string;scan_attempts:number;created_at:Date}>(`SELECT a.document_id,d.employee_id,
      concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_full_name,d.original_name,
      d.scan_attempts,a.created_at FROM document_scan_alerts a
      JOIN employee_documents d ON d.id=a.document_id JOIN employees e ON e.id=d.employee_id
      WHERE a.resolved_at IS NULL AND d.status='error' ORDER BY a.created_at DESC LIMIT 100`);
    return {items:rows.rows.map((row)=>({documentId:row.document_id,employeeId:row.employee_id,
      employeeFullName:row.employee_full_name,originalName:row.original_name,
      scanAttempts:row.scan_attempts,createdAt:row.created_at.toISOString()}))};
  }

  async download(employeeId:string,id:string,user:AuthUser):Promise<{name:string;mime:string;content:Buffer}> {
    await this.authorize(employeeId,user);
    const row=await this.row(employeeId,id);
    if (row.status!=='clean') throw new ForbiddenException('Документ ещё не прошёл проверку или архивирован');
    const path=join(getConfig().privateDocumentRoot,'clean',row.storage_name);
    let content:Buffer;
    try {
      const info=await stat(path);
      if (!info.isFile() || info.size!==row.byte_size || info.size>MAX_BYTES) throw new Error('Invalid document size');
      content=await readFile(path);
      if (createHash('sha256').update(content).digest('hex')!==row.sha256) throw new Error('Document hash mismatch');
      validateUpload(row.original_name,row.mime_type,content);
    } catch { throw new ServiceUnavailableException('Документ недоступен; требуется проверка целостности'); }
    await this.db.pool.query(`INSERT INTO document_audit_events(document_id,actor_id,event_type)
      VALUES ($1,$2,'downloaded')`,[id,user.id]);
    return {name:row.original_name,mime:row.mime_type,content};
  }

  async readCleanPhoto(employeeId:string,id:string):Promise<{content:Buffer;mime:string;sha256:string;extension:'jpg'|'png'}>{
    const result=await this.db.pool.query<DocumentRow>(`SELECT id,employee_id,document_type,original_name,mime_type,
      byte_size,sha256,storage_name,status,version,expires_on::text,created_at,scan_attempts,next_scan_at,uploaded_by
      FROM employee_documents WHERE id=$1 AND employee_id=$2 AND document_type='photo' AND status='clean'`,[id,employeeId]);
    const row=result.rows[0];if(!row)throw new NotFoundException('Фотография недоступна');
    if(row.byte_size>5*1024*1024||!['image/jpeg','image/png'].includes(row.mime_type))throw new ConflictException('Фотография не прошла проверку формата');
    const path=join(getConfig().privateDocumentRoot,'clean',row.storage_name);let content:Buffer;
    try{
      const info=await stat(path);if(!info.isFile()||info.size!==row.byte_size)throw new Error('Photo size mismatch');
      content=await readFile(path);if(createHash('sha256').update(content).digest('hex')!==row.sha256)throw new Error('Photo hash mismatch');
      const mime=validateUpload(row.original_name,row.mime_type,content);
      if(!['image/jpeg','image/png'].includes(mime))throw new Error('Photo type mismatch');
    }catch{throw new ServiceUnavailableException('Фотография недоступна; требуется проверка целостности');}
    return {content,mime:row.mime_type,sha256:row.sha256,extension:row.mime_type==='image/png'?'png':'jpg'};
  }

  async latestPhoto(employeeId:string,user:AuthUser):Promise<{id:string;content:Buffer;mime:string}|null>{
    await this.assertPhotoAccess(employeeId,user);
    const result=await this.db.pool.query<{id:string}>(`SELECT id FROM employee_documents
      WHERE employee_id=$1 AND document_type='photo' AND status='clean'
      ORDER BY created_at DESC,id DESC LIMIT 1`,[employeeId]);
    const row=result.rows[0];if(!row)return null;
    const photo=await this.readCleanPhoto(employeeId,row.id);
    return {id:row.id,content:photo.content,mime:photo.mime};
  }

  async archive(employeeId:string,id:string,user:AuthUser,reason:string):Promise<EmployeeDocument> {
    await this.authorize(employeeId,user,true);
    const row=await this.row(employeeId,id);
    if (row.status==='archived') throw new BadRequestException('Документ уже архивирован');
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const updated=await client.query(`UPDATE employee_documents SET status='archived',archived_at=now(),archived_by=$3
        WHERE id=$1 AND employee_id=$2 AND status<>'archived'`,[id,employeeId,user.id]);
      if (!updated.rowCount) throw new ConflictException('Документ уже архивирован');
      await client.query(`INSERT INTO document_audit_events(document_id,actor_id,event_type,reason)
        VALUES ($1,$2,'archived',$3)`,[id,user.id,reason]);
      await client.query('UPDATE document_scan_alerts SET resolved_at=now() WHERE document_id=$1 AND resolved_at IS NULL',[id]);
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return publicDocument(await this.row(employeeId,id));
  }
}
