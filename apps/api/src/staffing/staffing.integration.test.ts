import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,createHmac,randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { staffingSlotSchema,staffingSummarySchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';

test('staffing slots require a reauthenticated director and respect branch access',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const users={director:randomUUID(),hr:randomUUID(),manager:randomUUID()};
  const tokens={director:randomBytes(32).toString('hex'),hr:randomBytes(32).toString('hex'),manager:randomBytes(32).toString('hex')};
  const employee=randomUUID(),draft=randomUUID(),appointment=randomUUID();const code=`TEST-${randomUUID()}`;
  let slotId:string|undefined;let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    for(const[key,role]of[['director','general_director'],['hr','hr_specialist'],['manager','department_manager']]as const){
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test-only','test-only')`,[users[key],`staffing-${users[key]}@example.invalid`,key,role]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at,reauthenticated_at)
        VALUES ($1,$2,now()+interval '1 hour',now())`,[createHash('sha256').update(tokens[key]).digest('hex'),users[key]]);
    }
    await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Штатный','Сотрудник','1990-01-01','staffing test','active',$2)`,[employee,users.hr]);
    await pool.query(`INSERT INTO personnel_change_drafts(id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,applied_at)
      VALUES ($1,$2,'hire','applied','Проверка штатного расписания','2026-05-19',$3,current_date,current_date::timestamp AT TIME ZONE 'Asia/Dushanbe',now())`,[draft,employee,users.hr]);
    await pool.query(`INSERT INTO appointments(id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
      VALUES ($1,$2,$3,'primary','first-deputy','Первый заместитель','2026-05-19',0.5,current_date,'active',$4)`,[appointment,employee,draft,users.hr]);
    await pool.query(`INSERT INTO approval_managers(node_id,user_id,updated_by) VALUES ('technical-director',$1,$2)`,[users.manager,users.hr]);
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const url=`${await app.getUrl()}/api/v1/staffing`;const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dushanbe'}).format(new Date());
    const body={code,positionId:'first-deputy',plannedFte:1,effectiveFrom:today,reason:'Утверждённое штатное расписание'};
    const csrf=(token:string)=>createHmac('sha256',config.csrfKey).update(`csrf:${token}`).digest('hex');
    const post=(key:keyof typeof users,token=tokens[key])=>fetch(`${url}/slots`,{method:'POST',headers:{Cookie:`ttl_hr_session=${tokens[key]}`,
      Origin:config.appOrigin,'X-CSRF-Token':csrf(token),'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await post('hr')).status,403);
    assert.equal((await post('director',tokens.hr)).status,403);
    const created=await post('director');assert.equal(created.status,201);
    const slot=staffingSlotSchema.parse(await created.json());slotId=slot.id;assert.equal(slot.vacantFte,1);
    const get=async(key:keyof typeof users)=>staffingSummarySchema.parse(await (await fetch(url,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}})).json());
    const hr=await get('hr');assert.equal(hr.items.length,1);assert.deepEqual(hr.totals,{plannedFte:1,occupiedFte:.5,vacantFte:.5,overstaffedFte:0});
    const manager=await get('manager');assert.deepEqual(manager.items,[]);assert.deepEqual(manager.totals,{plannedFte:0,occupiedFte:0,vacantFte:0,overstaffedFte:0});
  }finally{
    await app?.close();if(slotId){await pool.query('DELETE FROM staffing_audit_events WHERE slot_id=$1',[slotId]);await pool.query('DELETE FROM staffing_slots WHERE id=$1',[slotId]);}
    await pool.query("DELETE FROM approval_managers WHERE node_id='technical-director' AND updated_by=$1",[users.hr]);
    await pool.query('DELETE FROM appointments WHERE id=$1',[appointment]);await pool.query('DELETE FROM personnel_change_drafts WHERE id=$1',[draft]);
    await pool.query('DELETE FROM employees WHERE id=$1',[employee]);await pool.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(users)]);await pool.end();
  }
});
