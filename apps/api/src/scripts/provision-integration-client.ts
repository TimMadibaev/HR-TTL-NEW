import { createHash,randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin,stdout,stderr } from 'node:process';
import { Pool } from 'pg';
import type { OrganizationNode } from '@ttl-hr/contracts';
import { approvedStructure } from '../organization/approved-structure';
import { getConfig } from '../config';

const allowedScopes=new Set(['employees.read','employees.fields.work','employees.fields.personal','employees.fields.sensitive']);
function findNode(id:string,nodes:OrganizationNode[]=approvedStructure.roots):OrganizationNode|null{
  for(const node of nodes){if(node.id===id)return node;const found=findNode(id,node.children);if(found)return found;}return null;
}

async function main():Promise<void>{
  if(!stdin.isTTY||!stdout.isTTY)throw new Error('Run in a private interactive terminal');
  const io=createInterface({input:stdin,output:stdout});
  const id=(await io.question('Integration ID (letters, digits, dot, dash): ')).trim();
  const name=(await io.question('Display name: ')).trim();
  const scopes=[...new Set((await io.question('Scopes (comma separated): ')).split(',').map((value)=>value.trim()).filter(Boolean))];
  const units=[...new Set((await io.question('Allowed organization unit IDs (comma separated; ceo = company): '))
    .split(',').map((value)=>value.trim()).filter(Boolean))];
  const daysText=(await io.question('Token lifetime in days (1-90, default 30): ')).trim();io.close();
  const days=daysText?Number(daysText):30;
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/.test(id))throw new Error('Invalid integration ID');
  if(name.length<2||name.length>160)throw new Error('Display name must be 2-160 characters');
  if(!scopes.includes('employees.read')||scopes.some((scope)=>!allowedScopes.has(scope)))throw new Error('Invalid scopes');
  if(!units.length||units.some((unit)=>!findNode(unit)))throw new Error('Unknown organization unit ID');
  if(!Number.isInteger(days)||days<1||days>90)throw new Error('Token lifetime must be 1-90 days');
  const token=randomBytes(32).toString('base64url');const tokenHash=createHash('sha256').update(token).digest('hex');
  const expiresAt=new Date(Date.now()+days*24*60*60*1000);const pool=new Pool({connectionString:getConfig().databaseUrl});
  try{await pool.query(`INSERT INTO integration_clients
    (id,display_name,token_hash,scopes,allowed_unit_ids,token_expires_at) VALUES ($1,$2,$3,$4,$5,$6)`,
  [id,name,tokenHash,scopes,units,expiresAt]);
  stdout.write('\nIntegration registered. Copy this token now; it will not be shown again:\n');stdout.write(`${token}\n`);
  stdout.write(`Expires: ${expiresAt.toISOString()}\nStore it in a protected secret manager outside the repository.\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{stderr.write(`Integration provisioning failed: ${error instanceof Error?error.message:'unknown error'}\n`);process.exitCode=1;});
