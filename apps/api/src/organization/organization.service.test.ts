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

test('identical rename retry resumes a request left pending after automatic approval failed',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'admin@example.invalid',displayName:'Admin',role:'platform_admin'};
  const id='00000000-0000-4000-8000-000000000005';let fingerprint='';
  const db={pool:{query:async(sql:string,params:unknown[]=[])=>{
    if(sql.includes('::date::text today'))return {rows:[{today:'2026-12-05'}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:'unit-news',parent_id:'ceo',status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('INSERT INTO organization_change_requests')){fingerprint=String(params[7]);throw Object.assign(new Error('duplicate'),{code:'23505'});}
    if(sql.includes('WHERE r.created_by=$1 AND r.idempotency_key=$2'))return {rows:[],rowCount:0};
    if(sql.includes("status='pending_approval' AND action<>'create'")){
      assert.deepEqual(params,['unit-news',actor.id]);return {rows:[{id,request_fingerprint:fingerprint}],rowCount:1};
    }
    if(sql.includes('FROM organization_change_requests'))return {rows:[{id,node_id:'unit-news',node_name:'Информационное агентство «Наво»',
      action:'rename',new_name:'Информационное агентство «Наво»',new_name_tg:null,new_parent_id:null,new_kind:null,
      status:'pending_approval',effective_date:'2026-12-05',basis:'Уточнение названия',created_by_name:'Admin',
      created_at:new Date('2026-12-05T00:00:00Z'),decided_by_name:null,decided_at:null,rejection_reason:null,
      conflict_reason:null,order_number:null,order_date:null}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{id:'ceo',name:'Генеральный директор',kind:'unit',status:'active',effectiveStatus:'active',children:[
    {id:'unit-news',name:'Старое название',kind:'unit',status:'active',effectiveStatus:'active',children:[]},
  ]}]} as OrganizationTree);
  const result=await service.createRequest({nodeId:'unit-news',action:'rename',newName:'Информационное агентство «Наво»',
    effectiveDate:'2026-12-05',basis:'Уточнение названия',idempotencyKey:'retry-key'},actor);
  assert.equal(result.id,id);
  assert.equal(result.status,'pending_approval');
});

test('new position request retains its Tajik title for director approval',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'hr@example.invalid',displayName:'HR',role:'hr_admin'};
  let retained=false;
  const db={pool:{query:async(sql:string,params:unknown[]=[])=>{
    if(sql.includes('::date::text today'))return {rows:[{today:'2026-12-03'}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:'unit-hr',parent_id:'ceo',status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('INSERT INTO organization_change_requests')){
      assert.equal(params[2],'create');assert.equal(params[10],'Мудири кадрҳо');retained=true;
      return {rows:[],rowCount:1};
    }
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{id:'00000000-0000-4000-8000-000000000003',node_id:'unit-hr',
      node_name:'Начальник отдела кадров',action:'create',new_name:'Начальник отдела кадров',new_name_tg:'Мудири кадрҳо',
      new_parent_id:'unit-hr',new_kind:'position',status:'pending_approval',effective_date:'2026-12-03',basis:'Приказ №3',
      created_by_name:'HR',created_at:new Date('2026-12-03T00:00:00Z'),decided_by_name:null,decided_at:null,
      rejection_reason:null,conflict_reason:null,order_number:null,order_date:null}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{id:'ceo',name:'Генеральный директор',kind:'unit',status:'active',effectiveStatus:'active',children:[
    {id:'unit-hr',name:'Отдел кадров',kind:'unit',status:'active',effectiveStatus:'active',children:[]},
  ]}]} as OrganizationTree);
  const result=await service.createRequest({nodeId:'unit-hr',action:'create',newKind:'position',newName:'Начальник отдела кадров',
    newNameTg:'Мудири кадрҳо',effectiveDate:'2026-12-03',basis:'Приказ №3',idempotencyKey:'create-hr-head'},actor);
  assert.equal(result.newNameTg,'Мудири кадрҳо');assert.equal(retained,true);
});

test('approved position transfer updates its department and title in one decision',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'director@example.invalid',displayName:'Director',role:'general_director'};
  let moved=false;let renamed=false;let versionParent='';
  const request={id:'00000000-0000-4000-8000-000000000004',node_id:'position-electrician',node_name:'Главный электрик',
    action:'move',new_name:'Главный электрик',new_name_tg:null,new_parent_id:'unit-technical',new_kind:null,
    status:'applied',effective_date:'2026-12-04',basis:'Приказ №4',created_by_name:'HR',created_at:new Date('2026-12-04T00:00:00Z'),
    decided_by_name:'Director',decided_at:new Date('2026-12-04T01:00:00Z'),rejection_reason:null,conflict_reason:null,order_number:null,order_date:null};
  const query=async(sql:string,params:unknown[]=[])=>{
    if(sql==='BEGIN'||sql==='COMMIT'||sql==='ROLLBACK')return {rows:[],rowCount:0};
    if(sql.includes('::date::text today'))return {rows:[{today:'2026-12-04'}],rowCount:1};
    if(sql.includes('FROM organization_change_requests')&&sql.includes('FOR UPDATE'))return {rows:[{...request,status:'pending_approval',expected_version:1}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:request.node_id,parent_id:'unit-old',status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('UPDATE organization_nodes SET name=')){renamed=true;assert.equal(params[1],'Главный электрик');return {rows:[],rowCount:1};}
    if(sql.includes('UPDATE organization_nodes SET parent_id=')){moved=true;assert.equal(params[1],'unit-technical');return {rows:[],rowCount:1};}
    if(sql.includes('INSERT INTO organization_node_versions')){versionParent=String(params[2]);return {rows:[],rowCount:1};}
    if(sql.includes('FROM organization_change_requests'))return {rows:[request],rowCount:1};
    if(sql.includes('UPDATE hr_reference_entries')||sql.includes('UPDATE organization_node_versions')||sql.includes('UPDATE organization_change_requests')||sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  };
  const db={pool:{connect:async()=>({query,release:()=>{}}),query}} as unknown as DatabaseService;
  const result=await new OrganizationService(db).decide(request.id,{decision:'approve'},actor);
  assert.equal(result.status,'applied');assert.equal(moved,true);assert.equal(renamed,true);assert.equal(versionParent,'unit-technical');
});
