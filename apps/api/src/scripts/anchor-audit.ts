import { stderr,stdout } from 'node:process';
import { Pool } from 'pg';
import { databaseConnectionString,readSecret } from '@ttl-hr/runtime-config';
import { runAuditAnchor } from '../audit/audit-anchor';

async function main():Promise<void>{
  const appEnv=process.env.APP_ENV;
  if(appEnv!=='local'&&appEnv!=='production')throw new Error('APP_ENV must be local or production');
  const endpoint=process.env.AUDIT_ANCHOR_ENDPOINT;
  if(!endpoint)throw new Error('AUDIT_ANCHOR_ENDPOINT is required');
  const token=readSecret('AUDIT_ANCHOR_TOKEN',{fileOnly:appEnv==='production',maxBytes:4096});
  const pool=new Pool({connectionString:databaseConnectionString(appEnv==='production')});
  try{
    const result=await runAuditAnchor({database:pool,endpoint,token,appEnv});
    stdout.write(`Audit anchor accepted: ${result.anchorDate}, sequence ${result.chainSequence}, receipt ${result.receiptId}\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{
  stderr.write(`Audit anchor failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;
});
