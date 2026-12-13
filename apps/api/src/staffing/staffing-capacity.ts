import type { PoolClient } from 'pg';

type SlotCapacity={id:string;planned_fte:string;occupied_fte:string;is_head:boolean;occupant_count:string};

export async function availableStaffingSlot(client:PoolClient,positionId:string,effectiveDate:string,fte:number)
  :Promise<{managed:boolean;slotId:string|null}>{
  const slots=await client.query<SlotCapacity>(`SELECT s.id,s.planned_fte::text,s.is_head,
    (SELECT coalesce(sum(a.fte),0) FROM appointments a WHERE a.staffing_slot_id=s.id AND a.status='active'
      AND a.effective_from<=$2::date AND (a.effective_to IS NULL OR a.effective_to>=$2::date))::text occupied_fte,
    (SELECT count(*) FROM appointments a WHERE a.staffing_slot_id=s.id AND a.status='active'
      AND a.effective_from<=$2::date AND (a.effective_to IS NULL OR a.effective_to>=$2::date))::text occupant_count
    FROM staffing_slots s WHERE s.position_id=$1 AND s.status='active' AND s.effective_from<=$2::date
      AND (s.effective_to IS NULL OR s.effective_to>=$2::date) ORDER BY s.code,s.id FOR UPDATE OF s`,[positionId,effectiveDate]);
  if(!slots.rowCount)return {managed:false,slotId:null};
  const selected=slots.rows.find((slot)=>(!slot.is_head||Number(slot.occupant_count)===0)
    && Number(slot.planned_fte)-Number(slot.occupied_fte)+0.0001>=fte);
  return {managed:true,slotId:selected?.id??null};
}

export async function reconcileUnassignedAppointments(client:PoolClient,effectiveDate:string):Promise<void>{
  const appointments=await client.query<{id:string;position_id:string;fte:string}>(`SELECT id,position_id,fte::text
    FROM appointments WHERE staffing_slot_id IS NULL AND status='active' AND effective_from<=$1::date
      AND (effective_to IS NULL OR effective_to>=$1::date) ORDER BY effective_from,id FOR UPDATE`,[effectiveDate]);
  for(const appointment of appointments.rows){
    const allocation=await availableStaffingSlot(client,appointment.position_id,effectiveDate,Number(appointment.fte));
    if(allocation.slotId)await client.query('UPDATE appointments SET staffing_slot_id=$2 WHERE id=$1',[appointment.id,allocation.slotId]);
  }
}
