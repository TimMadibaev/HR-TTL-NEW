import { Pool } from 'pg';
import { getConfig } from '../config';
import { encryptLegacyRows } from '../people/pii.backfill';

async function main(): Promise<void> {
  const config=getConfig();
  if (config.appEnv!=='local') throw new Error('PII backfill requires a reviewed production migration plan');
  const pool=new Pool({connectionString:config.databaseUrl});
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE employees IN SHARE ROW EXCLUSIVE MODE');
    const count=await encryptLegacyRows(client,config.piiKey);
    await client.query('COMMIT');
    process.stdout.write(`Encrypted ${count} legacy employee rows.\n`);
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); await pool.end(); }
}

void main().catch((error:unknown)=>{
  process.stderr.write(`PII backfill failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode=1;
});
