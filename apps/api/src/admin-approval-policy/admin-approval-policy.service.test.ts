import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import type { AuthUser } from '@ttl-hr/contracts';
import type { DatabaseService } from '../database.service';
import { AdminApprovalPolicyService } from './admin-approval-policy.service';

const admin:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'admin@example.invalid',displayName:'Admin',role:'platform_admin'};
const hr:AuthUser={...admin,id:'00000000-0000-4000-8000-000000000002',role:'hr_specialist'};
const director:AuthUser={...admin,id:'00000000-0000-4000-8000-000000000003',role:'general_director'};

test('only administrator can enable direct decisions; change is audited and can be reverted',async()=>{
  let enabled=false;const events:Array<[string,boolean,boolean]>=[];
  const query=async(sql:string,params:unknown[]=[])=>{
    if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK')return {rows:[],rowCount:0};
    if(sql.startsWith('SELECT enabled'))return {rows:[{enabled}],rowCount:1};
    if(sql.startsWith('UPDATE admin_approval_policy')){enabled=Boolean(params[0]);return {rows:[],rowCount:1};}
    if(sql.startsWith('INSERT INTO admin_approval_policy_events')){events.push(params as [string,boolean,boolean]);return {rows:[],rowCount:1};}
    throw new Error(`Unexpected SQL: ${sql}`);
  };
  const db={pool:{query,connect:async()=>({query,release:()=>undefined})}} as unknown as DatabaseService;
  const service=new AdminApprovalPolicyService(db);
  assert.equal(await service.canDecide(admin),false);
  assert.equal(await service.canDecide(director),true);
  await assert.rejects(service.update(hr,true),ForbiddenException);
  assert.deepEqual(await service.update(admin,true),{enabled:true});
  assert.equal(await service.canDecide(admin),true);
  assert.deepEqual(await service.update(admin,false),{enabled:false});
  assert.equal(await service.canDecide(admin),false);
  assert.deepEqual(events,[[admin.id,false,true],[admin.id,true,false]]);
});
