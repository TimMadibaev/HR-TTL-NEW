import IORedis from 'ioredis';
import { Pool } from 'pg';
import { getWorkerConfig } from './config';

async function main():Promise<void>{const config=getWorkerConfig();const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:2_000});
  const redis=new IORedis(config.redisUrl,{maxRetriesPerRequest:1,connectTimeout:2_000});
  try{if(await redis.ping()!=='PONG')throw new Error('Redis PING failed');
    const result=await pool.query<{status:string;age_seconds:string;redis_ok:boolean}>(`SELECT status,
      extract(epoch FROM now()-last_seen_at)::text age_seconds,coalesce((details->>'redisOk')::boolean,false) redis_ok
      FROM worker_heartbeats WHERE worker_name='employee-export'`);const row=result.rows[0];
    if(!row||row.status!=='ready'||!row.redis_ok||Number(row.age_seconds)>45)throw new Error('Worker heartbeat is stale or degraded');
  }finally{redis.disconnect();await pool.end();}}

void main().catch((error:unknown)=>{process.stderr.write(`${error instanceof Error?error.message:'Worker healthcheck failed'}\n`);process.exitCode=1;});
