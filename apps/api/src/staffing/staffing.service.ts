import { createHash,randomUUID } from 'node:crypto';
import { BadRequestException,ConflictException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit } from '@nestjs/common';
import { staffingChangeRequestSchema,staffingChangeRequestsSchema,staffingSummarySchema,
  type AuthUser,type CreateStaffingChangeRequest,type StaffingChangeRequest,type StaffingSummary } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService } from '../access/access.service';
import { DatabaseService } from '../database.service';
import { approvedStructure } from '../organization/approved-structure';
import { OrganizationService } from '../organization/organization.service';
import { reconcileUnassignedAppointments } from './staffing-capacity';

type SlotRow={id:string;code:string;position_id:string;position_name:string;planned_fte:string;
  effective_from:string;effective_to:string|null;status:'active'|'frozen'|'closed';is_current:boolean;
  is_head:boolean;notes:string|null;created_at:Date;version:number};
type OccupancyRow={position_id:string;occupied_fte:string};
type SlotOccupancyRow={staffing_slot_id:string;occupied_fte:string};
type RequestRow={id:string;action:'create'|'update'|'close';target_slot_id:string|null;
  target_position_id:string|null;
  proposed_slot_id:string;expected_slot_version:number|null;status:'pending_approval'|'approved'|'applied'|'rejected'|'conflicted';
  code:string;position_id:string;position_name:string;planned_fte:string;is_head:boolean;effective_date:string;notes:string|null;
  basis:string;idempotency_key:string;request_fingerprint:string;snapshot_version:string;created_by:string;created_at:Date;
  created_by_name:string;decided_by:string|null;decided_by_name:string|null;decided_at:Date|null;
  rejection_reason:string|null;conflict_reason:string|null;order_number:string|null;order_date:string|null};

function publicRequest(row:RequestRow):StaffingChangeRequest{
  return staffingChangeRequestSchema.parse({id:row.id,action:row.action,targetSlotId:row.target_slot_id,status:row.status,
    code:row.code,positionId:row.position_id,positionName:row.position_name,plannedFte:Number(row.planned_fte),
    isHead:row.is_head,effectiveDate:row.effective_date,notes:row.notes,basis:row.basis,createdByName:row.created_by_name,
    createdAt:row.created_at.toISOString(),decidedByName:row.decided_by_name,
    decidedAt:row.decided_at?.toISOString()??null,rejectionReason:row.rejection_reason,
    conflictReason:row.conflict_reason,orderNumber:row.order_number,orderDate:row.order_date});
}

const requestSelect=`SELECT r.id,r.action,r.target_slot_id,r.proposed_slot_id,r.expected_slot_version,r.status,
  r.code,r.position_id,r.position_name,r.planned_fte::text,r.is_head,r.effective_date::text,r.notes,r.basis,
  r.idempotency_key,r.request_fingerprint,r.snapshot_version,r.created_by,r.created_at,
  creator.display_name created_by_name,r.decided_by,decider.display_name decided_by_name,r.decided_at,
  r.rejection_reason,r.conflict_reason,r.order_number,r.order_date::text,target_slot.position_id target_position_id
  FROM staffing_change_requests r JOIN users creator ON creator.id=r.created_by
  LEFT JOIN users decider ON decider.id=r.decided_by LEFT JOIN staffing_slots target_slot ON target_slot.id=r.target_slot_id`;

@Injectable()
export class StaffingService implements OnModuleInit,OnModuleDestroy {
  private readonly logger=new Logger(StaffingService.name);private timer:NodeJS.Timeout|undefined;
  constructor(private readonly db:DatabaseService,private readonly access:AccessService,
    private readonly organization:OrganizationService) {}

  onModuleInit():void{
    const run=()=>void this.applyDue().catch((error:unknown)=>this.logger.error('Не удалось применить плановые изменения штатного расписания',error));
    run();this.timer=setInterval(run,60_000);this.timer.unref();
  }

  onModuleDestroy():void{if(this.timer)clearInterval(this.timer);}

