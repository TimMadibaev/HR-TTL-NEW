import { createHash,createHmac,timingSafeEqual } from 'node:crypto';
import type { Pool,PoolClient,QueryResult } from 'pg';

type Queryable=Pick<Pool,'query'>|Pick<PoolClient,'query'>;
type VerificationRow={is_valid:boolean;entry_count:string;last_sequence:string;root_hash:string;error_code:string|null};
type SourceVerificationRow={is_valid:boolean;error_code:string|null};
type SampleRow={chain_sequence:string;source_table:string;source_id:string;record_hash:string};
type Receipt={receiptId:string;receivedAt:string;payloadSha256:string;receiptSignature:string};

export interface AuditAnchorOptions{
  database:Queryable;
  endpoint:string;
  token:string;
  appEnv:'local'|'production';
  now?:Date;
  timeoutMs?:number;
  request?:typeof fetch;
}

export interface AuditAnchorResult{anchorDate:string;chainSequence:number;rootHash:string;receiptId:string;receivedAt:string}

function dateOnly(value:Date):string{return value.toISOString().slice(0,10);}
function safeCode(error:unknown):string{
  if(error instanceof Error&&/^[a-z0-9_:-]{1,80}$/i.test(error.message))return error.message.toLowerCase();
  return 'anchor_delivery_failed';
}
function receipt(value:unknown):Receipt{
  if(!value||typeof value!=='object')throw new Error('invalid_anchor_receipt');
  const item=value as Partial<Receipt>;
  if(typeof item.receiptId!=='string'||item.receiptId.length<8||item.receiptId.length>200||
    typeof item.receivedAt!=='string'||!Number.isFinite(Date.parse(item.receivedAt))||
    typeof item.payloadSha256!=='string'||!/^[0-9a-f]{64}$/.test(item.payloadSha256)||
    typeof item.receiptSignature!=='string'||!/^[0-9a-f]{64}$/.test(item.receiptSignature))throw new Error('invalid_anchor_receipt');
  return item as Receipt;
}
function receiptSignature(token:string,value:Receipt):string{
  return createHmac('sha256',token).update(JSON.stringify([value.receiptId,value.receivedAt,value.payloadSha256])).digest('hex');
}
function signatureMatches(expected:string,actual:string):boolean{
  const left=Buffer.from(expected,'hex');const right=Buffer.from(actual,'hex');
  return left.length===right.length&&timingSafeEqual(left,right);
}
async function incident(database:Queryable,key:string,title:string,summary:string,errorCode:string):Promise<void>{
  await database.query(`INSERT INTO operational_incidents
    (incident_key,source_type,severity,title,summary,error_code,retry_mode)
    VALUES ($1,'audit_anchor','critical',$2,$3,$4,'automatic')
    ON CONFLICT (incident_key) DO UPDATE SET status='open',resolved_at=NULL,title=EXCLUDED.title,summary=EXCLUDED.summary,
      error_code=EXCLUDED.error_code,attempt_count=operational_incidents.attempt_count+1,last_occurred_at=now(),updated_at=now()`,
  [key,title,summary,errorCode]);
}
async function resolveIncident(database:Queryable,key:string):Promise<void>{
  await database.query(`UPDATE operational_incidents SET status='resolved',resolved_at=now(),updated_at=now()
    WHERE incident_key=$1 AND status='open'`,[key]);
}

