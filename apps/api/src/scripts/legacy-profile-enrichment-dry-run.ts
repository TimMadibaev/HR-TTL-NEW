import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stderr, stdout } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { checkLegacyProfileEnrichment } from '../import/legacy-profile-enrichment';

function option(name:string):string{const index=process.argv.indexOf(name);const value=index>=0?process.argv[index+1]:undefined;
  if(!value||value.startsWith('--'))throw new Error(`${name} is required`);return value;}
async function main():Promise<void>{
  if(process.argv.includes('--apply'))throw new Error('This command is dry-run only; --apply is intentionally unsupported');
  const inputPath=resolve(option('--input'));const reportPath=resolve(option('--report'));const runId=option('--run');
  if(inputPath.toLocaleLowerCase('en-US')===reportPath.toLocaleLowerCase('en-US'))throw new Error('input and report paths must differ');
  const inputRaw=await readFile(inputPath,'utf8');const config=getConfig();
  const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:3000});
  try{const client=await pool.connect();try{await client.query('BEGIN TRANSACTION READ ONLY');
    const report=await checkLegacyProfileEnrichment(client,inputRaw,config.piiKey,runId);await client.query('ROLLBACK');
    await writeFile(reportPath,`${JSON.stringify(report,null,2)}\n`,{encoding:'utf8',mode:0o600,flag:process.argv.includes('--overwrite')?'w':'wx'});
    stdout.write(`Legacy profile enrichment dry-run: matched=${report.matchedRecords}; unmatched=${report.unmatchedRecords}; new=${report.newProfiles}; changed=${report.changedProfiles}; unchanged=${report.unchangedProfiles}\nReport: ${reportPath}\n`);
  }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}finally{client.release();}}
  finally{await pool.end();}
}
void main().catch((error:unknown)=>{stderr.write(`Legacy profile enrichment dry-run failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;});

