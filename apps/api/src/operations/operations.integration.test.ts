import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,createHmac,randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { EmployeeExportProcessor } from '@ttl-hr/background';
import { operationalIncidentSchema,operationalIncidentsSchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { ApprovalService } from '../approvals/approval.service';
import { getConfig } from '../config';

test('operational incidents are durable, admin-only and safely retry dead-letter exports',async(context)=>{
  const config=getConfig();if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const admin=randomUUID(),hr=randomUUID();
  const tokens={admin:randomBytes(32).toString('hex'),hr:randomBytes(32).toString('hex')};
  const job=randomUUID(),outbox=randomUUID(),manualKey=`test-outbox-${randomUUID()}`;let manualIncident:string|undefined;
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const [id,role,token] of [[admin,'platform_admin',tokens.admin],[hr,'hr_specialist',tokens.hr]] as const){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[id,`ops-${id}@example.invalid`,role,role]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')`,
        [createHash('sha256').update(token).digest('hex'),id]);
    }
    await pool.query(`INSERT INTO employee_export_jobs(id,created_by,idempotency_key,request_fingerprint,filters,status,attempts,last_error)
      VALUES ($1,$2,$3,$4,'{}','failed',3,'Не удалось сформировать файл')`,[job,admin,`ops-${randomUUID()}`,'a'.repeat(64)]);
    await pool.query(`INSERT INTO outbox_messages(id,type,aggregate_id,payload,status,attempts,retry_generation,last_error)
      VALUES ($1,'employee_export_requested',$2,$3,'failed',8,2,'queue_unavailable')`,[outbox,job,{jobId:job}]);
    const incident=await pool.query<{id:string}>(`INSERT INTO operational_incidents
      (incident_key,source_type,source_id,severity,title,summary,error_code,retry_mode)
      VALUES ($1,'outbox_publish',$2,'critical','Тестовый карантин','Тест повторного запуска','queue_unavailable','manual') RETURNING id::text`,[manualKey,outbox]);
    manualIncident=incident.rows[0]!.id;
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1/operations/incidents`;
    const headers=(token:string)=>({Cookie:`ttl_hr_session=${token}`});
    assert.equal((await fetch(base,{headers:headers(tokens.hr)})).status,403);
    const adminList=await fetch(base,{headers:headers(tokens.admin)});assert.equal(adminList.status,200);
    const listed=operationalIncidentsSchema.parse(await adminList.json());
    assert.ok(listed.items.some((item)=>item.id===manualIncident&&item.canRetry));

    const approvals=app.get(ApprovalService);
    await assert.rejects(()=>approvals.runDueApplication('not-a-date'));
    const durable=await pool.query<{status:string;summary:string;retry_mode:string}>(`SELECT status,summary,retry_mode
      FROM operational_incidents WHERE incident_key='personnel-application-scheduler'`);
    assert.deepEqual(durable.rows[0],{status:'open',summary:'Утверждённые изменения сохранены и будут автоматически повторены через минуту.',retry_mode:'automatic'});
    await approvals.runDueApplication('1900-01-01');
    assert.equal((await pool.query<{status:string}>(`SELECT status FROM operational_incidents
      WHERE incident_key='personnel-application-scheduler'`)).rows[0]!.status,'resolved');

    const csrf=createHmac('sha256',config.csrfKey).update(`csrf:${tokens.admin}`).digest('hex');
    assert.equal((await fetch(`${base}/${manualIncident}/retry`,{method:'POST',headers:{...headers(tokens.admin),Origin:config.appOrigin,'X-CSRF-Token':'invalid'}})).status,403);
    const retried=await fetch(`${base}/${manualIncident}/retry`,{method:'POST',headers:{...headers(tokens.admin),Origin:config.appOrigin,'X-CSRF-Token':csrf}});
    assert.equal(retried.status,200,await retried.clone().text());assert.equal(operationalIncidentSchema.parse(await retried.json()).status,'open');
    const queued=await pool.query<{status:string;attempts:number;retry_generation:number;last_error:string|null}>(
      'SELECT status,attempts,retry_generation,last_error FROM outbox_messages WHERE id=$1',[outbox]);
    assert.deepEqual(queued.rows[0],{status:'pending',attempts:0,retry_generation:3,last_error:null});
    assert.equal((await pool.query(`SELECT 1 FROM operational_incident_events WHERE incident_id=$1 AND event_type='retry_requested'`,[manualIncident])).rowCount,1);
    assert.equal((await fetch(`${base}/${manualIncident}/retry`,{method:'POST',headers:{...headers(tokens.admin),Origin:config.appOrigin,'X-CSRF-Token':csrf}})).status,409);
    await pool.query("UPDATE outbox_messages SET status='failed' WHERE id=$1",[outbox]);
    await pool.query('UPDATE users SET active=false WHERE id=$1',[admin]);
    await assert.rejects(()=>new EmployeeExportProcessor(pool,config.privateDocumentRoot,config.piiKey).process(job,true));
    const exportIncident=await pool.query<{status:string;retry_mode:string}>(`SELECT status,retry_mode FROM operational_incidents
      WHERE incident_key=$1`,[`export:${job}`]);
    assert.deepEqual(exportIncident.rows[0],{status:'open',retry_mode:'manual'});
    await pool.query('UPDATE users SET active=true WHERE id=$1',[admin]);
  }finally{
    await app?.close();
    await pool.query(`DELETE FROM operational_incidents WHERE incident_key IN ($1,$2,'personnel-application-scheduler')`,[manualKey,`export:${job}`]);
    await pool.query('DELETE FROM export_audit_events WHERE job_id=$1',[job]);await pool.query('DELETE FROM outbox_messages WHERE id=$1',[outbox]);
    await pool.query('DELETE FROM employee_export_jobs WHERE id=$1',[job]);
    await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[[admin,hr]]);await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[admin,hr]]);await pool.end();
  }
});
