import {
  employeePhotoConsentSchema,
  recordEmployeePhotoConsentSchema,
  type EmployeePhotoConsent,
  type RecordEmployeePhotoConsent,
} from '@ttl-hr/contracts';
import { ApiError } from './api';

const endpoint=(employeeId:string)=>`/api/v1/employees/${encodeURIComponent(employeeId)}/photo-consent`;

async function failure(response:Response):Promise<never> {
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  const message=Array.isArray(body?.message) ? body.message.join('. ') : body?.message;
  throw new ApiError(response.status,message ?? 'Не удалось обновить согласие на использование фотографии.');
}

export async function getPhotoConsent(employeeId:string):Promise<EmployeePhotoConsent> {
  let response:Response;
  try { response=await fetch(endpoint(employeeId),{credentials:'same-origin',cache:'no-store'}); }
  catch { throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.'); }
  if (!response.ok) return failure(response);
  return employeePhotoConsentSchema.parse(await response.json());
}

export async function recordPhotoConsent(employeeId:string,input:RecordEmployeePhotoConsent,
  csrfToken:string):Promise<EmployeePhotoConsent> {
  const payload=recordEmployeePhotoConsentSchema.parse(input);
  let response:Response;
  try {
    response=await fetch(endpoint(employeeId),{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(payload)});
  } catch { throw new ApiError(0,'Нет соединения с сервером. Повторите попытку.'); }
  if (!response.ok) return failure(response);
  return employeePhotoConsentSchema.parse(await response.json());
}
