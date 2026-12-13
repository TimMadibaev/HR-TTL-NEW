import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stderr, stdout } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { applyLegacyProfileEnrichment } from '../import/legacy-profile-enrichment';

function option(name:string):string{const index=process.argv.indexOf(name);const value=index>=0?process.argv[index+1]:undefined;
  if(!value||value.startsWith('--'))throw new Error(`${name} is required`);return value;}
async function main():Promise<void>{
  const runId=option('--run');if(option('--confirm-run')!==runId)throw new Error('--confirm-run must exactly match --run');
  const inputPath=resolve(option('--input'));const reportPath=resolve(option('--report'));
  if(inputPath.toLocaleLowerCase('en-US')===reportPath.toLocaleLowerCase('en-US'))throw new Error('input and report paths must differ');
  const [inputRaw,reportRaw]=await Promise.all([readFile(inputPath,'utf8'),readFile(reportPath,'utf8')]);
  const config=getConfig();const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:3000});
  try{const client=await pool.connect();try{await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[`legacy-profile-enrichment:${runId}`]);
    const result=await applyLegacyProfileEnrichment(client,inputRaw,reportRaw,config.piiKey,runId,option('--restore-point'));
    await client.query('COMMIT');stdout.write(`Legacy profile enrichment applied: inserted=${result.inserted}; updated=${result.updated}; unchanged=${result.unchanged}; unmatched=${result.unmatched}\n`);
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}finally{await pool.end();}
}
void main().catch((error:unknown)=>{stderr.write(`Legacy profile enrichment apply failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;});

