import { ApiError } from './api';
import { appointmentHistorySchema, employeeDetailSchema, employeeListSchema, hireDraftResponseSchema,
  type AppointmentHistory, type AssignPrimaryDraftRequest, type EmployeeDetail, type EmployeeList,
  type EmployeePrimaryFilter, type EndSecondaryDraftRequest, type HireDraftRequest, type TerminateEmployeeDraftRequest,
  type TransferPrimaryDraftRequest } from '@ttl-hr/contracts';
import { updateEmployeeProfileRequestSchema,type UpdateEmployeeProfileRequest } from '@ttl-hr/contracts';

export type { EmployeeDetail } from '@ttl-hr/contracts';
export type { AppointmentHistory } from '@ttl-hr/contracts';
export type HireDraftInput = HireDraftRequest;

export function peakFte(assignments: Array<{ fte: number; effectiveFrom: string; effectiveTo?: string | null }>): number {
  const dates = [...new Set(assignments.map((assignment) => assignment.effectiveFrom))];
  return Math.max(0, ...dates.map((date) => assignments
    .filter((assignment) => assignment.effectiveFrom <= date && (!assignment.effectiveTo || assignment.effectiveTo >= date))
    .reduce((sum, assignment) => sum + Math.round(assignment.fte * 100), 0))) / 100;
}

async function get<T>(path: string): Promise<T> {
  let response: Response;
  try { response = await fetch(`/api/v1${path}`, { credentials: 'same-origin', cache: 'no-store' }); }
  catch { throw new ApiError(0, 'Нет соединения с сервером. Повторите попытку.'); }
  if (response.status === 401) throw new ApiError(401, 'Сеанс завершён. Войдите снова.');
  if (!response.ok) throw new ApiError(response.status, 'Не удалось загрузить данные сотрудников.');
  return response.json() as Promise<T>;
}

export async function getEmployees(limit = 50, offset = 0, primary:EmployeePrimaryFilter='all'): Promise<EmployeeList> {
  return employeeListSchema.parse(await get<unknown>(`/employees?limit=${limit}&offset=${offset}&primary=${primary}`));
}
export async function getEmployee(id: string): Promise<EmployeeDetail> {
  return employeeDetailSchema.parse(await get<unknown>(`/employees/${encodeURIComponent(id)}`));
}
export async function updateEmployeeProfile(id:string,input:UpdateEmployeeProfileRequest,
  csrfToken:string):Promise<EmployeeDetail> {
  const validated=updateEmployeeProfileRequestSchema.parse(input);let response:Response;
  try {response=await fetch(`/api/v1/employees/${encodeURIComponent(id)}/profile`,{
    method:'PATCH',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(validated),
  });} catch {throw new ApiError(0,'Нет соединения с сервером. Изменения не сохранены.');}
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if(!response.ok)throw new ApiError(response.status,Array.isArray(body?.message)?body.message.join('. '):
    body?.message??'Не удалось сохранить карточку.');
  return employeeDetailSchema.parse(body);
}
export async function getAppointmentHistory(id:string,date:string):Promise<AppointmentHistory> {
  return appointmentHistorySchema.parse(await get<unknown>(
    `/employees/${encodeURIComponent(id)}/appointments/as-of?date=${encodeURIComponent(date)}`));
}

export async function createHireDraft(input: HireDraftInput, csrfToken: string): Promise<{ draftId: string; employeeId: string; status: 'draft' }> {
  let response: Response;
  try {
    response = await fetch('/api/v1/personnel-change-drafts', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify(input),
    });
  } catch { throw new ApiError(0, 'Нет соединения с сервером. Черновик не сохранён.'); }
  const body = await response.json().catch(() => null) as { code?: string; message?: string; draftId?: string; employeeId?: string; status?: string } | null;
  if (!response.ok) {
    const error = new ApiError(response.status, body?.message ?? 'Не удалось сохранить проект.');
    Object.assign(error, { code: body?.code });
    throw error;
  }
  return hireDraftResponseSchema.parse(body);
}

export async function createEndSecondaryDraft(employeeId:string,appointmentId:string,
  input:EndSecondaryDraftRequest,csrfToken:string):Promise<{draftId:string;employeeId:string;status:'draft'}> {
  let response:Response;
  try {
    response=await fetch(`/api/v1/employees/${encodeURIComponent(employeeId)}/appointments/${encodeURIComponent(appointmentId)}/end-drafts`,{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(input),
    });
  } catch { throw new ApiError(0,'Нет соединения с сервером. Проект не сохранён.'); }
  const body=await response.json().catch(()=>null) as {message?:string}|null;
  if (!response.ok) throw new ApiError(response.status,body?.message ?? 'Не удалось создать проект завершения совмещения.');
  return hireDraftResponseSchema.parse(body);
}

export async function createTransferPrimaryDraft(employeeId:string,appointmentId:string,
  input:TransferPrimaryDraftRequest,csrfToken:string):Promise<{draftId:string;employeeId:string;status:'draft'}> {
  let response:Response;
  try {
    response=await fetch(`/api/v1/employees/${encodeURIComponent(employeeId)}/appointments/${encodeURIComponent(appointmentId)}/transfer-drafts`,{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(input),
    });
  } catch { throw new ApiError(0,'Нет соединения с сервером. Проект не сохранён.'); }
  const body=await response.json().catch(()=>null) as {message?:string}|null;
  if (!response.ok) throw new ApiError(response.status,body?.message ?? 'Не удалось создать проект перевода.');
  return hireDraftResponseSchema.parse(body);
}

export async function createAssignPrimaryDraft(employeeId:string,input:AssignPrimaryDraftRequest,
  csrfToken:string):Promise<{draftId:string;employeeId:string;status:'draft'}> {
  let response:Response;
  try {
    response=await fetch(`/api/v1/employees/${encodeURIComponent(employeeId)}/primary-assignment-drafts`,{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(input),
    });
  } catch { throw new ApiError(0,'Нет соединения с сервером. Проект не сохранён.'); }
  const body=await response.json().catch(()=>null) as {message?:string}|null;
  if (!response.ok) throw new ApiError(response.status,body?.message ?? 'Не удалось создать проект назначения.');
  return hireDraftResponseSchema.parse(body);
}

export async function createTerminateEmployeeDraft(employeeId:string,
  input:TerminateEmployeeDraftRequest,csrfToken:string):Promise<{draftId:string;employeeId:string;status:'draft'}> {
  let response:Response;
  try {
    response=await fetch(`/api/v1/employees/${encodeURIComponent(employeeId)}/termination-drafts`,{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(input),
    });
  } catch { throw new ApiError(0,'Нет соединения с сервером. Проект не сохранён.'); }
  const body=await response.json().catch(()=>null) as {message?:string|string[]}|null;
  if (!response.ok) throw new ApiError(response.status,
    Array.isArray(body?.message) ? body.message.join('. ') : body?.message ?? 'Не удалось создать проект увольнения.');
  return hireDraftResponseSchema.parse(body);
}
