import { createStaffingChangeRequestSchema,staffingChangeDecisionSchema,staffingChangeRequestSchema,
  staffingChangeRequestsSchema,staffingSummarySchema,type CreateStaffingChangeRequest,type StaffingChangeDecision,
  type StaffingChangeRequest,type StaffingSummary } from '@ttl-hr/contracts';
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
export async function getStaffingChangeRequests():Promise<{items:StaffingChangeRequest[]}>{
  return response(await fetch('/api/v1/staffing/change-requests',{credentials:'same-origin',cache:'no-store'}),staffingChangeRequestsSchema);
}
export async function createStaffingChangeRequest(input:CreateStaffingChangeRequest,csrf:string):Promise<StaffingChangeRequest>{
  const parsed=createStaffingChangeRequestSchema.parse(input);
  return response(await fetch('/api/v1/staffing/change-requests',{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(parsed)}),staffingChangeRequestSchema);
}
export async function decideStaffingChangeRequest(id:string,input:StaffingChangeDecision,csrf:string):Promise<StaffingChangeRequest>{
  const parsed=staffingChangeDecisionSchema.parse(input);
  return response(await fetch(`/api/v1/staffing/change-requests/${id}/director-decision`,{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(parsed)}),staffingChangeRequestSchema);
}
