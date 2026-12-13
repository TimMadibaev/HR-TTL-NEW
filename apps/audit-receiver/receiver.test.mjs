import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp,readFile,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach,beforeEach,test } from 'node:test';
import { createAuditReceiver } from './server.mjs';

const token='receiver-test-token-that-is-longer-than-thirty-two-bytes';
const payload={version:1,anchorDate:'2026-11-26',generatedAt:'2026-11-26T04:00:00.000Z',chainSequence:12,
  entryCount:12,rootHash:'a'.repeat(64),controlSample:[{sequence:12,sourceTable:'auth_audit_events',sourceId:'9',recordHash:'b'.repeat(64)}]};
const key=`${payload.anchorDate}:${payload.rootHash}`;
let root,server,origin;

beforeEach(async()=>{
  root=await mkdtemp(join(tmpdir(),'ttl-audit-receiver-'));
  const tokenFile=join(root,'token');await writeFile(tokenFile,token,{mode:0o600});
  server=await createAuditReceiver({tokenFile,storeDir:join(root,'receipts'),now:()=>new Date('2026-11-26T04:00:01.000Z')});
  await new Promise((resolvePromise,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolvePromise);});
  origin=`http://127.0.0.1:${server.address().port}`;
});
afterEach(async()=>{
  await new Promise((resolvePromise)=>server.close(resolvePromise));await rm(root,{recursive:true,force:true});
});

function post(body=JSON.stringify(payload),overrides={}){
  return fetch(`${origin}/v1/audit-anchors`,{method:'POST',headers:{Authorization:`Bearer ${token}`,
    'Content-Type':'application/json','Idempotency-Key':key,...overrides},body});
}

test('stores one immutable signed receipt and replays it idempotently',async()=>{
  const responses=await Promise.all(Array.from({length:12},()=>post()));
  assert.equal(responses.filter((item)=>item.status===201).length,1);
  assert.equal(responses.every((item)=>[200,201].includes(item.status)),true);
  const receipts=await Promise.all(responses.map((item)=>item.json()));
  assert.equal(new Set(receipts.map((item)=>JSON.stringify(item))).size,1);
  const receipt=receipts[0];
  const message=JSON.stringify([receipt.receiptId,receipt.receivedAt,receipt.payloadSha256]);
  assert.equal(receipt.receiptSignature,createHmac('sha256',token).update(message).digest('hex'));
  const files=await readdir(join(root,'receipts'));
  assert.equal(files.length,1);
  const stored=JSON.parse(await readFile(join(root,'receipts',files[0]),'utf8'));
  assert.equal(Buffer.from(stored.rawBodyBase64,'base64').toString('utf8'),JSON.stringify(payload));
  assert.match(stored.recordHmac,/^[0-9a-f]{64}$/);
});

test('rejects unauthorized, malformed and conflicting deliveries without exposing records',async()=>{
  const unauthorized=await post(undefined,{Authorization:'Bearer wrong-token-that-is-long-enough-but-invalid'});
  assert.equal(unauthorized.status,401);
  const malformed=await post(JSON.stringify({...payload,rootHash:'bad'}));assert.equal(malformed.status,422);
  assert.equal((await post()).status,201);
  const conflict=await post(JSON.stringify({...payload,entryCount:99}));assert.equal(conflict.status,409);
  assert.equal((await fetch(`${origin}/v1/audit-anchors`)).status,405);
  assert.equal((await fetch(`${origin}/receipts`)).status,404);
  assert.deepEqual(await (await fetch(`${origin}/health`)).json(),{status:'ok'});
});

test('detects a modified stored receipt instead of accepting it',async()=>{
  assert.equal((await post()).status,201);
  const files=await readdir(join(root,'receipts'));
  const path=join(root,'receipts',files[0]);const stored=JSON.parse(await readFile(path,'utf8'));
  stored.payloadSha256='0'.repeat(64);await writeFile(path,JSON.stringify(stored));
  const response=await post();assert.equal(response.status,500);
  assert.deepEqual(await response.json(),{error:'stored_receipt_integrity_failed'});
});
