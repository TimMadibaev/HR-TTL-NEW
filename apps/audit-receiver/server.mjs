import { createHash,createHmac,randomUUID,timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { access,link,mkdir,open,readFile,rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_BODY_BYTES=64*1024;
const HEX_64=/^[0-9a-f]{64}$/;
const DATE_ONLY=/^\d{4}-\d{2}-\d{2}$/;
const SOURCE_TABLE=/^[a-z][a-z0-9_]{0,62}$/;

class HttpError extends Error{
  constructor(status,code){super(code);this.status=status;this.code=code;}
}

function exactKeys(value,keys){
  return value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).sort().join('\0')===[...keys].sort().join('\0');
}
function validInteger(value){return Number.isSafeInteger(value)&&value>=0;}
function validatePayload(value){
  const keys=['version','anchorDate','generatedAt','chainSequence','entryCount','rootHash','controlSample'];
  if(!exactKeys(value,keys)||value.version!==1||typeof value.anchorDate!=='string'||!DATE_ONLY.test(value.anchorDate)||
    typeof value.generatedAt!=='string'||!Number.isFinite(Date.parse(value.generatedAt))||!validInteger(value.chainSequence)||
    !validInteger(value.entryCount)||typeof value.rootHash!=='string'||!HEX_64.test(value.rootHash)||
    !Array.isArray(value.controlSample)||value.controlSample.length>10)throw new HttpError(422,'invalid_anchor_payload');
  for(const item of value.controlSample){
    if(!exactKeys(item,['sequence','sourceTable','sourceId','recordHash'])||!validInteger(item.sequence)||
      typeof item.sourceTable!=='string'||!SOURCE_TABLE.test(item.sourceTable)||typeof item.sourceId!=='string'||
      !/^\d+$/.test(item.sourceId)||typeof item.recordHash!=='string'||!HEX_64.test(item.recordHash)){
      throw new HttpError(422,'invalid_anchor_payload');
    }
  }
  return value;
}
function hmac(token,value){return createHmac('sha256',token).update(value).digest('hex');}
function receiptMessage(receipt){return JSON.stringify([receipt.receiptId,receipt.receivedAt,receipt.payloadSha256]);}
function recordMessage(record){
  return JSON.stringify([record.version,record.idempotencyKey,record.receiptId,record.receivedAt,
    record.payloadSha256,record.rawBodyBase64]);
}
function equalSecret(left,right){
  const a=Buffer.from(left);const b=Buffer.from(right);
  return a.length===b.length&&timingSafeEqual(a,b);
}
function authenticate(header,token){
  if(typeof header!=='string'||!header.startsWith('Bearer ')||!equalSecret(header.slice(7),token)){
    throw new HttpError(401,'unauthorized');
  }
}
async function bodyFrom(request){
  const declared=Number(request.headers['content-length']??0);
  if(Number.isFinite(declared)&&declared>MAX_BODY_BYTES)throw new HttpError(413,'payload_too_large');
  const chunks=[];let total=0;
  for await(const chunk of request){
    total+=chunk.length;
    if(total>MAX_BODY_BYTES)throw new HttpError(413,'payload_too_large');
    chunks.push(chunk);
  }
  if(total===0)throw new HttpError(422,'invalid_anchor_payload');
  return Buffer.concat(chunks);
}
function send(response,status,value){
  const body=JSON.stringify(value);
  response.writeHead(status,{
    'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'
  });
  response.end(body);
}
async function syncDirectory(directory){
  let handle;
  try{handle=await open(directory,'r');await handle.sync();}
  catch(error){if(process.platform!=='win32')throw error;}
  finally{await handle?.close();}
}
async function loadRecord(path,token){
  let record;
  try{record=JSON.parse(await readFile(path,'utf8'));}
  catch{throw new HttpError(500,'stored_receipt_unreadable');}
  if(!exactKeys(record,['version','idempotencyKey','receiptId','receivedAt','payloadSha256','rawBodyBase64','recordHmac'])||
    record.version!==1||typeof record.recordHmac!=='string'||!HEX_64.test(record.recordHmac)||
    !equalSecret(record.recordHmac,hmac(token,recordMessage(record)))){
    throw new HttpError(500,'stored_receipt_integrity_failed');
  }
  return record;
}
async function persistRecord({storeDir,fileName,record,token}){
  const finalPath=resolve(storeDir,fileName);const temporaryPath=resolve(storeDir,`.pending-${randomUUID()}`);
  const stored={...record,recordHmac:hmac(token,recordMessage(record))};
  const handle=await open(temporaryPath,'wx',0o600);
  try{await handle.writeFile(`${JSON.stringify(stored)}\n`,'utf8');await handle.sync();}
  finally{await handle.close();}
  try{
    await link(temporaryPath,finalPath);await syncDirectory(storeDir);
    return {record:stored,created:true};
  }catch(error){
    if(error?.code!=='EEXIST')throw error;
    return {record:await loadRecord(finalPath,token),created:false};
  }finally{await rm(temporaryPath,{force:true});}
}
function publicReceipt(record,token){
  const base={receiptId:record.receiptId,receivedAt:record.receivedAt,payloadSha256:record.payloadSha256};
  return {...base,receiptSignature:hmac(token,receiptMessage(base))};
}

export async function createAuditReceiver({tokenFile,storeDir,now=()=>new Date()}={}){
  if(typeof tokenFile!=='string'||typeof storeDir!=='string')throw new Error('tokenFile and storeDir are required');
  const token=(await readFile(tokenFile,'utf8')).trim();
  if(token.length<32||token.length>4096||/[\r\n]/.test(token))throw new Error('invalid receiver token');
  await mkdir(storeDir,{recursive:true,mode:0o700});await access(storeDir,constants.R_OK|constants.W_OK);
  return createServer(async(request,response)=>{
    try{
      const url=new URL(request.url??'/','http://receiver.invalid');
      if(url.pathname==='/health'&&request.method==='GET'&&!url.search){send(response,200,{status:'ok'});return;}
      if(url.pathname!=='/v1/audit-anchors'||url.search)throw new HttpError(404,'not_found');
      if(request.method!=='POST')throw new HttpError(405,'method_not_allowed');
      authenticate(request.headers.authorization,token);
      if((request.headers['content-type']??'').split(';',1)[0].trim().toLowerCase()!=='application/json'){
        throw new HttpError(415,'unsupported_media_type');
      }
      const idempotencyKey=request.headers['idempotency-key'];
      if(typeof idempotencyKey!=='string'||idempotencyKey.length<8||idempotencyKey.length>200||/[\r\n]/.test(idempotencyKey)){
        throw new HttpError(422,'invalid_idempotency_key');
      }
      const rawBody=await bodyFrom(request);let payload;
      try{payload=validatePayload(JSON.parse(rawBody.toString('utf8')));}
      catch(error){if(error instanceof HttpError)throw error;throw new HttpError(422,'invalid_anchor_payload');}
      if(idempotencyKey!==`${payload.anchorDate}:${payload.rootHash}`)throw new HttpError(422,'idempotency_key_mismatch');
      const payloadSha256=createHash('sha256').update(rawBody).digest('hex');
      const keyHash=createHash('sha256').update(idempotencyKey).digest('hex');
      const receivedAt=now().toISOString();
      const receiptId=`ttl-audit-${keyHash.slice(0,24)}`;
      const result=await persistRecord({storeDir,fileName:`${keyHash}.json`,token,record:{version:1,idempotencyKey,
        receiptId,receivedAt,payloadSha256,rawBodyBase64:rawBody.toString('base64')}});
      if(result.record.idempotencyKey!==idempotencyKey||result.record.payloadSha256!==payloadSha256||
        result.record.rawBodyBase64!==rawBody.toString('base64'))throw new HttpError(409,'idempotency_conflict');
      send(response,result.created?201:200,publicReceipt(result.record,token));
    }catch(error){
      const status=error instanceof HttpError?error.status:500;
      const code=error instanceof HttpError?error.code:'internal_error';
      send(response,status,{error:code});
    }
  });
}

async function main(){
  const tokenFile=process.env.AUDIT_RECEIVER_TOKEN_FILE;
  const storeDir=process.env.AUDIT_RECEIVER_STORE_DIR;
  const host=process.env.AUDIT_RECEIVER_HOST??'127.0.0.1';
  const port=Number(process.env.AUDIT_RECEIVER_PORT??43100);
  if(!Number.isInteger(port)||port<1||port>65535)throw new Error('invalid receiver port');
  const server=await createAuditReceiver({tokenFile,storeDir});
  server.headersTimeout=10_000;server.requestTimeout=15_000;server.keepAliveTimeout=5_000;
  await new Promise((resolvePromise,reject)=>{server.once('error',reject);server.listen(port,host,resolvePromise);});
  process.stdout.write(`Audit receiver listening on ${host}:${port}\n`);
  const shutdown=()=>server.close(()=>process.exit(0));
  process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
}

const entry=process.argv[1]?pathToFileURL(resolve(process.argv[1])).href:'';
if(import.meta.url===entry)void main().catch((error)=>{process.stderr.write(`Audit receiver failed: ${error.message}\n`);process.exitCode=1;});
