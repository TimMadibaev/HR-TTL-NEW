import { hostname } from 'node:os';
import { EmployeeExportProcessor } from '@ttl-hr/background';
import { employeeExportQueueJobName,employeeExportQueueName,employeeExportQueuePayloadSchema } from '@ttl-hr/contracts';
import { Queue,Worker,type Job } from 'bullmq';
import IORedis from 'ioredis';
import { Pool,type PoolClient } from 'pg';
import { getWorkerConfig } from './config';

type OutboxRow={id:string;aggregate_id:string;payload:unknown;attempts:number;retry_generation:number};
const workerName='employee-export';
const workerId=`${hostname()}:${process.pid}`;
const MAX_OUTBOX_ATTEMPTS=8;

function queueJobId(row:Pick<OutboxRow,'id'|'attempts'|'retry_generation'>):string{
  return `${row.id}-${row.retry_generation}-${row.attempts}`;
}

async function recordOutboxIncident(pool:Pool,row:OutboxRow):Promise<void>{
  const incident=await pool.query<{id:string;attempt_count:number}>(`INSERT INTO operational_incidents
    (incident_key,source_type,source_id,severity,title,summary,error_code,retry_mode,next_retry_at)
    VALUES ($1,'outbox_publish',$2,'critical','Экспорт не передан в очередь',
      'После восьми попыток задача помещена в карантин. Проверьте Redis и повторите отправку.','queue_unavailable','manual',NULL)
    ON CONFLICT(incident_key) DO UPDATE SET status='open',severity='critical',error_code='queue_unavailable',
      attempt_count=operational_incidents.attempt_count+1,last_occurred_at=now(),next_retry_at=NULL,resolved_at=NULL,updated_at=now()
    RETURNING id::text,attempt_count`,[`outbox:${row.id}`,row.id]);
  await pool.query(`INSERT INTO operational_incident_events(incident_id,event_type)
    VALUES ($1,$2)`,[incident.rows[0]!.id,incident.rows[0]!.attempt_count===1?'opened':'recurred']);
}

async function resolveIncident(pool:Pool,key:string):Promise<void>{
  const resolved=await pool.query<{id:string}>(`UPDATE operational_incidents SET status='resolved',resolved_at=now(),
    next_retry_at=NULL,updated_at=now() WHERE incident_key=$1 AND status='open' RETURNING id::text`,[key]);
  if(resolved.rowCount)await pool.query(`INSERT INTO operational_incident_events(incident_id,event_type)
    VALUES ($1,'resolved')`,[resolved.rows[0]!.id]);
}

async function claimOutbox(client:PoolClient):Promise<OutboxRow|null> {
  await client.query('BEGIN');
  try{
    const found=await client.query<OutboxRow>(`SELECT id,aggregate_id,payload,attempts,retry_generation FROM outbox_messages
      WHERE type='employee_export_requested' AND status='pending' AND next_attempt_at<=now()
      ORDER BY next_attempt_at,id FOR UPDATE SKIP LOCKED LIMIT 1`);
    const row=found.rows[0];if(!row){await client.query('COMMIT');return null;}
    await client.query(`UPDATE outbox_messages SET attempts=LEAST(attempts+1,32000),locked_by=$2,locked_at=now(),
      next_attempt_at=now()+interval '30 seconds' WHERE id=$1`,[row.id,workerId]);
    await client.query('COMMIT');return {...row,attempts:row.attempts+1};
  }catch(error){await client.query('ROLLBACK');throw error;}
}

async function publish(queue:Queue,pool:Pool):Promise<void> {
  const client=await pool.connect();let row:OutboxRow|null=null;
  try{row=await claimOutbox(client);}finally{client.release();}
  if(!row)return;
  try{
    const payload=employeeExportQueuePayloadSchema.parse(row.payload);
    await queue.add(employeeExportQueueJobName,payload,{jobId:queueJobId(row),attempts:3,
      backoff:{type:'exponential',delay:1_000},removeOnComplete:{age:86_400,count:1_000},removeOnFail:{age:604_800,count:5_000}});
    await pool.query(`UPDATE outbox_messages SET status='published',published_at=now(),last_error=NULL,
      locked_by=NULL,locked_at=NULL WHERE id=$1`,[row.id]);
    await resolveIncident(pool,`outbox:${row.id}`);
  }catch(error){
    if(row.attempts>=MAX_OUTBOX_ATTEMPTS){
      await pool.query(`UPDATE outbox_messages SET status='failed',next_attempt_at=now(),last_error='queue_unavailable',
        locked_by=NULL,locked_at=NULL WHERE id=$1`,[row.id]);
      await recordOutboxIncident(pool,row);
    }else await pool.query(`UPDATE outbox_messages SET status='pending',
        next_attempt_at=now()+(LEAST($2,300)*interval '1 second'),last_error='queue_unavailable',
        locked_by=NULL,locked_at=NULL WHERE id=$1`,[row.id,2**Math.min(row.attempts,8)]);
    throw error;
  }
}

