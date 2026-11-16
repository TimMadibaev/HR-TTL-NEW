import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, isAbsolute, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';

async function sha256(path:string):Promise<string>{const hash=createHash('sha256');for await(const chunk of createReadStream(path))hash.update(chunk);return hash.digest('hex');}

async function main():Promise<void>{
  if(!stdin.isTTY||!stdout.isTTY) throw new Error('Run in a private interactive terminal');
  const io=createInterface({input:stdin,output:stdout});
  const id=(await io.question('Template ID (letters, digits, dot, dash): ')).trim();
  const enteredPath=(await io.question('Absolute path to approved .indd file: ')).trim();
  const version=(await io.question('Template version: ')).trim();
  const pdfPreset=(await io.question('InDesign PDF preset name: ')).trim();
  const approverEmail=(await io.question('Approver email (general director or platform admin): ')).trim().toLowerCase();io.close();
  if(!/^[A-Za-z0-9._-]{3,128}$/.test(id)) throw new Error('Invalid template ID');
  if(!isAbsolute(enteredPath)||extname(enteredPath).toLowerCase()!=='.indd') throw new Error('Use an absolute path to an .indd file');
  if(!version||version.length>50||!pdfPreset||pdfPreset.length>120) throw new Error('Invalid version or PDF preset');
  const path=resolve(enteredPath);const file=await stat(path);if(!file.isFile()||file.size===0) throw new Error('Template file is empty or unavailable');
  const digest=await sha256(path);const pool=new Pool({connectionString:getConfig().databaseUrl});
  try{
    const approver=await pool.query<{id:string}>(`SELECT id FROM users WHERE lower(email)=$1 AND active=true
      AND role IN ('general_director','platform_admin')`,[approverEmail]);
    if(!approver.rowCount) throw new Error('Active approver was not found or has the wrong role');
    await pool.query(`INSERT INTO credential_templates (id,sha256,version,pdf_preset,status,approved_by,approved_at)
      VALUES ($1,$2,$3,$4,'approved',$5,now())`,[id,digest,version,pdfPreset,approver.rows[0]!.id]);
    stdout.write(`Approved template registered: ${id}, SHA-256 ${digest}\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{stderr.write(`Template registration failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;});
