import { createHash,randomUUID } from 'node:crypto';
import { readFile,rm,stat } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { ConflictException,ForbiddenException,Injectable,NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import { decryptEmployeeExport } from '@ttl-hr/background';
import { employeeExportJobSchema,employeeExportJobsSchema,type AuthUser,type CreateEmployeeExport,
  type EmployeeExportCapabilities,type EmployeeExportJob } from '@ttl-hr/contracts';
import { AccessService } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

type JobRow={id:string;created_by:string;created_by_name:string;idempotency_key:string;request_fingerprint:string;
  status:EmployeeExportJob['status'];filters:{employeeStatus?:CreateEmployeeExport['employeeStatus']}|null;artifact_path:string|null;
  artifact_sha256:string|null;byte_size:string;row_count:number;attempts:number;started_at:Date|null;completed_at:Date|null;
  expires_at:Date|null;last_error:string|null;created_at:Date};
type EmployeeScopeRow={id:string;status:string;position_ids:string[]};

const jobSelect=`SELECT j.id,j.created_by,u.display_name created_by_name,j.idempotency_key,j.request_fingerprint,
  j.status,j.filters,j.artifact_path,j.artifact_sha256,j.byte_size::text,j.row_count,j.attempts,j.started_at,
  j.completed_at,j.expires_at,j.last_error,j.created_at FROM employee_export_jobs j JOIN users u ON u.id=j.created_by`;
const MAX_ARTIFACT_BYTES=50*1024*1024;

function publicJob(row:JobRow,canDownload:boolean):EmployeeExportJob {
  return employeeExportJobSchema.parse({id:row.id,status:row.status,employeeStatus:row.filters?.employeeStatus??'all',
    createdByName:row.created_by_name,createdAt:row.created_at.toISOString(),startedAt:row.started_at?.toISOString()??null,
    completedAt:row.completed_at?.toISOString()??null,expiresAt:row.expires_at?.toISOString()??null,
    rowCount:row.row_count,byteSize:Number(row.byte_size),errorMessage:row.last_error,canDownload});
}

@Injectable()
export class ReportingService {
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  async capabilities(user:AuthUser):Promise<EmployeeExportCapabilities> {
    const [create,listOwn,listAll,downloadOwn,downloadAll]=await Promise.all([
      this.access.canPerform(user,'employee_export.create'),this.access.canPerform(user,'employee_export.list_own'),
      this.access.canPerform(user,'employee_export.list_all'),this.access.canPerform(user,'employee_export.download_own'),
      this.access.canPerform(user,'employee_export.download_all'),
    ]);return {create,listOwn,listAll,downloadOwn,downloadAll};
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
    const capabilities=await this.capabilities(user);if(!capabilities.create)throw new ForbiddenException('Нет права создавать экспорт');
    const fingerprint=createHash('sha256').update(JSON.stringify({employeeStatus:input.employeeStatus})).digest('hex');
    const existing=await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.created_by=$1 AND j.idempotency_key=$2`,[user.id,input.idempotencyKey]);
    if(existing.rowCount){if(existing.rows[0]!.request_fingerprint!==fingerprint)throw new ConflictException('Ключ уже использован для другого экспорта');return publicJob(existing.rows[0]!,capabilities.downloadOwn||capabilities.downloadAll);}
    const scopes=await this.scopes(user,input.employeeStatus);const id=randomUUID();const client=await this.db.pool.connect();
    try{await client.query('BEGIN');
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
        if(concurrent.rows[0]?.request_fingerprint===fingerprint)return publicJob(concurrent.rows[0],capabilities.downloadOwn||capabilities.downloadAll);
        throw new ConflictException('Ключ уже использован для другого экспорта');
      }throw error;
    }finally{client.release();}
    return publicJob((await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.id=$1`,[id])).rows[0]!,capabilities.downloadOwn||capabilities.downloadAll);
  }

  async list(user:AuthUser):Promise<{items:EmployeeExportJob[]}> {
    const capabilities=await this.capabilities(user);
    if(!capabilities.listOwn&&!capabilities.listAll)throw new ForbiddenException('Нет права просматривать задания экспорта');
    const result=await this.db.pool.query<JobRow>(`${jobSelect} WHERE ($1::boolean OR j.created_by=$2)
      ORDER BY j.created_at DESC LIMIT 100`,[capabilities.listAll,user.id]);
    return employeeExportJobsSchema.parse({items:result.rows.map((row)=>publicJob(row,
      row.created_by===user.id?capabilities.downloadOwn||capabilities.downloadAll:capabilities.downloadAll))});
  }

  private async denyChangedAccess(job:JobRow,user:AuthUser):Promise<void> {
    const items=await this.db.pool.query<{status:string;position_ids:string[]}>(`SELECT e.status,
      coalesce(array_remove(array_agg(a.position_id) FILTER (WHERE a.status='active'
        OR (e.status='terminated' AND a.status='ended')),NULL),ARRAY[]::text[]) position_ids
      FROM employee_export_job_items i JOIN employees e ON e.id=i.employee_id
      LEFT JOIN appointments a ON a.employee_id=e.id WHERE i.job_id=$1 GROUP BY e.id`,[job.id]);
    const context=await this.access.context(user);
    if(items.rows.some((item)=>!this.access.canView(context,'work',item.position_ids,false,
      !(item.status==='terminated'&&user.role==='department_manager')))){
      const expected=resolve(join(getConfig().privateDocumentRoot,'exports',`${job.id}.bin`));
      if(job.artifact_path&&resolve(job.artifact_path)===expected)await rm(expected,{force:true}).catch(()=>undefined);
      await this.db.pool.query(`UPDATE employee_export_jobs SET status='expired',artifact_path=NULL,last_error=$2,updated_at=now() WHERE id=$1`,
        [job.id,'Доступ изменился; создайте новый экспорт']);
      await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,reason)
        VALUES ($1,$2,'access_denied','Права изменились после формирования')`,[job.id,user.id]);
      throw new ForbiddenException('Права изменились. Создайте новый экспорт');
    }
  }

  async download(id:string,user:AuthUser,ip:string,userAgent:string|null):Promise<{name:string;content:Buffer}> {
    const found=await this.db.pool.query<JobRow>(`${jobSelect} WHERE j.id=$1`,[id]);const job=found.rows[0];
    if(!job)throw new NotFoundException('Экспорт не найден');const capabilities=await this.capabilities(user);const own=job.created_by===user.id;
    if(!own&&!capabilities.downloadAll)throw new NotFoundException('Экспорт не найден');
    if(own&&!capabilities.downloadOwn&&!capabilities.downloadAll)throw new ForbiddenException('Нет права скачивать свои экспорты');
    if(job.status!=='ready'||!job.artifact_path||!job.expires_at||job.expires_at<=new Date())throw new ConflictException('Файл ещё не готов или срок хранения истёк');
    await this.denyChangedAccess(job,user);const config=getConfig();
    const expected=resolve(join(config.privateDocumentRoot,'exports',`${job.id}.bin`));
    if(resolve(job.artifact_path)!==expected){await this.integrityFailure(job,user,'Небезопасный путь');throw new ServiceUnavailableException('Файл экспорта недоступен');}
    try{const info=await stat(expected);if(!info.isFile()||info.size!==Number(job.byte_size)||info.size>MAX_ARTIFACT_BYTES)throw new Error('size');
      const encrypted=await readFile(expected);if(createHash('sha256').update(encrypted).digest('hex')!==job.artifact_sha256)throw new Error('hash');
      const content=decryptEmployeeExport(config.piiKey,encrypted);await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,ip,user_agent)
        VALUES ($1,$2,'downloaded',$3,$4)`,[job.id,user.id,ip,userAgent]);return {name:`ttl-hr-employees-${job.id}.csv`,content};
    }catch(error){await this.integrityFailure(job,user,error instanceof Error?error.message:'unknown');throw new ServiceUnavailableException('Файл экспорта недоступен; требуется проверка целостности');}
  }

  private async integrityFailure(job:JobRow,user:AuthUser,reason:string):Promise<void> {
    await this.db.pool.query(`INSERT INTO export_audit_events(job_id,actor_id,event_type,reason)
      VALUES ($1,$2,'integrity_failed',$3)`,[job.id,user.id,reason.slice(0,500)]);
  }
}
