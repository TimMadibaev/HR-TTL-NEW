import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { dashboardSummarySchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';

test('dashboard metrics respect organizational and sensitive-data access',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const users={hr:randomUUID(),manager:randomUUID()};
  const tokens={hr:randomBytes(32).toString('hex'),manager:randomBytes(32).toString('hex')};
  const employees=[randomUUID(),randomUUID()];
  const hireDrafts=[randomUUID(),randomUUID()];
  const contractDrafts=[randomUUID(),randomUUID()];
  const appointments=[randomUUID(),randomUUID(),randomUUID()];
  const contracts=[randomUUID(),randomUUID()];
  const documents=[randomUUID(),randomUUID()];
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const[key,role]of[['hr','hr_specialist'],['manager','department_manager']]as const){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[users[key],`dashboard-${users[key]}@example.invalid`,key,role]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')`,
        [createHash('sha256').update(tokens[key]).digest('hex'),users[key]]);
    }
    for(let index=0;index<2;index++){
      await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
        VALUES ($1,$2,'Сотрудник','1990-01-01',$3,'active',$4)`,
      [employees[index],index===0?'Ветвь':'Вневетви',`dashboard ${index}`,users.hr]);
      await pool.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,submitted_at)
        VALUES ($1,$2,'hire','pending_approval','Проверка дашборда','2026-05-19',$3,current_date,
          current_date::timestamp AT TIME ZONE 'Asia/Dushanbe',now())`,[hireDrafts[index],employees[index],users.hr]);
      await pool.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,applied_at)
        VALUES ($1,$2,'contract_create','applied','Проверка договора','2026-05-19',$3,current_date,
          current_date::timestamp AT TIME ZONE 'Asia/Dushanbe',now())`,[contractDrafts[index],employees[index],users.hr]);
      await pool.query(`INSERT INTO contracts(id,employee_id,number,type,signed_at,effective_from,effective_to,
        probation_until,status,source_draft_id,created_by) VALUES ($1,$2,$3,'fixed_term',current_date-10,
        current_date-10,current_date+5,current_date+4,'active',$4,$5)`,
      [contracts[index],employees[index],`DASH-${randomUUID()}`,contractDrafts[index],users.hr]);
      await pool.query(`INSERT INTO employee_documents
        (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,expires_on,uploaded_by)
        VALUES ($1,$2,'identity','Проверка.pdf','application/pdf',10,$3,$4,'clean',current_date+5,$5)`,
      [documents[index],employees[index],String(index+1).repeat(64),randomUUID(),users.hr]);
    }
    await pool.query(`INSERT INTO appointments
      (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
      VALUES ($1,$2,$3,'primary','first-deputy','Первый заместитель','2026-05-19',1,current_date-30,'active',$4),
        ($5,$2,$3,'secondary','quality-engineer','Инженер по качеству','2026-05-19',0.5,current_date-20,'active',$4),
        ($6,$7,$8,'primary','technical-director','Технический директор','2026-05-19',1,current_date-30,'active',$4)`,
    [appointments[0],employees[0],hireDrafts[0],users.hr,appointments[1],appointments[2],employees[1],hireDrafts[1]]);
    await pool.query(`INSERT INTO approval_managers(node_id,user_id,updated_by) VALUES ('first-deputy',$1,$2)`,
      [users.manager,users.hr]);
    await pool.query(`INSERT INTO draft_manager_reviews(draft_id,user_id) VALUES ($1,$2)`,[hireDrafts[0],users.manager]);

    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1/dashboard`;
    assert.equal((await fetch(base)).status,401);
    const get=(key:keyof typeof users)=>fetch(base,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}});
    const hr=dashboardSummarySchema.parse(await (await get('hr')).json());
    assert.deepEqual(hr.metrics,{headcount:2,totalFte:2.5,activeSecondaryAppointments:1,pendingApprovals:2,
      expiringDocuments:2,expiringContracts:2,probationEnding:2,vacantFte:0,openTasks:8});
    assert.equal(hr.scope,'company');assert.equal(hr.actionItems.length,8);
    const manager=dashboardSummarySchema.parse(await (await get('manager')).json());
    assert.deepEqual(manager.metrics,{headcount:1,totalFte:1.5,activeSecondaryAppointments:1,pendingApprovals:1,
      expiringDocuments:0,expiringContracts:1,probationEnding:1,vacantFte:0,openTasks:3});
    assert.equal(manager.scope,'managed_branch');assert.equal(manager.actionItems.length,3);
    assert.equal(manager.actionItems.some((item)=>item.kind==='document_expiring'),false);
    await pool.query("DELETE FROM approval_managers WHERE node_id='first-deputy' AND user_id=$1",[users.manager]);
    const removed=dashboardSummarySchema.parse(await (await get('manager')).json());
    assert.equal(removed.metrics.headcount,0);
    assert.equal(removed.metrics.openTasks,1);
    assert.deepEqual(removed.actionItems.map((item)=>item.kind),['approval']);
  }finally{
    await app?.close();
    await pool.query('DELETE FROM notifications WHERE employee_id=ANY($1::uuid[])',[employees]);
    await pool.query('DELETE FROM draft_manager_reviews WHERE draft_id=ANY($1::uuid[])',[hireDrafts]);
    await pool.query("DELETE FROM approval_managers WHERE node_id='first-deputy' AND updated_by=$1",[users.hr]);
    await pool.query('DELETE FROM employee_documents WHERE id=ANY($1::uuid[])',[documents]);
    await pool.query('DELETE FROM contracts WHERE id=ANY($1::uuid[])',[contracts]);
    await pool.query('DELETE FROM appointments WHERE id=ANY($1::uuid[])',[appointments]);
    await pool.query('DELETE FROM personnel_change_drafts WHERE id=ANY($1::uuid[])',[[...hireDrafts,...contractDrafts]]);
    await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[employees]);
    await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.end();
  }
});
