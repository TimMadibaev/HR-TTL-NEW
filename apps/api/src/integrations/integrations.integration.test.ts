import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash,randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { encryptPii,piiLookup } from '../people/pii.crypto';

test('external employee API enforces field scopes, organization scope and signed cursor pagination',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const userId=randomUUID();
  const clientId=`integration-${randomUUID()}`;const token=randomBytes(32).toString('base64url');
  const innBase=900_000_000_000+randomBytes(4).readUInt32BE(0)*10;
  const employees=[
    {id:randomUUID(),draftId:randomUUID(),appointmentId:randomUUID(),lastName:'Интеграция',firstName:'Разрешённый А',positionId:'quality-engineer',positionName:'Инженер по техническому контролю качества',inn:String(innBase+1)},
    {id:randomUUID(),draftId:randomUUID(),appointmentId:randomUUID(),lastName:'Интеграция',firstName:'Разрешённый Б',positionId:'quality-engineer',positionName:'Инженер по техническому контролю качества',inn:String(innBase+2)},
    {id:randomUUID(),draftId:randomUUID(),appointmentId:randomUUID(),lastName:'Интеграция',firstName:'Закрытый',positionId:'chief-accountant',positionName:'Главный бухгалтер',inn:String(innBase+3)},
  ];
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try{
    await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
      VALUES($1,$2,'Integration fixture','platform_admin','test-only','test-only')`,
    [userId,`integration-fixture-${userId}@example.invalid`]);
    for(const employee of employees){
      await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,inn_ciphertext,inn_lookup,name_key,status,created_by)
        VALUES($1,$2,$3,'1991-02-03',$4,$5,$6,'active',$7)`,[employee.id,employee.lastName,employee.firstName,
      encryptPii(config.piiKey,employee.id,'inn',employee.inn),piiLookup(config.piiKey,'inn',employee.inn),
      `${employee.lastName} ${employee.firstName}`.toLocaleLowerCase('ru'),userId]);
      await pool.query(`INSERT INTO personnel_change_drafts
        (id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at,applied_at)
        VALUES($1,$2,'hire','applied','Integration fixture','2026-05-19',$3,'2026-01-01',
          '2026-01-01'::date::timestamp AT TIME ZONE 'Asia/Dushanbe',now())`,[employee.draftId,employee.id,userId]);
      await pool.query(`INSERT INTO appointments
        (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
        VALUES($1,$2,$3,'primary',$4,$5,'2026-05-19',1,'2026-01-01','active',$6)`,
      [employee.appointmentId,employee.id,employee.draftId,employee.positionId,employee.positionName,userId]);
    }
    await pool.query(`INSERT INTO integration_clients
      (id,display_name,token_hash,scopes,allowed_unit_ids,token_expires_at)
      VALUES($1,'Integration test',$2,ARRAY['employees.read','employees.fields.work'],ARRAY['quality-engineer'],
        now()+interval '1 hour')`,[clientId,createHash('sha256').update(token).digest('hex')]);
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');await app.listen(0,'127.0.0.1');
    const base=`${await app.getUrl()}/api/v1/integrations/employees`;
    const headers={Authorization:`Bearer ${token}`,'X-TTL-Integration-ID':clientId};
    const fields='id,fullName,status,primaryPositionId';const collected:Array<Record<string,unknown>>=[];
    let cursor:string|null=null;let firstCursor:string|null=null;
    for(let page=0;page<500;page+=1){
      const url=new URL(base);url.searchParams.set('fields',fields);url.searchParams.set('status','active');
      url.searchParams.set('limit','1');if(cursor)url.searchParams.set('cursor',cursor);
      const response=await fetch(url,{headers});assert.equal(response.status,200,await response.clone().text());
      if(page===0){assert.equal(response.headers.get('cache-control'),'private, no-store');
        assert.match(response.headers.get('vary')??'',/Authorization/);}
      const body=await response.json() as {items:Array<Record<string,unknown>>;page:{hasMore:boolean;nextCursor:string|null}};
      for(const item of body.items){assert.deepEqual(Object.keys(item).sort(),['fullName','id','primaryPositionId','status']);collected.push(item);}
      if(!firstCursor)firstCursor=body.page.nextCursor;cursor=body.page.nextCursor;
      if(!body.page.hasMore)break;if(!cursor)assert.fail('hasMore requires nextCursor');
      if(page===499)assert.fail('Cursor pagination did not terminate');
    }
    const ids=collected.map((item)=>item.id);
    assert.ok(ids.includes(employees[0]!.id));assert.ok(ids.includes(employees[1]!.id));
    assert.ok(!ids.includes(employees[2]!.id));assert.ok(firstCursor);

    const denied=await fetch(`${base}?fields=id,birthDate`,{headers});
    assert.equal(denied.status,403,await denied.clone().text());
    const tampered=`${firstCursor!.slice(0,-1)}${firstCursor!.endsWith('A')?'B':'A'}`;
    assert.equal((await fetch(`${base}?fields=${fields}&status=active&limit=1&cursor=${encodeURIComponent(tampered)}`,{headers})).status,400);
    assert.equal((await fetch(`${base}?fields=id&status=active&limit=1&cursor=${encodeURIComponent(firstCursor!)}`,{headers})).status,400);
    assert.equal((await fetch(`${base}?fields=${fields}`,{headers:{...headers,Authorization:`Bearer ${randomBytes(32).toString('base64url')}`}})).status,401);

    await pool.query(`UPDATE integration_clients SET scopes=array_cat(scopes,
      ARRAY['employees.fields.personal','employees.fields.sensitive']) WHERE id=$1`,[clientId]);
    const privilegedFields='id,birthDate,inn';let privilegedCursor:string|null=null;let foundPrivileged:Record<string,unknown>|undefined;
    for(let page=0;page<50&&!foundPrivileged;page+=1){
      const url=new URL(base);url.searchParams.set('fields',privilegedFields);url.searchParams.set('limit','100');
      if(privilegedCursor)url.searchParams.set('cursor',privilegedCursor);
      const response=await fetch(url,{headers});assert.equal(response.status,200,await response.clone().text());
      const body=await response.json() as {items:Array<Record<string,unknown>>;page:{hasMore:boolean;nextCursor:string|null}};
      foundPrivileged=body.items.find((item)=>item.id===employees[0]!.id);privilegedCursor=body.page.nextCursor;
      if(!body.page.hasMore)break;
    }
    assert.deepEqual(foundPrivileged,{id:employees[0]!.id,birthDate:'1991-02-03',inn:employees[0]!.inn});
    const audit=await pool.query<{requested_fields:string[];result_count:number;result_employee_ids:string[]}>(`SELECT
      requested_fields,result_count,result_employee_ids
      FROM integration_audit_events WHERE client_id=$1 AND event_type='request_completed'
      ORDER BY id DESC LIMIT 1`,[clientId]);
    assert.deepEqual(audit.rows[0]?.requested_fields,['id','birthDate','inn']);assert.ok((audit.rows[0]?.result_count??0)>0);
    assert.ok(audit.rows[0]?.result_employee_ids.includes(employees[0]!.id));
    assert.equal((await pool.query('SELECT 1 FROM users WHERE email=$1',[`${clientId}@example.invalid`])).rowCount,0);
  }finally{
    await app?.close();await pool.query('DELETE FROM integration_audit_events WHERE client_id=$1',[clientId]);
    await pool.query('DELETE FROM integration_clients WHERE id=$1',[clientId]);
    await pool.query('DELETE FROM appointments WHERE employee_id=ANY($1::uuid[])',[employees.map((employee)=>employee.id)]);
    await pool.query('DELETE FROM personnel_change_drafts WHERE employee_id=ANY($1::uuid[])',[employees.map((employee)=>employee.id)]);
    await pool.query('DELETE FROM employees WHERE id=ANY($1::uuid[])',[employees.map((employee)=>employee.id)]);
    await pool.query('DELETE FROM users WHERE id=$1',[userId]);await pool.end();
  }
});