async function reconcile(queue:Queue,pool:Pool):Promise<void> {
  const rows=await pool.query<OutboxRow>(`SELECT o.id,o.aggregate_id,o.payload,o.attempts,o.retry_generation FROM outbox_messages o
    JOIN employee_export_jobs j ON j.id=o.aggregate_id WHERE o.type='employee_export_requested'
      AND o.status='published' AND j.status='queued' ORDER BY j.created_at LIMIT 100`);
  for(const row of rows.rows){const payload=employeeExportQueuePayloadSchema.parse(row.payload);
    await queue.add(employeeExportQueueJobName,payload,{jobId:queueJobId(row),attempts:3,backoff:{type:'exponential',delay:1_000},
      removeOnComplete:{age:86_400,count:1_000},removeOnFail:{age:604_800,count:5_000}});}
}

async function main():Promise<void> {
  const config=getWorkerConfig();const pool=new Pool({connectionString:config.databaseUrl,max:8,connectionTimeoutMillis:3_000});
  const parsedRedis=new URL(config.redisUrl);const redisBase={host:parsedRedis.hostname,port:Number(parsedRedis.port||6379),
    username:parsedRedis.username||undefined,password:parsedRedis.password||undefined,
    tls:parsedRedis.protocol==='rediss:'?{}:undefined};
  const monitorRedis=new IORedis(config.redisUrl,{maxRetriesPerRequest:1});
  monitorRedis.on('error',(error)=>process.stderr.write(`Redis monitor error: ${error.message}\n`));
  const queue=new Queue(employeeExportQueueName,{connection:{...redisBase,maxRetriesPerRequest:1}});
  const processor=new EmployeeExportProcessor(pool,config.privateDocumentRoot,config.piiKey);
  await pool.query(`UPDATE employee_export_jobs SET status='queued',next_attempt_at=now(),updated_at=now()
    WHERE status='processing' AND started_at<now()-interval '5 minutes'`);
  const worker=new Worker(employeeExportQueueName,async(job:Job)=>{
    if(job.name!==employeeExportQueueJobName)throw new Error(`Unsupported job: ${job.name}`);
    const payload=employeeExportQueuePayloadSchema.parse(job.data);const attempts=job.opts.attempts??1;
    await processor.process(payload.jobId,job.attemptsMade+1>=attempts);
  },{connection:{...redisBase,maxRetriesPerRequest:null},concurrency:config.concurrency});
  worker.on('failed',(job,error)=>process.stderr.write(`Job ${job?.id??'unknown'} failed: ${error.message}\n`));

  let relayRunning=false;let maintenanceRunning=false;
  const heartbeat=async(status:'ready'|'degraded'|'stopping'='ready')=>{
    let redisOk=true;try{await monitorRedis.ping();}catch{redisOk=false;status='degraded';}
    await pool.query(`INSERT INTO worker_heartbeats(worker_name,worker_id,status,details,last_seen_at,started_at)
      VALUES ($1,$2,$3,$4,now(),now()) ON CONFLICT (worker_name) DO UPDATE SET worker_id=EXCLUDED.worker_id,
      status=EXCLUDED.status,details=EXCLUDED.details,last_seen_at=now()`,[workerName,workerId,status,{redisOk,concurrency:config.concurrency}]);
  };
  const relay=async()=>{if(relayRunning)return;relayRunning=true;try{await publish(queue,pool);}catch(error){
    process.stderr.write(`Outbox relay error: ${error instanceof Error?error.message:'unknown'}\n`);}finally{relayRunning=false;}};
  const maintenance=async()=>{if(maintenanceRunning)return;maintenanceRunning=true;try{
    await pool.query(`UPDATE employee_export_jobs SET status='queued',next_attempt_at=now(),updated_at=now()
      WHERE status='processing' AND started_at<now()-interval '5 minutes'`);
    await reconcile(queue,pool);await processor.expireDue();await heartbeat();
  }catch(error){process.stderr.write(`Worker maintenance error: ${error instanceof Error?error.message:'unknown'}\n`);}finally{maintenanceRunning=false;}};
  await heartbeat();await relay();await maintenance();
  const relayTimer=setInterval(()=>{void relay();},2_000);const maintenanceTimer=setInterval(()=>{void maintenance();},15_000);
  let stopping=false;const shutdown=async(signal:string)=>{if(stopping)return;stopping=true;clearInterval(relayTimer);clearInterval(maintenanceTimer);
    process.stdout.write(`Received ${signal}; closing worker gracefully.\n`);await heartbeat('stopping').catch(()=>undefined);
    await worker.close();await queue.close();await monitorRedis.quit();await pool.end();};
  process.once('SIGINT',()=>{void shutdown('SIGINT');});process.once('SIGTERM',()=>{void shutdown('SIGTERM');});
}

void main().catch((error:unknown)=>{process.stderr.write(`Worker startup failed: ${error instanceof Error?error.message:'unknown'}\n`);process.exitCode=1;});
