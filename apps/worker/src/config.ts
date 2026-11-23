import { isAbsolute,relative,resolve,sep } from 'node:path';
import { config as loadDotEnv } from 'dotenv';
import { databaseConnectionString,readSecret } from '@ttl-hr/runtime-config';

loadDotEnv({path:resolve(__dirname,'../../../.env'),quiet:true});

export interface WorkerConfig {databaseUrl:string;redisUrl:string;privateDocumentRoot:string;piiKey:Buffer;concurrency:number;}

function required(name:string):string {const value=process.env[name];if(!value)throw new Error(`${name} is required`);return value;}
function key(name:string):Buffer {const encoded=readSecret(name,{fileOnly:process.env.APP_ENV==='production'});const decoded=Buffer.from(encoded,'base64');
  if(decoded.length!==32||decoded.toString('base64')!==encoded)throw new Error(`${name} must be exactly 32 random bytes encoded as base64`);
  return decoded;}

export function getWorkerConfig():WorkerConfig {
  const redisUrl=required('REDIS_URL');const redis=new URL(redisUrl);
  if(!['redis:','rediss:'].includes(redis.protocol))throw new Error('REDIS_URL must use redis or rediss');
  const rootSetting=required('PRIVATE_DOCUMENT_ROOT');const privateDocumentRoot=resolve(rootSetting);
  const repoRoot=resolve(__dirname,'../../..');const insideRepo=relative(repoRoot,privateDocumentRoot);
  if(!isAbsolute(rootSetting)||insideRepo===''||(insideRepo!=='..'&&!insideRepo.startsWith(`..${sep}`)&&!isAbsolute(insideRepo)))
    throw new Error('PRIVATE_DOCUMENT_ROOT must be an absolute directory outside the project');
  const concurrency=Number(process.env.WORKER_CONCURRENCY??'2');
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>10)throw new Error('WORKER_CONCURRENCY must be between 1 and 10');
  return {databaseUrl:databaseConnectionString(process.env.APP_ENV==='production'),redisUrl,privateDocumentRoot,piiKey:key('PII_ENCRYPTION_KEY'),concurrency};
}
