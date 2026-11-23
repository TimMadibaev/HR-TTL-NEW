import { execFileSync } from 'node:child_process';

const environment = {
  ...process.env,
  TTL_HR_APP_ORIGIN: 'https://hr.example.invalid',
  TTL_HR_TRUSTED_PROXY_IPS: '172.18.0.1',
};
const output = execFileSync('docker', [
  'compose', '-f', 'infra/compose/production.yml', 'config', '--format', 'json',
], { encoding: 'utf8', env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
const configuration = JSON.parse(output);
const forbidden = new Set([
  'POSTGRES_PASSWORD', 'DATABASE_PASSWORD', 'DATABASE_URL',
  'MFA_ENCRYPTION_KEY', 'PII_ENCRYPTION_KEY', 'CSRF_SECRET',
]);
const requiredSecrets = new Set([
  'database_password_postgres', 'database_password_app',
  'mfa_encryption_key', 'pii_encryption_key', 'csrf_secret',
]);

for (const [serviceName, service] of Object.entries(configuration.services ?? {})) {
  for (const key of Object.keys(service.environment ?? {})) {
    if (forbidden.has(key)) throw new Error(`${serviceName} exposes ${key} through environment.`);
  }
}
for (const name of requiredSecrets) {
  if (!configuration.secrets?.[name]) throw new Error(`Production secret is missing: ${name}`);
}

const apiEnvironment = configuration.services?.api?.environment ?? {};
const workerEnvironment = configuration.services?.worker?.environment ?? {};
const postgresEnvironment = configuration.services?.postgres?.environment ?? {};
for (const key of ['DATABASE_PASSWORD_FILE', 'MFA_ENCRYPTION_KEY_FILE', 'PII_ENCRYPTION_KEY_FILE', 'CSRF_SECRET_FILE']) {
  if (!apiEnvironment[key]) throw new Error(`API file-backed setting is missing: ${key}`);
}
for (const key of ['DATABASE_PASSWORD_FILE', 'PII_ENCRYPTION_KEY_FILE']) {
  if (!workerEnvironment[key]) throw new Error(`Worker file-backed setting is missing: ${key}`);
}
if (!postgresEnvironment.POSTGRES_PASSWORD_FILE) throw new Error('PostgreSQL password file is missing.');

console.log('Production secret gate passed: 5 file secrets configured; no secret values are in environment.');
