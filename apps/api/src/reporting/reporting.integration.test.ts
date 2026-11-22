import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,createHmac,randomBytes,randomUUID } from 'node:crypto';
import { readFile,rm } from 'node:fs/promises';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { EmployeeExportProcessor } from '@ttl-hr/background';
import { employeeExportCapabilitiesSchema,employeeExportJobSchema,employeeExportJobsSchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';

test('employee export requires reauth, stays encrypted, expires access and audits downloads',async(context)=>{
  const config=getConfig();if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const user=randomUUID(),employee=randomUUID(),draft=randomUUID(),appointment=randomUUID();
  const legacyJob=randomUUID();
  const token=randomBytes(32).toString('hex'),key=`export-${randomUUID()}`,policy=randomUUID();
  const roleCreateDeny=randomUUID(),userCreateAllow=randomUUID(),userDownloadDeny=randomUUID();let jobId:string|undefined,artifact:string|undefined;
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
      VALUES ($1,$2,'Кадровик экспорта','hr_specialist','test-only','test-only')`,[user,`export-${user}@example.invalid`]);
    await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')`,
      [createHash('sha256').update(token).digest('hex'),user]);
    await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Экспортов','Тест','1990-01-01','экспортов тест','active',$2)`,[employee,user]);
    await pool.query(`INSERT INTO personnel_change_drafts(id,employee_id,type,status,basis,snapshot_version,created_by,
      effective_date,effective_at,applied_at) VALUES ($1,$2,'hire','applied','Тест экспорта','2026-05-19',$3,current_date,
      current_date::timestamp AT TIME ZONE 'Asia/Dushanbe',now())`,[draft,employee,user]);
    await pool.query(`INSERT INTO appointments(id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,
      effective_from,status,created_by) VALUES ($1,$2,$3,'primary','quality-engineer','Инженер по качеству','2026-05-19',1,
      current_date,'active',$4)`,[appointment,employee,draft,user]);
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1/exports`;const csrf=createHmac('sha256',config.csrfKey).update(`csrf:${token}`).digest('hex');
    const headers={'Content-Type':'application/json',Cookie:`ttl_hr_session=${token}`,Origin:config.appOrigin,'X-CSRF-Token':csrf};
    await pool.query(`INSERT INTO employee_export_jobs(id,created_by,idempotency_key,request_fingerprint,filters,status)
      VALUES ($1,$2,$3,$4,'{}','failed')`,[legacyJob,user,`legacy-${legacyJob}`,'0'.repeat(64)]);
    const legacyList=employeeExportJobsSchema.parse(await (await fetch(base,{headers:{Cookie:`ttl_hr_session=${token}`}})).json());
    assert.equal(legacyList.items.find((item)=>item.id===legacyJob)?.employeeStatus,'all');
    const create=()=>fetch(base,{method:'POST',headers,body:JSON.stringify({employeeStatus:'active',idempotencyKey:key})});
    assert.equal((await create()).status,403);
    await pool.query('UPDATE sessions SET reauthenticated_at=now() WHERE user_id=$1',[user]);
    const created=await create();assert.equal(created.status,201,await created.clone().text());
    const job=employeeExportJobSchema.parse(await created.json());jobId=job.id;
    assert.equal(job.canDownload,true);
    const duplicate=await create();assert.equal(duplicate.status,201);assert.equal(employeeExportJobSchema.parse(await duplicate.json()).id,job.id);
    await new EmployeeExportProcessor(pool,config.privateDocumentRoot,config.piiKey).process(job.id);
    let ready=job;for(let attempt=0;attempt<30&&ready.status!=='ready';attempt++){
      await new Promise((resolve)=>setTimeout(resolve,200));const response=await fetch(base,{headers:{Cookie:`ttl_hr_session=${token}`}});
      ready=employeeExportJobsSchema.parse(await response.json()).items.find((item)=>item.id===job.id)!;
    }
    assert.equal(ready.status,'ready');assert.equal(ready.rowCount,1);assert.ok(ready.expiresAt);
    const stored=await pool.query<{artifact_path:string;artifact_sha256:string}>('SELECT artifact_path,artifact_sha256 FROM employee_export_jobs WHERE id=$1',[job.id]);
    artifact=stored.rows[0]!.artifact_path;const encrypted=await readFile(artifact);assert.equal(encrypted.includes(Buffer.from('Экспортов')),false);
    assert.equal(createHash('sha256').update(encrypted).digest('hex'),stored.rows[0]!.artifact_sha256);
    const download=await fetch(`${base}/${job.id}/content`,{headers:{Cookie:`ttl_hr_session=${token}`}});assert.equal(download.status,200);
    const csv=await download.text();assert.match(csv,/Экспортов Тест/);assert.match(csv,/Инженер по качеству/);assert.match(csv,new RegExp(job.id));
    await pool.query(`INSERT INTO action_permissions(id,subject_type,subject_id,capability,effect)
      VALUES ($1,'user',$2,'employee_export.download_own','deny')`,[userDownloadDeny,user]);
    assert.equal((await fetch(`${base}/${job.id}/content`,{headers:{Cookie:`ttl_hr_session=${token}`}})).status,403);
    await pool.query('DELETE FROM action_permissions WHERE id=$1',[userDownloadDeny]);
    await pool.query(`INSERT INTO action_permissions(id,subject_type,subject_id,capability,effect)
      VALUES ($1,'role','hr_specialist','employee_export.create','deny')`,[roleCreateDeny]);
    const deniedCreate=await fetch(base,{method:'POST',headers,body:JSON.stringify({employeeStatus:'active',idempotencyKey:`deny-${randomUUID()}`})});
    assert.equal(deniedCreate.status,403);
    await pool.query(`INSERT INTO action_permissions(id,subject_type,subject_id,capability,effect)
      VALUES ($1,'user',$2,'employee_export.create','allow')`,[userCreateAllow,user]);
    const capabilities=employeeExportCapabilitiesSchema.parse(await (await fetch(`${base}/capabilities`,
      {headers:{Cookie:`ttl_hr_session=${token}`}})).json());assert.equal(capabilities.create,true);
    await pool.query('DELETE FROM action_permissions WHERE id=$1',[userCreateAllow]);
    const inherited=employeeExportCapabilitiesSchema.parse(await (await fetch(`${base}/capabilities`,
      {headers:{Cookie:`ttl_hr_session=${token}`}})).json());assert.equal(inherited.create,false);
    await pool.query(`INSERT INTO access_policies(id,subject_type,subject_id,category,effect,scope,unit_id)
      VALUES ($1,'user',$2,'work','deny','company','')`,[policy,user]);
    assert.equal((await fetch(`${base}/${job.id}/content`,{headers:{Cookie:`ttl_hr_session=${token}`}})).status,403);
    assert.equal((await pool.query<{status:string}>('SELECT status FROM employee_export_jobs WHERE id=$1',[job.id])).rows[0]!.status,'expired');
    const audit=await pool.query<{event_type:string}>('SELECT event_type FROM export_audit_events WHERE job_id=$1 ORDER BY id',[job.id]);
    assert.ok(['created','started','ready','downloaded','access_denied'].every((type)=>audit.rows.some((row)=>row.event_type===type)));
  }finally{
    await app?.close();if(artifact)await rm(artifact,{force:true});await pool.query('DELETE FROM access_policies WHERE id=$1',[policy]);
    await pool.query('DELETE FROM action_permissions WHERE id=ANY($1::uuid[])',[[roleCreateDeny,userCreateAllow,userDownloadDeny]]);
    if(jobId){await pool.query('DELETE FROM export_audit_events WHERE job_id=$1',[jobId]);await pool.query('DELETE FROM outbox_messages WHERE aggregate_id=$1',[jobId]);
      await pool.query('DELETE FROM employee_export_jobs WHERE id=$1',[jobId]);}
    await pool.query('DELETE FROM employee_export_jobs WHERE id=$1',[legacyJob]);
    await pool.query('DELETE FROM appointments WHERE id=$1',[appointment]);await pool.query('DELETE FROM personnel_change_drafts WHERE id=$1',[draft]);
    await pool.query('DELETE FROM employees WHERE id=$1',[employee]);await pool.query('DELETE FROM sessions WHERE user_id=$1',[user]);
    await pool.query('DELETE FROM users WHERE id=$1',[user]);await pool.end();
  }
});
