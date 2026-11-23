import { randomUUID } from 'node:crypto';
import { ConflictException,ForbiddenException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit } from '@nestjs/common';
import { breakGlassRequestSchema,type AuthUser,type BreakGlassDecision,type BreakGlassRequest,
  type CreateBreakGlassRequest } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database.service';

type Status=BreakGlassRequest['status'];
type RequestRow={id:string;scope:BreakGlassRequest['scope'];target:string;reason:string;ticket_reference:string;
  requested_minutes:number;status:Status;requested_by:string;requested_by_name:string;created_at:Date;
  decided_by:string|null;decided_by_name:string|null;decided_at:Date|null;decision_reason:string|null;
  approved_minutes:number|null;approved_until:Date|null;activated_by:string|null;activated_by_name:string|null;
  activated_at:Date|null;emergency_account_reference:string|null;closed_by:string|null;closed_by_name:string|null;
  closed_at:Date|null;closure_summary:string|null};
export type BreakGlassAuditContext={ip:string|null;userAgent:string|null;correlationId:string};

const selectRequest=`SELECT r.id,r.scope,r.target,r.reason,r.ticket_reference,r.requested_minutes,r.status,
  r.requested_by,requester.display_name requested_by_name,r.created_at,r.decided_by,decider.display_name decided_by_name,
  r.decided_at,r.decision_reason,r.approved_minutes,r.approved_until,r.activated_by,activator.display_name activated_by_name,
  r.activated_at,r.emergency_account_reference,r.closed_by,closer.display_name closed_by_name,r.closed_at,r.closure_summary
  FROM break_glass_requests r JOIN users requester ON requester.id=r.requested_by
  LEFT JOIN users decider ON decider.id=r.decided_by LEFT JOIN users activator ON activator.id=r.activated_by
  LEFT JOIN users closer ON closer.id=r.closed_by`;

function publicRequest(row:RequestRow,user:AuthUser):BreakGlassRequest{
  return breakGlassRequestSchema.parse({id:row.id,scope:row.scope,target:row.target,reason:row.reason,
    ticketReference:row.ticket_reference,requestedMinutes:row.requested_minutes,status:row.status,
    requestedById:row.requested_by,requestedByName:row.requested_by_name,createdAt:row.created_at.toISOString(),
    decidedByName:row.decided_by_name,decidedAt:row.decided_at?.toISOString()??null,decisionReason:row.decision_reason,
    approvedMinutes:row.approved_minutes,approvedUntil:row.approved_until?.toISOString()??null,
    activatedByName:row.activated_by_name,activatedAt:row.activated_at?.toISOString()??null,
    emergencyAccountReference:row.emergency_account_reference,closedByName:row.closed_by_name,
    closedAt:row.closed_at?.toISOString()??null,closureSummary:row.closure_summary,
    canDecide:user.role==='general_director'&&row.status==='pending'&&row.requested_by!==user.id,
    canActivate:user.role==='platform_admin'&&row.status==='approved'&&Boolean(row.approved_until&&row.approved_until>new Date()),
    canClose:['platform_admin','general_director'].includes(user.role)&&row.status==='active'});
}

@Injectable()
export class BreakGlassService implements OnModuleInit,OnModuleDestroy{
  private readonly logger=new Logger(BreakGlassService.name);
  private timer:NodeJS.Timeout|undefined;
  constructor(private readonly db:DatabaseService){}

  onModuleInit():void{
    void this.expireDueSafely();
    this.timer=setInterval(()=>void this.expireDueSafely(),60_000);
    this.timer.unref();
  }
  onModuleDestroy():void{if(this.timer)clearInterval(this.timer);}

  private async expireDueSafely():Promise<void>{
    try{await this.expireDue();}
    catch(error){this.logger.error('Не удалось завершить истёкшие окна аварийного доступа',error instanceof Error?error.stack:undefined);}
  }

  private assertReader(user:AuthUser):void{
    if(!['platform_admin','general_director'].includes(user.role))throw new ForbiddenException('Аварийный доступ видят только администратор и генеральный директор');
  }

