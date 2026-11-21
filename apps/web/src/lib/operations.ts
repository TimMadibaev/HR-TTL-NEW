import { operationalIncidentSchema,operationalIncidentsSchema,type OperationalIncident,type OperationalIncidents } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function request(path:string,init:RequestInit={},csrf?:string):Promise<unknown>{
  let response:Response;try{response=await fetch(`/api/v1${path}`,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(csrf?{'X-CSRF-Token':csrf}:{}),...init.headers}});}
  catch{throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!response.ok)throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):body?.message??'Операция не выполнена.');
  return body;
}

export const getOperationalIncidents=async():Promise<OperationalIncidents>=>operationalIncidentsSchema.parse(
  await request('/operations/incidents'));
export const retryOperationalIncident=async(id:string,csrf:string):Promise<OperationalIncident>=>operationalIncidentSchema.parse(
  await request(`/operations/incidents/${encodeURIComponent(id)}/retry`,{method:'POST'},csrf));
