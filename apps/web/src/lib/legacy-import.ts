import {
  createLegacyImportRunSchema,
  legacyImportReportFileSchema,
  legacyImportRunSchema,
  legacyImportRunsSchema,
  type CreateLegacyImportRun,
  type LegacyImportDecision,
  type LegacyImportRun,
} from '@ttl-hr/contracts';
import { ApiError } from './api';

async function call(path: string, init?: RequestInit, csrfToken?: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'Нет соединения с сервером. Проверьте подключение и повторите попытку.');
  }
  const body = await response.json().catch(() => null) as { message?: string | string[] } | null;
  if (!response.ok) {
    const detail = Array.isArray(body?.message) ? body.message.join('. ') : body?.message;
    throw new ApiError(response.status, detail ?? 'Сервер не смог выполнить запрос. Повторите попытку.');
  }
  return body;
}

export function parseLegacyImportReport(value: unknown): CreateLegacyImportRun {
  const file = legacyImportReportFileSchema.safeParse(value);
  if (!file.success) {
    const issue = file.error.issues[0];
    const field = issue?.path.length ? ` (${issue.path.join('.')})` : '';
    throw new Error(`${issue?.message ?? 'Некорректный отчёт импорта'}${field}`);
  }
  const summary: Record<string, unknown> = { ...file.data };
  delete summary.issues;
  const result = createLegacyImportRunSchema.safeParse(summary);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.length ? ` (${issue.path.join('.')})` : '';
    throw new Error(`${issue?.message ?? 'Некорректный отчёт импорта'}${field}`);
  }
  return result.data;
}

export async function getLegacyImportRuns(): Promise<LegacyImportRun[]> {
  const parsed = legacyImportRunsSchema.safeParse(await call('/legacy-import-runs'));
  if (!parsed.success) throw new ApiError(0, 'Сервер вернул некорректный список импортов.');
  return parsed.data.items;
}

export async function createLegacyImportRun(
  input: CreateLegacyImportRun,
  csrfToken: string,
): Promise<LegacyImportRun> {
  const parsed = legacyImportRunSchema.safeParse(await call('/legacy-import-runs', {
    method: 'POST',
    body: JSON.stringify(createLegacyImportRunSchema.parse(input)),
  }, csrfToken));
  if (!parsed.success) throw new ApiError(0, 'Сервер вернул некорректный результат регистрации.');
  return parsed.data;
}

export async function decideLegacyImportRun(
  id: string,
  input: LegacyImportDecision,
  csrfToken: string,
): Promise<LegacyImportRun> {
  const parsed = legacyImportRunSchema.safeParse(await call(
    `/legacy-import-runs/${encodeURIComponent(id)}/decision`,
    { method: 'POST', body: JSON.stringify(input) },
    csrfToken,
  ));
  if (!parsed.success) throw new ApiError(0, 'Сервер вернул некорректный результат решения.');
  return parsed.data;
}
