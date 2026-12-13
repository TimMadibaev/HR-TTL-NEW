import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,createHmac,randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { breakGlassRequestSchema,breakGlassRequestsSchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { BreakGlassService } from './break-glass.service';

test('break-glass requires separate approval, fresh reauth, a short window and complete audit',async(context)=>{
  const config=getConfig();if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const ids={admin:randomUUID(),director:randomUUID(),hr:randomUUID()};
  const tokens={admin:randomBytes(32).toString('hex'),director:randomBytes(32).toString('hex'),hr:randomBytes(32).toString('hex')};
  const requestIds:string[]=[];let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const [key,role] of [['admin','platform_admin'],['director','general_director'],['hr','hr_specialist']] as const){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[ids[key],`break-glass-${key}-${ids[key]}@example.invalid`,key,role]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at,reauthenticated_at)
        VALUES ($1,$2,now()+interval '1 hour',now())`,[createHash('sha256').update(tokens[key]).digest('hex'),ids[key]]);
    }
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1/break-glass`;
    const headers=(key:keyof typeof tokens,csrf=true)=>({Cookie:`ttl_hr_session=${tokens[key]}`,Origin:config.appOrigin,
      'Content-Type':'application/json','X-CSRF-Token':csrf?createHmac('sha256',config.csrfKey).update(`csrf:${tokens[key]}`).digest('hex'):'invalid'});
    assert.equal((await fetch(base,{headers:headers('hr')})).status,403);
    const input={scope:'vps_shell',target:'vps2-production',reason:'Диагностика критического отказа production после согласования.',
      ticketReference:`INC-${randomUUID()}`,requestedMinutes:60};
    assert.equal((await fetch(base,{method:'POST',headers:headers('admin',false),body:JSON.stringify(input)})).status,403);
    const createdResponse=await fetch(base,{method:'POST',headers:headers('admin'),body:JSON.stringify(input)});
    assert.equal(createdResponse.status,201,await createdResponse.clone().text());const created=breakGlassRequestSchema.parse(await createdResponse.json());
    requestIds.push(created.id);assert.equal(created.status,'pending');assert.equal(created.canActivate,false);
    assert.equal((await fetch(`${base}/${created.id}/decision`,{method:'POST',headers:headers('admin'),body:JSON.stringify({
      decision:'approve',approvedMinutes:60,reason:'Попытка самоутверждения должна быть отклонена.'})})).status,403);

    const approvedResponse=await fetch(`${base}/${created.id}/decision`,{method:'POST',headers:headers('director'),body:JSON.stringify({
      decision:'approve',approvedMinutes:30,reason:'Разрешаю только диагностику в пределах зарегистрированного инцидента.'})});
    assert.equal(approvedResponse.status,200,await approvedResponse.clone().text());const approved=breakGlassRequestSchema.parse(await approvedResponse.json());
    assert.equal(approved.status,'approved');assert.equal(approved.approvedMinutes,30);assert.ok(approved.approvedUntil);
    assert.ok(new Date(approved.approvedUntil!).getTime()<=Date.now()+30*60*1000+5_000);

    const activeResponse=await fetch(`${base}/${created.id}/activate`,{method:'POST',headers:headers('admin'),body:JSON.stringify({
      emergencyAccountReference:'bg-vps2-incident-001'})});
    assert.equal(activeResponse.status,200,await activeResponse.clone().text());const active=breakGlassRequestSchema.parse(await activeResponse.json());
    assert.equal(active.status,'active');assert.equal(active.emergencyAccountReference,'bg-vps2-incident-001');assert.equal(active.canClose,true);
    const closedResponse=await fetch(`${base}/${created.id}/close`,{method:'POST',headers:headers('director'),body:JSON.stringify({
      summary:'Диагностика завершена, аварийная учётная запись отключена, изменений данных не выполнялось.'})});
    assert.equal(closedResponse.status,200,await closedResponse.clone().text());assert.equal(breakGlassRequestSchema.parse(await closedResponse.json()).status,'closed');

    const expiringResponse=await fetch(base,{method:'POST',headers:headers('admin'),body:JSON.stringify({...input,scope:'database_readonly',
      target:'postgres-production',ticketReference:`INC-${randomUUID()}`,requestedMinutes:15})});
    const expiring=breakGlassRequestSchema.parse(await expiringResponse.json());requestIds.push(expiring.id);
    assert.equal((await fetch(`${base}/${expiring.id}/decision`,{method:'POST',headers:headers('director'),body:JSON.stringify({
      decision:'approve',approvedMinutes:15,reason:'Только чтение для проверки целостности данных.'})})).status,200);
    await pool.query(`UPDATE break_glass_requests SET approved_until=now()-interval '1 second' WHERE id=$1`,[expiring.id]);
    assert.equal(await app.get(BreakGlassService).expireDue(),1);
    const listedResponse=await fetch(base,{headers:headers('director')});assert.equal(listedResponse.status,200);
    const listed=breakGlassRequestsSchema.parse(await listedResponse.json());assert.equal(listed.items.find((item)=>item.id===expiring.id)?.status,'expired');

    const audit=await pool.query<{event_type:string;chain_sequence:string}>(`SELECT event_type,chain_sequence::text
      FROM break_glass_audit_events WHERE request_id=ANY($1::uuid[]) ORDER BY id`,[requestIds]);
    assert.deepEqual(audit.rows.map((item)=>item.event_type),['requested','approved','activated','closed','requested','approved','expired']);
    for(const event of audit.rows)assert.deepEqual((await pool.query<{is_valid:boolean;error_code:string|null}>(
      'SELECT is_valid,error_code FROM audit_chain_verify_source($1)',[event.chain_sequence])).rows[0],{is_valid:true,error_code:null});
  }finally{
    await app?.close();await pool.query('DELETE FROM break_glass_audit_events WHERE request_id=ANY($1::uuid[])',[requestIds]);
    await pool.query('DELETE FROM break_glass_requests WHERE id=ANY($1::uuid[])',[requestIds]);
    await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[Object.values(ids)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(ids)]);await pool.end();
  }
});
