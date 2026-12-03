import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuthUser,OrganizationTree } from '@ttl-hr/contracts';
import type { DatabaseService } from '../database.service';
import { OrganizationService } from './organization.service';

test('rename request accepts a department added after the initial structure snapshot',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'hr@example.invalid',displayName:'HR',role:'hr_admin'};
  const effectiveDate='2026-12-03';
  let requestId='';
  const db={pool:{query:async(sql:string,params:unknown[]=[]):Promise<{rows:unknown[];rowCount:number}>=>{
    if(sql.includes('::date::text today'))return {rows:[{today:effectiveDate}],rowCount:1};
    if(sql.includes('FROM organization_node_versions')){
      assert.equal(params[0],'unit-new');
      return {rows:[{id:'version-new',node_id:'unit-new',parent_id:'ceo',status:'active',effective_from:effectiveDate,effective_to:null,version:1}],rowCount:1};
    }
    if(sql.includes('INSERT INTO organization_change_requests')){
      requestId=String(params[0]);assert.equal(params[1],'unit-new');assert.equal(params[2],'rename');
      return {rows:[],rowCount:1};
    }
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{
      id:requestId,node_id:'unit-new',node_name:'Студия «Наво»',action:'rename',new_name:'Студия «Наво»',
      new_parent_id:null,new_kind:null,status:'pending_approval',effective_date:effectiveDate,basis:'Уточнение названия',
      created_by_name:'HR',created_at:new Date('2026-12-03T00:00:00Z'),decided_by_name:null,decided_at:null,
      rejection_reason:null,conflict_reason:null,order_number:null,order_date:null,
    }],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{id:'ceo',name:'Генеральный директор',kind:'unit',status:'active',effectiveStatus:'active',children:[
    {id:'unit-new',name:'Студия Наво',kind:'unit',status:'active',effectiveStatus:'active',children:[]},
  ]}]} as OrganizationTree);
  const result=await service.createRequest({nodeId:'unit-new',action:'rename',newName:'Студия «Наво»',
    effectiveDate,basis:'Уточнение названия',idempotencyKey:'new-unit-rename-1'},actor);
  assert.equal(result.nodeId,'unit-new');
  assert.equal(result.status,'pending_approval');
});