  async summary(user:AuthUser):Promise<StaffingSummary>{
    await this.applyDue();const context=await this.access.context(user);
    const [slots,occupancy,slotOccupancy]=await Promise.all([
      this.db.pool.query<SlotRow>(`SELECT s.id,s.code,s.position_id,
        COALESCE(n.name,s.position_name) position_name,s.planned_fte::text,s.is_head,
        s.effective_from::text,s.effective_to::text,s.status,s.notes,s.created_at,s.version,
        (s.status='active' AND s.effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (s.effective_to IS NULL OR s.effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)) is_current
        FROM staffing_slots s LEFT JOIN organization_nodes n ON n.id=s.position_id
        ORDER BY COALESCE(n.name,s.position_name),s.code,s.effective_from DESC`),
      this.db.pool.query<OccupancyRow>(`SELECT position_id,coalesce(sum(fte),0)::text occupied_fte
        FROM appointments WHERE status='active' GROUP BY position_id`),
      this.db.pool.query<SlotOccupancyRow>(`SELECT staffing_slot_id,coalesce(sum(fte),0)::text occupied_fte
        FROM appointments WHERE status='active' AND staffing_slot_id IS NOT NULL GROUP BY staffing_slot_id`),
    ]);
    const occupied=new Map(occupancy.rows.map((row)=>[row.position_id,Number(row.occupied_fte)]));
    const assigned=new Map(slotOccupancy.rows.map((row)=>[row.staffing_slot_id,Number(row.occupied_fte)]));
    const assignedByPosition=new Map<string,number>();
    for(const row of slots.rows)assignedByPosition.set(row.position_id,(assignedByPosition.get(row.position_id)??0)+(assigned.get(row.id)??0));
    const remaining=new Map([...occupied].map(([id,total])=>[id,Math.max(total-(assignedByPosition.get(id)??0),0)]));
    const items=slots.rows.filter((row)=>this.access.canView(context,'work',[row.position_id])).map((row)=>{
      const planned=Number(row.planned_fte);const exact=row.is_current?assigned.get(row.id)??0:0;
      const available=row.is_current?remaining.get(row.position_id)??0:0;const legacy=Math.min(Math.max(planned-exact,0),available);
      const used=exact+legacy;if(row.is_current)remaining.set(row.position_id,Math.max(available-legacy,0));
      return {id:row.id,code:row.code,positionId:row.position_id,positionName:row.position_name,
        plannedFte:planned,occupiedFte:used,vacantFte:row.is_current?Math.max(planned-used,0):0,effectiveFrom:row.effective_from,
        effectiveTo:row.effective_to,status:row.status,isCurrent:row.is_current,isHead:row.is_head,
        notes:row.notes,createdAt:row.created_at.toISOString()};
    });
    const current=items.filter((item)=>item.isCurrent);const ids=[...new Set(current.map((item)=>item.positionId))];
    const planned=current.reduce((sum,item)=>sum+item.plannedFte,0);const actual=ids.reduce((sum,id)=>sum+(occupied.get(id)??0),0);
    const overstaffed=ids.reduce((sum,id)=>{const plan=current.filter((item)=>item.positionId===id)
      .reduce((part,item)=>part+item.plannedFte,0);return sum+Math.max((occupied.get(id)??0)-plan,0);},0);
    return staffingSummarySchema.parse({items,totals:{plannedFte:planned,occupiedFte:actual,
      vacantFte:current.reduce((sum,item)=>sum+item.vacantFte,0),overstaffedFte:overstaffed}});
  }

  async requests(user:AuthUser):Promise<{items:StaffingChangeRequest[]}>{
    await this.applyDue();const context=await this.access.context(user);
    const result=await this.db.pool.query<RequestRow>(`${requestSelect} ORDER BY r.created_at DESC`);
    return staffingChangeRequestsSchema.parse({items:result.rows
      .filter((row)=>this.access.canView(context,'work',[row.position_id,...(row.target_position_id?[row.target_position_id]:[])])).map(publicRequest)});
  }

