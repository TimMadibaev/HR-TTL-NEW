import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { employeeDetailSchema, employeeListSchema, findInitialPositionMapping, hireDraftResponseSchema } from '@ttl-hr/contracts';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { encryptSecret, newTotpSecret } from '../auth/crypto';
import { encryptLegacyRows } from './pii.backfill';
import { decryptPii, piiLookup } from './pii.crypto';

test('legacy position catalog resolves an exact approved assignment suggestion',()=>{
  assert.deepEqual(findInitialPositionMapping(' Отдел В2С ','специалист по продажам'),{
    sourceDepartmentKey:'отдел в2с',sourcePositionName:'Специалист по продажам',
    targetPositionId:'legacy-pos-e4f689d12284',targetParentId:'sales',targetPositionName:'Специалист по продажам',
  });
  assert.equal(findInitialPositionMapping('Представительство по Согдийской области',null),null);
  assert.equal(findInitialPositionMapping('Неизвестный отдел','Инженер'),null);
});

test('HR draft enforces roles, identity and 2.0 FTE while appointments stay planned', async (context) => {
  const config = getConfig();
  if (config.appEnv !== 'local' || !['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only'); return;
  }
  const pool = new Pool({ connectionString:config.databaseUrl });
  const hrId=randomUUID(); const adminId=randomUUID();
  const hrToken=randomBytes(32).toString('hex'); const adminToken=randomBytes(32).toString('hex');
  const passwordHash=await argon2.hash(randomBytes(32).toString('hex'),{memoryCost:19_456,timeCost:2});
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
  try {
    for (const [id,role,token] of [[hrId,'hr_specialist',hrToken],[adminId,'platform_admin',adminToken]] as const) {
      await pool.query(`INSERT INTO users (id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,$5,$6)`,[id,`people-${id}@example.invalid`,'People test',role,passwordHash,
          encryptSecret(newTotpSecret(),config.mfaKey)]);
      await pool.query(`INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '20 minutes')`,
        [createHash('sha256').update(token).digest('hex'),id]);
    }
    const migrationClient=await pool.connect();
    try {
      await migrationClient.query('BEGIN');
      const legacyId=randomUUID();
      await migrationClient.query(`INSERT INTO employees
        (id,last_name,first_name,birth_date,inn,passport_series,passport_number,passport_key,name_key,status,created_by)
        VALUES ($1,'Тест','Перенос','1995-05-05','123456789099','AB','123','AB:123','тест перенос','candidate',$2)`,
      [legacyId,hrId]);
      assert.equal(await encryptLegacyRows(migrationClient,config.piiKey),1);
      const migrated=await migrationClient.query<{inn:string|null;passport_series:string|null;passport_number:string|null;
        inn_ciphertext:string;passport_series_ciphertext:string;passport_number_ciphertext:string}>(
        `SELECT inn,passport_series,passport_number,inn_ciphertext,passport_series_ciphertext,
          passport_number_ciphertext FROM employees WHERE id=$1`,[legacyId]);
      assert.equal(migrated.rows[0]?.inn,null);
      assert.equal(migrated.rows[0]?.passport_series,null);
      assert.equal(migrated.rows[0]?.passport_number,null);
      assert.equal(decryptPii(config.piiKey,legacyId,'inn',migrated.rows[0]!.inn_ciphertext),'123456789099');
      assert.equal(decryptPii(config.piiKey,legacyId,'passport_series',migrated.rows[0]!.passport_series_ciphertext),'AB');
      assert.equal(decryptPii(config.piiKey,legacyId,'passport_number',migrated.rows[0]!.passport_number_ciphertext),'123');
    } finally { await migrationClient.query('ROLLBACK'); migrationClient.release(); }
    app=await NestFactory.create(AppModule,{logger:false}); app.setGlobalPrefix('api/v1');
    await app.listen(0,'127.0.0.1'); const base=await app.getUrl();
    const listUrl=`${base}/api/v1/employees`; const draftUrl=`${base}/api/v1/personnel-change-drafts`;
    const csrf=(token:string)=>createHmac('sha256',config.csrfKey).update(`csrf:${token}`).digest('hex');
    const post=(token:string,body:unknown)=>fetch(draftUrl,{method:'POST',headers:{
      'Content-Type':'application/json',Origin:config.appOrigin,Cookie:`ttl_hr_session=${token}`,
      'X-CSRF-Token':csrf(token)},body:JSON.stringify(body)});
    const inn=String(Math.floor(Math.random()*1e12)).padStart(12,'0');
    const passportNumber=String(Math.floor(Math.random()*1e8)).padStart(8,'0');
    const date='2026-12-01';
    const draft={type:'hire',employee:{lastName:'Проверка',firstName:'Сотрудник',birthDate:'1990-01-02',
      inn,passportSeries:'TEST',passportNumber},assignments:[
      {kind:'primary',positionId:'first-deputy',fte:1,effectiveFrom:date},
      {kind:'secondary',positionId:'technical-director',fte:1,effectiveFrom:date,effectiveTo:'2026-12-31'},
      {kind:'secondary',positionId:'ceo-assistant',fte:1,effectiveFrom:'2027-01-01'}],basis:'Интеграционная проверка'};
    assert.equal((await fetch(listUrl)).status,401);
    const existingEmployeeId=randomUUID();
    await pool.query(`INSERT INTO employees
      (id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Действующий','Без назначения','1988-03-04','действующий без назначения','active',$2)`,
    [existingEmployeeId,adminId]);
    const assignmentResponse=await fetch(`${listUrl}/${existingEmployeeId}/primary-assignment-drafts`,{method:'POST',headers:{
      'Content-Type':'application/json',Origin:config.appOrigin,Cookie:`ttl_hr_session=${adminToken}`,
      'X-CSRF-Token':csrf(adminToken)},body:JSON.stringify({positionId:'first-deputy',fte:1,effectiveDate:date,
        basis:'Восстановление основной должности после переноса'})});
    assert.equal(assignmentResponse.status,201,await assignmentResponse.clone().text());
    const assignmentDraft=hireDraftResponseSchema.parse(await assignmentResponse.json());
    const plannedPrimary=await pool.query<{status:string;kind:string;position_id:string}>(
      'SELECT status,kind,position_id FROM appointments WHERE draft_id=$1',[assignmentDraft.draftId]);
    assert.deepEqual(plannedPrimary.rows[0],{status:'planned',kind:'primary',position_id:'first-deputy'});
    assert.equal((await post(hrToken,{...draft,assignments:[...draft.assignments,
      {kind:'secondary',positionId:'ceo-assistant',fte:0.01,effectiveFrom:date}]})).status,400);
    const created=await post(hrToken,draft); assert.equal(created.status,201);
    const result=hireDraftResponseSchema.parse(await created.json());
    const detail=await fetch(`${listUrl}/${result.employeeId}`,{headers:{Cookie:`ttl_hr_session=${hrToken}`}});
    assert.equal(detail.status,200);
    const employee=employeeDetailSchema.parse(await detail.json());
    assert.equal(employee.employee.status,'candidate');
    assert.equal(employee.employee.inn,inn);
    assert.equal(employee.employee.passportSeries,'TEST');
    assert.equal(employee.employee.passportNumber,passportNumber);
    const updated=await fetch(`${listUrl}/${result.employeeId}/profile`,{method:'PATCH',headers:{
      'Content-Type':'application/json',Origin:config.appOrigin,Cookie:`ttl_hr_session=${adminToken}`,
      'X-CSRF-Token':csrf(adminToken)},body:JSON.stringify({reason:'Сверка карточки системным администратором',
        employee:{lastName:'Проверка',firstName:'Сотрудник',middleName:null,birthDate:'1990-01-02',
          inn,passportSeries:'TEST',passportNumber},profile:{lastNameTg:null,firstNameTg:null,middleNameTg:null,
          positionNameTg:null,phoneOffice:null,phoneShort:null,workEmail:'employee@example.invalid',workCity:'Душанбе',
          workOffice:'101',contractUntil:null,personal:{birthPlace:'Душанбе',phoneMobile:null,phoneMobile2:null,
            telegram:null,address:null,maritalStatus:null,children:null},restricted:{sin:null,militaryDuty:null,
            driverLicense:null,badgeIssueDate:null,badgeValidUntil:null}}})});
    assert.equal(updated.status,200,await updated.clone().text());
    const updatedEmployee=employeeDetailSchema.parse(await updated.json());
    assert.equal(updatedEmployee.employee.middleName,null);assert.equal(updatedEmployee.profile.work.office,'101');
    assert.equal(updatedEmployee.actions.updateProfile,true);assert.equal(updatedEmployee.actions.manageDocuments,true);
    const stored=await pool.query<{inn:string|null;passport_series:string|null;passport_number:string|null;
      inn_ciphertext:string|null;inn_lookup:string|null;passport_series_ciphertext:string|null}>(
      `SELECT inn,passport_series,passport_number,inn_ciphertext,inn_lookup,passport_series_ciphertext
        FROM employees WHERE id=$1`,[result.employeeId]);
    assert.equal(stored.rows[0]?.inn,null);
    assert.equal(stored.rows[0]?.passport_series,null);
    assert.equal(stored.rows[0]?.passport_number,null);
    assert.ok(stored.rows[0]?.inn_ciphertext?.startsWith('v1:'));
    assert.notEqual(stored.rows[0]?.inn_lookup,inn);
    assert.ok(stored.rows[0]?.passport_series_ciphertext?.startsWith('v1:'));
    assert.equal(employee.assignments.length,3);
    assert.ok(employee.assignments.every((item)=>item.status==='planned'));
    assert.equal(employee.assignments.reduce((total,item)=>total+item.fte,0),3);
    const photoId=randomUUID();
    await pool.query(`INSERT INTO employee_documents
      (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,uploaded_by)
      VALUES ($1,$2,'photo','directory-photo.png','image/png',1,$3,$4,'clean',$5)`,
    [photoId,result.employeeId,'0'.repeat(64),randomUUID(),adminId]);
    const list=employeeListSchema.parse(await (await fetch(`${listUrl}?limit=100&offset=0`,{
      headers:{Cookie:`ttl_hr_session=${adminToken}`}})).json());
    assert.ok(list.items.length>=1); assert.ok(list.total>=1);
    assert.ok(list.audit.currentWithoutPrimary>=1);
    assert.equal(list.audit.currentWithoutPrimary,list.audit.currentUnassigned+list.audit.currentPendingPrimary);
    const listedEmployee=list.items.find((item)=>item.id===result.employeeId);
    assert.equal(listedEmployee?.totalFte,2);
    assert.equal(listedEmployee?.primaryAssignmentState,'planned');
    assert.deepEqual(listedEmployee?.photo,{documentId:photoId,url:`/api/v1/employees/${result.employeeId}/documents/photo`});
    const missingResponse=await fetch(`${listUrl}?limit=100&offset=0&primary=missing`,{
      headers:{Cookie:`ttl_hr_session=${adminToken}`}});
    assert.equal(missingResponse.status,200);
    const missing=employeeListSchema.parse(await missingResponse.json());
    assert.equal(missing.total,missing.audit.currentWithoutPrimary);
    assert.equal(missing.items.find((item)=>item.id===existingEmployeeId)?.primaryAssignmentState,'planned');
    assert.ok(missing.items.every((item)=>['active','on_leave','suspended'].includes(item.status)
      && item.primaryAssignmentState!=='active'));
    const pending=employeeListSchema.parse(await (await fetch(`${listUrl}?limit=100&offset=0&primary=pending`,{
      headers:{Cookie:`ttl_hr_session=${adminToken}`}})).json());
    assert.equal(pending.total,pending.audit.currentPendingPrimary);
    assert.ok(pending.items.every((item)=>item.primaryAssignmentState==='planned'));
    const unassigned=employeeListSchema.parse(await (await fetch(`${listUrl}?limit=100&offset=0&primary=unassigned`,{
      headers:{Cookie:`ttl_hr_session=${adminToken}`}})).json());
    assert.equal(unassigned.total,unassigned.audit.currentUnassigned);
    assert.ok(unassigned.items.every((item)=>item.primaryAssignmentState==='missing'));
    assert.equal((await fetch(`${listUrl}?primary=invalid`,{
      headers:{Cookie:`ttl_hr_session=${adminToken}`}})).status,400);
    const duplicate=await post(hrToken,{...draft,employee:{...draft.employee,birthDate:'1991-01-02'}});
    assert.equal(duplicate.status,409); assert.equal(((await duplicate.json()) as {code:string}).code,'IDENTITY_DUPLICATE');
    const nameMatch=await post(hrToken,{...draft,employee:{...draft.employee,inn:inn+'1',passportNumber:passportNumber+'1'}});
    assert.equal(nameMatch.status,409); assert.equal(((await nameMatch.json()) as {code:string}).code,'NAME_BIRTH_MATCH');
    const confirmed=await post(hrToken,{...draft,employee:{...draft.employee,inn:inn+'1',passportNumber:passportNumber+'1'},confirmNameBirthMatch:true});
    assert.equal(confirmed.status,201);
    const concurrentInn=String(Math.floor(Math.random()*1e12)).padStart(12,'0');
    const concurrentPassport=String(Math.floor(Math.random()*1e8)).padStart(8,'0');
    const concurrentDraft={...draft,employee:{...draft.employee,lastName:'Конкуренция',inn:concurrentInn,
      passportNumber:concurrentPassport},assignments:[draft.assignments[0]]};
    const concurrentResponses=await Promise.all([post(hrToken,concurrentDraft),post(hrToken,concurrentDraft)]);
    assert.deepEqual(concurrentResponses.map((response)=>response.status).sort(),[201,409]);
    const concurrentCreated=hireDraftResponseSchema.parse(await concurrentResponses.find((response)=>response.status===201)!.json());
    assert.equal(((await concurrentResponses.find((response)=>response.status===409)!.json()) as {code:string}).code,
      'IDENTITY_DUPLICATE');
    const concurrentRows=await pool.query<{employees:string;appointments:string}>(`SELECT
      (SELECT count(*)::text FROM employees WHERE inn_lookup=$1) AS employees,
      (SELECT count(*)::text FROM appointments WHERE employee_id=$2) AS appointments`,
    [piiLookup(config.piiKey,'inn',concurrentInn),concurrentCreated.employeeId]);
    assert.deepEqual(concurrentRows.rows[0],{employees:'1',appointments:'1'});
  } finally {
    await app?.close();
    await pool.query('DELETE FROM access_audit_events WHERE actor_id=ANY($1::uuid[])',[[hrId,adminId]]);
    await pool.query('DELETE FROM document_audit_events WHERE actor_id=ANY($1::uuid[])',[[hrId,adminId]]);
    await pool.query('DELETE FROM employee_documents WHERE uploaded_by=ANY($1::uuid[])',[[hrId,adminId]]);
    await pool.query(`DELETE FROM personnel_audit_events WHERE actor_id=ANY($1::uuid[])`,[[hrId,adminId]]);
    await pool.query(`DELETE FROM appointments WHERE created_by=ANY($1::uuid[])`,[[hrId,adminId]]);
    await pool.query(`DELETE FROM personnel_change_drafts WHERE created_by=ANY($1::uuid[])`,[[hrId,adminId]]);
    await pool.query(`DELETE FROM employees WHERE created_by=ANY($1::uuid[])`,[[hrId,adminId]]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[hrId,adminId]]);
    await pool.end();
  }
});
