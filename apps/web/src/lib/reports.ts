import { createEmployeeExportSchema,employeeExportCapabilitiesSchema,employeeExportJobSchema,employeeExportJobsSchema,
  type CreateEmployeeExport,type EmployeeExportCapabilities,type EmployeeExportJob } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function request(path:string,init:RequestInit={},csrf?:string):Promise<unknown>{
  let response:Response;try{response=await fetch(`/api/v1${path}`,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...init.headers}});}
  catch{throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!response.ok)throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):body?.message??'Операция не выполнена.');
  return body;
}

export const getEmployeeExports=async():Promise<EmployeeExportJob[]>=>employeeExportJobsSchema.parse(
  await request('/exports')).items;
export const createEmployeeExport=async(input:CreateEmployeeExport,csrf:string):Promise<EmployeeExportJob>=>employeeExportJobSchema.parse(
  await request('/exports',{method:'POST',body:JSON.stringify(createEmployeeExportSchema.parse(input))},csrf));
export const getEmployeeExportCapabilities=async():Promise<EmployeeExportCapabilities>=>employeeExportCapabilitiesSchema.parse(
  await request('/exports/capabilities'));
