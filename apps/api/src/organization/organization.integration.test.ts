import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,createHmac,randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { organizationChangeRequestSchema,organizationTreeSchema,type OrganizationNode } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';

function findNode(id:string,nodes:OrganizationNode[]):OrganizationNode|null{
  for(const node of nodes){if(node.id===id)return node;const nested=findNode(id,node.children);if(nested)return nested;}
  return null;
}

test('archived organization branch blocks new assignments and restoration preserves history',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const hrId=randomUUID(),directorId=randomUUID();
  const renameNodeId=`unit-rename-test-${randomUUID()}`;
  const hrToken=randomBytes(32).toString('hex'),directorToken=randomBytes(32).toString('hex');
  const requestIds:string[]=[];const employeeIds:string[]=[];let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const [id,role,token] of [[hrId,'hr_specialist',hrToken],[directorId,'general_director',directorToken]] as const){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[id,`organization-${id}@example.invalid`,role,role]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at,reauthenticated_at)
        VALUES ($1,$2,now()+interval '1 hour',$3)`,[createHash('sha256').update(token).digest('hex'),id,
        role==='general_director'?new Date():null]);
    }
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1`;const csrf=(token:string)=>createHmac('sha256',config.csrfKey).update(`csrf:${token}`).digest('hex');
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());
    const tomorrow=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date(Date.now()+86_400_000));
    const mutation=(token:string,path:string,body:unknown)=>fetch(`${base}${path}`,{method:'POST',headers:{
      Cookie:`ttl_hr_session=${token}`,Origin:config.appOrigin,'X-CSRF-Token':csrf(token),'Content-Type':'application/json'},
    body:JSON.stringify(body)});
    const create=async(action:'archive'|'restore',effectiveDate:string)=>{
      const response=await mutation(hrToken,'/organization/change-requests',{nodeId:'quality-engineer',action,effectiveDate,
        basis:`Проверка: ${action}`,idempotencyKey:`org-${randomUUID()}`});
      assert.equal(response.status,201,await response.clone().text());
      const request=organizationChangeRequestSchema.parse(await response.json());requestIds.push(request.id);return request;
    };
    const decide=async(id:string,number:string)=>{
      const response=await mutation(directorToken,`/organization/change-requests/${id}/director-decision`,{
        decision:'approve',orderNumber:number,orderDate:today});
      assert.equal(response.status,200,await response.clone().text());return organizationChangeRequestSchema.parse(await response.json());
    };

    // Exercise the real audit constraint: some installations skipped the old
    // migration that added the `renamed` event type.
    const root=await pool.query<{snapshot_version:string}>("SELECT snapshot_version FROM organization_nodes WHERE id='ceo'");
    await pool.query(`INSERT INTO organization_nodes(id,name,kind,parent_id,snapshot_version)
      VALUES ($1,'Тестовое подразделение','unit','ceo',$2)`,[renameNodeId,root.rows[0]!.snapshot_version]);
    await pool.query(`INSERT INTO organization_node_versions(id,node_id,parent_id,status,effective_from,version,created_by)
      VALUES ($1,$2,'ceo','active',$3,1,$4)`,[randomUUID(),renameNodeId,'2026-01-01',hrId]);
    const renameResponse=await mutation(hrToken,'/organization/change-requests',{nodeId:renameNodeId,
      action:'rename',newName:'Переименованное подразделение',effectiveDate:today,basis:'Проверка переименования',
      idempotencyKey:`org-rename-${randomUUID()}`});
    assert.equal(renameResponse.status,201,await renameResponse.clone().text());
    const rename=organizationChangeRequestSchema.parse(await renameResponse.json());requestIds.push(rename.id);
    assert.equal((await decide(rename.id,'ОРГ-РЕН-001')).status,'applied');
    const renamed=await pool.query<{name:string}>('SELECT name FROM organization_nodes WHERE id=$1',[renameNodeId]);
    assert.equal(renamed.rows[0]?.name,'Переименованное подразделение');
    const renameAudit=await pool.query<{event_type:string}>(
      'SELECT event_type FROM organization_audit_events WHERE request_id=$1 AND event_type=$2',[rename.id,'renamed']);
    assert.equal(renameAudit.rowCount,1);

    const archive=await create('archive',today);assert.equal((await decide(archive.id,'ОРГ-001')).status,'applied');
    const tree=organizationTreeSchema.parse(await (await fetch(`${base}/organization/tree`,{
      headers:{Cookie:`ttl_hr_session=${hrToken}`}})).json());
    assert.equal(findNode('quality-engineer',tree.roots)?.status,'archived');

    const hire=(effectiveFrom:string,serial:string)=>mutation(hrToken,'/personnel-change-drafts',{type:'hire',
      employee:{lastName:'Архив',firstName:`Проверка-${serial}`,birthDate:'1990-01-01'},
      assignments:[{kind:'primary',positionId:'quality-engineer',fte:1,effectiveFrom}],basis:'Проверка архивной ветки'});
    const blocked=await hire(today,'blocked');assert.equal(blocked.status,409);
    const blockedBody=await blocked.json() as {code?:string};assert.equal(blockedBody.code,'ORGANIZATION_BRANCH_UNAVAILABLE');
    const blockedStaffing=await mutation(hrToken,'/staffing/change-requests',{action:'create',code:`ORG-${randomUUID()}`,
      positionId:'quality-engineer',plannedFte:1,isHead:false,effectiveDate:today,basis:'Проверка архивной ветки',
      idempotencyKey:`staff-${randomUUID()}`});assert.equal(blockedStaffing.status,409);

    const restore=await create('restore',tomorrow);assert.equal((await decide(restore.id,'ОРГ-002')).status,'approved');
    const allowed=await hire(tomorrow,'restored');assert.equal(allowed.status,201,await allowed.clone().text());
    const created=await allowed.json() as {employeeId:string;draftId:string};employeeIds.push(created.employeeId);
  }finally{
    await app?.close();
    if(employeeIds.length){
      await pool.query('DELETE FROM appointments WHERE employee_id=ANY($1::uuid[])',[employeeIds]);
      await pool.query(`DELETE FROM personnel_audit_events WHERE draft_id IN
        (SELECT id FROM personnel_change_drafts WHERE employee_id=ANY($1::uuid[]))`,[employeeIds]);
      await pool.query('DELETE FROM personnel_change_drafts WHERE employee_id=ANY($1::uuid[])',[employeeIds]);
      await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[employeeIds]);
    }
    if(requestIds.length){
      await pool.query('DELETE FROM organization_audit_events WHERE request_id=ANY($1::uuid[])',[requestIds]);
      await pool.query('DELETE FROM organization_node_versions WHERE source_request_id=ANY($1::uuid[])',[requestIds]);
      await pool.query("UPDATE organization_node_versions SET effective_to=NULL WHERE node_id='quality-engineer' AND version=1");
      await pool.query('DELETE FROM organization_change_requests WHERE id=ANY($1::uuid[])',[requestIds]);
    }
    await pool.query('DELETE FROM organization_node_versions WHERE node_id=$1',[renameNodeId]);
    await pool.query('DELETE FROM organization_nodes WHERE id=$1',[renameNodeId]);
    await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[[hrId,directorId]]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[hrId,directorId]]);await pool.end();
  }
});
