import { createHash, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';

async function main():Promise<void>{
  if(!stdin.isTTY||!stdout.isTTY) throw new Error('Run in a private interactive terminal');
  const io=createInterface({input:stdin,output:stdout});
  const id=(await io.question('Agent ID (letters, digits, dot, dash): ')).trim();
  const entered=(await io.question('SHA-256 client certificate fingerprint: ')).trim();
  const daysText=(await io.question('Token lifetime in days (1-90, default 30): ')).trim();io.close();
  const fingerprint=entered.replaceAll(':','').toLowerCase();const days=daysText?Number(daysText):30;
  if(!/^[A-Za-z0-9._-]{3,80}$/.test(id)) throw new Error('Invalid agent ID');
  if(!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('Fingerprint must be SHA-256 in hexadecimal form');
  if(!Number.isInteger(days)||days<1||days>90) throw new Error('Token lifetime must be 1-90 days');
  const token=randomBytes(32).toString('base64url');const tokenHash=createHash('sha256').update(token).digest('hex');
  const expiresAt=new Date(Date.now()+days*24*60*60*1000);const pool=new Pool({connectionString:getConfig().databaseUrl});
  try{
    await pool.query(`INSERT INTO print_agents (id,token_hash,certificate_fingerprint,scopes,token_expires_at)
      VALUES ($1,$2,$3,ARRAY['print.jobs.claim','print.jobs.read_payload','print.jobs.submit_result',
        'print.photos.read_once'],$4)`,
    [id,tokenHash,fingerprint,expiresAt]);
    stdout.write('\nAgent registered. Copy this token now; it will not be shown again:\n');
    stdout.write(`${token}\n`);
    stdout.write(`Expires: ${expiresAt.toISOString()}\nStore it in a local protected file outside the repository.\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{stderr.write(`Print agent provisioning failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;});
