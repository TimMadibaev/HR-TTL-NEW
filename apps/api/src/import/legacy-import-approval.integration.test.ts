import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import type { PoolClient,QueryResult } from 'pg';
import { Pool } from 'pg';
import { legacyImportRunSchema,type AuthUser,type CreateLegacyImportRun } from '@ttl-hr/contracts';
import type { DatabaseService } from '../database.service';
import { getConfig } from '../config';
import { LegacyImportService } from './legacy-import.service';

test('HR registers a hashed import report and only the general director approves it',async(context)=>{
  const config=getConfig();if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const client=await pool.connect();await client.query('BEGIN');
  const originalQuery=client.query.bind(client) as PoolClient['query'];
  const proxy={query:((text:string,values?:unknown[])=>{
    if(['BEGIN','COMMIT','ROLLBACK'].includes(text))return Promise.resolve({rows:[],rowCount:null} as unknown as QueryResult);
    return originalQuery(text,values);
  }) as PoolClient['query'],release:()=>undefined};
  const db={pool:{connect:async()=>proxy,query:originalQuery}} as unknown as DatabaseService;
  const service=new LegacyImportService(db);const hrId=randomUUID();const directorId=randomUUID();const adminId=randomUUID();
  const hr:AuthUser={id:hrId,email:`hr-${hrId}@example.invalid`,displayName:'HR test',role:'hr_specialist'};
  const director:AuthUser={id:directorId,email:`director-${directorId}@example.invalid`,displayName:'Director test',role:'general_director'};
  const admin:AuthUser={id:adminId,email:`admin-${adminId}@example.invalid`,displayName:'Admin test',role:'platform_admin'};
  try{
    for(const user of [hr,director,admin])await client.query(`INSERT INTO users
      (id,email,display_name,role,password_hash,totp_secret_ciphertext) VALUES ($1,$2,$3,$4,'test','test')`,
    [user.id,user.email,user.displayName,user.role]);
    const hash='a'.repeat(64);const input:CreateLegacyImportRun={reportVersion:'ttl-legacy-import-report-v1',
      generatedAt:'2026-11-27T13:00:00.000Z',sourceSystem:'ttl-legacy-php',inputSha256:hash,
      mappingSha256:'b'.repeat(64),reportSha256:'c'.repeat(64),totalRecords:4,validRecords:4,
      applicableRecords:3,mappedRecords:4,blockedRecords:0,alreadyImportedRecords:1,warnings:1,
      targetCheck:'completed',result:'ready_for_review',issueCounts:{SOURCE_ALREADY_IMPORTED:1}};
    await assert.rejects(service.create(input,admin),(error:unknown)=>error instanceof ForbiddenException);
    const created=legacyImportRunSchema.parse(await service.create(input,hr));assert.equal(created.status,'pending_approval');
    assert.equal(created.canDecide,false);assert.deepEqual(created.report,input);
    await assert.rejects(service.decide(created.id,{decision:'approve',orderNumber:'1',orderDate:'2026-11-27'},hr),
      (error:unknown)=>error instanceof ForbiddenException);
    const approved=legacyImportRunSchema.parse(await service.decide(created.id,
      {decision:'approve',orderNumber:'IMP-1',orderDate:'2026-11-27'},director));
    assert.equal(approved.status,'approved');assert.equal(approved.orderNumber,'IMP-1');assert.equal(approved.decidedByName,'Director test');
    const audit=await client.query<{event_type:string;chain_sequence:string;details:Record<string,unknown>}>(
      `SELECT event_type,chain_sequence::text,details FROM legacy_import_audit_events WHERE run_id=$1 ORDER BY id`,[created.id]);
    assert.deepEqual(audit.rows.map((row)=>row.event_type),['registered','approved']);
    assert.equal(JSON.stringify(audit.rows).includes('HR test'),false);
    for(const event of audit.rows)assert.deepEqual((await client.query<{is_valid:boolean;error_code:string|null}>(
      'SELECT is_valid,error_code FROM audit_chain_verify_source($1)',[event.chain_sequence])).rows[0],{is_valid:true,error_code:null});
  }finally{await client.query('ROLLBACK');client.release();await pool.end();}
});
