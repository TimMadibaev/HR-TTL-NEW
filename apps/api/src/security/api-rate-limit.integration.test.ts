import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { AppModule } from '../app.module';
import { getConfig } from '../config';

test('global API rate limit returns 429, emits headers and writes one audit event per window',async(context)=>{
  const originalRequests=process.env.API_RATE_LIMIT_REQUESTS;
  const originalWindow=process.env.API_RATE_LIMIT_WINDOW_SECONDS;
  process.env.API_RATE_LIMIT_REQUESTS='3';
  process.env.API_RATE_LIMIT_WINDOW_SECONDS='60';
  const config=getConfig();
  if(config.appEnv!=='local' || !['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});
  const ip=`2001:db8:${randomBytes(4).toString('hex')}::1`;
  const concurrentIp=`2001:db8:${randomBytes(4).toString('hex')}::1`;
  const rawSession=randomBytes(32).toString('hex');
  let app:Awaited<ReturnType<typeof NestFactory.create>>|undefined;
  try {
    app=await NestFactory.create(AppModule,{logger:false});
    app.getHttpAdapter().getInstance().set('trust proxy','loopback');
    app.setGlobalPrefix('api/v1');
    await app.listen(0,'127.0.0.1');
    const origin=await app.getUrl();
    for(let index=0;index<5;index++) assert.equal((await fetch(`${origin}/api/v1/health`)).status,200);
    const request=(sourceIp=ip)=>fetch(`${origin}/api/v1/organization/tree`,{headers:{
      'X-Forwarded-For':sourceIp,Cookie:`ttl_hr_session=${rawSession}`}});
    for(let index=0;index<3;index++) {
      const response=await request();
      assert.equal(response.status,401);
      assert.equal(response.headers.get('x-ratelimit-limit'),'3');
      assert.equal(response.headers.get('x-ratelimit-remaining'),String(2-index));
    }
    const limited=await request();
    assert.equal(limited.status,429);
    assert.match(limited.headers.get('retry-after')??'',/^\d+$/);
    assert.equal((await request()).status,429);
    const burst=await Promise.all(Array.from({length:10},()=>request(concurrentIp)));
    assert.equal(burst.filter((response)=>response.status===401).length,3);
    assert.equal(burst.filter((response)=>response.status===429).length,7);
    const audit=await pool.query<{key_hash:string;session_hash:string|null;ip:string;method:string;route:string;request_limit:number;observed_count:number}>(
      `SELECT key_hash,session_hash,ip,method,route,request_limit,observed_count FROM api_rate_limit_audit_events
       WHERE ip=$1 ORDER BY id`,[ip]);
    assert.equal(audit.rowCount,1);
    assert.deepEqual({...audit.rows[0],key_hash:undefined,session_hash:undefined},{
      key_hash:undefined,session_hash:undefined,ip,method:'GET',route:'/api/v1/organization/tree',request_limit:3,observed_count:4,
    });
    assert.equal(audit.rows[0]!.session_hash,createHash('sha256').update(rawSession).digest('hex'));
    assert.notEqual(audit.rows[0]!.session_hash,rawSession);
    const concurrentAudit=await pool.query<{key_hash:string}>(
      'SELECT key_hash FROM api_rate_limit_audit_events WHERE ip=$1',[concurrentIp]);
    assert.equal(concurrentAudit.rowCount,1);
    await pool.query('DELETE FROM api_rate_limit_buckets WHERE key_hash IN ($1,$2)',
      [audit.rows[0]!.key_hash,concurrentAudit.rows[0]!.key_hash]);
    await pool.query('DELETE FROM api_rate_limit_audit_events WHERE ip=ANY($1::text[])',[[ip,concurrentIp]]);
  } finally {
    await app?.close();
    await pool.end();
    if(originalRequests===undefined) delete process.env.API_RATE_LIMIT_REQUESTS;
    else process.env.API_RATE_LIMIT_REQUESTS=originalRequests;
    if(originalWindow===undefined) delete process.env.API_RATE_LIMIT_WINDOW_SECONDS;
    else process.env.API_RATE_LIMIT_WINDOW_SECONDS=originalWindow;
  }
});