export async function runAuditAnchor(options:AuditAnchorOptions):Promise<AuditAnchorResult>{
  const endpoint=new URL(options.endpoint);
  if(endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw new Error('invalid_anchor_endpoint');
  if(options.appEnv==='production'&&endpoint.protocol!=='https:')throw new Error('anchor_https_required');
  if(options.appEnv==='local'&&!['https:','http:'].includes(endpoint.protocol))throw new Error('invalid_anchor_endpoint');
  if(options.token.length<32||options.token.length>4096||/[\r\n]/.test(options.token))throw new Error('invalid_anchor_token');
  const verification=(await options.database.query(
    `SELECT is_valid,entry_count::text,last_sequence::text,root_hash,error_code FROM audit_chain_verify()`
  )) as unknown as QueryResult<VerificationRow>;
  const check=verification.rows[0];
  if(!check?.is_valid){
    const code=check?.error_code??'audit_chain_verification_failed';
    await incident(options.database,'audit-chain-integrity','Нарушена целостность журнала аудита',
      'Автоматическая проверка цепочки аудита обнаружила несоответствие. Требуется расследование без изменения исходных записей.',code);
    throw new Error(code);
  }
  if(options.appEnv==='production'){
    const sourceVerification=(await options.database.query(
      `SELECT is_valid,error_code FROM audit_chain_verify_sources()`
    )) as unknown as QueryResult<SourceVerificationRow>;
    const sourceCheck=sourceVerification.rows[0];
    if(!sourceCheck?.is_valid){
      const code=sourceCheck?.error_code??'audit_source_verification_failed';
      await incident(options.database,'audit-chain-integrity','Нарушена целостность журнала аудита',
        'Суточная проверка обнаружила отсутствие или изменение исходной записи аудита. Требуется расследование без ручного исправления цепочки.',code);
      throw new Error(code);
    }
  }
  await resolveIncident(options.database,'audit-chain-integrity');
  const samples=(await options.database.query(`SELECT chain_sequence::text,source_table,source_id::text,encode(record_hash,'hex') record_hash
    FROM audit_chain_index ORDER BY chain_sequence DESC LIMIT 10`)) as unknown as QueryResult<SampleRow>;
  const now=options.now??new Date();const anchorDate=dateOnly(now);
  const payload={version:1,anchorDate,generatedAt:now.toISOString(),chainSequence:Number(check.last_sequence),
    entryCount:Number(check.entry_count),rootHash:check.root_hash,controlSample:samples.rows.reverse().map((item)=>({
      sequence:Number(item.chain_sequence),sourceTable:item.source_table,sourceId:item.source_id,recordHash:item.record_hash}))};
  const body=JSON.stringify(payload);const payloadSha256=createHash('sha256').update(body).digest('hex');
  await options.database.query(`INSERT INTO audit_anchor_deliveries
    (anchor_date,chain_sequence,entry_count,root_hash,payload_sha256,status)
    VALUES ($1,$2,$3,$4,$5,'pending')
    ON CONFLICT (anchor_date) DO UPDATE SET chain_sequence=EXCLUDED.chain_sequence,entry_count=EXCLUDED.entry_count,
      root_hash=EXCLUDED.root_hash,payload_sha256=EXCLUDED.payload_sha256,status='pending',attempt_count=audit_anchor_deliveries.attempt_count+1,
      receipt_id=NULL,receiver_timestamp=NULL,error_code=NULL,delivered_at=NULL,updated_at=now()`,
  [anchorDate,check.last_sequence,check.entry_count,check.root_hash,payloadSha256]);
  try{
    const response=await (options.request??fetch)(endpoint,{method:'POST',headers:{Authorization:`Bearer ${options.token}`,
      'Content-Type':'application/json','Idempotency-Key':`${anchorDate}:${check.root_hash}`},body,
      signal:AbortSignal.timeout(options.timeoutMs??10_000)});
    if(!response.ok)throw new Error(`anchor_http_${response.status}`);
    const accepted=receipt(await response.json());
    if(accepted.payloadSha256!==payloadSha256)throw new Error('anchor_receipt_hash_mismatch');
    if(!signatureMatches(receiptSignature(options.token,accepted),accepted.receiptSignature))throw new Error('anchor_receipt_signature_mismatch');
    await options.database.query(`UPDATE audit_anchor_deliveries SET status='delivered',receipt_id=$2,receiver_timestamp=$3,
      error_code=NULL,delivered_at=now(),updated_at=now() WHERE anchor_date=$1`,[anchorDate,accepted.receiptId,accepted.receivedAt]);
    await resolveIncident(options.database,'audit-anchor-delivery');
    return {anchorDate,chainSequence:Number(check.last_sequence),rootHash:check.root_hash,
      receiptId:accepted.receiptId,receivedAt:accepted.receivedAt};
  }catch(error){
    const code=safeCode(error);
    await options.database.query(`UPDATE audit_anchor_deliveries SET status='failed',error_code=$2,updated_at=now() WHERE anchor_date=$1`,[anchorDate,code]);
    await incident(options.database,'audit-anchor-delivery','Не подтверждено внешнее закрепление аудита',
      'Внешний append-only контур не подтвердил суточный корневой хеш. Автоматический запуск необходимо повторить.',code);
    throw error;
  }
}
