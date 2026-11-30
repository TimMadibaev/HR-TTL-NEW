import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:net';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { DocumentsService } from './documents.service';

function fakeClamd():Server {
  return createServer((socket)=>{
    let received=Buffer.alloc(0),started=false;
    const file:Buffer[]=[];
    socket.on('data',(part:Buffer)=>{
      received=Buffer.concat([received,part]);
      if (!started) {
        const marker=received.indexOf(0);
        if (marker<0) return;
        assert.equal(received.subarray(0,marker).toString(),'zINSTREAM');
        received=received.subarray(marker+1);started=true;
      }
      while (received.length>=4) {
        const size=received.readUInt32BE(0);
        if (received.length<4+size) return;
        if (!size) {
          const infected=Buffer.concat(file).includes(Buffer.from('EICAR'));
          socket.end(infected ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0');
          return;
        }
        file.push(received.subarray(4,4+size));received=received.subarray(4+size);
      }
    });
  });
}

test('documents remain private, scanned, integrity-checked and audited',async (context)=>{
  const config=getConfig();
  if (config.appEnv!=='local' || !['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only');return;
  }
  const scanner=fakeClamd();
  await new Promise<void>((resolve)=>scanner.listen(0,'127.0.0.1',resolve));
  const oldPort=process.env.CLAMD_PORT;
  process.env.CLAMD_PORT=String((scanner.address() as {port:number}).port);
  const pool=new Pool({connectionString:config.databaseUrl});
  const users={hr:randomUUID(),admin:randomUUID(),manager:randomUUID()};
  const tokens=Object.fromEntries(Object.keys(users).map((key)=>[key,randomBytes(32).toString('hex')])) as Record<keyof typeof users,string>;
  const employeeId=randomUUID();
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  let recoveredScanner:Server|undefined;
  try {
    const hash=await argon2.hash(randomBytes(24).toString('hex'),{memoryCost:19_456,timeCost:2});
    for (const [key,role] of [['hr','hr_specialist'],['admin','platform_admin'],['manager','department_manager']] as const) {
      await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,$5,'test-only')`,[users[key],`documents-${users[key]}@example.invalid`,key,role,hash]);
      await pool.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')`,
        [createHash('sha256').update(tokens[key]).digest('hex'),users[key]]);
    }
    await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES ($1,'Тест','Документ','1990-01-01','тест документ','candidate',$2)`,[employeeId,users.hr]);
    app=await NestFactory.create(AppModule,{logger:false});app.setGlobalPrefix('api/v1');
    await app.listen(0,'127.0.0.1'); const base=`${await app.getUrl()}/api/v1/employees/${employeeId}/documents`;
    const csrf=(key:keyof typeof users)=>createHmac('sha256',config.csrfKey).update(`csrf:${tokens[key]}`).digest('hex');
    const get=(key:keyof typeof users,path='')=>fetch(`${base}${path}`,{headers:{Cookie:`ttl_hr_session=${tokens[key]}`}});
    const upload=(key:keyof typeof users,bytes:Buffer,extra:Record<string,string>={})=>fetch(base,{method:'POST',
      headers:{Cookie:`ttl_hr_session=${tokens[key]}`,Origin:config.appOrigin,'X-CSRF-Token':csrf(key),
        'Content-Type':'application/pdf','X-File-Name':encodeURIComponent('Приказ.pdf'),'X-Document-Type':'order',...extra},body:bytes});
    const pdf=Buffer.from('%PDF-1.4\nTTL HR test\n%%EOF');
    assert.equal((await fetch(base)).status,401);
    assert.equal((await get('manager')).status,403);
    assert.equal((await upload('manager',pdf)).status,403);
    assert.equal((await fetch(base,{method:'POST',headers:{Cookie:`ttl_hr_session=${tokens.hr}`,
      Origin:config.appOrigin,'Content-Type':'application/pdf','X-File-Name':'order.pdf','X-Document-Type':'order'},body:pdf})).status,403);
    assert.equal((await upload('hr',pdf,{'X-File-Name':encodeURIComponent('../bad.pdf')})).status,400);
    assert.equal((await upload('hr',Buffer.from('not a pdf'))).status,400);
    const created=await upload('hr',pdf);
    assert.equal(created.status,201);
    const clean=await created.json() as {id:string;status:string;originalName:string;sha256:string};
    assert.equal(clean.status,'clean');
    assert.equal(clean.originalName,'Приказ.pdf');
    assert.equal(clean.sha256,createHash('sha256').update(pdf).digest('hex'));
    assert.equal((await upload('admin',pdf,{'X-File-Name':encodeURIComponent('Администратор.pdf')})).status,201);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const uploadPhoto=(name:string)=>fetch(base,{method:'POST',headers:{Cookie:`ttl_hr_session=${tokens.admin}`,
      Origin:config.appOrigin,'X-CSRF-Token':csrf('admin'),'Content-Type':'image/png',
      'X-File-Name':encodeURIComponent(name),'X-Document-Type':'photo'},body:png});
    const firstPhoto=await uploadPhoto('photo-1.png');assert.equal(firstPhoto.status,201,await firstPhoto.clone().text());
    const firstPhotoId=((await firstPhoto.json()) as {id:string}).id;
    const visiblePhoto=await get('admin','/photo');assert.equal(visiblePhoto.status,200,await visiblePhoto.clone().text());
    assert.deepEqual(Buffer.from(await visiblePhoto.arrayBuffer()),png);
    const secondPhoto=await uploadPhoto('photo-2.png');assert.equal(secondPhoto.status,201,await secondPhoto.clone().text());
    const replaced=await pool.query<{status:string}>('SELECT status FROM employee_documents WHERE id=$1',[firstPhotoId]);
    assert.equal(replaced.rows[0]?.status,'archived');
    const metadata=await pool.query<{storage_name:string}>('SELECT storage_name FROM employee_documents WHERE id=$1',[clean.id]);
    assert.ok(metadata.rows[0]?.storage_name);
    const downloaded=await get('hr',`/${clean.id}/content`);
    assert.equal(downloaded.status,200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),pdf);
    assert.equal((await get('manager',`/${clean.id}/content`)).status,403);
    assert.equal((await get('admin',`/${clean.id}/content`)).status,200);
    const cleanPath=join(config.privateDocumentRoot,'clean',metadata.rows[0]!.storage_name);
    await writeFile(cleanPath,Buffer.from('%PDF-1.4\nModified\n%%EOF'));
    assert.equal((await get('hr',`/${clean.id}/content`)).status,503);
    await writeFile(cleanPath,pdf);
    const infected=await upload('hr',Buffer.from('%PDF-1.4\nEICAR\n%%EOF'));
    assert.equal(infected.status,201);
    const infectedDoc=await infected.json() as {id:string;status:string};
    assert.equal(infectedDoc.status,'infected');
    assert.equal((await get('hr',`/${infectedDoc.id}/content`)).status,403);
    await new Promise<void>((resolve,reject)=>scanner.close((error)=>error ? reject(error) : resolve()));
    const unavailable=await upload('hr',pdf);
    assert.equal(unavailable.status,201);
    const unavailableDoc=await unavailable.json() as {id:string;status:string};
    assert.equal(unavailableDoc.status,'error');
    assert.equal((await get('hr',`/${unavailableDoc.id}/content`)).status,403);
    const documents=app.get(DocumentsService);
    await pool.query("UPDATE employee_documents SET next_scan_at=now()-interval '1 second' WHERE id=$1",[unavailableDoc.id]);
    assert.equal(await documents.retryDue(),1);
    const firstRetry=await pool.query<{status:string;scan_attempts:number}>(
      'SELECT status,scan_attempts FROM employee_documents WHERE id=$1',[unavailableDoc.id]);
    assert.equal(firstRetry.rows[0]?.status,'error');
    assert.equal(firstRetry.rows[0]?.scan_attempts,2);
    recoveredScanner=fakeClamd();
    await new Promise<void>((resolve)=>recoveredScanner!.listen(0,'127.0.0.1',resolve));
    process.env.CLAMD_PORT=String((recoveredScanner.address() as {port:number}).port);
    await pool.query("UPDATE employee_documents SET next_scan_at=now()-interval '1 second' WHERE id=$1",[unavailableDoc.id]);
    assert.equal(await documents.retryDue(),1);
    assert.equal((await get('hr',`/${unavailableDoc.id}/content`)).status,200);
    const recovered=await pool.query<{status:string;scan_attempts:number}>(
      'SELECT status,scan_attempts FROM employee_documents WHERE id=$1',[unavailableDoc.id]);
    assert.equal(recovered.rows[0]?.status,'clean');
    assert.equal(recovered.rows[0]?.scan_attempts,3);
    const interruptedId=randomUUID(),interruptedStorage=randomUUID();
    await writeFile(join(config.privateDocumentRoot,'quarantine',interruptedStorage),pdf);
    await pool.query(`INSERT INTO employee_documents
      (id,employee_id,document_type,original_name,mime_type,byte_size,sha256,storage_name,status,uploaded_by,created_at)
      VALUES ($1,$2,'order','Приказ.pdf','application/pdf',$3,$4,$5,'pending',$6,now()-interval '3 minutes')`,
      [interruptedId,employeeId,pdf.length,createHash('sha256').update(pdf).digest('hex'),interruptedStorage,users.hr]);
    assert.equal(await documents.retryDue(),1);
    assert.equal((await get('hr',`/${interruptedId}/content`)).status,200);
    await new Promise<void>((resolve)=>recoveredScanner!.close(()=>resolve()));
    const exhausted=await upload('hr',pdf);
    assert.equal(exhausted.status,201);
    const exhaustedDoc=await exhausted.json() as {id:string;status:string};
    assert.equal(exhaustedDoc.status,'error');
    for (let attempt=0;attempt<2;attempt++) {
      await pool.query("UPDATE employee_documents SET next_scan_at=now()-interval '1 second' WHERE id=$1",[exhaustedDoc.id]);
      assert.equal(await documents.retryDue(),1);
    }
    assert.equal(await documents.retryDue(),0);
    const alert=await fetch(`${await app.getUrl()}/api/v1/document-scan-alerts`,{
      headers:{Cookie:`ttl_hr_session=${tokens.admin}`}});
    assert.equal(alert.status,200);
    const alertBody=await alert.json() as {items:Array<{documentId:string;scanAttempts:number}>};
    assert.deepEqual(alertBody.items.map((item)=>[item.documentId,item.scanAttempts]),[[exhaustedDoc.id,3]]);
    assert.equal((await fetch(`${await app.getUrl()}/api/v1/document-scan-alerts`,{
      headers:{Cookie:`ttl_hr_session=${tokens.hr}`}})).status,403);
    const closeAlert=await fetch(`${base}/${exhaustedDoc.id}/archive`,{method:'POST',headers:{
      Cookie:`ttl_hr_session=${tokens.hr}`,Origin:config.appOrigin,'X-CSRF-Token':csrf('hr'),
      'Content-Type':'application/json'},body:JSON.stringify({reason:'Повторная загрузка после сбоя проверки'})});
    assert.equal(closeAlert.status,200);
    const cleared=await fetch(`${await app.getUrl()}/api/v1/document-scan-alerts`,{
      headers:{Cookie:`ttl_hr_session=${tokens.admin}`}});
    assert.deepEqual((await cleared.json() as {items:unknown[]}).items,[]);
    const archived=await fetch(`${base}/${clean.id}/archive`,{method:'POST',headers:{Cookie:`ttl_hr_session=${tokens.hr}`,
      Origin:config.appOrigin,'X-CSRF-Token':csrf('hr'),'Content-Type':'application/json'},
      body:JSON.stringify({reason:'Заменён новым приказом'})});
    assert.equal(archived.status,200);
    assert.equal((await get('hr',`/${clean.id}/content`)).status,403);
    const audit=await pool.query<{event_type:string}>(`SELECT event_type FROM document_audit_events
      WHERE document_id=$1 ORDER BY id`,[clean.id]);
    assert.deepEqual(audit.rows.map((row)=>row.event_type),['uploaded','scan_clean','downloaded','downloaded','archived']);
  } finally {
    await app?.close();
    await new Promise<void>((resolve)=>scanner.close(()=>resolve()));
    if (recoveredScanner) await new Promise<void>((resolve)=>recoveredScanner!.close(()=>resolve()));
    if (oldPort===undefined) delete process.env.CLAMD_PORT; else process.env.CLAMD_PORT=oldPort;
    const files=await pool.query<{storage_name:string;status:string}>(
      'SELECT storage_name,status FROM employee_documents WHERE employee_id=$1',[employeeId]);
    await pool.query(`DELETE FROM document_audit_events WHERE document_id IN
      (SELECT id FROM employee_documents WHERE employee_id=$1)`,[employeeId]);
    await pool.query(`DELETE FROM document_scan_alerts WHERE document_id IN
      (SELECT id FROM employee_documents WHERE employee_id=$1)`,[employeeId]);
    await pool.query('DELETE FROM employee_documents WHERE employee_id=$1',[employeeId]);
    for (const file of files.rows) {
      for (const folder of ['clean','quarantine']) await unlink(join(config.privateDocumentRoot,folder,file.storage_name)).catch(()=>undefined);
    }
    await pool.query('DELETE FROM employees WHERE id=$1',[employeeId]);
    await pool.query('DELETE FROM auth_audit_events WHERE user_id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[Object.values(users)]);
    await pool.end();
  }
});
