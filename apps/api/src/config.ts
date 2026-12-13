import { isAbsolute, relative, resolve, sep } from 'node:path';
import { isIP } from 'node:net';
import { config as loadDotEnv } from 'dotenv';
import { databaseConnectionString, readSecret } from '@ttl-hr/runtime-config';

loadDotEnv({ path: resolve(__dirname, '../../../.env'), quiet: true });

export interface AppConfig {
  appEnv: 'local' | 'production';
  appOrigin: string;
  apiHost: '127.0.0.1' | '0.0.0.0';
  port: number;
  databaseUrl: string;
  mfaKey: Buffer;
  piiKey: Buffer;
  csrfKey: Buffer;
  trustedProxyIps: string[];
  privateDocumentRoot: string;
  clamdHost: string;
  clamdPort: number;
  apiRateLimitRequests: number;
  apiRateLimitWindowSeconds: number;
  coreModulesEnabled: boolean;
  backgroundJobsEnabled: boolean;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function booleanFlag(name:string,fallback:boolean):boolean {
  const value=process.env[name];
  if(value===undefined||value==='')return fallback;
  if(value==='true')return true;
  if(value==='false')return false;
  throw new Error(`${name} must be true or false`);
}

function key(name: string): Buffer {
  const encoded = readSecret(name, { fileOnly: process.env.APP_ENV === 'production' });
  const decoded = Buffer.from(encoded, 'base64');
  if (decoded.length !== 32 || decoded.toString('base64') !== encoded) {
    throw new Error(`${name} must be exactly 32 random bytes encoded as base64`);
  }
  return decoded;
}

export function getConfig(): AppConfig {
  const appEnv = required('APP_ENV');
  if (appEnv !== 'local' && appEnv !== 'production') {
    throw new Error('APP_ENV must be local or production');
  }
  const appOrigin = required('APP_ORIGIN');
  const url = new URL(appOrigin);
  if (url.origin !== appOrigin || (appEnv === 'production' && url.protocol !== 'https:')) {
    throw new Error('APP_ORIGIN must be a bare origin; production requires HTTPS');
  }
  const port = Number(process.env.API_PORT ?? process.env.PORT ?? '3001');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be valid');
  const apiHost = process.env.API_HOST ?? (appEnv === 'local' ? '127.0.0.1' : '0.0.0.0');
  if (apiHost !== '127.0.0.1' && apiHost !== '0.0.0.0') {
    throw new Error('API_HOST must be 127.0.0.1 or 0.0.0.0');
  }
  const trustedProxyIps = (process.env.TRUSTED_PROXY_IPS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (trustedProxyIps.some((value) => !isIP(value))) throw new Error('TRUSTED_PROXY_IPS must contain literal IP addresses');
  if (appEnv === 'production' && trustedProxyIps.length === 0) {
    throw new Error('TRUSTED_PROXY_IPS must identify the reverse proxy before production startup');
  }
  const privateRootSetting=required('PRIVATE_DOCUMENT_ROOT');
  const privateDocumentRoot=resolve(privateRootSetting);
  const repoRoot=resolve(__dirname,'../../..');
  const insideRepo=relative(repoRoot,privateDocumentRoot);
  if (!isAbsolute(privateRootSetting) || insideRepo==='' ||
    (insideRepo!=='..' && !insideRepo.startsWith(`..${sep}`) && !isAbsolute(insideRepo))) {
    throw new Error('PRIVATE_DOCUMENT_ROOT must be an absolute directory outside the project');
  }
  const clamdHost=process.env.CLAMD_HOST ?? '127.0.0.1';
  if (!/^[a-zA-Z0-9.-]+$/.test(clamdHost)) throw new Error('CLAMD_HOST must be a hostname or IP');
  const clamdPort=Number(process.env.CLAMD_PORT ?? '3310');
  if (!Number.isInteger(clamdPort) || clamdPort<1 || clamdPort>65535) throw new Error('CLAMD_PORT must be valid');
  const apiRateLimitRequests=Number(process.env.API_RATE_LIMIT_REQUESTS ?? '600');
  if (!Number.isInteger(apiRateLimitRequests) || apiRateLimitRequests<1 || apiRateLimitRequests>100000) {
    throw new Error('API_RATE_LIMIT_REQUESTS must be between 1 and 100000');
  }
  const apiRateLimitWindowSeconds=Number(process.env.API_RATE_LIMIT_WINDOW_SECONDS ?? '60');
  if (!Number.isInteger(apiRateLimitWindowSeconds) || apiRateLimitWindowSeconds<1 || apiRateLimitWindowSeconds>3600) {
    throw new Error('API_RATE_LIMIT_WINDOW_SECONDS must be between 1 and 3600');
  }
  const coreModulesEnabled=booleanFlag('CORE_MODULES_ENABLED',appEnv==='local');
  const backgroundJobsEnabled=booleanFlag('BACKGROUND_JOBS_ENABLED',appEnv==='local');
  return {
    appEnv,
    appOrigin,
    apiHost,
    port,
    databaseUrl: databaseConnectionString(appEnv === 'production'),
    mfaKey: key('MFA_ENCRYPTION_KEY'),
    piiKey: key('PII_ENCRYPTION_KEY'),
    csrfKey: key('CSRF_SECRET'),
    trustedProxyIps,
    privateDocumentRoot,
    clamdHost,
    clamdPort,
    apiRateLimitRequests,
    apiRateLimitWindowSeconds,
    coreModulesEnabled,
    backgroundJobsEnabled,
  };
}
