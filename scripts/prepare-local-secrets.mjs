import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { config as loadDotEnv } from 'dotenv';

loadDotEnv({ path: resolve('.env'), quiet: true });

const directory = resolve('.runtime-secrets');
const values = {
  database_password: process.env.TTL_HR_DB_PASSWORD,
  mfa_encryption_key: process.env.MFA_ENCRYPTION_KEY,
  pii_encryption_key: process.env.PII_ENCRYPTION_KEY,
  csrf_secret: process.env.CSRF_SECRET,
};

await mkdir(directory, { recursive: true });
for (const [name, value] of Object.entries(values)) {
  if (!value || /[\r\n\0]/.test(value)) throw new Error(`${name} is missing or invalid in .env`);
  const path = resolve(directory, name);
  await chmod(path, 0o600).catch(() => undefined);
  await writeFile(path, value, { encoding: 'utf8', mode: 0o600 });
  await chmod(path, 0o400).catch(() => undefined);
}

console.log('Local Docker secret files prepared; values were not printed.');
