import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { staffingSummarySchema, type AuthUser, type StaffingSummary } from '@ttl-hr/contracts';
import { AccessService } from '../access/access.service';
import { DatabaseService } from '../database.service';
import { approvedStructure } from '../organization/approved-structure';

type SlotRow={id:string;code:string;position_id:string;position_name:string;planned_fte:string;
  effective_from:string;effective_to:string|null;status:'active'|'frozen'|'closed';is_current:boolean;
  notes:string|null;created_at:Date};
type OccupancyRow={position_id:string;occupied_fte:string};

function position(id:string,nodes=approvedStructure.roots):{id:string;name:string}|null {
  for(const node of nodes){
    if(node.id===id&&node.kind==='position')return {id:node.id,name:node.name};
    const nested=position(id,node.children);if(nested)return nested;
  }
  return null;
}

@Injectable()
export class StaffingService {
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  async summary(user:AuthUser):Promise<StaffingSummary>{
    const context=await this.access.context(user);
    const [slots,occupancy]=await Promise.all([
      this.db.pool.query<SlotRow>(`SELECT id,code,position_id,position_name,planned_fte::text,
        effective_from::text,effective_to::text,status,notes,created_at,
        (status='active' AND effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
          AND (effective_to IS NULL OR effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)) is_current
        FROM staffing_slots
        ORDER BY position_name,code`),
      this.db.pool.query<OccupancyRow>(`SELECT position_id,coalesce(sum(fte),0)::text occupied_fte
        FROM appointments WHERE status='active' GROUP BY position_id`),
    ]);
    const occupied=new Map(occupancy.rows.map((row)=>[row.position_id,Number(row.occupied_fte)]));
    const remaining=new Map(occupied);
    const visible=slots.rows.filter((row)=>this.access.canView(context,'work',[row.position_id]));
    const items=visible.map((row)=>{
      const planned=Number(row.planned_fte);
      const available=row.is_current?remaining.get(row.position_id)??0:0;
      const used=Math.min(planned,available);
      if(row.is_current)remaining.set(row.position_id,Math.max(available-used,0));
      return {id:row.id,code:row.code,positionId:row.position_id,positionName:row.position_name,
        plannedFte:planned,occupiedFte:used,vacantFte:row.is_current?planned-used:0,
        effectiveFrom:row.effective_from,effectiveTo:row.effective_to,status:row.status,isCurrent:row.is_current,notes:row.notes,
        createdAt:row.created_at.toISOString()};
    });
    const current=items.filter((item)=>item.isCurrent);
    const positions=[...new Set(current.map((item)=>item.positionId))];
    const planned=current.reduce((sum,item)=>sum+item.plannedFte,0);
    const actual=positions.reduce((sum,id)=>sum+(occupied.get(id)??0),0);
    const overstaffed=positions.reduce((sum,id)=>{
      const positionPlan=current.filter((item)=>item.positionId===id).reduce((part,item)=>part+item.plannedFte,0);
      return sum+Math.max((occupied.get(id)??0)-positionPlan,0);
    },0);
    return staffingSummarySchema.parse({items,totals:{plannedFte:planned,occupiedFte:actual,
      vacantFte:current.reduce((sum,item)=>sum+item.vacantFte,0),overstaffedFte:overstaffed}});
  }

  async create(input:{code:string;positionId:string;plannedFte:number;effectiveFrom:string;notes?:string;reason:string},
    actor:AuthUser):Promise<StaffingSummary['items'][number]>{
    const selected=position(input.positionId);
    if(!selected)throw new BadRequestException('Выберите должность из утверждённой структуры');
    const client=await this.db.pool.connect();
    try{
      await client.query('BEGIN');
      const result=await client.query<SlotRow>(`INSERT INTO staffing_slots
        (id,code,position_id,position_name,snapshot_version,planned_fte,effective_from,notes,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        RETURNING id,code,position_id,position_name,planned_fte::text,effective_from::text,effective_to::text,
          status,notes,created_at,(status='active' AND effective_from<=(now() AT TIME ZONE 'Asia/Dushanbe')::date
            AND (effective_to IS NULL OR effective_to>=(now() AT TIME ZONE 'Asia/Dushanbe')::date)) is_current`,
          [randomUUID(),input.code,selected.id,selected.name,approvedStructure.snapshotVersion,
          input.plannedFte,input.effectiveFrom,input.notes??null,actor.id]);
      await client.query(`INSERT INTO staffing_audit_events(slot_id,actor_id,event_type,reason)
        VALUES ($1,$2,'slot_created',$3)`,[result.rows[0]!.id,actor.id,input.reason]);
      await client.query('COMMIT');
      const row=result.rows[0]!;
      return {id:row.id,code:row.code,positionId:row.position_id,positionName:row.position_name,
        plannedFte:Number(row.planned_fte),occupiedFte:0,vacantFte:Number(row.planned_fte),
        effectiveFrom:row.effective_from,effectiveTo:row.effective_to,status:row.status,isCurrent:row.is_current,notes:row.notes,
        createdAt:row.created_at.toISOString()};
    }catch(error){
      await client.query('ROLLBACK');
      if((error as {code?:string}).code==='23505')throw new ConflictException('Код штатной единицы уже используется');
      throw error;
    }finally{client.release();}
  }
}
