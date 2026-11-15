import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { AuthUser, EmployeeDocument } from '@ttl-hr/contracts';
import { AccessService } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { scanWithClamd } from './clamd';
import { validateUpload } from './file-validation';

const MAX_BYTES=20*1024*1024;
type DocumentType='contract'|'order'|'identity'|'other';
type DocumentRow={id:string;employee_id:string;document_type:DocumentType;original_name:string;mime_type:string;
  byte_size:number;sha256:string;storage_name:string;status:EmployeeDocument['status'];version:number;
  expires_on:string|null;created_at:Date};

function publicDocument(row:DocumentRow):EmployeeDocument {
  return {id:row.id,employeeId:row.employee_id,documentType:row.document_type,originalName:row.original_name,
    mimeType:row.mime_type,byteSize:row.byte_size,sha256:row.sha256,status:row.status,version:row.version,
    expiresOn:row.expires_on,createdAt:row.created_at.toISOString()};
}

@Injectable()
export class DocumentsService {
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  private async authorize(employeeId:string,user:AuthUser,write=false):Promise<void> {
    if (write && !['hr_admin','hr_specialist'].includes(user.role)) throw new ForbiddenException('Загрузка доступна кадровику');
    const employee=await this.db.pool.query('SELECT 1 FROM employees WHERE id=$1',[employeeId]);
    if (!employee.rowCount) throw new NotFoundException('Сотрудник не найден');
    const assignments=await this.db.pool.query<{position_id:string}>(
      'SELECT position_id FROM appointments WHERE employee_id=$1',[employeeId]);
    const context=await this.access.context(user);
    if (!this.access.canView(context,'sensitive',assignments.rows.map((row)=>row.position_id))) {
      throw new ForbiddenException('Нет доступа к документам сотрудника');
    }
  }

  async assertUploadAccess(employeeId:string,user:AuthUser):Promise<void> {
    await this.authorize(employeeId,user,true);
  }

  private async row(employeeId:string,id:string):Promise<DocumentRow> {
    const result=await this.db.pool.query<DocumentRow>(`SELECT id,employee_id,document_type,original_name,mime_type,
      byte_size,sha256,storage_name,status,version,expires_on::text,created_at FROM employee_documents
      WHERE id=$1 AND employee_id=$2`,[id,employeeId]);
    if (!result.rowCount) throw new NotFoundException('Документ не найден');
    return result.rows[0]!;
  }

  async list(employeeId:string,user:AuthUser):Promise<{items:EmployeeDocument[]}> {
    await this.authorize(employeeId,user);
    const rows=await this.db.pool.query<DocumentRow>(`SELECT id,employee_id,document_type,original_name,mime_type,
      byte_size,sha256,storage_name,status,version,expires_on::text,created_at FROM employee_documents
      WHERE employee_id=$1 ORDER BY created_at DESC,id DESC`,[employeeId]);
    return {items:rows.rows.map(publicDocument)};
  }

  async upload(employeeId:string,user:AuthUser,input:{name:string;mime:string;type:DocumentType;expiresOn:string|null;content:Buffer}):Promise<EmployeeDocument> {
    await this.authorize(employeeId,user,true);
    if (!input.content.length || input.content.length>MAX_BYTES) throw new BadRequestException('Размер документа должен быть от 1 байта до 20 МБ');
    const mime=validateUpload(input.name,input.mime,input.content);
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
    await this.db.pool.query(`UPDATE employee_documents SET status=$2,scanned_at=now() WHERE id=$1`,[id,status]);
    await this.db.pool.query(`INSERT INTO document_audit_events(document_id,actor_id,event_type)
      VALUES ($1,$2,$3)`,[id,user.id,`scan_${status}`]);
    return publicDocument(await this.row(employeeId,id));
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
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
    return publicDocument(await this.row(employeeId,id));
  }
}
