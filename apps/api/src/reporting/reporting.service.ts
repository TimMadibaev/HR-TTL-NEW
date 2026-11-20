import { createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes,randomUUID } from 'node:crypto';
import { mkdir,readFile,rename,rm,stat,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { ConflictException,ForbiddenException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit,
  ServiceUnavailableException } from '@nestjs/common';
import { employeeExportJobSchema,employeeExportJobsSchema,type AuthUser,type CreateEmployeeExport,
  type EmployeeExportJob } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

type JobRow={id:string;created_by:string;created_by_name:string;idempotency_key:string;request_fingerprint:string;
  status:EmployeeExportJob['status'];filters:{employeeStatus:CreateEmployeeExport['employeeStatus']};artifact_path:string|null;
  artifact_sha256:string|null;byte_size:string;row_count:number;attempts:number;started_at:Date|null;completed_at:Date|null;
  expires_at:Date|null;last_error:string|null;created_at:Date};
type EmployeeScopeRow={id:string;status:string;position_ids:string[]};
type ExportRow={id:string;full_name:string;status:string;primary_position_name:string|null;total_fte:string;
  secondary_count:string;position_ids:string[]};

const jobSelect=`SELECT j.id,j.created_by,u.display_name created_by_name,j.idempotency_key,j.request_fingerprint,
  j.status,j.filters,j.artifact_path,j.artifact_sha256,j.byte_size::text,j.row_count,j.attempts,j.started_at,
  j.completed_at,j.expires_at,j.last_error,j.created_at FROM employee_export_jobs j
  JOIN users u ON u.id=j.created_by`;
const allowedRoles:AuthUser['role'][]=['platform_admin','hr_admin','hr_specialist'];
const MAX_ARTIFACT_BYTES=50*1024*1024;
const MAGIC=Buffer.from('TTLHRX01');

function publicJob(row:JobRow):EmployeeExportJob {
  return employeeExportJobSchema.parse({id:row.id,status:row.status,employeeStatus:row.filters.employeeStatus,
    createdByName:row.created_by_name,createdAt:row.created_at.toISOString(),startedAt:row.started_at?.toISOString()??null,
    completedAt:row.completed_at?.toISOString()??null,expiresAt:row.expires_at?.toISOString()??null,
    rowCount:row.row_count,byteSize:Number(row.byte_size),errorMessage:row.last_error});
}

function csvCell(value:unknown):string {
  let text=String(value??'');
  if(/^[=+\-@]/.test(text))text=`'${text}`;
  return `"${text.replace(/"/g,'""')}"`;
}

function exportKey():Buffer {
  return Buffer.from(hkdfSync('sha256',getConfig().piiKey,Buffer.from('ttl-hr-export-salt'),Buffer.from('employee-csv-v1'),32));
}

function encrypt(content:Buffer):Buffer {
  const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',exportKey(),iv);
  const ciphertext=Buffer.concat([cipher.update(content),cipher.final()]);
  return Buffer.concat([MAGIC,iv,cipher.getAuthTag(),ciphertext]);
}

function decrypt(content:Buffer):Buffer {
  if(content.length<36||!content.subarray(0,8).equals(MAGIC))throw new Error('invalid export envelope');
  const decipher=createDecipheriv('aes-256-gcm',exportKey(),content.subarray(8,20));
  decipher.setAuthTag(content.subarray(20,36));return Buffer.concat([decipher.update(content.subarray(36)),decipher.final()]);
}

@Injectable()
export class ReportingService implements OnModuleInit,OnModuleDestroy {
  private readonly logger=new Logger(ReportingService.name);private timer:NodeJS.Timeout|undefined;private running=false;
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  async onModuleInit():Promise<void> {
    if(getConfig().appEnv!=='local')return;
    await this.db.pool.query(`UPDATE employee_export_jobs SET status='queued',next_attempt_at=now(),updated_at=now()
      WHERE status='processing' AND started_at<now()-interval '5 minutes'`);
    await this.runSafely();this.timer=setInterval(()=>{void this.runSafely();},5_000);this.timer.unref();
  }
  onModuleDestroy():void {if(this.timer)clearInterval(this.timer);}

  private assertRole(user:AuthUser):void {
    if(!allowedRoles.includes(user.role))throw new ForbiddenException('Экспорт доступен кадровику и администратору');
  }

  private async scopes(user:AuthUser,status:CreateEmployeeExport['employeeStatus']):Promise<EmployeeScopeRow[]> {
    const result=await this.db.pool.query<EmployeeScopeRow>(`SELECT e.id,e.status,
      coalesce(array_remove(array_agg(a.position_id) FILTER (WHERE a.status='active'
        OR (a.status='planned' AND d.type='hire' AND d.status<>'rejected')
        OR (e.status='terminated' AND a.status='ended')),NULL),ARRAY[]::text[]) position_ids
      FROM employees e LEFT JOIN appointments a ON a.employee_id=e.id
      LEFT JOIN personnel_change_drafts d ON d.id=a.draft_id
      WHERE ($1='all' OR e.status=$1) GROUP BY e.id ORDER BY e.id`,[status]);
    const context=await this.access.context(user);
    return result.rows.filter((row)=>this.access.canView(context,'work',row.position_ids,false,
      !(row.status==='terminated'&&user.role==='department_manager')));
  }

  async create(input:CreateEmployeeExport,user:AuthUser,ip:string,userAgent:string|null):Promise<EmployeeExportJob> {
    this.assertRole(user);const fingerprint=createHash('sha256').update(JSON.stringify({employeeStatus:input.employeeStatus})).digest('hex');
    const existing=await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.created_by=$1 AND j.idempotency_key=$2`,[user.id,input.idempotencyKey]);
    if(existing.rowCount){if(existing.rows[0]!.request_fingerprint!==fingerprint)throw new ConflictException('Ключ уже использован для другого экспорта');return publicJob(existing.rows[0]!);}
    const scopes=await this.scopes(user,input.employeeStatus);const id=randomUUID();const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`INSERT INTO employee_export_jobs(id,created_by,idempotency_key,request_fingerprint,filters)
        VALUES ($1,$2,$3,$4,$5)`,[id,user.id,input.idempotencyKey,fingerprint,{employeeStatus:input.employeeStatus}]);
      for(const row of scopes)await client.query(`INSERT INTO employee_export_job_items(job_id,employee_id,position_ids)
        VALUES ($1,$2,$3)`,[id,row.id,row.position_ids]);
      await client.query(`INSERT INTO outbox_messages(id,type,aggregate_id,payload)
        VALUES ($1,'employee_export_requested',$2,$3)`,[randomUUID(),id,{jobId:id}]);
      await client.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,ip,user_agent)
        VALUES ($1,$2,'created',$3,$4)`,[id,user.id,ip,userAgent]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');
      if((error as {code?:string}).code==='23505'){
        const concurrent=await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.created_by=$1 AND j.idempotency_key=$2`,[user.id,input.idempotencyKey]);
        if(concurrent.rows[0]?.request_fingerprint===fingerprint)return publicJob(concurrent.rows[0]);
        throw new ConflictException('Ключ уже использован для другого экспорта');
      }throw error;
    }finally{client.release();}
    void this.runSafely();return publicJob((await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.id=$1`,[id])).rows[0]!);
  }

  async list(user:AuthUser):Promise<{items:EmployeeExportJob[]}> {
    this.assertRole(user);await this.expireDue();
    const result=await this.db.pool.query<JobRow>(`${jobSelect} WHERE ($1='platform_admin' OR j.created_by=$2)
      ORDER BY j.created_at DESC LIMIT 100`,[user.role,user.id]);
    return employeeExportJobsSchema.parse({items:result.rows.map(publicJob)});
  }

  private async claim():Promise<JobRow|null> {
    const client=await this.db.pool.connect();
    try{await client.query('BEGIN');
      const found=await client.query<JobRow>(`${jobSelect} WHERE j.status='queued' AND j.next_attempt_at<=now()
        ORDER BY j.next_attempt_at,j.id FOR UPDATE OF j SKIP LOCKED LIMIT 1`);
      const row=found.rows[0];if(!row){await client.query('COMMIT');return null;}
      await client.query(`UPDATE employee_export_jobs SET status='processing',attempts=attempts+1,started_at=now(),updated_at=now()
        WHERE id=$1`,[row.id]);
      await client.query(`UPDATE outbox_messages SET status='published',published_at=now(),attempts=attempts+1 WHERE aggregate_id=$1`,[row.id]);
      await client.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type) VALUES ($1,NULL,'started')`,[row.id]);
      await client.query('COMMIT');return {...row,status:'processing',attempts:row.attempts+1};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  private async rows(jobId:string):Promise<ExportRow[]> {
    return (await this.db.pool.query<ExportRow>(`SELECT e.id,concat_ws(' ',e.last_name,e.first_name,e.middle_name) full_name,e.status,
      coalesce(max(a.position_name) FILTER (WHERE a.kind='primary' AND a.status='active'),
        (array_agg(a.position_name ORDER BY a.effective_from DESC,a.id DESC)
          FILTER (WHERE e.status='terminated' AND a.kind='primary' AND a.status='ended'))[1]) primary_position_name,
      coalesce(sum(a.fte) FILTER (WHERE a.status='active'),0)::text total_fte,
      count(a.id) FILTER (WHERE a.kind='secondary' AND a.status='active')::text secondary_count,i.position_ids
      FROM employee_export_job_items i JOIN employees e ON e.id=i.employee_id
      LEFT JOIN appointments a ON a.employee_id=e.id WHERE i.job_id=$1
      GROUP BY e.id,i.position_ids ORDER BY e.last_name,e.first_name,e.id`,[jobId])).rows;
  }

  private async render(job:JobRow):Promise<void> {
    const owner=await this.db.pool.query<{id:string;email:string;display_name:string;role:AuthUser['role']}>(
      'SELECT id,email,display_name,role FROM users WHERE id=$1 AND active=true',[job.created_by]);
    if(!owner.rowCount)throw new Error('export owner unavailable');
    const actor:AuthUser={id:owner.rows[0]!.id,email:owner.rows[0]!.email,displayName:owner.rows[0]!.display_name,role:owner.rows[0]!.role};
    const context=await this.access.context(actor);const rows=(await this.rows(job.id)).filter((row)=>
      this.access.canView(context,'work',row.position_ids,false,!(row.status==='terminated'&&actor.role==='department_manager')));
    const headings=['ID задачи','Сформировано','Инициатор','ID сотрудника','ФИО','Статус','Основная должность','Суммарная ставка','Совмещений'];
    const generated=new Date().toISOString();const lines=[headings.map(csvCell).join(',')];
    for(const row of rows)lines.push([job.id,generated,actor.displayName,row.id,row.full_name,row.status,
      row.primary_position_name??'',Number(row.total_fte).toFixed(2),row.secondary_count].map(csvCell).join(','));
    const encrypted=encrypt(Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`,'utf8'));const root=join(getConfig().privateDocumentRoot,'exports');
    await mkdir(root,{recursive:true,mode:0o700});const finalPath=resolve(join(root,`${job.id}.bin`));
    const tempPath=resolve(join(root,`${job.id}.${randomUUID()}.tmp`));await writeFile(tempPath,encrypted,{flag:'wx',mode:0o600});
    await rename(tempPath,finalPath);
    await this.db.pool.query(`UPDATE employee_export_jobs SET status='ready',artifact_path=$2,artifact_sha256=$3,
      byte_size=$4,row_count=$5,completed_at=now(),expires_at=now()+interval '24 hours',last_error=NULL,updated_at=now() WHERE id=$1`,
    [job.id,finalPath,createHash('sha256').update(encrypted).digest('hex'),encrypted.length,rows.length]);
    await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type) VALUES ($1,NULL,'ready')`,[job.id]);
  }

  private async runSafely():Promise<void> {
    if(this.running)return;this.running=true;
    try{await this.expireDue();const job=await this.claim();if(job)try{await this.render(job);}catch(error){
      const retry=job.attempts<3;await this.db.pool.query(`UPDATE employee_export_jobs SET status=$2,
        next_attempt_at=now()+interval '1 minute',last_error=$3,updated_at=now() WHERE id=$1`,
      [job.id,retry?'queued':'failed','Не удалось сформировать файл']);
      await this.db.pool.query(`UPDATE outbox_messages SET status=$2,next_attempt_at=now()+interval '1 minute',last_error=$3
        WHERE aggregate_id=$1`,[job.id,retry?'pending':'failed','worker_error']);
      await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,reason)
        VALUES ($1,NULL,'failed',$2)`,[job.id,error instanceof Error?error.message.slice(0,500):'unknown']);
    }}catch(error){this.logger.error(`Сбой обработчика экспорта: ${error instanceof Error?error.message:'unknown'}`);}finally{this.running=false;}
  }

  async expireDue():Promise<number> {
    const rows=await this.db.pool.query<{id:string;artifact_path:string|null}>(`SELECT id,artifact_path FROM employee_export_jobs
      WHERE status='ready' AND expires_at<=now() ORDER BY expires_at,id LIMIT 100`);let count=0;
    for(const row of rows.rows){if(row.artifact_path)await rm(row.artifact_path,{force:true}).catch(()=>undefined);
      const changed=await this.db.pool.query(`UPDATE employee_export_jobs SET status='expired',artifact_path=NULL,updated_at=now()
        WHERE id=$1 AND status='ready'`,[row.id]);if(changed.rowCount){count++;await this.db.pool.query(
          `INSERT INTO export_audit_events(job_id,actor_id,event_type,reason) VALUES ($1,NULL,'expired','Истёк срок хранения 24 часа')`,[row.id]);}}
    return count;
  }

  private async denyChangedAccess(job:JobRow,user:AuthUser):Promise<void> {
    const items=await this.db.pool.query<{position_ids:string[]}>(
      'SELECT position_ids FROM employee_export_job_items WHERE job_id=$1',[job.id]);const context=await this.access.context(user);
    if(items.rows.some((item)=>!this.access.canView(context,'work',item.position_ids))){
      if(job.artifact_path)await rm(job.artifact_path,{force:true}).catch(()=>undefined);
      await this.db.pool.query(`UPDATE employee_export_jobs SET status='expired',artifact_path=NULL,last_error=$2,updated_at=now() WHERE id=$1`,
        [job.id,'Доступ изменился; создайте новый экспорт']);
      await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,reason)
        VALUES ($1,$2,'access_denied','Права изменились после формирования')`,[job.id,user.id]);
      throw new ForbiddenException('Права изменились. Создайте новый экспорт');
    }
  }

  async download(id:string,user:AuthUser,ip:string,userAgent:string|null):Promise<{name:string;content:Buffer}> {
    this.assertRole(user);const found=await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.id=$1`,[id]);const job=found.rows[0];
    if(!job|| (job.created_by!==user.id&&user.role!=='platform_admin'))throw new NotFoundException('Экспорт не найден');
    if(job.status!=='ready'||!job.artifact_path||!job.expires_at||job.expires_at<=new Date())throw new ConflictException('Файл ещё не готов или срок хранения истёк');
    await this.denyChangedAccess(job,user);const expected=resolve(join(getConfig().privateDocumentRoot,'exports',`${job.id}.bin`));
    if(resolve(job.artifact_path)!==expected){await this.integrityFailure(job,user,'Небезопасный путь');throw new ServiceUnavailableException('Файл экспорта недоступен');}
    let encrypted:Buffer;
    try{const info=await stat(expected);if(!info.isFile()||info.size!==Number(job.byte_size)||info.size>MAX_ARTIFACT_BYTES)throw new Error('size');
      encrypted=await readFile(expected);if(createHash('sha256').update(encrypted).digest('hex')!==job.artifact_sha256)throw new Error('hash');
      const content=decrypt(encrypted);await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,ip,user_agent)
        VALUES ($1,$2,'downloaded',$3,$4)`,[job.id,user.id,ip,userAgent]);return {name:`ttl-hr-employees-${job.id}.csv`,content};
    }catch(error){await this.integrityFailure(job,user,error instanceof Error?error.message:'unknown');throw new ServiceUnavailableException('Файл экспорта недоступен; требуется проверка целостности');}
  }

  private async integrityFailure(job:JobRow,user:AuthUser,reason:string):Promise<void> {
    await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,reason)
      VALUES ($1,$2,'integrity_failed',$3)`,[job.id,user.id,reason.slice(0,500)]);
  }
}
