import { credentialPrintJobSchema, credentialPrintJobsSchema, employeeIdCardSchema, employeeIdCardsSchema, hireDraftResponseSchema,
  laborContractsSchema, type CreateContractDraftRequest, type CreateCredentialPrintJobRequest,
  type CreateEmployeeIdCardRequest, type CredentialPrintJob, type CredentialPrintJobStatus, type EmployeeIdCard,
  type LaborContract } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function request(path:string,init:RequestInit={},csrf?:string):Promise<unknown> {
  let response:Response;
  try {response=await fetch(`/api/v1${path}`,{...init,credentials:'same-origin',cache:'no-store',headers:{
    Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-Token':csrf}:{}),...init.headers}});}
  catch {throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if (!response.ok) throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):body?.message ?? 'Операция не выполнена.');
  return body;
}

export const getContracts=async(employeeId:string):Promise<LaborContract[]>=>laborContractsSchema.parse(
  await request(`/employees/${encodeURIComponent(employeeId)}/contracts`)).items;
export const createContractDraft=async(employeeId:string,input:CreateContractDraftRequest,csrf:string)=>hireDraftResponseSchema.parse(
  await request(`/employees/${encodeURIComponent(employeeId)}/contract-drafts`,{method:'POST',body:JSON.stringify(input)},csrf));
export const getIdCards=async(employeeId:string):Promise<EmployeeIdCard[]>=>employeeIdCardsSchema.parse(
  await request(`/employees/${encodeURIComponent(employeeId)}/id-cards`)).items;
export const createIdCard=async(employeeId:string,input:CreateEmployeeIdCardRequest,csrf:string):Promise<EmployeeIdCard>=>employeeIdCardSchema.parse(
  await request(`/employees/${encodeURIComponent(employeeId)}/id-cards`,{method:'POST',body:JSON.stringify(input)},csrf));
export const publishIdCard=async(id:string,csrf:string):Promise<EmployeeIdCard>=>employeeIdCardSchema.parse(
  await request(`/id-cards/${encodeURIComponent(id)}/publish`,{method:'POST',body:'{}'},csrf));
export const revokeIdCard=async(id:string,reason:string,csrf:string):Promise<EmployeeIdCard>=>employeeIdCardSchema.parse(
  await request(`/id-cards/${encodeURIComponent(id)}/revoke`,{method:'POST',body:JSON.stringify({reason})},csrf));
export async function getCredentialTemplates():Promise<Array<{id:string;version:string;pdfPreset:string}>> {
  return (await request('/credential-templates') as {items:Array<{id:string;version:string;pdfPreset:string}>}).items;
}
export const createPrintJob=async(input:CreateCredentialPrintJobRequest,csrf:string):Promise<CredentialPrintJob>=>credentialPrintJobSchema.parse(
  await request('/credential-print-jobs',{method:'POST',body:JSON.stringify(input)},csrf));
export const getPrintJobs=async(status?:CredentialPrintJobStatus):Promise<CredentialPrintJob[]>=>credentialPrintJobsSchema.parse(
  await request(`/credential-print-jobs${status?`?status=${encodeURIComponent(status)}`:''}`)).items;
export const cancelPrintJob=async(id:string,csrf:string):Promise<CredentialPrintJob>=>credentialPrintJobSchema.parse(
  await request(`/credential-print-jobs/${encodeURIComponent(id)}/cancel`,{method:'POST',body:'{}'},csrf));
export const confirmPrintJob=async(id:string,input:{printedCopies:number;printerName:string;notes?:string},csrf:string):Promise<CredentialPrintJob>=>credentialPrintJobSchema.parse(
  await request(`/credential-print-jobs/${encodeURIComponent(id)}/confirm`,{method:'POST',body:JSON.stringify(input)},csrf));
export const rejectPrintJob=async(id:string,reason:string,csrf:string):Promise<CredentialPrintJob>=>credentialPrintJobSchema.parse(
  await request(`/credential-print-jobs/${encodeURIComponent(id)}/reject`,{method:'POST',body:JSON.stringify({reason})},csrf));
