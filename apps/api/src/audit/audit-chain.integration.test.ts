import assert from 'node:assert/strict';
import { createHash,createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { runAuditAnchor } from './audit-anchor';

test('audit events form a verifiable chain and receive an external receipt without exporting payloads',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const client=await pool.connect();
  const token='test-only-anchor-token-with-more-than-32-bytes';
  let receivedBody='';let receivedAuthorization='';
  const server=createServer((request,response)=>{
    receivedAuthorization=request.headers.authorization??'';
    request.setEncoding('utf8');request.on('data',(part:string)=>{receivedBody+=part;});request.on('end',()=>{
      const payloadSha256=createHash('sha256').update(receivedBody).digest('hex');
      const base={receiptId:'test-receipt-0001',receivedAt:'2026-11-23T04:00:01.000Z',payloadSha256};
      const receiptSignature=createHmac('sha256',token).update(JSON.stringify([base.receiptId,base.receivedAt,base.payloadSha256])).digest('hex');
      response.writeHead(200,{'Content-Type':'application/json'});
      response.end(JSON.stringify({...base,receiptSignature}));
    });
  });
  try{
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve());});
    const address=server.address();assert.ok(address&&typeof address==='object');
    await client.query('BEGIN');
    const inserted=await client.query<{chain_sequence:string}>(`INSERT INTO auth_audit_events(user_id,event_type,ip)
      VALUES (NULL,'login_failure','192.0.2.10') RETURNING chain_sequence::text`);
    const sequence=inserted.rows[0]!.chain_sequence;
    const valid=await client.query<{is_valid:boolean;error_code:string|null}>('SELECT is_valid,error_code FROM audit_chain_verify()');
    assert.deepEqual(valid.rows[0],{is_valid:true,error_code:null});
    assert.deepEqual((await client.query<{is_valid:boolean;error_code:string|null}>(
      'SELECT is_valid,error_code FROM audit_chain_verify_source($1)',[sequence])).rows[0],{is_valid:true,error_code:null});

    await client.query(`UPDATE auth_audit_events SET ip='192.0.2.11' WHERE chain_sequence=$1`,[sequence]);
    assert.deepEqual((await client.query<{is_valid:boolean;error_code:string|null}>(
      'SELECT is_valid,error_code FROM audit_chain_verify_source($1)',[sequence])).rows[0],
    {is_valid:false,error_code:'source_payload_mismatch'});
    await client.query(`UPDATE auth_audit_events SET ip='192.0.2.10' WHERE chain_sequence=$1`,[sequence]);

    const result=await runAuditAnchor({database:client,endpoint:`http://127.0.0.1:${address.port}/append`,token,
      appEnv:'local',now:new Date('2026-11-23T04:00:00.000Z')});
    assert.equal(result.receiptId,'test-receipt-0001');assert.equal(receivedAuthorization,`Bearer ${token}`);
    const external=JSON.parse(receivedBody) as Record<string,unknown>;
    assert.deepEqual(Object.keys(external).sort(),['anchorDate','chainSequence','controlSample','entryCount','generatedAt','rootHash','version']);
    assert.equal(receivedBody.includes('192.0.2.10'),false,'external control sample must not contain audit payloads');
    const delivery=await client.query<{status:string;receipt_id:string;error_code:string|null}>(
      `SELECT status,receipt_id,error_code FROM audit_anchor_deliveries WHERE anchor_date='2026-11-23'`);
    assert.deepEqual(delivery.rows[0],{status:'delivered',receipt_id:'test-receipt-0001',error_code:null});

    await assert.rejects(()=>runAuditAnchor({database:client,endpoint:`http://127.0.0.1:${address.port}/append`,token,
      appEnv:'local',now:new Date('2026-11-24T04:00:00.000Z'),request:async()=>new Response(JSON.stringify({
        receiptId:'test-receipt-invalid',receivedAt:'2026-11-24T04:00:01.000Z',payloadSha256:'0'.repeat(64),receiptSignature:'0'.repeat(64)
      }),{status:200,headers:{'Content-Type':'application/json'}})}),/anchor_receipt_hash_mismatch/);
    const failed=await client.query<{status:string;error_code:string}>(
      `SELECT status,error_code FROM audit_anchor_deliveries WHERE anchor_date='2026-11-24'`);
    assert.deepEqual(failed.rows[0],{status:'failed',error_code:'anchor_receipt_hash_mismatch'});
    assert.equal((await client.query(`SELECT 1 FROM operational_incidents
      WHERE incident_key='audit-anchor-delivery' AND status='open' AND severity='critical'`)).rowCount,1);

    await assert.rejects(()=>runAuditAnchor({database:client,endpoint:`http://127.0.0.1:${address.port}/append`,token,
      appEnv:'local',now:new Date('2026-11-25T04:00:00.000Z'),request:async(_input,init)=>{
        const body=String(init?.body??'');const payloadSha256=createHash('sha256').update(body).digest('hex');
        return new Response(JSON.stringify({receiptId:'test-receipt-wrong-signature',receivedAt:'2026-11-25T04:00:01.000Z',
          payloadSha256,receiptSignature:'0'.repeat(64)}),{status:200,headers:{'Content-Type':'application/json'}});
      }}),/anchor_receipt_signature_mismatch/);
    const unsigned=await client.query<{status:string;error_code:string}>(
      `SELECT status,error_code FROM audit_anchor_deliveries WHERE anchor_date='2026-11-25'`);
    assert.deepEqual(unsigned.rows[0],{status:'failed',error_code:'anchor_receipt_signature_mismatch'});
    await client.query('ROLLBACK');
  }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error;}
  finally{client.release();await pool.end();await new Promise<void>((resolve)=>server.close(()=>resolve()));}
});
