import { createStaffingSlotSchema, staffingSlotSchema, staffingSummarySchema,
  type CreateStaffingSlot, type StaffingSlot, type StaffingSummary } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function response<T>(result:Response,schema:{safeParse:(value:unknown)=>{success:boolean;data?:T}}):Promise<T>{
  const body=await result.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!result.ok){const detail=Array.isArray(body?.message)?body.message.join('. '):body?.message;
    throw new ApiError(result.status,detail??'Не удалось выполнить действие.');}
  const parsed=schema.safeParse(body);if(!parsed.success)throw new ApiError(0,'Сервер вернул некорректные данные штатного расписания.');
  return parsed.data!;
}

export async function getStaffing():Promise<StaffingSummary>{
  return response(await fetch('/api/v1/staffing',{credentials:'same-origin',cache:'no-store'}),staffingSummarySchema);
}
export async function createStaffingSlot(input:CreateStaffingSlot,csrf:string):Promise<StaffingSlot>{
  const parsed=createStaffingSlotSchema.parse(input);
  return response(await fetch('/api/v1/staffing/slots',{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(parsed)}),staffingSlotSchema);
}
