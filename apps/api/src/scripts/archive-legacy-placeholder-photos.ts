import { Pool } from 'pg';
import { getConfig } from '../config';

async function main():Promise<void>{
  const hashes=process.argv.slice(2).filter((value)=>/^[a-f0-9]{64}$/.test(value));
  const apply=process.argv.includes('--apply');
  const expectedArgument=process.argv.find((value)=>value.startsWith('--expected='));
  const expected=expectedArgument ? Number(expectedArgument.slice('--expected='.length)) : NaN;
  if(!hashes.length)throw new Error('Передайте хотя бы один SHA-256 изображения-заглушки');
  if(apply&&(!Number.isSafeInteger(expected)||expected<1)){
    throw new Error('Для применения укажите --expected=<точное количество>');
  }
  const pool=new Pool({connectionString:getConfig().databaseUrl,max:1,connectionTimeoutMillis:3000});
  try{
  const found=await pool.query<{id:string;employee_id:string;full_name:string;sha256:string}>(`SELECT d.id,d.employee_id,
    concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS full_name,d.sha256
    FROM employee_documents d JOIN employees e ON e.id=d.employee_id
    WHERE d.document_type='photo' AND d.status='clean' AND d.sha256::text=ANY($1::text[])
    ORDER BY full_name,d.id`,[hashes]);
  const report={mode:apply?'apply':'dry-run',matchingCleanPhotos:found.rowCount,
    employees:found.rows.map((row)=>({employeeId:row.employee_id,fullName:row.full_name,sha256:row.sha256}))};
  if(!apply){process.stdout.write(`${JSON.stringify(report)}\n`);}
  else{
    if(found.rowCount!==expected)throw new Error(`Ожидалось ${expected}, найдено ${found.rowCount}; изменения отменены`);
    const actor=(await pool.query<{id:string}>(`SELECT id FROM users WHERE role='platform_admin' AND active=true
      ORDER BY created_at,id LIMIT 1`)).rows[0];
    if(!actor)throw new Error('Активный администратор не найден');
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['ttl-hr:archive-legacy-placeholder-photos']);
      const updated=await client.query<{id:string}>(`UPDATE employee_documents SET status='archived',archived_at=now(),
        archived_by=$2 WHERE document_type='photo' AND status='clean' AND sha256::text=ANY($1::text[]) RETURNING id`,
      [hashes,actor.id]);
      if(updated.rowCount!==expected)throw new Error(`Конкурентное изменение: ожидалось ${expected}, обновлено ${updated.rowCount}`);
      for(const row of updated.rows)await client.query(`INSERT INTO document_audit_events
        (document_id,actor_id,event_type,reason) VALUES ($1,$2,'archived',$3)`,
      [row.id,actor.id,'Архивировано как повторяющаяся фотография-заглушка старой системы']);
      await client.query('COMMIT');
      process.stdout.write(`${JSON.stringify({...report,archived:updated.rowCount})}\n`);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  }finally{await pool.end();}
}

main().catch((error:unknown)=>{process.stderr.write(`${error instanceof Error?error.message:'Ошибка архивирования'}\n`);
  process.exitCode=1;});
