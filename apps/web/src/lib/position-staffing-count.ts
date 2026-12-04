import type { CreateStaffingChangeRequest, StaffingChangeRequest, StaffingSlot } from '@ttl-hr/contracts';

export function positionStaffingState(positionId:string,slots:StaffingSlot[],requests:StaffingChangeRequest[]){
  const current=slots.filter((slot)=>slot.positionId===positionId&&slot.isCurrent&&slot.status==='active');
  const currentIds=new Set(current.map((slot)=>slot.id));
  const pending=requests.filter((request)=>['pending_approval','approved'].includes(request.status)
    &&(request.positionId===positionId||Boolean(request.targetSlotId&&currentIds.has(request.targetSlotId))));
  return {current,pending};
}

export function planPositionStaffingCount(input:{positionId:string;targetCount:number;effectiveDate:string;basis:string;
  slots:StaffingSlot[];requests:StaffingChangeRequest[];idempotencyKey:string}):CreateStaffingChangeRequest[]{
  const {current,pending}=positionStaffingState(input.positionId,input.slots,input.requests);
  if(pending.length)throw new Error('По этой должности уже есть проект изменения штатного расписания. Дождитесь решения по нему.');
  if(!Number.isInteger(input.targetCount)||input.targetCount<0||input.targetCount>500)
    throw new Error('Укажите целое количество штатных единиц от 0 до 500.');
  const difference=input.targetCount-current.length;
  if(!difference)return [];
  if(difference>0){
    const year=input.effectiveDate.slice(0,4);
    const prefix=`TTL-${year}-`;
    const existingCodes=[...input.slots.map((slot)=>slot.code),...input.requests.map((request)=>request.code)];
    const latest=existingCodes.reduce((max,code)=>{
      if(!code.startsWith(prefix)||!/^\d+$/.test(code.slice(prefix.length)))return max;
      return Math.max(max,Number(code.slice(prefix.length)));
    },0);
    return Array.from({length:difference},(_,index)=>({action:'create' as const,code:`${prefix}${String(latest+index+1).padStart(3,'0')}`,
      positionId:input.positionId,plannedFte:1,isHead:false,effectiveDate:input.effectiveDate,basis:input.basis,
      idempotencyKey:`${input.idempotencyKey}-${index+1}`}));
  }
  const removable=current.filter((slot)=>slot.vacantFte>=slot.plannedFte-0.0001)
    .sort((a,b)=>b.code.localeCompare(a.code));
  if(removable.length<Math.abs(difference))throw new Error('Нельзя уменьшить количество: часть штатных единиц занята сотрудниками.');
  return removable.slice(0,Math.abs(difference)).map((slot,index)=>({action:'close' as const,targetSlotId:slot.id,
    effectiveDate:input.effectiveDate,basis:input.basis,isHead:false,idempotencyKey:`${input.idempotencyKey}-${index+1}`}));
}