  private async audit(client:PoolClient,id:string,actorId:string|null,eventType:string,details:Record<string,unknown>,context:BreakGlassAuditContext):Promise<void>{
    await client.query(`INSERT INTO break_glass_audit_events
      (request_id,actor_id,event_type,details,ip,user_agent,correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id,actorId,eventType,details,context.ip,context.userAgent,context.correlationId]);
  }

  private async row(id:string,client?:PoolClient):Promise<RequestRow>{
    const result=await (client??this.db.pool).query<RequestRow>(`${selectRequest} WHERE r.id=$1`,[id]);
    if(!result.rowCount)throw new NotFoundException('Заявка аварийного доступа не найдена');return result.rows[0]!;
  }

  async list(user:AuthUser):Promise<{items:BreakGlassRequest[];serverTime:string}>{
    this.assertReader(user);await this.expireDue();
    const result=await this.db.pool.query<RequestRow>(`${selectRequest} ORDER BY r.created_at DESC LIMIT 200`);
    return {items:result.rows.map((row)=>publicRequest(row,user)),serverTime:new Date().toISOString()};
  }

  async create(input:CreateBreakGlassRequest,user:AuthUser,context:BreakGlassAuditContext):Promise<BreakGlassRequest>{
    if(user.role!=='platform_admin')throw new ForbiddenException('Заявку аварийного доступа создаёт администратор');
    const id=randomUUID();const client=await this.db.pool.connect();
    try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`break-glass:${input.scope}:${input.target}`]);
      const open=await client.query(`SELECT 1 FROM break_glass_requests WHERE scope=$1 AND target=$2
        AND status IN ('pending','approved','active')`,[input.scope,input.target]);
      if(open.rowCount)throw new ConflictException('Для этой цели уже есть незакрытая заявка');
      await client.query(`INSERT INTO break_glass_requests
        (id,scope,target,reason,ticket_reference,requested_minutes,requested_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id,input.scope,input.target,input.reason,input.ticketReference,input.requestedMinutes,user.id]);
      await this.audit(client,id,user.id,'requested',{scope:input.scope,target:input.target,
        ticketReference:input.ticketReference,requestedMinutes:input.requestedMinutes},context);
      await client.query('COMMIT');return publicRequest(await this.row(id),user);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async decide(id:string,input:BreakGlassDecision,user:AuthUser,context:BreakGlassAuditContext):Promise<BreakGlassRequest>{
    if(user.role!=='general_director')throw new ForbiddenException('Решение по аварийному доступу принимает генеральный директор');
    const client=await this.db.pool.connect();
    try{await client.query('BEGIN');const current=await client.query<RequestRow>(`${selectRequest} WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      if(!current.rowCount)throw new NotFoundException('Заявка аварийного доступа не найдена');const row=current.rows[0]!;
      if(row.status!=='pending')throw new ConflictException('По заявке уже принято решение');
      if(row.requested_by===user.id)throw new ForbiddenException('Нельзя утверждать собственную заявку');
      if(input.decision==='approve'){
        const minutes=input.approvedMinutes!;
        if(minutes>row.requested_minutes)throw new ConflictException('Утверждённый срок не может превышать запрошенный');
        await client.query(`UPDATE break_glass_requests SET status='approved',decided_by=$2,decided_at=now(),decision_reason=$3,
          approved_minutes=$4::smallint,approved_until=now()+make_interval(mins=>$4::int),updated_at=now() WHERE id=$1`,
        [id,user.id,input.reason,minutes]);
        await this.audit(client,id,user.id,'approved',{approvedMinutes:minutes},context);
      }else{
        await client.query(`UPDATE break_glass_requests SET status='denied',decided_by=$2,decided_at=now(),decision_reason=$3,
          updated_at=now() WHERE id=$1`,[id,user.id,input.reason]);
        await this.audit(client,id,user.id,'denied',{},context);
      }
      await client.query('COMMIT');return publicRequest(await this.row(id),user);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async activate(id:string,accountReference:string,user:AuthUser,context:BreakGlassAuditContext):Promise<BreakGlassRequest>{
    if(user.role!=='platform_admin')throw new ForbiddenException('Аварийную учётную запись активирует администратор после утверждения');
    await this.expireDue();const client=await this.db.pool.connect();
    try{await client.query('BEGIN');const current=await client.query<RequestRow>(`${selectRequest} WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      if(!current.rowCount)throw new NotFoundException('Заявка аварийного доступа не найдена');const row=current.rows[0]!;
      if(row.status!=='approved'||!row.approved_until||row.approved_until<=new Date())throw new ConflictException('Окно доступа не утверждено или уже истекло');
      await client.query(`UPDATE break_glass_requests SET status='active',activated_by=$2,activated_at=now(),
        emergency_account_reference=$3,updated_at=now() WHERE id=$1`,[id,user.id,accountReference]);
      await this.audit(client,id,user.id,'activated',{emergencyAccountReference:accountReference,approvedUntil:row.approved_until.toISOString()},context);
      await client.query('COMMIT');return publicRequest(await this.row(id),user);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async close(id:string,summary:string,user:AuthUser,context:BreakGlassAuditContext):Promise<BreakGlassRequest>{
    this.assertReader(user);const client=await this.db.pool.connect();
    try{await client.query('BEGIN');const current=await client.query<RequestRow>(`${selectRequest} WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      if(!current.rowCount)throw new NotFoundException('Заявка аварийного доступа не найдена');const row=current.rows[0]!;
      if(row.status!=='active')throw new ConflictException('Закрыть можно только активное аварийное окно');
      await client.query(`UPDATE break_glass_requests SET status='closed',closed_by=$2,closed_at=now(),closure_summary=$3,
        updated_at=now() WHERE id=$1`,[id,user.id,summary]);
      await this.audit(client,id,user.id,'closed',{emergencyAccountReference:row.emergency_account_reference},context);
      await client.query('COMMIT');return publicRequest(await this.row(id),user);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async expireDue():Promise<number>{
    const client=await this.db.pool.connect();
    try{await client.query('BEGIN');const due=await client.query<{id:string;status:Status}>(`UPDATE break_glass_requests
      SET status='expired',updated_at=now() WHERE status IN ('approved','active') AND approved_until<=now()
      RETURNING id,status`);
      for(const row of due.rows)await this.audit(client,row.id,null,'expired',{},
        {ip:null,userAgent:null,correlationId:randomUUID()});
      await client.query('COMMIT');return due.rowCount??0;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
}
