import { Pool } from 'pg';
import { getConfig } from '../config';
import { legacySourceKeyLookup } from '../import/legacy-import-target';

async function main():Promise<void>{
  const sourceKey=process.argv[2]?.trim();
  if(!sourceKey||!/^[A-Z0-9]{5}$/.test(sourceKey))throw new Error('Expected a five-character legacy source key');
  const config=getConfig();
  const pool=new Pool({connectionString:config.databaseUrl});
  try{
    const lookup=legacySourceKeyLookup(config.piiKey,'ttl2-free-nf',sourceKey);
    const result=await pool.query(`WITH target AS (
        SELECT employee_id FROM legacy_import_records
        WHERE source_system='ttl2-free-nf' AND source_key_lookup=$1
        UNION
        SELECT employee_id FROM legacy_incomplete_employees
        WHERE source_system='ttl2-free-nf' AND source_key_lookup=$1
      )
      UPDATE employees AS employee
      SET status='on_leave'
      FROM target
      WHERE target.employee_id=employee.id
        AND employee.status='active'`,[lookup]);
    process.stdout.write(`${JSON.stringify({updated:result.rowCount})}\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{
  process.stderr.write(`Legacy leave status repair failed: ${error instanceof Error?error.message:'unknown error'}\n`);
  process.exitCode=1;
});
