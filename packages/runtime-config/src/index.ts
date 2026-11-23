import { lstatSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

export interface SecretOptions {
  fileOnly?: boolean;
  maxBytes?: number;
}

function withoutTrailingLineBreak(value: string): string {
  return value.replace(/\r?\n$/, '');
}

export function readSecret(name: string, options: SecretOptions = {}): string {
  const direct = process.env[name];
  const fileName = `${name}_FILE`;
  const file = process.env[fileName];
  if (direct && file) throw new Error(`${name} and ${fileName} cannot be set together`);
  if (options.fileOnly && direct) throw new Error(`${name} must be supplied through ${fileName} in production`);
  if (!direct && !file) throw new Error(`${options.fileOnly ? fileName : `${name} or ${fileName}`} is required`);
  if (direct) return direct;
  if (!isAbsolute(file!)) throw new Error(`${fileName} must be an absolute path`);

  const stat = lstatSync(file!);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${fileName} must reference a regular file`);
  const maxBytes = options.maxBytes ?? 16_384;
  if (stat.size < 1 || stat.size > maxBytes) throw new Error(`${fileName} has an invalid size`);
  const value = withoutTrailingLineBreak(readFileSync(file!, 'utf8'));
  if (!value || value.includes('\0') || /[\r\n]/.test(value)) throw new Error(`${fileName} contains invalid data`);
  return value;
}

export function databaseConnectionString(fileOnly = false): string {
  const hasUrl = Boolean(process.env.DATABASE_URL || process.env.DATABASE_URL_FILE);
  const hasParts = Boolean(process.env.DATABASE_PASSWORD || process.env.DATABASE_PASSWORD_FILE);
  if (hasUrl && hasParts) throw new Error('DATABASE_URL and DATABASE_PASSWORD settings cannot be combined');
  if (hasUrl) {
    const value = readSecret('DATABASE_URL', { fileOnly });
    const parsed = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('DATABASE_URL must use PostgreSQL');
    return value;
  }

  const password = readSecret('DATABASE_PASSWORD', { fileOnly });
  const host = process.env.DATABASE_HOST ?? 'postgres';
  const port = process.env.DATABASE_PORT ?? '5432';
  const database = process.env.DATABASE_NAME ?? 'ttl_hr';
  const user = process.env.DATABASE_USER ?? 'ttl_hr';
  if (!/^[a-zA-Z0-9.-]+$/.test(host)) throw new Error('DATABASE_HOST is invalid');
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('DATABASE_PORT is invalid');
  if (!/^[a-zA-Z0-9_-]+$/.test(database) || !/^[a-zA-Z0-9_-]+$/.test(user)) {
    throw new Error('DATABASE_NAME and DATABASE_USER must be simple identifiers');
  }
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(database)}`;
}
