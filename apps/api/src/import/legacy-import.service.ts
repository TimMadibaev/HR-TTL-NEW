import { randomUUID } from 'node:crypto';
import { ConflictException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import { legacyImportReportSummarySchema,legacyImportRunSchema,type AuthUser,type CreateLegacyImportRun,
  type LegacyImportDecision,type LegacyImportRun } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';
import { AdminApprovalPolicyService } from '../admin-approval-policy/admin-approval-policy.service';

type RunRow={id:string;status:LegacyImportRun['status'];source_system:string;input_sha256:string;mapping_sha256:string;
  report_sha256:string;report:unknown;created_by:string;created_by_name:string;created_at:Date;approved_by:string|null;
  approved_by_name:string|null;approved_at:Date|null;rejection_reason:string|null;order_number:string|null;
  order_date:string|null;applied_at:Date|null;failure_reason:string|null;failed_at:Date|null;restore_point_reference:string|null};

const selectRun=`SELECT r.id,r.status,r.source_system,r.input_sha256,r.mapping_sha256,r.report_sha256,r.report,
  r.created_by,creator.display_name created_by_name,r.created_at,r.approved_by,decider.display_name approved_by_name,
  r.approved_at,r.rejection_reason,r.order_number,r.order_date::text,r.applied_at,r.failure_reason,r.failed_at,
  r.restore_point_reference
  FROM legacy_import_runs r JOIN users creator ON creator.id=r.created_by
  LEFT JOIN users decider ON decider.id=r.approved_by`;

function publicRun(row:RunRow,user:AuthUser,adminCanDecide=false):LegacyImportRun{
  return legacyImportRunSchema.parse({id:row.id,status:row.status,report:legacyImportReportSummarySchema.parse(row.report),
    createdById:row.created_by,createdByName:row.created_by_name,createdAt:row.created_at.toISOString(),
    decidedByName:row.approved_by_name,decidedAt:row.approved_at?.toISOString()??null,rejectionReason:row.rejection_reason,
    orderNumber:row.order_number,orderDate:row.order_date,appliedAt:row.applied_at?.toISOString()??null,
    failureReason:row.failure_reason,failedAt:row.failed_at?.toISOString()??null,restorePointReference:row.restore_point_reference,
    canDecide:row.status==='pending_approval'&&(adminCanDecide||(user.role==='general_director'&&row.created_by!==user.id))});
}

@Injectable()
export class LegacyImportService{
  constructor(private readonly db:DatabaseService,private readonly policy?:AdminApprovalPolicyService){}

  private assertReader(user:AuthUser):void{
    if(!['platform_admin','hr_admin','hr_specialist','general_director'].includes(user.role))
      throw new ForbiddenException('Нет доступа к импорту');
  }
  private async row(id:string,client?:PoolClient):Promise<RunRow>{
    const result=await (client??this.db.pool).query<RunRow>(`${selectRun} WHERE r.id=$1`,[id]);
    if(!result.rowCount)throw new NotFoundException('Запуск импорта не найден');return result.rows[0]!;
  }
  private async audit(client:PoolClient,runId:string,actorId:string,eventType:string,details:Record<string,unknown>):Promise<void>{
    await client.query(`INSERT INTO legacy_import_audit_events(run_id,actor_id,event_type,details)
      VALUES ($1,$2,$3,$4)`,[runId,actorId,eventType,details]);
  }
  async list(user:AuthUser):Promise<{items:LegacyImportRun[]}>{
    this.assertReader(user);const result=await this.db.pool.query<RunRow>(`${selectRun} ORDER BY r.created_at DESC LIMIT 200`);
    const adminCanDecide=user.role==='platform_admin'&&Boolean(await this.policy?.enabled());
    return {items:result.rows.map((row)=>publicRun(row,user,adminCanDecide))};
  }
  async create(input:CreateLegacyImportRun,user:AuthUser):Promise<LegacyImportRun>{
    if(!['platform_admin','hr_admin','hr_specialist'].includes(user.role))
      throw new ForbiddenException('Запуск импорта регистрирует администратор или кадровый специалист');
    const id=randomUUID();const client=await this.db.pool.connect();
    try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',
      [`legacy-import:${input.sourceSystem}:${input.inputSha256}:${input.mappingSha256}`]);
      const existing=await client.query(`SELECT 1 FROM legacy_import_runs
        WHERE source_system=$1 AND input_sha256=$2 AND mapping_sha256=$3`,
      [input.sourceSystem,input.inputSha256,input.mappingSha256]);
      if(existing.rowCount)throw new ConflictException('Эта выгрузка и mapping уже зарегистрированы');
      const storedReport={...input};
      await client.query(`INSERT INTO legacy_import_runs
        (id,source_system,input_sha256,mapping_sha256,report_sha256,status,report,created_by)
        VALUES ($1,$2,$3,$4,$5,'pending_approval',$6,$7)`,
      [id,input.sourceSystem,input.inputSha256,input.mappingSha256,input.reportSha256,storedReport,user.id]);
      await this.audit(client,id,user.id,'registered',{inputSha256:input.inputSha256,mappingSha256:input.mappingSha256,
        reportSha256:input.reportSha256,totalRecords:input.totalRecords,applicableRecords:input.applicableRecords,
        alreadyImportedRecords:input.alreadyImportedRecords,warnings:input.warnings});
      await client.query('COMMIT');return publicRun(await this.row(id),user,user.role==='platform_admin'&&Boolean(await this.policy?.enabled()));
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  async decide(id:string,input:LegacyImportDecision,user:AuthUser):Promise<LegacyImportRun>{
    if(user.role!=='general_director' && !(this.policy && await this.policy.canDecide(user)))throw new ForbiddenException('Импорт утверждает генеральный директор или администратор при включённой настройке');
    const client=await this.db.pool.connect();
    try{await client.query('BEGIN');const result=await client.query<RunRow>(`${selectRun} WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      if(!result.rowCount)throw new NotFoundException('Запуск импорта не найден');const row=result.rows[0]!;
      if(row.status!=='pending_approval')throw new ConflictException('По запуску импорта уже принято решение');
      if(row.created_by===user.id&&user.role!=='platform_admin')throw new ForbiddenException('Нельзя утвердить собственный запуск');
      if(input.decision==='approve'){
        await client.query(`UPDATE legacy_import_runs SET status='approved',approved_by=$2,approved_at=now(),
          order_number=$3,order_date=$4 WHERE id=$1`,[id,user.id,input.orderNumber,input.orderDate]);
        await this.audit(client,id,user.id,'approved',{orderNumber:input.orderNumber,orderDate:input.orderDate});
      }else{
        await client.query(`UPDATE legacy_import_runs SET status='rejected',approved_by=$2,approved_at=now(),
          rejection_reason=$3 WHERE id=$1`,[id,user.id,input.reason]);
        await this.audit(client,id,user.id,'rejected',{reason:input.reason});
      }
      await client.query('COMMIT');return publicRun(await this.row(id),user,user.role==='platform_admin'&&Boolean(await this.policy?.enabled()));
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
}
