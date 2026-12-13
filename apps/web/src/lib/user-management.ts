import type { CreateManagedUser, ManagedUser, ResetManagedUserPassword, UpdateManagedUser } from '@ttl-hr/contracts';
import { managedUserMutationSchema, managedUsersSchema } from '@ttl-hr/contracts';
import { ApiError } from './api';

async function call<T>(path: string, init?: RequestInit, csrfToken?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init, credentials: 'same-origin', cache: 'no-store',
      headers: { Accept: 'application/json', ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...init?.headers },
    });
  } catch { throw new ApiError(0, 'Нет соединения с сервером. Повторите попытку.'); }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null) as { message?: string | string[] } | null;
  if (!response.ok) throw new ApiError(response.status, Array.isArray(body?.message) ? body.message.join('. ') : body?.message ?? 'Не удалось выполнить действие.');
  return body as T;
}

export async function getManagedUsers(): Promise<ManagedUser[]> {
  return managedUsersSchema.parse(await call<unknown>('/user-management/users')).items;
}

export async function createManagedUser(input: CreateManagedUser, csrfToken: string): Promise<ManagedUser & { setupUri: string | null }> {
  return managedUserMutationSchema.parse(await call<unknown>('/user-management/users', { method: 'POST', body: JSON.stringify(input) }, csrfToken));
}

export async function updateManagedUser(id: string, input: UpdateManagedUser, csrfToken: string): Promise<ManagedUser & { setupUri: string | null }> {
  return managedUserMutationSchema.parse(await call<unknown>(`/user-management/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }, csrfToken));
}

export async function resetManagedUserPassword(id: string, input: ResetManagedUserPassword, csrfToken: string): Promise<void> {
  await call<void>(`/user-management/users/${encodeURIComponent(id)}/password`, { method: 'POST', body: JSON.stringify(input) }, csrfToken);
}
