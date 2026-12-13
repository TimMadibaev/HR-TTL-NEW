import { documentScanAlertsSchema, employeeDocumentSchema, employeeDocumentsSchema, type EmployeeDocument } from '@ttl-hr/contracts';
import { ApiError } from './api';

export type { EmployeeDocument } from '@ttl-hr/contracts';
export type DocumentScanAlert = ReturnType<typeof documentScanAlertsSchema.parse>['items'][number];
const base=(employeeId:string)=>`/api/v1/employees/${encodeURIComponent(employeeId)}/documents`;

async function request(url:string,init:RequestInit):Promise<Response> {
  try { return await fetch(url,{credentials:'same-origin',cache:'no-store',...init}); }
  catch { throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.'); }
}

async function failure(response:Response):Promise<never> {
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  const message=Array.isArray(body?.message) ? body.message.join('. ') : body?.message;
  throw new ApiError(response.status,message ?? 'Не удалось выполнить действие с документом.');
}

export async function getDocuments(employeeId:string):Promise<EmployeeDocument[]> {
  const response=await request(base(employeeId),{});
  if (!response.ok) return failure(response);
  return employeeDocumentsSchema.parse(await response.json()).items;
}

export async function getDocumentScanAlerts():Promise<DocumentScanAlert[]> {
  const response=await request('/api/v1/document-scan-alerts',{});
  if (!response.ok) return failure(response);
  return documentScanAlertsSchema.parse(await response.json()).items;
}

export async function uploadDocument(employeeId:string,file:File,type:string,expiresOn:string,csrf:string):Promise<EmployeeDocument> {
  const response=await request(base(employeeId),{method:'POST',
    headers:{'Content-Type':file.type,'X-File-Name':encodeURIComponent(file.name),'X-Document-Type':type,
      ...(expiresOn ? {'X-Expires-On':expiresOn} : {}),'X-CSRF-Token':csrf},body:file});
  if (!response.ok) return failure(response);
  return employeeDocumentSchema.parse(await response.json());
}

export async function downloadDocument(employeeId:string,document:EmployeeDocument):Promise<void> {
  const response=await request(`${base(employeeId)}/${encodeURIComponent(document.id)}/content`,{});
  if (!response.ok) return failure(response);
  const url=URL.createObjectURL(await response.blob());
  try {
    const link=window.document.createElement('a');
    link.href=url;link.download=document.originalName;
    window.document.body.append(link);link.click();link.remove();
  } finally { window.setTimeout(()=>URL.revokeObjectURL(url),30_000); }
}

export async function archiveDocument(employeeId:string,id:string,reason:string,csrf:string):Promise<EmployeeDocument> {
  const response=await request(`${base(employeeId)}/${encodeURIComponent(id)}/archive`,{
    method:'POST',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({reason})});
  if (!response.ok) return failure(response);
  return employeeDocumentSchema.parse(await response.json());
}
