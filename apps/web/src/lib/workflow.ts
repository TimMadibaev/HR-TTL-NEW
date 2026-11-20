import { ApiError } from './api';
import type { ActionCapability,ActionPermission } from '@ttl-hr/contracts';

export type DraftStatus = 'draft' | 'pending_approval' | 'approved' | 'applied' | 'rejected';
export type ManagerApproval = { userId: string; displayName: string; status: 'pending' | 'approved' | 'rejected'; reason: string | null };
export type PersonnelDraft = {
  id: string;
  employeeId: string;
  employeeFullName: string;
  changeType: 'hire' | 'end_secondary' | 'transfer_primary' | 'terminate_employee' | 'contract_create';
  status: DraftStatus;
  effectiveDate: string;
  targetAppointmentId: string | null;
  basis: string;
  createdAt: string;
  managerApprovals: ManagerApproval[];
  readyForDirector: boolean;
  orderNumber?: string | null;
  orderDate?: string | null;
  rejectionReason?: string | null;
};
export type PersonnelDraftDetail = PersonnelDraft & {
  assignments: Array<{ id:string;kind: 'primary' | 'secondary'; positionName: string; fte: number; effectiveFrom: string; effectiveTo: string | null; status: string }>;
};
export type AccessUser = { id: string; email: string; displayName: string; role: string };
export type AccessCategory = 'work' | 'personal' | 'sensitive';
export type AccessPolicy = {
  id: string;
  subjectType: 'role' | 'user';
  subjectId: string;
  category: AccessCategory;
  effect: 'allow' | 'deny';
  scope: 'company' | 'unit';
  unitId?: string | null;
};
export type ManagerMapping = { nodeId: string; userId: string; displayName: string };
export type { ActionCapability,ActionPermission };

export class WorkflowApiError extends ApiError {
  constructor(status: number, message: string, public readonly code?: string) { super(status, message); }
}

async function call<T>(path: string, init?: RequestInit, csrfToken?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...init?.headers },
    });
  } catch { throw new WorkflowApiError(0, 'Нет соединения с сервером. Повторите попытку.'); }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null) as { code?: string; message?: string | string[] } | null;
  if (!response.ok) {
    const detail = Array.isArray(body?.message) ? body.message.join('. ') : body?.message;
    throw new WorkflowApiError(response.status, detail ?? 'Не удалось выполнить действие.', body?.code);
  }
  return body as T;
}

export const draftStatusLabels: Record<DraftStatus, string> = {
  draft: 'Черновик', pending_approval: 'На согласовании', approved: 'Утверждён', applied: 'Применён', rejected: 'Отклонён',
};

export async function getPersonnelDrafts(): Promise<PersonnelDraft[]> {
  const response = await call<{ items: PersonnelDraft[] }>('/personnel-change-drafts');
  return response.items;
}
export const getPersonnelDraft = (id: string) => call<PersonnelDraftDetail>(`/personnel-change-drafts/${encodeURIComponent(id)}`);
export const submitPersonnelDraft = (id: string, csrf: string) => call<PersonnelDraftDetail>(`/personnel-change-drafts/${encodeURIComponent(id)}/submit`, { method: 'POST' }, csrf);
export const decidePersonnelDraft = (id: string, actor: 'manager' | 'director', body: { decision: 'approve' | 'reject'; reason?: string; orderNumber?: string; orderDate?: string }, csrf: string) =>
  call<PersonnelDraftDetail>(`/personnel-change-drafts/${encodeURIComponent(id)}/${actor}-decision`, { method: 'POST', body: JSON.stringify(body) }, csrf);

export const reauthenticate = (password: string, csrf: string) => call<{ reauthenticatedUntil: string }>('/auth/reauth', { method: 'POST', body: JSON.stringify({ password }) }, csrf);
export async function getAccessUsers(): Promise<AccessUser[]> { return (await call<{ items: AccessUser[] }>('/access/users')).items; }
export async function getAccessPolicies(): Promise<AccessPolicy[]> { return (await call<{ items: AccessPolicy[] }>('/access/policies')).items; }
export const putAccessPolicy = (body: Omit<AccessPolicy, 'id'> & { reason: string }, csrf: string) => call<AccessPolicy>('/access/policies', { method: 'PUT', body: JSON.stringify(body) }, csrf);
export const deleteAccessPolicy = (id: string, reason: string, csrf: string) => call<void>(`/access/policies/${encodeURIComponent(id)}`, { method: 'DELETE', body: JSON.stringify({ reason }) }, csrf);
export async function getManagerMappings(): Promise<ManagerMapping[]> { return (await call<{ items: ManagerMapping[] }>('/access/managers')).items; }
export const putManagerMapping = (nodeId: string, userId: string, reason: string, csrf: string) => call<ManagerMapping>(`/access/managers/${encodeURIComponent(nodeId)}`, { method: 'PUT', body: JSON.stringify({ userId, reason }) }, csrf);
export const getEffectiveAccess = (userId: string, employeeId: string) => call<{ work: boolean; personal: boolean; sensitive: boolean }>(`/access/effective?userId=${encodeURIComponent(userId)}&employeeId=${encodeURIComponent(employeeId)}`);
export async function getActionPermissions():Promise<ActionPermission[]>{return (await call<{items:ActionPermission[]}>('/access/action-permissions')).items;}
export const putActionPermission=(body:Omit<ActionPermission,'id'>&{reason:string},csrf:string)=>call<ActionPermission>(
  '/access/action-permissions',{method:'PUT',body:JSON.stringify(body)},csrf);
export const deleteActionPermission=(id:string,reason:string,csrf:string)=>call<void>(
  `/access/action-permissions/${encodeURIComponent(id)}`,{method:'DELETE',body:JSON.stringify({reason})},csrf);