  async createRequest(input:CreateStaffingChangeRequest,actor:AuthUser):Promise<StaffingChangeRequest>{
    let selected:{id:string;name:string};let target:SlotRow|null=null;
    if(input.action==='create'){
      const found=await this.organization.findPosition(input.positionId!);if(!found)throw new BadRequestException('Выберите должность из утверждённой структуры');selected={id:found.id,name:found.name};
    }else{
      const found=await this.db.pool.query<SlotRow>(`SELECT id,code,position_id,position_name,planned_fte::text,is_head,
        effective_from::text,effective_to::text,status,notes,created_at,version,true is_current FROM staffing_slots WHERE id=$1`,[input.targetSlotId]);
      if(!found.rowCount)throw new NotFoundException('Штатная единица не найдена');target=found.rows[0]!;
      if(target.status==='closed')throw new ConflictException('Штатная единица уже закрыта');
      if(input.effectiveDate<target.effective_from)throw new BadRequestException('Дата изменения не может быть раньше начала действия штатной единицы');
      if(input.action==='update'){
        const proposed=await this.organization.findPosition(input.positionId!);if(!proposed)throw new BadRequestException('Выберите должность из утверждённой структуры');selected={id:proposed.id,name:proposed.name};
      }else selected={id:target.position_id,name:target.position_name};
    }
    if(input.action!=='close')await this.organization.assertPositionAssignable(selected.id,input.effectiveDate);
    await this.access.assertCanCreateDraft(actor,target?[target.position_id,selected.id]:[selected.id],true);
    const normalized={action:input.action,targetSlotId:input.targetSlotId??null,code:input.action==='create'?input.code!:target!.code,
      positionId:selected.id,plannedFte:input.action==='close'?Number(target!.planned_fte):input.plannedFte!,effectiveDate:input.effectiveDate,
      isHead:input.action==='close'?target!.is_head:input.isHead,
      notes:input.notes?.trim()||null,basis:input.basis.trim()};
    const fingerprint=createHash('sha256').update(JSON.stringify(normalized)).digest('hex');const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      const existing=await client.query<RequestRow>(`${requestSelect} WHERE r.created_by=$1 AND r.idempotency_key=$2 FOR UPDATE OF r`,
        [actor.id,input.idempotencyKey]);
      if(existing.rowCount){
        if(existing.rows[0]!.request_fingerprint!==fingerprint)throw new ConflictException('Этот ключ уже использован для другого проекта');
        await client.query('COMMIT');return publicRequest(existing.rows[0]!);
      }
      if(input.action==='create'){
        const duplicate=await client.query('SELECT 1 FROM staffing_slots WHERE code=$1 AND status<>\'closed\'',[normalized.code]);
        if(duplicate.rowCount)throw new ConflictException('Код штатной единицы уже используется');
      }
      const id=randomUUID();
      await client.query(`INSERT INTO staffing_change_requests
        (id,action,target_slot_id,proposed_slot_id,expected_slot_version,code,position_id,position_name,planned_fte,is_head,
          effective_date,notes,basis,idempotency_key,request_fingerprint,snapshot_version,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [id,input.action,target?.id??null,randomUUID(),target?.version??null,normalized.code,selected.id,selected.name,
        normalized.plannedFte,normalized.isHead,normalized.effectiveDate,normalized.notes,normalized.basis,input.idempotencyKey,fingerprint,
        approvedStructure.snapshotVersion,actor.id]);
      await client.query(`INSERT INTO staffing_audit_events(request_id,actor_id,event_type,reason)
        VALUES ($1,$2,'request_created',$3)`,[id,actor.id,input.basis]);
      const created=await client.query<RequestRow>(`${requestSelect} WHERE r.id=$1`,[id]);await client.query('COMMIT');
      return publicRequest(created.rows[0]!);
    }catch(error){
      await client.query('ROLLBACK');
      const databaseError=error as {code?:string;constraint?:string};
      if(databaseError.code==='23505'&&databaseError.constraint==='staffing_change_requests_created_by_idempotency_key_key'){
        const concurrent=await this.db.pool.query<RequestRow>(`${requestSelect} WHERE r.created_by=$1 AND r.idempotency_key=$2`,
          [actor.id,input.idempotencyKey]);
        if(concurrent.rows[0]?.request_fingerprint===fingerprint)return publicRequest(concurrent.rows[0]);
        throw new ConflictException('Этот ключ уже использован для другого проекта');
      }
      if(databaseError.code==='23505')throw new ConflictException(databaseError.constraint==='staffing_slots_open_code_uq'
        ?'Код штатной единицы уже используется':'Для этой штатной единицы уже есть проект на рассмотрении');
      throw error;
    }finally{client.release();}
  }

  async decide(id:string,input:{decision:'approve'|'reject';reason?:string;orderNumber?:string;orderDate?:string},actor:AuthUser)
    :Promise<StaffingChangeRequest>{
    const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');const current=await client.query<RequestRow>(`${requestSelect} WHERE r.id=$1 FOR UPDATE OF r`,[id]);
      if(!current.rowCount)throw new NotFoundException('Проект изменения не найден');const request=current.rows[0]!;
      if(request.status!=='pending_approval'){
        const same=input.decision==='reject'&&request.status==='rejected'||input.decision==='approve'&&['approved','applied','conflicted'].includes(request.status);
        if(same){await client.query('COMMIT');return publicRequest(request);}throw new ConflictException('По этому проекту решение уже принято');
      }
      if(input.decision==='reject'){
        await client.query(`UPDATE staffing_change_requests SET status='rejected',decided_by=$2,decided_at=now(),rejection_reason=$3 WHERE id=$1`,[id,actor.id,input.reason]);
        await client.query(`INSERT INTO staffing_audit_events(request_id,actor_id,event_type,reason) VALUES ($1,$2,$3,$4)`,[id,actor.id,actor.role==='platform_admin'?'admin_rejected':'director_rejected',input.reason]);
      }else{
        await client.query(`UPDATE staffing_change_requests SET status='approved',decided_by=$2,decided_at=now(),order_number=$3,order_date=$4 WHERE id=$1`,
          [id,actor.id,input.orderNumber,input.orderDate]);
        await client.query(`INSERT INTO staffing_audit_events(request_id,actor_id,event_type,reason) VALUES ($1,$2,$3,$4)`,
          [id,actor.id,actor.role==='platform_admin'?'admin_approved':'director_approved',`Приказ ${input.orderNumber} от ${input.orderDate}`]);
      }
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    await this.applyDue();const result=await this.db.pool.query<RequestRow>(`${requestSelect} WHERE r.id=$1`,[id]);return publicRequest(result.rows[0]!);
  }

  private async capacityAfterRemoval(client:PoolClient,request:RequestRow,target:SlotRow):Promise<{ok:boolean;reason:string}>{
    const result=await client.query<{planned:string;occupied:string;target_occupied:string}>(`SELECT
      (SELECT coalesce(sum(planned_fte),0) FROM staffing_slots WHERE id<>$1 AND position_id=$2 AND status='active'
        AND effective_from<=$3::date AND (effective_to IS NULL OR effective_to>=$3::date))::text planned,
      (SELECT coalesce(sum(a.fte),0) FROM appointments a WHERE a.position_id=$2
        AND (a.status='active' OR (a.status='planned' AND EXISTS (SELECT 1 FROM personnel_change_drafts d
          WHERE d.id=a.draft_id AND d.status='approved')))
        AND a.effective_from<=$3::date AND (a.effective_to IS NULL OR a.effective_to>=$3::date))::text occupied,
      (SELECT coalesce(sum(fte),0) FROM appointments WHERE staffing_slot_id=$1 AND status='active'
        AND effective_from<=$3::date AND (effective_to IS NULL OR effective_to>=$3::date))::text target_occupied`,
      [target.id,target.position_id,request.effective_date]);
    let plan=Number(result.rows[0]!.planned);const occupied=Number(result.rows[0]!.occupied);
    const targetOccupied=Number(result.rows[0]!.target_occupied);
    if(request.action==='close'&&targetOccupied>0)return {ok:false,reason:`Штатная единица занята: ${targetOccupied} ставки`};
    if(request.action==='update'&&request.position_id!==target.position_id&&targetOccupied>0)
      return {ok:false,reason:'Нельзя изменить должность занятой штатной единицы'};
    if(request.action==='update'&&request.position_id===target.position_id&&targetOccupied>Number(request.planned_fte)+0.0001)
      return {ok:false,reason:`На штатной единице занято ${targetOccupied} ставки, что превышает новый размер`};
    if(request.action==='update'&&request.position_id===target.position_id)plan+=Number(request.planned_fte);
    return {ok:occupied<=plan+0.0001,reason:`После изменения по должности «${target.position_name}» останется ${plan} ставки при занятости ${occupied}`};
  }

  private async markConflict(client:PoolClient,request:RequestRow,reason:string):Promise<void>{
    await client.query(`UPDATE staffing_change_requests SET status='conflicted',conflict_reason=$2 WHERE id=$1`,[request.id,reason]);
    await client.query(`INSERT INTO staffing_audit_events(request_id,actor_id,event_type,reason) VALUES ($1,$2,'change_conflict',$3)`,
      [request.id,request.decided_by,reason]);
  }

  async applyDue():Promise<void>{
    const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802614)');
      const clock=await client.query<{local_date:string}>("SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text local_date");
      await reconcileUnassignedAppointments(client,clock.rows[0]!.local_date);
      const due=await client.query<RequestRow>(`${requestSelect} WHERE r.status='approved'
        AND r.effective_date<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
        ORDER BY r.effective_date,CASE r.action WHEN 'create' THEN 0 WHEN 'update' THEN 1 ELSE 2 END,r.created_at
        FOR UPDATE OF r SKIP LOCKED`);
      for(const request of due.rows){
        let target:SlotRow|null=null;
        if(request.target_slot_id){
          const found=await client.query<SlotRow>(`SELECT id,code,position_id,position_name,planned_fte::text,is_head,effective_from::text,
            effective_to::text,status,notes,created_at,version,true is_current FROM staffing_slots WHERE id=$1 FOR UPDATE`,[request.target_slot_id]);
          target=found.rows[0]??null;
          if(!target||target.status==='closed'||target.version!==request.expected_slot_version){
            await this.markConflict(client,request,'Штатная единица была изменена после подготовки проекта');continue;
          }
          const capacity=await this.capacityAfterRemoval(client,request,target);if(!capacity.ok){await this.markConflict(client,request,capacity.reason);continue;}
        }
        if(request.action==='create'||request.action==='update'){
          if(target)await client.query(`UPDATE staffing_slots SET status='closed',
            effective_to=greatest(effective_from,$2::date-1),version=version+1 WHERE id=$1`,[target.id,request.effective_date]);
          await client.query(`INSERT INTO staffing_slots
            (id,code,position_id,position_name,snapshot_version,planned_fte,is_head,effective_from,notes,created_by,replaces_slot_id,approved_by,source_request_id)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (source_request_id) DO NOTHING`,
          [request.proposed_slot_id,request.code,request.position_id,request.position_name,request.snapshot_version,request.planned_fte,
            request.is_head,request.effective_date,request.notes,request.created_by,target?.id??null,request.decided_by,request.id]);
          if(target&&request.position_id===target.position_id)await client.query(`UPDATE appointments SET staffing_slot_id=$2
            WHERE staffing_slot_id=$1 AND status='active'`,[target.id,request.proposed_slot_id]);
        }else if(target){
          await client.query(`UPDATE staffing_slots SET status='closed',
            effective_to=greatest(effective_from,$2::date-1),version=version+1 WHERE id=$1`,[target.id,request.effective_date]);
        }
        await client.query(`UPDATE staffing_change_requests SET status='applied',applied_at=now() WHERE id=$1`,[request.id]);
        await client.query(`INSERT INTO staffing_audit_events(slot_id,request_id,actor_id,event_type,reason) VALUES ($1,$2,$3,$4,$5)`,
          [request.action==='close'?target!.id:request.proposed_slot_id,request.id,request.decided_by,
            request.action==='create'?'slot_created':request.action==='update'?'slot_updated':'slot_closed',request.basis]);
      }
      await reconcileUnassignedAppointments(client,clock.rows[0]!.local_date);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
}
