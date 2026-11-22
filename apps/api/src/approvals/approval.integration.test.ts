import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { ApprovalService } from './approval.service';
import { getConfig } from '../config';

test('local access policies and hire approval enforce role, branch, reauth and future effective date', async (context) => {
  const config=getConfig();
  if (config.appEnv!=='local' || !['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const ids={admin:randomUUID(),hr:randomUUID(),manager:randomUUID(),director:randomUUID()};
  const tokens=Object.fromEntries(Object.keys(ids).map((key)=>[key,randomBytes(32).toString('hex')])) as Record<keyof typeof ids,string>;
  const password=randomBytes(24).toString('hex');
  const passwordHash=await argon2.hash(password,{memoryCost:19_456,timeCost:2});
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  let directorDenyId:string|undefined;
  let managerTerminationAllowId:string|undefined;
  let hrTerminationDenyId:string|undefined;
  try {
    for (const [key,role] of [['admin','platform_admin'],['hr','hr_specialist'],['manager','department_manager'],
      ['director','general_director']] as const) {
      await pool.query(`INSERT INTO users (id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,$5,'test-only')`,[ids[key],`approval-${ids[key]}@example.invalid`,key,role,passwordHash]);
      await pool.query(`INSERT INTO sessions (token_hash,user_id,expires_at)
        VALUES ($1,$2,now()+interval '1 hour')`,[createHash('sha256').update(tokens[key]).digest('hex'),ids[key]]);
    }
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');
    await app.listen(0,'127.0.0.1');const base=`${await app.getUrl()}/api/v1`;
    const csrf=(key:keyof typeof ids)=>createHmac('sha256',config.csrfKey).update(`csrf:${tokens[key]}`).digest('hex');
    const get=(key:keyof typeof ids,path:string)=>fetch(`${base}${path}`,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}});
    const mutate=(key:keyof typeof ids,path:string,method:string,body:unknown)=>fetch(`${base}${path}`,{
      method,headers:{Cookie:`ttl_hr_session=${tokens[key]}`,Origin:config.appOrigin,
        'X-CSRF-Token':csrf(key),'Content-Type':'application/json'},body:JSON.stringify(body)});
    const reauth=(key:keyof typeof ids)=>mutate(key,'/auth/reauth','POST',{password});

    const draftInput={type:'hire',employee:{lastName:'Тест',firstName:'Маршрут',birthDate:'1993-05-06',
      inn:String(Math.floor(Math.random()*1e12)).padStart(12,'0')},assignments:[
      {kind:'primary',positionId:'quality-engineer',fte:1,effectiveFrom:'2030-01-01'},
      {kind:'secondary',positionId:'technical-docs-engineer',fte:.5,effectiveFrom:'2030-01-01'}],
      basis:'Проверка маршрута согласования'};
    const created=await mutate('hr','/personnel-change-drafts','POST',draftInput);
    assert.equal(created.status,201);
    const {draftId,employeeId}=await created.json() as {draftId:string;employeeId:string};
    assert.equal((await get('hr',`/employees/${employeeId}/appointments/as-of?date=2030-02-30`)).status,400);
    const beforeHireHistory=await get('hr',`/employees/${employeeId}/appointments/as-of?date=2029-12-31`);
    assert.equal(beforeHireHistory.status,200);
    assert.deepEqual(await beforeHireHistory.json(),{
      employeeId,asOf:'2029-12-31',recordedAt:null,items:[],totalFte:0,primaryCount:0,secondaryCount:0,
    });

    const unassigned=await mutate('hr',`/personnel-change-drafts/${draftId}/submit`,'POST',{});
    assert.equal(unassigned.status,409);
    assert.equal(((await unassigned.json()) as {code:string}).code,'MANAGER_UNASSIGNED');
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,403);
    const hiddenRegister=await (await get('manager','/employees?limit=100&offset=0')).json() as {items:Array<{id:string}>};
    assert.equal(hiddenRegister.items.some((item)=>item.id===employeeId),false);

    const policy={subjectType:'user',subjectId:ids.hr,category:'sensitive',effect:'deny',scope:'company',
      reason:'Ограничение для проверки доступа'};
    assert.equal((await mutate('admin','/access/policies','PUT',policy)).status,403);
    assert.equal((await reauth('admin')).status,200);
    const deniedAdmin=await mutate('admin','/access/policies','PUT',{
      ...policy,subjectType:'role',subjectId:'platform_admin'});
    assert.equal(deniedAdmin.status,403);
    const savedPolicy=await mutate('admin','/access/policies','PUT',policy);
    assert.equal(savedPolicy.status,200);
    const policyId=((await savedPolicy.json()) as {id:string}).id;
    const hrCard=await get('hr',`/employees/${employeeId}`);
    assert.equal(hrCard.status,200);
    const hrDetail=await hrCard.json() as {employee:{inn:string|null;birthDate:string|null};visibility:{personal:boolean;sensitive:boolean}};
    assert.equal(hrDetail.employee.inn,null);
    assert.equal(hrDetail.visibility.sensitive,false);
    assert.equal(hrDetail.employee.birthDate,'1993-05-06');
    const directorCard=await get('director',`/employees/${employeeId}`);
    const directorDetail=await directorCard.json() as {employee:{birthDate:string|null;inn:string|null};visibility:{personal:boolean;sensitive:boolean}};
    assert.equal(directorDetail.employee.birthDate,null);
    assert.equal(directorDetail.employee.inn,null);
    assert.deepEqual(directorDetail.visibility,{personal:false,sensitive:false});
    const preview=await get('admin',`/access/effective?userId=${ids.hr}&employeeId=${employeeId}`);
    assert.deepEqual(await preview.json(),{work:true,personal:true,sensitive:false});
    assert.equal((await mutate('admin',`/access/policies/${policyId}`,'DELETE',{reason:'Проверка завершена'})).status,204);

    const mapping=await mutate('admin','/access/managers/first-deputy','PUT',{
      userId:ids.manager,reason:'Назначение ответственного за ветку'});
    assert.equal(mapping.status,200);
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,200);
    const visibleRegister=await (await get('manager','/employees?limit=100&offset=0')).json() as {items:Array<{id:string}>};
    assert.equal(visibleRegister.items.some((item)=>item.id===employeeId),true);
    const submitted=await mutate('hr',`/personnel-change-drafts/${draftId}/submit`,'POST',{});
    assert.equal(submitted.status,200);
    assert.equal(((await submitted.json()) as {status:string;readyForDirector:boolean}).readyForDirector,false);
    assert.equal((await mutate('admin','/access/managers/first-deputy','PUT',{
      userId:ids.director,reason:'Проверка смены ответственного'})).status,200);
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,403);
    const revokedRegister=await (await get('manager','/employees?limit=100&offset=0')).json() as {items:Array<{id:string}>};
    assert.equal(revokedRegister.items.some((item)=>item.id===employeeId),false);
    assert.equal((await get('manager',`/personnel-change-drafts/${draftId}`)).status,200);
    assert.equal((await mutate('admin',`/personnel-change-drafts/${draftId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-1',orderDate:'2029-12-01'})).status,403);
    assert.equal((await mutate('director',`/personnel-change-drafts/${draftId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-1',orderDate:'2029-12-01'})).status,403);
    assert.equal((await reauth('director')).status,200);
    assert.equal((await mutate('director',`/personnel-change-drafts/${draftId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-1',orderDate:'2029-12-01'})).status,409);
    const managerApproved=await mutate('manager',`/personnel-change-drafts/${draftId}/manager-decision`,'POST',{
      decision:'approve'});
    assert.equal(managerApproved.status,200);
    assert.equal(((await managerApproved.json()) as {readyForDirector:boolean}).readyForDirector,true);
    const approved=await mutate('director',`/personnel-change-drafts/${draftId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-1',orderDate:'2029-12-01'});
    assert.equal(approved.status,200);
    assert.equal(((await approved.json()) as {status:string}).status,'approved');
    const beforeDue=await get('hr',`/employees/${employeeId}`);
    assert.equal(((await beforeDue.json()) as {employee:{status:string}}).employee.status,'candidate');
    await app.get(ApprovalService).applyDue('2030-01-01');
    await app.get(ApprovalService).applyDue('2030-01-01');
    const appliedEvents=await pool.query<{count:string}>(
      "SELECT count(*)::text AS count FROM personnel_audit_events WHERE draft_id=$1 AND event_type='hire_applied'",[draftId]);
    assert.equal(Number(appliedEvents.rows[0]?.count),1);
    const applied=await get('hr',`/personnel-change-drafts/${draftId}`);
    const appliedBody=await applied.json() as {status:string;assignments:Array<{status:string}>};
    assert.equal(appliedBody.status,'applied');
    assert.equal(appliedBody.assignments[0]?.status,'active');
    const afterDue=await get('hr',`/employees/${employeeId}`);
    assert.equal(((await afterDue.json()) as {employee:{status:string}}).employee.status,'active');
    const activeHistory=await get('hr',`/employees/${employeeId}/appointments/as-of?date=2030-01-15`);
    const activeHistoryBody=await activeHistory.json() as {items:Array<{kind:string;positionId:string;fte:number}>;
      totalFte:number;primaryCount:number;secondaryCount:number};
    assert.equal(activeHistory.status,200);
    assert.deepEqual(activeHistoryBody.items.map((item)=>[item.kind,item.positionId,item.fte]),[
      ['primary','quality-engineer',1],['secondary','technical-docs-engineer',.5],
    ]);
    assert.deepEqual([activeHistoryBody.totalFte,activeHistoryBody.primaryCount,activeHistoryBody.secondaryCount],[1.5,1,1]);

    // Ending one secondary appointment follows the same route and leaves the primary appointment active.
    assert.equal((await mutate('admin','/access/managers/first-deputy','PUT',{
      userId:ids.manager,reason:'Проверка завершения совмещения'})).status,200);
    const appointmentRows=await pool.query<{id:string;kind:string}>(
      'SELECT id,kind FROM appointments WHERE employee_id=$1 ORDER BY kind',[employeeId]);
    const primaryId=appointmentRows.rows.find((item)=>item.kind==='primary')!.id;
    const secondaryId=appointmentRows.rows.find((item)=>item.kind==='secondary')!.id;
    assert.equal((await mutate('manager',`/employees/${employeeId}/appointments/${secondaryId}/end-drafts`,'POST',{
      effectiveDate:'2030-02-01',basis:'Завершение временного совмещения'})).status,403);
    assert.equal((await mutate('hr',`/employees/${employeeId}/appointments/${primaryId}/end-drafts`,'POST',{
      effectiveDate:'2030-02-01',basis:'Ошибочная попытка завершить основную должность'})).status,400);
    const endCreated=await mutate('hr',`/employees/${employeeId}/appointments/${secondaryId}/end-drafts`,'POST',{
      effectiveDate:'2030-02-01',basis:'Завершение временного совмещения'});
    assert.equal(endCreated.status,201);
    const {draftId:endDraftId}=await endCreated.json() as {draftId:string};
    assert.equal((await mutate('hr',`/employees/${employeeId}/appointments/${secondaryId}/end-drafts`,'POST',{
      effectiveDate:'2030-02-02',basis:'Повторный проект завершения'})).status,409);
    assert.equal((await mutate('hr',`/personnel-change-drafts/${endDraftId}/submit`,'POST',{})).status,200);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${endDraftId}/manager-decision`,'POST',{
      decision:'approve'})).status,200);
    const endApproved=await mutate('director',`/personnel-change-drafts/${endDraftId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-СОВМ-1',orderDate:'2030-01-20'});
    assert.equal(endApproved.status,200);
    const endApprovedBody=await endApproved.json() as {status:string;changeType:string;effectiveDate:string};
    assert.deepEqual([endApprovedBody.status,endApprovedBody.changeType,endApprovedBody.effectiveDate],
      ['approved','end_secondary','2030-02-01']);
    const beforeEnd=await pool.query<{status:string}>('SELECT status FROM appointments WHERE id=$1',[secondaryId]);
    assert.equal(beforeEnd.rows[0]?.status,'active');
    await app.get(ApprovalService).applyDue('2030-02-01');
    await app.get(ApprovalService).applyDue('2030-02-01');
    const endedAppointments=await pool.query<{id:string;kind:string;status:string;effective_to:string|null}>(
      'SELECT id,kind,status,effective_to::text FROM appointments WHERE employee_id=$1 ORDER BY kind',[employeeId]);
    assert.equal(endedAppointments.rows.find((item)=>item.kind==='primary')?.status,'active');
    assert.deepEqual(endedAppointments.rows.find((item)=>item.kind==='secondary'),
      {id:secondaryId,kind:'secondary',status:'ended',effective_to:'2030-02-01'});
    assert.equal(((await (await get('hr',`/employees/${employeeId}`)).json()) as {employee:{status:string}}).employee.status,'active');
    const endEvents=await pool.query<{count:string}>(`SELECT count(*)::text AS count FROM personnel_audit_events
      WHERE draft_id=$1 AND event_type='secondary_end_applied'`,[endDraftId]);
    assert.equal(Number(endEvents.rows[0]?.count),1);
    const endedHistory=await get('hr',`/employees/${employeeId}/appointments/as-of?date=2030-02-02`);
    const endedHistoryBody=await endedHistory.json() as {items:Array<{kind:string;positionId:string}>;totalFte:number};
    assert.deepEqual(endedHistoryBody.items.map((item)=>[item.kind,item.positionId]),[['primary','quality-engineer']]);
    assert.equal(endedHistoryBody.totalFte,1);

    // A primary transfer keeps the current appointment active until the approved date.
    assert.equal((await mutate('manager',`/employees/${employeeId}/appointments/${primaryId}/transfer-drafts`,'POST',{
      positionId:'technical-director',fte:1,effectiveDate:'2030-03-01',basis:'Перевод в техническое руководство'})).status,403);
    assert.equal((await mutate('hr',`/employees/${employeeId}/appointments/${secondaryId}/transfer-drafts`,'POST',{
      positionId:'technical-director',fte:1,effectiveDate:'2030-03-01',basis:'Ошибочная попытка перевода совмещения'})).status,400);
    assert.equal((await mutate('hr',`/employees/${employeeId}/appointments/${primaryId}/transfer-drafts`,'POST',{
      positionId:'quality-engineer',fte:1,effectiveDate:'2030-03-01',basis:'Перевод без изменения условий'})).status,400);
    const transferCreated=await mutate('hr',`/employees/${employeeId}/appointments/${primaryId}/transfer-drafts`,'POST',{
      positionId:'technical-director',fte:1,effectiveDate:'2030-03-01',basis:'Перевод в техническое руководство'});
    assert.equal(transferCreated.status,201);
    const {draftId:transferDraftId}=await transferCreated.json() as {draftId:string};
    assert.equal((await mutate('hr',`/employees/${employeeId}/appointments/${primaryId}/transfer-drafts`,'POST',{
      positionId:'government-relations',fte:1,effectiveDate:'2030-03-02',basis:'Повторный проект перевода'})).status,409);
    const transferDetail=await get('hr',`/personnel-change-drafts/${transferDraftId}`);
    const transferDetailBody=await transferDetail.json() as {changeType:string;targetAppointmentId:string;
      assignments:Array<{id:string;positionName:string;status:string}>};
    assert.equal(transferDetailBody.changeType,'transfer_primary');
    assert.equal(transferDetailBody.targetAppointmentId,primaryId);
    assert.deepEqual(transferDetailBody.assignments.map((item)=>[item.positionName,item.status]),[
      ['Инженер по техническому контролю качества','active'],['Технический директор','planned'],
    ]);
    assert.equal((await mutate('hr',`/personnel-change-drafts/${transferDraftId}/submit`,'POST',{})).status,200);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${transferDraftId}/manager-decision`,'POST',{
      decision:'approve'})).status,200);
    const transferApproved=await mutate('director',`/personnel-change-drafts/${transferDraftId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-ПЕР-1',orderDate:'2030-02-20'});
    assert.equal(transferApproved.status,200);
    const beforeTransfer=await pool.query<{status:string}>('SELECT status FROM appointments WHERE id=$1',[primaryId]);
    assert.equal(beforeTransfer.rows[0]?.status,'active');
    await app.get(ApprovalService).applyDue('2030-03-01');
    await app.get(ApprovalService).applyDue('2030-03-01');
    const transferredPrimaries=await pool.query<{id:string;position_id:string;status:string;effective_to:string|null}>(
      `SELECT id,position_id,status,effective_to::text FROM appointments
       WHERE employee_id=$1 AND kind='primary' ORDER BY effective_from,id`,[employeeId]);
    assert.deepEqual(transferredPrimaries.rows,[
      {id:primaryId,position_id:'quality-engineer',status:'ended',effective_to:'2030-03-01'},
      {id:transferredPrimaries.rows[1]!.id,position_id:'technical-director',status:'active',effective_to:null},
    ]);
    assert.equal(((await (await get('hr',`/employees/${employeeId}`)).json()) as {employee:{status:string}}).employee.status,'active');
    const employeeRegister=await (await get('hr','/employees?limit=100&offset=0')).json() as {
      items:Array<{id:string;primaryPositionName:string|null;totalFte:number;secondaryCount:number}>};
    const registerRow=employeeRegister.items.find((item)=>item.id===employeeId)!;
    assert.deepEqual([registerRow.primaryPositionName,registerRow.totalFte,registerRow.secondaryCount],
      ['Технический директор',1,0]);
    const transferEvents=await pool.query<{count:string}>(`SELECT count(*)::text AS count FROM personnel_audit_events
      WHERE draft_id=$1 AND event_type='primary_transfer_applied'`,[transferDraftId]);
    assert.equal(Number(transferEvents.rows[0]?.count),1);
    const transferDayHistory=await get('hr',`/employees/${employeeId}/appointments/as-of?date=2030-03-01`);
    const transferDayBody=await transferDayHistory.json() as {items:Array<{kind:string;positionId:string}>;totalFte:number};
    assert.deepEqual(transferDayBody.items.map((item)=>[item.kind,item.positionId]),[['primary','technical-director']]);
    assert.equal(transferDayBody.totalFte,1);

    // A backdated order changes effective history without rewriting what the system knew before approval.
    const retroHire=await mutate('hr','/personnel-change-drafts','POST',{
      type:'hire',employee:{lastName:'История',firstName:'Ретро',birthDate:'1991-04-03',
        inn:String(Math.floor(Math.random()*1e12)).padStart(12,'0')},assignments:[
        {kind:'primary',positionId:'quality-engineer',fte:1,effectiveFrom:'2024-01-01'},
      ],basis:'Приём для проверки двух временных осей'});
    assert.equal(retroHire.status,201,await retroHire.clone().text());
    const {draftId:retroHireId,employeeId:retroEmployeeId}=await retroHire.json() as {draftId:string;employeeId:string};
    assert.equal((await mutate('hr',`/personnel-change-drafts/${retroHireId}/submit`,'POST',{})).status,200);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${retroHireId}/manager-decision`,'POST',{
      decision:'approve'})).status,200);
    assert.equal((await mutate('director',`/personnel-change-drafts/${retroHireId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-РЕТРО-ПРИЁМ',orderDate:'2024-01-01'})).status,200);
    const retroPrimary=(await pool.query<{id:string}>(`SELECT id FROM appointments WHERE employee_id=$1
      AND kind='primary' AND status='active'`,[retroEmployeeId])).rows[0]!.id;
    const retroTransfer=await mutate('hr',`/employees/${retroEmployeeId}/appointments/${retroPrimary}/transfer-drafts`,'POST',{
      positionId:'technical-director',fte:1,effectiveDate:'2025-06-01',basis:'Приказ о переводе задним числом'});
    assert.equal(retroTransfer.status,201,await retroTransfer.clone().text());
    const {draftId:retroTransferId}=await retroTransfer.json() as {draftId:string};
    assert.equal((await mutate('hr',`/personnel-change-drafts/${retroTransferId}/submit`,'POST',{})).status,200);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${retroTransferId}/manager-decision`,'POST',{
      decision:'approve'})).status,200);
    const knownBeforeApproval=(await pool.query<{recorded_at:Date}>('SELECT clock_timestamp() AS recorded_at')).rows[0]!.recorded_at;
    assert.equal((await mutate('director',`/personnel-change-drafts/${retroTransferId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-РЕТРО-ПЕР',orderDate:'2026-11-22'})).status,200);
    const recordedQuery=`date=2025-07-01&recordedAt=${encodeURIComponent(knownBeforeApproval.toISOString())}`;
    assert.equal((await get('hr',`/employees/${retroEmployeeId}/appointments/as-of?${recordedQuery}`)).status,403);
    const historyBeforeApproval=await get('admin',`/employees/${retroEmployeeId}/appointments/as-of?${recordedQuery}`);
    assert.equal(historyBeforeApproval.status,200,await historyBeforeApproval.clone().text());
    const historyBeforeBody=await historyBeforeApproval.json() as {recordedAt:string;items:Array<{positionId:string}>};
    assert.equal(historyBeforeBody.recordedAt,knownBeforeApproval.toISOString());
    assert.deepEqual(historyBeforeBody.items.map((item)=>item.positionId),['quality-engineer']);
    const historyAfterApproval=await get('admin',`/employees/${retroEmployeeId}/appointments/as-of?date=2025-07-01`);
    assert.equal(historyAfterApproval.status,200);
    assert.deepEqual(((await historyAfterApproval.json()) as {items:Array<{positionId:string}>}).items
      .map((item)=>item.positionId),['technical-director']);
    const preservedStates=await pool.query<{status:string;effective_to:string|null;recorded_by_draft_id:string}>(
      `SELECT status,effective_to::text,recorded_by_draft_id::text FROM appointment_state_events
       WHERE appointment_id=$1 AND status IN ('active','ended') ORDER BY event_id`,[retroPrimary]);
    assert.equal(preservedStates.rows.some((state)=>state.status==='active' && state.effective_to===null),true);
    assert.equal(preservedStates.rows.some((state)=>state.status==='ended' && state.effective_to==='2025-06-01'
      && state.recorded_by_draft_id===retroTransferId),true);

    // A proposed destination never grants employee-card access, and a final rejection cancels the proposal.
    const transferredPrimaryId=transferredPrimaries.rows[1]!.id;
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,403);
    assert.equal((await get('manager',`/employees/${employeeId}/appointments/as-of?date=2030-03-01`)).status,403);
    const rejectedTransfer=await mutate('hr',
      `/employees/${employeeId}/appointments/${transferredPrimaryId}/transfer-drafts`,'POST',{
        positionId:'government-relations',fte:1,effectiveDate:'2030-04-01',basis:'Проект перевода для проверки отказа'});
    assert.equal(rejectedTransfer.status,201);
    const {draftId:rejectedTransferId}=await rejectedTransfer.json() as {draftId:string};
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,403);
    assert.equal((await get('manager',`/employees/${employeeId}/documents`)).status,403);
    assert.equal((await mutate('hr',`/personnel-change-drafts/${rejectedTransferId}/submit`,'POST',{})).status,200);
    assert.equal((await get('manager',`/personnel-change-drafts/${rejectedTransferId}`)).status,200);
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,403);
    assert.equal((await get('manager',`/employees/${employeeId}/documents`)).status,403);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${rejectedTransferId}/manager-decision`,'POST',{
      decision:'reject',reason:'Перевод не согласован руководителем'})).status,200);
    assert.equal((await mutate('director',`/personnel-change-drafts/${rejectedTransferId}/director-decision`,'POST',{
      decision:'reject',reason:'Окончательный отказ в переводе'})).status,200);
    const cancelledProposal=await pool.query<{status:string}>(
      `SELECT status FROM appointments WHERE draft_id=$1 AND kind='primary'`,[rejectedTransferId]);
    assert.equal(cancelledProposal.rows[0]?.status,'cancelled');
    assert.equal((await get('manager',`/employees/${employeeId}`)).status,403);
    assert.equal((await get('manager',`/employees/${employeeId}/documents`)).status,403);
    const correctedTransfer=await mutate('hr',
      `/employees/${employeeId}/appointments/${transferredPrimaryId}/transfer-drafts`,'POST',{
        positionId:'government-relations',fte:.75,effectiveDate:'2030-04-15',basis:'Исправленный проект перевода'});
    assert.equal(correctedTransfer.status,201);
    assert.equal((await mutate('hr',`/employees/${employeeId}/termination-drafts`,'POST',{
      effectiveDate:'2030-05-31',basis:'Нельзя уволить при открытом переводе'})).status,409);

    // An intermediate rejection is recorded, but only the director can make the final rejection.
    assert.equal((await mutate('admin','/access/managers/first-deputy','PUT',{
      userId:ids.manager,reason:'Проверка отклонения проекта'})).status,200);
    const rejectedInput={...draftInput,employee:{...draftInput.employee,
      inn:String(Math.floor(Math.random()*1e12)).padStart(12,'0'),firstName:'Отклонение'}};
    const secondCreated=await mutate('hr','/personnel-change-drafts','POST',rejectedInput);
    assert.equal(secondCreated.status,201,await secondCreated.clone().text());
    const {draftId:secondId,employeeId:secondEmployeeId}=await secondCreated.json() as {draftId:string;employeeId:string};
    assert.equal((await mutate('hr',`/personnel-change-drafts/${secondId}/submit`,'POST',{})).status,200);
    // A read policy cannot remove the director's mandatory final-decision record.
    const directorDeny=await mutate('admin','/access/policies','PUT',{
      subjectType:'user',subjectId:ids.director,category:'work',effect:'deny',scope:'company',
      reason:'Проверка обязательного решения директора'});
    assert.equal(directorDeny.status,200);
    directorDenyId=((await directorDeny.json()) as {id:string}).id;
    assert.equal((await get('director',`/employees/${secondEmployeeId}`)).status,403);
    assert.equal((await get('director',`/personnel-change-drafts/${secondId}`)).status,200);
    const managerRejected=await mutate('manager',`/personnel-change-drafts/${secondId}/manager-decision`,'POST',{
      decision:'reject',reason:'Не соответствует плану подразделения'});
    assert.equal(managerRejected.status,200);
    const intermediate=await managerRejected.json() as {status:string;readyForDirector:boolean;
      managerApprovals:Array<{reason:string|null}>};
    assert.equal(intermediate.status,'pending_approval');
    assert.equal(intermediate.readyForDirector,true);
    assert.equal(intermediate.managerApprovals[0]?.reason,'Не соответствует плану подразделения');
    assert.equal((await mutate('director',`/personnel-change-drafts/${secondId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-2',orderDate:'2029-12-02'})).status,409);
    const finalRejection=await mutate('director',`/personnel-change-drafts/${secondId}/director-decision`,'POST',{
      decision:'reject',reason:'Окончательный отказ после заключения руководителя'});
    assert.equal(finalRejection.status,200);
    assert.equal(((await finalRejection.json()) as {status:string}).status,'rejected');
    assert.equal((await mutate('admin',`/access/policies/${directorDenyId}`,'DELETE',{
      reason:'Проверка обязательного решения завершена'})).status,204);

    // Termination closes every current assignment, cancels a future one and revokes a linked login.
    const terminationHire=await mutate('hr','/personnel-change-drafts','POST',{
      ...draftInput,employee:{...draftInput.employee,firstName:'Увольнение',
        inn:String(Math.floor(Math.random()*1e12)).padStart(12,'0')},assignments:[
        {kind:'primary',positionId:'quality-engineer',fte:1,effectiveFrom:'2030-01-01'},
        {kind:'secondary',positionId:'technical-docs-engineer',fte:.4,effectiveFrom:'2030-01-01'},
        {kind:'secondary',positionId:'government-relations',fte:.3,effectiveFrom:'2030-01-01'},
        {kind:'secondary',positionId:'technical-director',fte:.2,effectiveFrom:'2030-06-01'},
      ],basis:'Приём для проверки увольнения'});
    assert.equal(terminationHire.status,201,await terminationHire.clone().text());
    const {draftId:hireToTerminate,employeeId:terminatingEmployee}=await terminationHire.json() as {
      draftId:string;employeeId:string};
    assert.equal((await mutate('hr',`/personnel-change-drafts/${hireToTerminate}/submit`,'POST',{})).status,200);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${hireToTerminate}/manager-decision`,'POST',{
      decision:'approve'})).status,200);
    assert.equal((await mutate('director',`/personnel-change-drafts/${hireToTerminate}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-ПРИЁМ-УВ',orderDate:'2029-12-01'})).status,200);
    await app.get(ApprovalService).applyDue('2030-01-01');
    const activePrimary=(await pool.query<{id:string}>(`SELECT id FROM appointments WHERE employee_id=$1
      AND kind='primary' AND status='active'`,[terminatingEmployee])).rows[0]!.id;
    const activeSecondary=(await pool.query<{id:string}>(`SELECT id FROM appointments WHERE employee_id=$1
      AND kind='secondary' AND status='active' LIMIT 1`,[terminatingEmployee])).rows[0]!.id;
    assert.equal((await mutate('manager',`/employees/${terminatingEmployee}/termination-drafts`,'POST',{
      effectiveDate:'2030-05-31',basis:'Не кадровик'})).status,403);
    const terminationCreated=await mutate('hr',`/employees/${terminatingEmployee}/termination-drafts`,'POST',{
      effectiveDate:'2030-05-31',basis:'Завершение трудовых отношений'});
    assert.equal(terminationCreated.status,201,await terminationCreated.clone().text());
    const {draftId:terminationId}=await terminationCreated.json() as {draftId:string};
    hrTerminationDenyId=randomUUID();
    await pool.query(`INSERT INTO access_policies
      (id,subject_type,subject_id,category,effect,scope,unit_id) VALUES ($1,'user',$2,'work','deny','unit','first-deputy')`,
    [hrTerminationDenyId,ids.hr]);
    assert.equal((await mutate('hr',`/employees/${terminatingEmployee}/termination-drafts`,'POST',{
      effectiveDate:'2030-05-31',basis:'Недоступный повторный проект'})).status,403);
    await pool.query('DELETE FROM access_policies WHERE id=$1',[hrTerminationDenyId]);
    hrTerminationDenyId=undefined;
    assert.equal((await mutate('hr',`/employees/${terminatingEmployee}/termination-drafts`,'POST',{
      effectiveDate:'2030-05-31',basis:'Повторный проект увольнения'})).status,409);
    assert.equal((await mutate('hr',`/employees/${terminatingEmployee}/appointments/${activePrimary}/transfer-drafts`,'POST',{
      positionId:'technical-director',fte:1,effectiveDate:'2030-05-01',basis:'Конфликт с увольнением'})).status,409);
    assert.equal((await mutate('hr',`/employees/${terminatingEmployee}/appointments/${activeSecondary}/end-drafts`,'POST',{
      effectiveDate:'2030-05-01',basis:'Конфликт с увольнением'})).status,409);
    const terminationDetail=await get('hr',`/personnel-change-drafts/${terminationId}`);
    assert.equal(terminationDetail.status,200);
    assert.deepEqual(((await terminationDetail.json()) as {changeType:string;assignments:unknown[]}).assignments.length,4);
    const scheduled=await pool.query<{effective_at:string}>(`SELECT to_char(effective_at AT TIME ZONE 'Asia/Dushanbe',
      'YYYY-MM-DD HH24:MI:SS') AS effective_at FROM personnel_change_drafts WHERE id=$1`,[terminationId]);
    assert.equal(scheduled.rows[0]?.effective_at,'2030-05-31 23:59:59');
    assert.equal((await mutate('hr',`/personnel-change-drafts/${terminationId}/submit`,'POST',{})).status,200);
    assert.equal((await mutate('director',`/personnel-change-drafts/${terminationId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-УВ-1',orderDate:'2030-05-01'})).status,409);
    assert.equal((await mutate('manager',`/personnel-change-drafts/${terminationId}/manager-decision`,'POST',{
      decision:'approve'})).status,200);
    assert.equal((await mutate('director',`/personnel-change-drafts/${terminationId}/director-decision`,'POST',{
      decision:'approve',orderNumber:'ТЕСТ-УВ-1',orderDate:'2030-05-01'})).status,200);
    await pool.query('UPDATE users SET employee_id=$1 WHERE id=$2',[terminatingEmployee,ids.admin]);
    await app.get(ApprovalService).applyDue('2030-05-31T23:59:58+05:00');
    assert.equal(((await (await get('hr',`/employees/${terminatingEmployee}`)).json()) as {
      employee:{status:string}}).employee.status,'active');
    assert.equal((await get('admin','/auth/session')).status,200);
    await app.get(ApprovalService).applyDue('2030-05-31T23:59:59+05:00');
    await app.get(ApprovalService).applyDue('2030-05-31T23:59:59+05:00');
    const terminated=(await pool.query<{status:string;effective_to:string|null}>(
      'SELECT status,effective_to::text FROM appointments WHERE employee_id=$1 ORDER BY id',
      [terminatingEmployee])).rows;
    assert.equal(terminated.filter((a)=>a.status==='ended' && a.effective_to==='2030-05-31').length,3);
    assert.equal(terminated.filter((a)=>a.status==='cancelled').length,1);
    assert.equal(((await (await get('hr',`/employees/${terminatingEmployee}`)).json()) as {
      employee:{status:string}}).employee.status,'terminated');
    assert.equal((await get('manager',`/employees/${terminatingEmployee}`)).status,403);
    managerTerminationAllowId=randomUUID();
    await pool.query(`INSERT INTO access_policies
      (id,subject_type,subject_id,category,effect,scope,unit_id) VALUES ($1,'user',$2,'work','allow','unit','first-deputy')`,
    [managerTerminationAllowId,ids.manager]);
    assert.equal((await get('manager',`/employees/${terminatingEmployee}`)).status,200);
    await pool.query('DELETE FROM access_policies WHERE id=$1',[managerTerminationAllowId]);
    managerTerminationAllowId=undefined;
    assert.equal((await get('admin','/auth/session')).status,401);
    const terminationAudit=await pool.query<{count:string}>(`SELECT count(*)::text AS count
      FROM personnel_audit_events WHERE draft_id=$1 AND event_type='employee_termination_applied'`,[terminationId]);
    assert.equal(Number(terminationAudit.rows[0]!.count),1);
    await app.get(ApprovalService).applyDue('2030-06-02');
    assert.equal((await pool.query<{status:string}>(`SELECT status FROM appointments
      WHERE employee_id=$1 AND effective_from='2030-06-01'`,[terminatingEmployee])).rows[0]!.status,'cancelled');
  } finally {
    await app?.close();
    const all=Object.values(ids);
    await pool.query('DELETE FROM access_audit_events WHERE actor_id=ANY($1::uuid[])',[all]);
    await pool.query('DELETE FROM access_policies WHERE subject_type=$1 AND subject_id=$2',['user',ids.hr]);
    if (hrTerminationDenyId) await pool.query('DELETE FROM access_policies WHERE id=$1',[hrTerminationDenyId]);
    if (managerTerminationAllowId) await pool.query('DELETE FROM access_policies WHERE id=$1',[managerTerminationAllowId]);
    if (directorDenyId) await pool.query('DELETE FROM access_policies WHERE id=$1',[directorDenyId]);
    await pool.query('DELETE FROM approval_managers WHERE updated_by=$1',[ids.admin]);
    await pool.query('DELETE FROM draft_manager_reviews WHERE draft_id IN (SELECT id FROM personnel_change_drafts WHERE created_by=$1)',[ids.hr]);
    await pool.query('DELETE FROM personnel_audit_events WHERE draft_id IN (SELECT id FROM personnel_change_drafts WHERE created_by=$1)',[ids.hr]);
    const cleanupClient=await pool.connect();
    try {
      await cleanupClient.query('BEGIN');
      await cleanupClient.query('SET CONSTRAINTS personnel_change_drafts_target_appointment_id_fkey DEFERRED');
      await cleanupClient.query(`DELETE FROM appointments WHERE draft_id IN
        (SELECT id FROM personnel_change_drafts WHERE created_by=$1 AND type='transfer_primary')`,[ids.hr]);
      await cleanupClient.query("DELETE FROM personnel_change_drafts WHERE created_by=$1 AND type IN ('end_secondary','transfer_primary')",[ids.hr]);
      await cleanupClient.query('DELETE FROM appointments WHERE created_by=$1',[ids.hr]);
      await cleanupClient.query('DELETE FROM personnel_change_drafts WHERE created_by=$1',[ids.hr]);
      await cleanupClient.query('COMMIT');
    } catch (error) {
      await cleanupClient.query('ROLLBACK');
      throw error;
    } finally {
      cleanupClient.release();
    }
    await pool.query('DELETE FROM employees WHERE created_by=$1',[ids.hr]);
    await pool.query('DELETE FROM auth_audit_events WHERE user_id=ANY($1::uuid[])',[all]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[all]);
    await pool.end();
  }
});
