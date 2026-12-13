import { Pool } from 'pg';
import { getConfig } from '../config';

async function main():Promise<void>{
  const pool=new Pool({connectionString:getConfig().databaseUrl});
  try{
    const result=await pool.query<{status:string;count:string}>(`SELECT status,count(*)::text AS count
      FROM employees GROUP BY status ORDER BY status`);
    const statuses=Object.fromEntries(result.rows.map((row)=>[row.status,Number(row.count)]));
    const total=Object.values(statuses).reduce((sum,count)=>sum+count,0);
    process.stdout.write(`${JSON.stringify({total,statuses})}\n`);
  }finally{await pool.end();}
}

void main().catch((error:unknown)=>{
  process.stderr.write(`Employee status audit failed: ${error instanceof Error?error.message:'unknown error'}\n`);
  process.exitCode=1;
});
