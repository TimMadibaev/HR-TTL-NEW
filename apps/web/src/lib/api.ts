import {
  authSessionSchema,
  createOrganizationChangeRequestSchema,
  organizationChangeRequestSchema,
  organizationChangeRequestsSchema,
  organizationTreeSchema,
  type AuthSession,
  type CreateOrganizationChangeRequest,
  type LoginRequest,
  type OrganizationChangeRequest,
  type OrganizationTree,
  type StaffingChangeDecision,
} from '@ttl-hr/contracts';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'Нет соединения с сервером. Проверьте подключение и повторите попытку.');
  }

  if (!response.ok) {
    let serverMessage: string | undefined;
    try {
      const payload = (await response.clone().json()) as { message?: unknown; error?: unknown };
      if (typeof payload.message === 'string') serverMessage = payload.message;
      else if (Array.isArray(payload.message)) {
        const messages = payload.message.filter((item): item is string => typeof item === 'string');
        if (messages.length) serverMessage = messages.join('; ');
      } else if (typeof payload.error === 'string') serverMessage = payload.error;
    } catch { /* non-JSON error responses use the status fallback below */ }
    if (response.status === 401) {
      throw new ApiError(401, 'Неверные данные входа или срок действия сеанса истёк.');
    }
    if (response.status === 429) {
      throw new ApiError(429, 'Слишком много попыток. Повторите вход позже.');
    }
    throw new ApiError(response.status, serverMessage ?? `Сервер не смог выполнить запрос (${response.status}). Повторите попытку.`);
  }
  if (response.status === 204) return undefined;
  try {
    return await response.json();
  } catch {
    throw new ApiError(response.status, 'Сервер вернул некорректный ответ.');
  }
}

function parseSession(value: unknown): AuthSession {
  const result = authSessionSchema.safeParse(value);
  if (!result.success) throw new ApiError(0, 'Ответ сервера не соответствует формату сеанса.');
  return result.data;
}

export async function login(data: LoginRequest): Promise<AuthSession> {
  return parseSession(await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }));
}

export async function getSession(): Promise<AuthSession> {
  return parseSession(await request('/auth/session'));
}

export async function logout(csrfToken: string): Promise<void> {
  await request('/auth/logout', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}

export async function getOrganizationTree(): Promise<OrganizationTree> {
  const result = organizationTreeSchema.safeParse(await request('/organization/tree'));
  if (!result.success) throw new ApiError(0, 'Ответ сервера не соответствует формату структуры.');
  return result.data;
}

export async function getOrganizationChangeRequests():Promise<OrganizationChangeRequest[]>{
  const result=organizationChangeRequestsSchema.safeParse(await request('/organization/change-requests'));
  if(!result.success)throw new ApiError(0,'Ответ сервера не соответствует формату изменений структуры.');
  return result.data.items;
}

export async function createOrganizationChangeRequest(input:CreateOrganizationChangeRequest,csrfToken:string)
  :Promise<OrganizationChangeRequest>{
  const parsed=createOrganizationChangeRequestSchema.parse(input);
  const result=organizationChangeRequestSchema.safeParse(await request('/organization/change-requests',{
    method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(parsed),
  }));
  if(!result.success)throw new ApiError(0,'Ответ сервера не соответствует формату изменения структуры.');
  return result.data;
}

export async function decideOrganizationChangeRequest(id:string,input:StaffingChangeDecision,csrfToken:string)
  :Promise<OrganizationChangeRequest>{
  const result=organizationChangeRequestSchema.safeParse(await request(
    `/organization/change-requests/${encodeURIComponent(id)}/director-decision`,{
      method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrfToken},body:JSON.stringify(input),
    }));
  if(!result.success)throw new ApiError(0,'Ответ сервера не соответствует формату решения по структуре.');
  return result.data;
}
