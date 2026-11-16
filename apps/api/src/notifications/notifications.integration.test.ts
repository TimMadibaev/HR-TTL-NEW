import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { NotificationsService } from './notifications.service';

test('expiry reminders are scoped, idempotent and privately acknowledged',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const users={hr:randomUUID(),manager:randomUUID(),self:randomUUID()};
  const tokens=Object.fromEntries(Object.keys(users).map((key)=>[key,randomBytes(32).toString('hex')])) as Record<keyof typeof users,string>;
  const employeeId=randomUUID(),hireDraftId=randomUUID(),contractDraftId=randomUUID(),appointmentId=randomUUID();
  const documentId=randomUUID(),contractId=randomUUID();
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const[key,role]of[['hr','hr_specialist'],['manager','department_manager'],['self','general_director']]as const){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext,email_confirmed_at)
        VALUES ($1,$2,$3,$4,'test-only','test-only',CASE WHEN $3='hr' THEN now() ELSE NULL END)`,
      [users[key],`notification-${users[key]}@example.invalid`,key,role]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')`,
        [createHash('sha256').update(tokens[key]).digest('hex'),users[key]]);
    }
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Тестов','Срочный','1990-01-01','тестов срочный','active',$2)`,[employeeId,users.hr]);
    await pool.query('UPDATE users SET employee_id=$1 WHERE id=$2',[employeeId,users.self]);
    await pool.query(`INSERT INTO personnel_change_drafts
      (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,applied_at)
      VALUES ($1,$2,'hire','applied','Тест уведомлений','2026-05-19',$3,current_date-30,now()-interval '30 days',now()-interval '30 days')`,
    [hireDraftId,employeeId,users.hr]);
    await pool.query(`INSERT INTO appointments
      (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
      VALUES ($1,$2,$3,'primary','quality-engineer','Инженер по качеству','2026-05-19',1,current_date-30,'active',$4)`,
    [appointmentId,employeeId,hireDraftId,users.hr]);
    await pool.query(`INSERT INTO personnel_change_drafts
      (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,applied_at)
      VALUES ($1,$2,'contract_create','applied','Тест договора','2026-05-19',$3,current_date-20,now()-interval '20 days',now()-interval '20 days')`,
    [contractDraftId,employeeId,users.hr]);
    await pool.query(`INSERT INTO contracts(id,employee_id,number,type,signed_at,effective_from,effective_to,probation_until,
      status,source_draft_id,created_by) VALUES ($1,$2,$3,'fixed_term',current_date-30,current_date-20,current_date+6,
      current_date+2,'active',$4,$5)`,[contractId,employeeId,`NOTIFY-${randomUUID()}`,contractDraftId,users.hr]);
    await pool.query(`INSERT INTO employee_documents
      (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,expires_on,uploaded_by)
      VALUES ($1,$2,'identity','Тест.pdf','application/pdf',10,$3,$4,'clean',current_date+6,$5)`,
    [documentId,employeeId,'a'.repeat(64),randomUUID(),users.hr]);
    await pool.query(`INSERT INTO approval_managers(node_id,user_id,updated_by) VALUES ('first-deputy',$1,$2)`,
      [users.manager,users.hr]);
    await pool.query(`INSERT INTO access_policies(id,subject_type,subject_id,category,effect,scope,unit_id)
      VALUES ($1,'user',$2,'sensitive','allow','unit','first-deputy')`,[randomUUID(),users.self]);

    const service=app.get(NotificationsService);
    assert.ok(await service.generateDue()>=8);
    assert.equal(await service.generateDue(),0);
    const counts=await pool.query<{user_id:string;count:string}>('SELECT user_id,count(*)::text count FROM notifications WHERE user_id=ANY($1::uuid[]) GROUP BY user_id',[Object.values(users)]);
    assert.deepEqual(Object.fromEntries(counts.rows.map((row)=>[row.user_id,Number(row.count)])),{
      [users.hr]:3,[users.manager]:2,[users.self]:3,
    });
    const outbox=await pool.query<{count:string;body:string}>('SELECT count(*)::text count,min(body) body FROM notification_email_outbox');
    assert.equal(Number(outbox.rows[0]!.count),3);assert.equal(outbox.rows[0]!.body.includes('Тестов'),false);

    const base=`${await app.getUrl()}/api/v1/notifications`;
    const get=(key:keyof typeof users,path='')=>fetch(`${base}${path}`,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}});
    const post=(key:keyof typeof users,path:string,csrf=true)=>fetch(`${base}${path}`,{method:'POST',headers:{
      Cookie:`ttl_hr_session=${tokens[key]}`,Origin:config.appOrigin,...(csrf?{'X-CSRF-Token':createHmac('sha256',config.csrfKey)
        .update(`csrf:${tokens[key]}`).digest('hex')}:{})}});
    assert.equal((await fetch(base)).status,401);
    const list=await get('hr','?filter=unread&limit=10');assert.equal(list.status,200);
    const listBody=await list.json() as {items:Array<{id:string;type:string;readAt:null}>};assert.equal(listBody.items.length,3);
    const documentNotification=listBody.items.find((item)=>item.type==='document_expiring');assert.ok(documentNotification);
    const denyId=randomUUID();
    await pool.query(`INSERT INTO access_policies(id,subject_type,subject_id,category,effect,scope,unit_id)
      VALUES ($1,'user',$2,'sensitive','deny','company','')`,[denyId,users.hr]);
    const denied=await get('hr','?filter=unread&limit=10');assert.equal(denied.status,200);
    const deniedBody=await denied.json() as {items:Array<{type:string}>};assert.equal(deniedBody.items.length,2);
    assert.equal(deniedBody.items.some((item)=>item.type==='document_expiring'),false);
    assert.equal(((await (await get('hr','/unread-count')).json())as{count:number}).count,2);
    assert.equal((await post('hr',`/${documentNotification.id}/read`)).status,404);
    await pool.query('DELETE FROM access_policies WHERE id=$1',[denyId]);
    assert.equal(((await (await get('hr','/unread-count')).json())as{count:number}).count,3);
    const managerList=await get('manager','?filter=unread&limit=10');
    const managerBody=await managerList.json() as {items:Array<{id:string}>};assert.equal(managerBody.items.length,2);
    await pool.query("DELETE FROM approval_managers WHERE node_id='first-deputy' AND user_id=$1",[users.manager]);
    assert.equal(((await (await get('manager','/unread-count')).json())as{count:number}).count,0);
    assert.equal((await post('manager',`/${managerBody.items[0]!.id}/read`)).status,404);
    await pool.query(`INSERT INTO approval_managers(node_id,user_id,updated_by) VALUES ('first-deputy',$1,$2)`,
      [users.manager,users.hr]);
    assert.equal(((await (await get('manager','/unread-count')).json())as{count:number}).count,2);
    assert.equal((await post('hr',`/${listBody.items[0]!.id}/read`,false)).status,403);
    assert.equal((await post('manager',`/${listBody.items[0]!.id}/read`)).status,404);
    assert.equal((await post('hr',`/${listBody.items[0]!.id}/read`)).status,200);
    assert.equal(((await (await get('hr','/unread-count')).json())as{count:number}).count,2);
    const all=await post('hr','/read-all');assert.equal(all.status,200);assert.equal(((await all.json())as{count:number}).count,2);
    assert.equal(((await (await get('hr','/unread-count')).json())as{count:number}).count,0);
  }finally{
    await app?.close();
    await pool.query('DELETE FROM notifications WHERE employee_id=$1',[employeeId]);
    await pool.query("DELETE FROM access_policies WHERE subject_type='user' AND subject_id=$1",[users.self]);
    await pool.query("DELETE FROM approval_managers WHERE node_id='first-deputy' AND updated_by=$1",[users.hr]);
    await pool.query('DELETE FROM employee_documents WHERE id=$1',[documentId]);
    await pool.query('DELETE FROM contracts WHERE id=$1',[contractId]);
    await pool.query('DELETE FROM appointments WHERE id=$1',[appointmentId]);
    await pool.query('DELETE FROM personnel_change_drafts WHERE id=ANY($1::uuid[])',[[hireDraftId,contractDraftId]]);
    await pool.query('UPDATE users SET employee_id=NULL WHERE id=$1',[users.self]);
    await pool.query('DELETE FROM employees WHERE id=$1',[employeeId]);
    await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.end();
  }
});
