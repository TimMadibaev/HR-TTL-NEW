import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,createHmac,randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { staffingChangeRequestSchema,staffingChangeRequestsSchema,staffingSummarySchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { HeadManagerFixture } from '../test/head-manager-fixture';

test('staffing changes require HR or administrator preparation and the general director final decision',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const headManagers=new HeadManagerFixture(pool);
  const users={director:randomUUID(),hr:randomUUID(),manager:randomUUID(),admin:randomUUID()};
  const roles={director:'general_director',hr:'hr_specialist',manager:'department_manager',admin:'platform_admin'} as const;
  const tokens={director:randomBytes(32).toString('hex'),hr:randomBytes(32).toString('hex'),manager:randomBytes(32).toString('hex'),admin:randomBytes(32).toString('hex')};
  const employee=randomUUID(),draft=randomUUID(),appointment=randomUUID();const code=`TEST-${randomUUID()}`;const adminCode=`ADMIN-${randomUUID()}`;const futureCode=`FUTURE-${randomUUID()}`;
  const requestIds:string[]=[];let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const key of Object.keys(users) as Array<keyof typeof users>){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[users[key],`staffing-${users[key]}@example.invalid`,key,roles[key]]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at,reauthenticated_at)
        VALUES ($1,$2,now()+interval '1 hour',$3)`,[createHash('sha256').update(tokens[key]).digest('hex'),users[key],key==='director'?null:new Date()]);
    }
    await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Штатный','Сотрудник','1990-01-01','staffing test','active',$2)`,[employee,users.hr]);
    await pool.query(`INSERT INTO personnel_change_drafts(id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,applied_at)
      VALUES ($1,$2,'hire','applied','Проверка штатного расписания','2026-05-19',$3,current_date,current_date::timestamp AT TIME ZONE 'Asia/Dushanbe',now())`,[draft,employee,users.hr]);
    await pool.query(`INSERT INTO appointments(id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
      VALUES ($1,$2,$3,'primary','first-deputy','Первый заместитель','2026-05-19',0.5,current_date,'active',$4)`,[appointment,employee,draft,users.hr]);
    await headManagers.assign('technical-director',users.manager,users.hr);
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1/staffing`;const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());
    const future='2099-01-01';const csrf=(token:string)=>createHmac('sha256',config.csrfKey).update(`csrf:${token}`).digest('hex');
    const send=(key:keyof typeof users,path:string,body:unknown,token=tokens[key])=>fetch(`${base}${path}`,{method:'POST',headers:{
      Cookie:`ttl_hr_session=${tokens[key]}`,Origin:config.appOrigin,'X-CSRF-Token':csrf(token),'Content-Type':'application/json'},body:JSON.stringify(body)});
    const createBody={action:'create',code,positionId:'first-deputy',plannedFte:1,isHead:true,effectiveDate:today,
      basis:'Утверждённое штатное расписание',idempotencyKey:`key-${randomUUID()}`};
    assert.equal((await send('manager','/change-requests',createBody)).status,403);
    const adminCreate=await send('admin','/change-requests',{...createBody,code:adminCode,idempotencyKey:`admin-${randomUUID()}`});
    assert.equal(adminCreate.status,201,await adminCreate.clone().text());
    const adminRequest=staffingChangeRequestSchema.parse(await adminCreate.json());requestIds.push(adminRequest.id);
    assert.equal((await send('hr','/change-requests',createBody,tokens.manager)).status,403);
    const created=await send('hr','/change-requests',createBody);assert.equal(created.status,201);
    const request=staffingChangeRequestSchema.parse(await created.json());requestIds.push(request.id);assert.equal(request.status,'pending_approval');
    const getRequests=async(key:keyof typeof users)=>staffingChangeRequestsSchema.parse(await (await fetch(`${base}/change-requests`,
      {headers:{Cookie:`ttl_hr_session=${tokens[key]}`}})).json());
    assert.equal((await getRequests('admin')).items.some((item)=>item.id===request.id),true);
    assert.equal((await getRequests('manager')).items.some((item)=>item.id===request.id),false);
    const repeated=staffingChangeRequestSchema.parse(await (await send('hr','/change-requests',createBody)).json());assert.equal(repeated.id,request.id);
    assert.equal((await send('hr','/change-requests',{...createBody,plannedFte:.75})).status,409);
    const approve={decision:'approve',orderNumber:'ШР-001',orderDate:today};
    const approved=staffingChangeRequestSchema.parse(await (await send('director',`/change-requests/${request.id}/director-decision`,approve)).json());
    assert.equal(approved.status,'applied');
    const getSummary=async(key:keyof typeof users)=>staffingSummarySchema.parse(await (await fetch(base,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}})).json());
    const hrSummary=await getSummary('hr');assert.deepEqual(hrSummary.totals,{plannedFte:2,occupiedFte:1.5,vacantFte:.5,overstaffedFte:0});
    const managerSummary=await getSummary('manager');assert.equal(managerSummary.items.length,1);
    assert.equal(managerSummary.items[0]?.isHead,true);const slot=hrSummary.items.find((item)=>item.code===code)!;
    assert.equal(slot.isHead,true);
    const futureBody={...createBody,code:futureCode,isHead:false,effectiveDate:future,idempotencyKey:`key-${randomUUID()}`};
    const futureResponse=await send('hr','/change-requests',futureBody);assert.equal(futureResponse.status,201,await futureResponse.clone().text());
    const futureRequest=staffingChangeRequestSchema.parse(await futureResponse.json());requestIds.push(futureRequest.id);
    const futureDecision=await send('director',`/change-requests/${futureRequest.id}/director-decision`,{...approve,orderNumber:'ШР-002'});
    assert.equal(futureDecision.status,200,await futureDecision.clone().text());
    const futureApproved=staffingChangeRequestSchema.parse(await futureDecision.json());assert.equal(futureApproved.status,'approved');
    assert.equal((await getSummary('hr')).items.some((item)=>item.code===futureCode),false);
    const updateBody={action:'update',targetSlotId:slot.id,positionId:'first-deputy',plannedFte:.75,isHead:true,effectiveDate:today,
      basis:'Корректировка штатной единицы',idempotencyKey:`key-${randomUUID()}`};
    const updateResponse=await send('hr','/change-requests',updateBody);assert.equal(updateResponse.status,201,await updateResponse.clone().text());
    const updateRequest=staffingChangeRequestSchema.parse(await updateResponse.json());requestIds.push(updateRequest.id);
    const updateDecision=await send('director',`/change-requests/${updateRequest.id}/director-decision`,{...approve,orderNumber:'ШР-003'});
    assert.equal(updateDecision.status,200,await updateDecision.clone().text());
    const updated=staffingChangeRequestSchema.parse(await updateDecision.json());assert.equal(updated.status,'applied');
    const replacement=(await getSummary('hr')).items.find((item)=>item.code===code&&item.isCurrent)!;
    assert.equal(replacement.plannedFte,.75);assert.equal(replacement.isHead,true);
    const closeBody={action:'close',targetSlotId:replacement.id,effectiveDate:today,basis:'Проверка защиты занятой ставки',idempotencyKey:`key-${randomUUID()}`};
    const closeResponse=await send('hr','/change-requests',closeBody);assert.equal(closeResponse.status,201,await closeResponse.clone().text());
    const closeRequest=staffingChangeRequestSchema.parse(await closeResponse.json());requestIds.push(closeRequest.id);
    const closeDecision=await send('director',`/change-requests/${closeRequest.id}/director-decision`,{...approve,orderNumber:'ШР-004'});
    assert.equal(closeDecision.status,200,await closeDecision.clone().text());
    const conflicted=staffingChangeRequestSchema.parse(await closeDecision.json());assert.equal(conflicted.status,'conflicted');assert.match(conflicted.conflictReason??'',/занята: 0.5/);
    assert.equal((await getSummary('hr')).items.some((item)=>item.id===replacement.id&&item.isCurrent),true);
    const audit=await pool.query<{count:string}>('SELECT count(*)::text count FROM staffing_audit_events WHERE request_id=ANY($1::uuid[])',[requestIds]);
    assert.ok(Number(audit.rows[0]!.count)>=8);
  }finally{
    await app?.close();
    await pool.query(`DELETE FROM staffing_audit_events
      WHERE request_id=ANY($1::uuid[]) OR actor_id=ANY($2::uuid[])`,[requestIds,Object.values(users)]);
    await pool.query('UPDATE staffing_slots SET source_request_id=NULL WHERE source_request_id=ANY($1::uuid[])',[requestIds]);
    await pool.query('DELETE FROM staffing_change_requests WHERE id=ANY($1::uuid[])',[requestIds]);
    await pool.query(`UPDATE appointments SET staffing_slot_id=NULL WHERE staffing_slot_id IN
      (SELECT id FROM staffing_slots WHERE code=ANY($1::text[]))`,[[code,futureCode]]);
    await pool.query('DELETE FROM staffing_slots WHERE code=ANY($1::text[])',[[code,futureCode]]);
    await headManagers.cleanup();
    await pool.query('DELETE FROM appointments WHERE id=$1',[appointment]);await pool.query('DELETE FROM personnel_change_drafts WHERE id=$1',[draft]);
    await pool.query('DELETE FROM employees WHERE id=$1',[employee]);await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(users)]);await pool.end();
  }
});
