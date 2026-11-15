import {
  authSessionSchema,
  organizationTreeSchema,
  type AuthSession,
  type LoginRequest,
  type OrganizationTree,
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
    if (response.status === 401) {
      throw new ApiError(401, 'Неверные данные входа или срок действия сеанса истёк.');
    }
    if (response.status === 429) {
      throw new ApiError(429, 'Слишком много попыток. Повторите вход позже.');
    }
    throw new ApiError(response.status, 'Сервер не смог выполнить запрос. Повторите попытку.');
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
