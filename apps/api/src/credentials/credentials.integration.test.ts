import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { ApprovalService } from '../approvals/approval.service';
import { getConfig } from '../config';
import { PrintArtifactCleanupService } from './print-artifact-cleanup.service';
import { HeadManagerFixture } from '../test/head-manager-fixture';

test('contract approval, ID card, InDesign print result and termination cascade work end to end',async(context)=>{
  const config=getConfig();
  if (config.appEnv!=='local' || !['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const ids={hr:randomUUID(),manager:randomUUID(),director:randomUUID()};
  const tokens={hr:randomBytes(32).toString('hex'),manager:randomBytes(32).toString('hex'),director:randomBytes(32).toString('hex')};
  const agentId=`test-agent-${randomUUID()}`;const agentToken=randomBytes(32).toString('base64url');
  const fingerprint=randomBytes(32).toString('hex');const templateId=`test-template-${randomUUID()}`;
  const headManagers=new HeadManagerFixture(pool);
  let employeeId:string|undefined;let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  let renderedJobId:string|undefined;
  let photoDocumentId:string|undefined;let photoStorageName:string|undefined;
  try {
    for (const [key,role] of [['hr','hr_specialist'],['manager','department_manager'],['director','general_director']] as const) {
      await pool.query(`INSERT INTO users (id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[ids[key],`credential-${ids[key]}@example.invalid`,key,role]);
      await pool.query(`INSERT INTO sessions (token_hash,user_id,expires_at,reauthenticated_at)
        VALUES ($1,$2,now()+interval '1 hour',now())`,[createHash('sha256').update(tokens[key]).digest('hex'),ids[key]]);
    }
    await headManagers.assign('first-deputy',ids.manager,ids.hr);
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1`;const csrf=(key:keyof typeof ids)=>createHmac('sha256',config.csrfKey)
      .update(`csrf:${tokens[key]}`).digest('hex');
    const mutate=(key:keyof typeof ids,path:string,body:unknown)=>fetch(`${base}${path}`,{method:'POST',headers:{
      Cookie:`ttl_hr_session=${tokens[key]}`,Origin:config.appOrigin,'X-CSRF-Token':csrf(key),'Content-Type':'application/json'},
    body:JSON.stringify(body)});
    const get=(key:keyof typeof ids,path:string)=>fetch(`${base}${path}`,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}});
    const decide=async(draftId:string,order:string)=>{
      assert.equal((await mutate('hr',`/personnel-change-drafts/${draftId}/submit`,{})).status,200);
      assert.equal((await mutate('manager',`/personnel-change-drafts/${draftId}/manager-decision`,{decision:'approve'})).status,200);
      const final=await mutate('director',`/personnel-change-drafts/${draftId}/director-decision`,{
        decision:'approve',orderNumber:order,orderDate:'2033-12-01'});
      assert.equal(final.status,200,await final.clone().text());
    };

    const hire=await mutate('hr','/personnel-change-drafts',{type:'hire',employee:{lastName:'Тестов',firstName:'Печатник',
      birthDate:'1990-01-01',inn:String(Math.floor(Math.random()*1e12)).padStart(12,'0')},assignments:[{
        kind:'primary',positionId:'quality-engineer',fte:1,effectiveFrom:'2034-01-01'}],basis:'Сквозная проверка'});
    assert.equal(hire.status,201,await hire.clone().text());
    const hireBody=await hire.json() as {draftId:string;employeeId:string};employeeId=hireBody.employeeId;
    const candidateCards=await get('hr',`/employees/${employeeId}/id-cards`);
    assert.equal(candidateCards.status,200,await candidateCards.clone().text());
    assert.deepEqual((await candidateCards.json()) as {items:unknown[]},{items:[]});
    const prematureCard=await mutate('hr',`/employees/${employeeId}/id-cards`,{employeeCode:`T-${randomUUID()}`,
      issueDate:'2033-12-01',validUntil:'2034-12-01',fullNameTg:'Санҷиш Номзад',
      positionTg:'Муҳандиси назорати сифат',departmentTg:'Муовини якуми директори генералӣ'});
    assert.equal(prematureCard.status,409,await prematureCard.clone().text());
    await decide(hireBody.draftId,'ТЕСТ-ПРИЁМ');await app.get(ApprovalService).applyDue('2034-01-01');

    const contract=await mutate('hr',`/employees/${employeeId}/contract-drafts`,{number:`TEST-${randomUUID()}`,
      type:'permanent',signedAt:'2033-12-20',effectiveFrom:'2034-02-01',basis:'Трудовой договор'});
    assert.equal(contract.status,201,await contract.clone().text());const contractDraft=(await contract.json()) as {draftId:string};
    await decide(contractDraft.draftId,'ТЕСТ-ДОГОВОР');await app.get(ApprovalService).applyDue('2034-02-01');
    const contracts=await get('hr',`/employees/${employeeId}/contracts`);assert.equal(contracts.status,200);
    assert.equal(((await contracts.json()) as {items:Array<{status:string}>}).items[0]?.status,'active');

    const cardResponse=await mutate('hr',`/employees/${employeeId}/id-cards`,{employeeCode:`T-${randomUUID()}`,
      issueDate:'2034-02-01',validUntil:'2035-02-01',fullNameTg:'Санҷиш Чопгар',
      positionTg:'Муҳандиси назорати сифат',departmentTg:'Муовини якуми директори генералӣ'});
    assert.equal(cardResponse.status,201,await cardResponse.clone().text());const card=(await cardResponse.json()) as {id:string};
    const published=await mutate('hr',`/id-cards/${card.id}/publish`,{});assert.equal(published.status,200,await published.clone().text());
    const publishedBody=await published.json() as {publicUrl:string};assert.ok(publishedBody.publicUrl);
    const publicPath=new URL(publishedBody.publicUrl).pathname;
    const publicBeforeConsent=await fetch(`${new URL(base).origin}${publicPath}`);
    assert.equal(publicBeforeConsent.status,200);
    assert.equal(((await publicBeforeConsent.json()) as {photoUrl:string|null}).photoUrl,null);
    const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    photoDocumentId=randomUUID();photoStorageName=randomUUID();
    await mkdir(join(config.privateDocumentRoot,'clean'),{recursive:true});
    await writeFile(join(config.privateDocumentRoot,'clean',photoStorageName),photo,{flag:'wx'});
    await pool.query(`INSERT INTO employee_documents
      (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,uploaded_by,scanned_at)
      VALUES ($1,$2,'photo','photo.png','image/png',$3,$4,$5,'clean',$6,now())`,
    [photoDocumentId,employeeId,photo.length,createHash('sha256').update(photo).digest('hex'),photoStorageName,ids.hr]);
    const consentBefore=await get('hr',`/employees/${employeeId}/photo-consent`);
    assert.equal(consentBefore.status,200,await consentBefore.clone().text());
    assert.partialDeepStrictEqual((await consentBefore.json()) as {active:boolean;hasPublishablePhoto:boolean},
      {active:false,hasPublishablePhoto:true});
    const granted=await mutate('hr',`/employees/${employeeId}/photo-consent`,{
      decision:'grant',basis:'Письменное согласие сотрудника для сквозной проверки'});
    assert.equal(granted.status,200,await granted.clone().text());
    assert.equal(((await granted.json()) as {active:boolean}).active,true);
    const publicWithConsent=await fetch(`${new URL(base).origin}${publicPath}`);
    assert.equal(publicWithConsent.status,200);
    const publicPhotoPath=new URL(((await publicWithConsent.json()) as {photoUrl:string}).photoUrl).pathname;
    const publicPhoto=await fetch(`${new URL(base).origin}${publicPhotoPath}`);
    assert.equal(publicPhoto.status,200,await publicPhoto.clone().text());
    assert.deepEqual(Buffer.from(await publicPhoto.arrayBuffer()),photo);
    await pool.query(`INSERT INTO credential_templates (id,sha256,version,pdf_preset,status,approved_by,approved_at)
      VALUES ($1,$2,'test','TTL HR ID PDF','approved',$3,now())`,[templateId,'a'.repeat(64),ids.director]);
    await pool.query(`INSERT INTO print_agents (id,token_hash,certificate_fingerprint,scopes,token_expires_at)
      VALUES ($1,$2,$3,ARRAY['print.jobs.claim','print.jobs.read_payload','print.jobs.submit_result',
        'print.photos.read_once'],now()+interval '1 hour')`,
    [agentId,createHash('sha256').update(agentToken).digest('hex'),fingerprint]);
    const jobResponse=await mutate('hr','/credential-print-jobs',{cardId:card.id,templateId,copies:1,
      idempotencyKey:`job-${randomUUID()}`});assert.equal(jobResponse.status,201,await jobResponse.clone().text());
    const job=(await jobResponse.json()) as {id:string};renderedJobId=job.id;
    const agentHeaders={Authorization:`Bearer ${agentToken}`,'X-TTL-Agent-ID':agentId,
      'X-TTL-Client-Cert-Verified':'SUCCESS','X-TTL-Client-Cert-Fingerprint':fingerprint};
    await pool.query(`UPDATE print_agents SET scopes=ARRAY['print.jobs.claim','print.jobs.read_payload',
      'print.jobs.submit_result'] WHERE id=$1`,[agentId]);
    const noPhotoNext=await fetch(`${base}/print-agent/jobs/next`,{headers:agentHeaders});
    assert.equal(noPhotoNext.status,200,await noPhotoNext.clone().text());
    assert.equal(((await noPhotoNext.json()) as {job:{photo:unknown}}).job.photo,null);
    await pool.query("UPDATE print_agents SET scopes=array_append(scopes,'print.photos.read_once') WHERE id=$1",[agentId]);
    const next=await fetch(`${base}/print-agent/jobs/next`,{headers:agentHeaders});assert.equal(next.status,200,await next.clone().text());
    const nextBody=await next.json() as {job:{id:string;fields:Record<string,string>;photo:{download_url:string;
      download_token:string;sha256:string;extension:string}|null}};
    assert.equal(nextBody.job.id,job.id);
    assert.equal(nextBody.job.fields['ttl.tg.full_name'],'Санҷиш Чопгар');
    assert.ok(nextBody.job.photo);assert.equal(nextBody.job.photo.extension,'png');
    assert.equal(nextBody.job.photo.sha256,createHash('sha256').update(photo).digest('hex'));
    const agentPhotoPath=new URL(nextBody.job.photo.download_url).pathname;
    const photoHeaders={...agentHeaders,'X-TTL-Photo-Token':nextBody.job.photo.download_token};
    const agentPhoto=await fetch(`${new URL(base).origin}${agentPhotoPath}`,{headers:photoHeaders});
    assert.equal(agentPhoto.status,200,await agentPhoto.clone().text());
    assert.deepEqual(Buffer.from(await agentPhoto.arrayBuffer()),photo);
    assert.equal((await fetch(`${new URL(base).origin}${agentPhotoPath}`,{headers:photoHeaders})).status,404);
    const resumed=await fetch(`${base}/print-agent/jobs/next`,{headers:agentHeaders});
    assert.equal(resumed.status,200,await resumed.clone().text());
    assert.equal(((await resumed.json()) as {job:{photo:unknown}}).job.photo,null);
    const revokedConsent=await mutate('hr',`/employees/${employeeId}/photo-consent`,{
      decision:'revoke',basis:'Отзыв согласия в сквозной проверке'});
    assert.equal(revokedConsent.status,200,await revokedConsent.clone().text());
    assert.equal(((await revokedConsent.json()) as {active:boolean}).active,false);
    assert.equal((await fetch(`${new URL(base).origin}${publicPhotoPath}`)).status,404);
    const publicAfterRevoke=await fetch(`${new URL(base).origin}${publicPath}`);
    assert.equal(((await publicAfterRevoke.json()) as {photoUrl:string|null}).photoUrl,null);
    const rendering=await fetch(`${base}/print-agent/jobs/${job.id}/rendering`,{method:'POST',headers:agentHeaders});
    assert.equal(rendering.status,200,await rendering.clone().text());
    assert.equal(((await rendering.json()) as {status:string}).status,'rendering');
    assert.equal((await pool.query<{status:string}>('SELECT status FROM credential_print_jobs WHERE id=$1',[job.id])).rows[0]!.status,'rendering');
    const pdf=Buffer.from('%PDF-1.7\nTTL TEST\n%%EOF','ascii');const resultForm=new FormData();
    resultForm.append('metadata',new Blob([JSON.stringify({job_id:job.id,status:'pdf_ready',agent_version:'test',
      completed_at:new Date().toISOString(),pdf_sha256:createHash('sha256').update(pdf).digest('hex'),pdf_bytes:pdf.length})],
    {type:'application/json'}),'result.json');resultForm.append('pdf',new Blob([pdf],{type:'application/pdf'}),'credential.pdf');
    const accepted=await fetch(`${base}/print-agent/jobs/${job.id}/result`,{method:'POST',headers:agentHeaders,body:resultForm});
    assert.equal(accepted.status,200,await accepted.clone().text());
    assert.equal(((await (await get('hr',`/credential-print-jobs/${job.id}`)).json()) as {status:string}).status,'pdf_ready');
    const downloaded=await get('hr',`/credential-print-jobs/${job.id}/pdf`);assert.equal(downloaded.status,200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pdf);
    const queue=await get('hr','/credential-print-jobs?status=pdf_ready');assert.equal(queue.status,200);
    assert.ok(((await queue.json()) as {items:Array<{id:string;employeeFullName:string}>}).items
      .some((item)=>item.id===job.id && item.employeeFullName==='Тестов Печатник'));
    const confirmed=await mutate('hr',`/credential-print-jobs/${job.id}/confirm`,{
      printedCopies:1,printerName:'Тестовый принтер',notes:'Проверено в сквозном тесте'});
    assert.equal(confirmed.status,200,await confirmed.clone().text());
    assert.equal(((await confirmed.json()) as {status:string}).status,'operator_confirmed');
    await pool.query("UPDATE credential_print_jobs SET pdf_expires_at=now()-interval '1 minute' WHERE id=$1",[job.id]);
    assert.equal(await app.get(PrintArtifactCleanupService).cleanupExpired(),1);
    assert.equal((await get('hr',`/credential-print-jobs/${job.id}/pdf`)).status,404);
    assert.equal((await pool.query<{pdf_path:string|null}>('SELECT pdf_path FROM credential_print_jobs WHERE id=$1',[job.id])).rows[0]!.pdf_path,null);

    const invalidatedResponse=await mutate('hr','/credential-print-jobs',{cardId:card.id,templateId,copies:1,
      idempotencyKey:`job-${randomUUID()}`});const invalidatedJob=(await invalidatedResponse.json()) as {id:string};
    const invalidatedNext=await fetch(`${base}/print-agent/jobs/next`,{headers:agentHeaders});
    assert.equal(invalidatedNext.status,200,await invalidatedNext.clone().text());
    assert.equal(((await invalidatedNext.json()) as {job:{id:string}}).job.id,invalidatedJob.id);
    await pool.query("UPDATE employee_id_cards SET status='revoked',revoked_at=now(),revoke_reason='Проверка handshake' WHERE id=$1",[card.id]);
    const blockedRendering=await fetch(`${base}/print-agent/jobs/${invalidatedJob.id}/rendering`,{method:'POST',headers:agentHeaders});
    assert.equal(blockedRendering.status,409,await blockedRendering.clone().text());
    assert.equal((await pool.query<{status:string}>('SELECT status FROM credential_print_jobs WHERE id=$1',[invalidatedJob.id])).rows[0]!.status,'cancelled');
    await pool.query("UPDATE employee_id_cards SET status='published',revoked_at=NULL,revoke_reason=NULL WHERE id=$1",[card.id]);

    const rejectedResponse=await mutate('hr','/credential-print-jobs',{cardId:card.id,templateId,copies:2,
      idempotencyKey:`job-${randomUUID()}`});const rejectedJob=(await rejectedResponse.json()) as {id:string};
    await pool.query(`UPDATE credential_print_jobs SET status='pdf_ready',pdf_sha256=$2,pdf_bytes=$3,
      pdf_path=$4,pdf_expires_at=now()+interval '1 hour',completed_at=now() WHERE id=$1`,
    [rejectedJob.id,createHash('sha256').update(pdf).digest('hex'),pdf.length,join(config.privateDocumentRoot,'print-jobs',`${rejectedJob.id}.pdf`)]);
    const rejected=await mutate('hr',`/credential-print-jobs/${rejectedJob.id}/reject`,{reason:'Неверное выравнивание макета'});
    assert.equal(rejected.status,200,await rejected.clone().text());
    assert.equal(((await rejected.json()) as {status:string}).status,'operator_rejected');

    const readyBeforeTerminationResponse=await mutate('hr','/credential-print-jobs',{cardId:card.id,templateId,copies:1,
      idempotencyKey:`job-${randomUUID()}`});const readyBeforeTermination=(await readyBeforeTerminationResponse.json()) as {id:string};
    await pool.query(`UPDATE credential_print_jobs SET status='pdf_ready',pdf_sha256=$2,pdf_bytes=$3,
      pdf_path=$4,pdf_expires_at=now()+interval '1 hour',completed_at=now() WHERE id=$1`,
    [readyBeforeTermination.id,createHash('sha256').update(pdf).digest('hex'),pdf.length,
      join(config.privateDocumentRoot,'print-jobs',`${readyBeforeTermination.id}.pdf`)]);

    const queuedResponse=await mutate('hr','/credential-print-jobs',{cardId:card.id,templateId,copies:1,
      idempotencyKey:`job-${randomUUID()}`});const queued=(await queuedResponse.json()) as {id:string};
    const termination=await mutate('hr',`/employees/${employeeId}/termination-drafts`,{
      effectiveDate:'2034-03-01',basis:'Завершение сквозной проверки'});assert.equal(termination.status,201,await termination.clone().text());
    const terminationId=((await termination.json()) as {draftId:string}).draftId;await decide(terminationId,'ТЕСТ-УВОЛЬНЕНИЕ');
    await app.get(ApprovalService).applyDue('2034-03-01T23:59:59+05:00');
    assert.equal((await pool.query<{status:string}>('SELECT status FROM contracts WHERE employee_id=$1',[employeeId])).rows[0]!.status,'terminated');
    assert.equal((await pool.query<{status:string}>('SELECT status FROM employee_id_cards WHERE id=$1',[card.id])).rows[0]!.status,'revoked');
    assert.equal((await pool.query<{status:string}>('SELECT status FROM credential_print_jobs WHERE id=$1',[queued.id])).rows[0]!.status,'cancelled');
    assert.equal((await pool.query<{status:string}>('SELECT status FROM credential_print_jobs WHERE id=$1',[readyBeforeTermination.id])).rows[0]!.status,'cancelled');
    assert.equal((await get('hr',`/credential-print-jobs/${readyBeforeTermination.id}/pdf`)).status,404);
    assert.equal((await fetch(`${new URL(base).origin}${publicPath}`)).status,404);
  } finally {
    await app?.close();
    if (renderedJobId) await rm(join(config.privateDocumentRoot,'print-jobs',`${renderedJobId}.pdf`),{force:true});
    if (photoStorageName) await rm(join(config.privateDocumentRoot,'clean',photoStorageName),{force:true});
    await pool.query('DELETE FROM credential_audit_events WHERE agent_id=$1 OR actor_user_id=ANY($2::uuid[])',[agentId,Object.values(ids)]);
    await pool.query('DELETE FROM credential_print_jobs WHERE template_id=$1',[templateId]);
    await pool.query('DELETE FROM print_agents WHERE id=$1',[agentId]);
    await pool.query('DELETE FROM credential_templates WHERE id=$1',[templateId]);
    if (employeeId) {
      await pool.query('DELETE FROM employee_photo_consent_events WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM document_audit_events WHERE document_id IN (SELECT id FROM employee_documents WHERE employee_id=$1)',[employeeId]);
      await pool.query('DELETE FROM employee_documents WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM employee_id_cards WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM contracts WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM personnel_change_draft_contracts WHERE draft_id IN (SELECT id FROM personnel_change_drafts WHERE employee_id=$1)',[employeeId]);
      await pool.query('DELETE FROM draft_manager_reviews WHERE draft_id IN (SELECT id FROM personnel_change_drafts WHERE employee_id=$1)',[employeeId]);
      await pool.query('DELETE FROM personnel_audit_events WHERE draft_id IN (SELECT id FROM personnel_change_drafts WHERE employee_id=$1)',[employeeId]);
      await pool.query('DELETE FROM personnel_change_draft_appointments WHERE draft_id IN (SELECT id FROM personnel_change_drafts WHERE employee_id=$1)',[employeeId]);
      await pool.query('DELETE FROM appointments WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM personnel_change_drafts WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM employees WHERE id=$1',[employeeId]);
    }
    await headManagers.cleanup();
    await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[Object.values(ids)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(ids)]);await pool.end();
  }
});
