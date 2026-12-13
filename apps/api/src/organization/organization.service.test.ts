import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuthUser,OrganizationTree } from '@ttl-hr/contracts';
import type { DatabaseService } from '../database.service';
import { OrganizationService } from './organization.service';

test('a second active department with the same name under one parent is rejected',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'hr@example.invalid',displayName:'HR',role:'hr_admin'};
  const db={pool:{query:async()=>{throw new Error('A duplicate must be rejected before writing a request');}}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{
    id:'ceo',name:'Генеральный директор',kind:'position',status:'active',effectiveStatus:'active',children:[
      {id:'general',name:'Общий отдел',kind:'unit',status:'active',effectiveStatus:'active',children:[]},
      {id:'other',name:'Другой отдел',kind:'unit',status:'active',effectiveStatus:'active',children:[]},
    ],
  }]} as OrganizationTree);
  const base={effectiveDate:'2026-12-13',basis:'Проверка дублирования',idempotencyKey:'duplicate-unit'};
  await assert.rejects(service.createRequest({...base,nodeId:'ceo',action:'create',newKind:'unit',newName:'  ОБЩИЙ   ОТДЕЛ  '},actor),/уже есть действующее подразделение/);
  await assert.rejects(service.createRequest({...base,nodeId:'other',action:'rename',newName:'Общий отдел'},actor),/уже есть действующее подразделение/);
});

test('director decision conflicts if a department duplicate appeared after submission',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'director@example.invalid',displayName:'Director',role:'general_director'};
  const id='00000000-0000-4000-8000-000000000011';let inserted=false;let conflictReason='';
  const query=async(sql:string)=>{
    if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)||sql.startsWith('LOCK TABLE organization_nodes'))return {rows:[],rowCount:0};
    if(sql.includes('FROM organization_change_requests')&&sql.includes('FOR UPDATE'))return {rows:[{node_id:'ceo',action:'create',expected_version:1,status:'pending_approval',effective_date:'2026-12-13',new_name:'Общий отдел',new_name_tg:null,new_parent_id:'ceo',new_kind:'unit'}],rowCount:1};
    if(sql.includes('FROM organization_node_versions')&&sql.includes('FOR UPDATE'))return {rows:[{id:'v1',node_id:'ceo',parent_id:null,status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql==='SELECT name,kind FROM organization_nodes WHERE id=$1')return {rows:[{name:'Генеральный директор',kind:'position'}],rowCount:1};
    if(sql.includes('SELECT EXISTS ('))return {rows:[{duplicate:true}],rowCount:1};
    if(sql.includes('INSERT INTO organization_nodes')){inserted=true;return {rows:[],rowCount:1};}
    if(sql.includes("SET status='conflicted'")){conflictReason='В этой ветке уже есть действующее подразделение с таким названием';return {rows:[],rowCount:1};}
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{id,node_id:'ceo',node_name:'Общий отдел',action:'create',new_name:'Общий отдел',new_name_tg:null,new_parent_id:'ceo',new_kind:'unit',status:'conflicted',effective_date:'2026-12-13',basis:'Новый отдел',created_by_name:'HR',created_at:new Date(),decided_by_name:'Director',decided_at:new Date(),rejection_reason:null,conflict_reason:conflictReason,order_number:null,order_date:null}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  };
  const db={pool:{connect:async()=>({query,release:()=>{}}),query}} as unknown as DatabaseService;
  const result=await new OrganizationService(db).decide(id,{decision:'approve'},actor);
  assert.equal(result.status,'conflicted');assert.equal(inserted,false);assert.match(result.conflictReason??'',/уже есть действующее подразделение/);
});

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

test('department move may target a leadership position from the approved hierarchy',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'hr@example.invalid',displayName:'HR',role:'hr_admin'};
  let inserted=false;
  const db={pool:{query:async(sql:string,params:unknown[]=[])=>{
    if(sql.includes('::date::text today'))return {rows:[{today:'2026-12-05'}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:'billing',parent_id:'technical-director',status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('INSERT INTO organization_change_requests')){assert.equal(params[2],'move');assert.equal(params[11],'deputy');inserted=true;return {rows:[],rowCount:1};}
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{id:'00000000-0000-4000-8000-000000000006',node_id:'billing',node_name:'Отдел биллинга',action:'move',new_name:null,new_name_tg:null,new_parent_id:'deputy',new_kind:null,status:'pending_approval',effective_date:'2026-12-05',basis:'Новая схема',created_by_name:'HR',created_at:new Date('2026-12-05T00:00:00Z'),decided_by_name:null,decided_at:null,rejection_reason:null,conflict_reason:null,order_number:null,order_date:null}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{id:'ceo',name:'Генеральный директор',kind:'position',status:'active',effectiveStatus:'active',children:[
    {id:'technical-director',name:'Технический директор',kind:'position',status:'active',effectiveStatus:'active',children:[{id:'billing',name:'Отдел биллинга',kind:'unit',status:'active',effectiveStatus:'active',children:[]}]},
    {id:'deputy',name:'Заместитель генерального директора',kind:'position',status:'active',effectiveStatus:'active',children:[]},
  ]}]} as OrganizationTree);
  const result=await service.createRequest({nodeId:'billing',action:'move',newParentId:'deputy',effectiveDate:'2026-12-05',basis:'Новая схема',idempotencyKey:'move-billing-1'},actor);
  assert.equal(inserted,true);assert.equal(result.newParentId,'deputy');
});

test('leadership position may move beneath another leader without moving the company root',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'hr@example.invalid',displayName:'HR',role:'hr_admin'};
  let inserted=false;
  const db={pool:{query:async(sql:string,params:unknown[]=[])=>{
    if(sql.includes('::date::text today'))return {rows:[{today:'2026-12-05'}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:'technical-director',parent_id:'ceo',status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('INSERT INTO organization_change_requests')){assert.equal(params[2],'move');assert.equal(params[11],'deputy');inserted=true;return {rows:[],rowCount:1};}
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{id:'00000000-0000-4000-8000-000000000008',node_id:'technical-director',node_name:'Технический директор',action:'move',new_name:null,new_name_tg:null,new_parent_id:'deputy',new_kind:null,status:'pending_approval',effective_date:'2026-12-05',basis:'Новая схема',created_by_name:'HR',created_at:new Date('2026-12-05T00:00:00Z'),decided_by_name:null,decided_at:null,rejection_reason:null,conflict_reason:null,order_number:null,order_date:null}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{id:'ceo',name:'Генеральный директор',kind:'position',status:'active',effectiveStatus:'active',children:[
    {id:'technical-director',name:'Технический директор',kind:'position',status:'active',effectiveStatus:'active',children:[{id:'billing',name:'Отдел биллинга',kind:'unit',status:'active',effectiveStatus:'active',children:[]}]},
    {id:'deputy',name:'Заместитель генерального директора',kind:'position',status:'active',effectiveStatus:'active',children:[]},
  ]}]} as OrganizationTree);
  const result=await service.createRequest({nodeId:'technical-director',action:'move',newParentId:'deputy',effectiveDate:'2026-12-05',basis:'Новая схема',idempotencyKey:'move-leader-1'},actor);
  assert.equal(inserted,true);assert.equal(result.newParentId,'deputy');
  await assert.rejects(service.createRequest({nodeId:'ceo',action:'move',newParentId:'deputy',effectiveDate:'2026-12-05',basis:'Новая схема',idempotencyKey:'move-root-1'},actor),/Корневую ветку/);
});

test('a new deputy position may report directly to the general director',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'hr@example.invalid',displayName:'HR',role:'hr_admin'};
  let inserted=false;
  const db={pool:{query:async(sql:string,params:unknown[]=[])=>{
    if(sql.includes('::date::text today'))return {rows:[{today:'2026-12-05'}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:'ceo',parent_id:null,status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('INSERT INTO organization_change_requests')){
      assert.equal(params[1],'ceo');assert.equal(params[2],'create');assert.equal(params[11],'ceo');assert.equal(params[12],'position');inserted=true;
      return {rows:[],rowCount:1};
    }
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{
      id:'00000000-0000-4000-8000-000000000007',node_id:'ceo',node_name:'Заместитель генерального директора по развитию',
      action:'create',new_name:'Заместитель генерального директора по развитию',new_name_tg:'Муовини директори генералӣ оид ба рушд',
      new_parent_id:'ceo',new_kind:'position',status:'pending_approval',effective_date:'2026-12-05',basis:'Приказ №5',
      created_by_name:'HR',created_at:new Date('2026-12-05T00:00:00Z'),decided_by_name:null,decided_at:null,
      rejection_reason:null,conflict_reason:null,order_number:null,order_date:null,
    }],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new OrganizationService(db);
  service.tree=async()=>({snapshotVersion:'2026-05-19',source:'approved-company-structure',roots:[{
    id:'ceo',name:'Генеральный директор',kind:'position',status:'active',effectiveStatus:'active',children:[],
  }]} as OrganizationTree);
  const result=await service.createRequest({nodeId:'ceo',action:'create',newKind:'position',
    newName:'Заместитель генерального директора по развитию',newNameTg:'Муовини директори генералӣ оид ба рушд',
    effectiveDate:'2026-12-05',basis:'Приказ №5',idempotencyKey:'new-deputy-1'},actor);
  assert.equal(inserted,true);assert.equal(result.newParentId,'ceo');
});

test('tree uses the parent effective today while a future move is approved',async()=>{
  const db={pool:{query:async(sql:string)=>{
    if(sql.includes('UPDATE organization_change_requests'))return {rows:[],rowCount:0};
    if(sql.includes('SELECT id,name,kind,parent_id FROM organization_nodes'))return {rows:[
      {id:'ceo',name:'Генеральный директор',kind:'position',parent_id:null},
      {id:'technical-director',name:'Технический директор',kind:'position',parent_id:'ceo'},
      {id:'deputy',name:'Заместитель генерального директора',kind:'position',parent_id:'ceo'},
      {id:'billing',name:'Отдел биллинга',kind:'unit',parent_id:'deputy'},
    ],rowCount:4};
    if(sql.includes('SELECT DISTINCT ON(node_id)'))return {rows:[
      {node_id:'ceo',status:'active',parent_id:null},
      {node_id:'technical-director',status:'active',parent_id:'ceo'},
      {node_id:'deputy',status:'active',parent_id:'ceo'},
      {node_id:'billing',status:'active',parent_id:'technical-director'},
    ],rowCount:4};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const tree=await new OrganizationService(db).tree();
  const director=tree.roots[0]!.children.find((node)=>node.id==='technical-director');
  assert.equal(director?.children[0]?.id,'billing');
  assert.equal(tree.roots[0]!.children.find((node)=>node.id==='deputy')?.children.length,0);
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
    if(sql.startsWith('LOCK TABLE organization_nodes'))return {rows:[],rowCount:0};
    if(sql.includes('WITH RECURSIVE parents'))return {rows:[{cycle:false,target_kind:'unit',source_kind:'position'}],rowCount:1};
    if(sql==='SELECT name,kind FROM organization_nodes WHERE id=$1')return {rows:[{name:'Электрик',kind:'position'}],rowCount:1};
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

test('director decision marks a move conflicted if another change made the destination a descendant',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'director@example.invalid',displayName:'Director',role:'general_director'};
  const id='00000000-0000-4000-8000-000000000007';let moved=false;let conflictReason='';
  const query=async(sql:string,params:unknown[]=[])=>{
    if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)||sql.startsWith('LOCK TABLE organization_nodes'))return {rows:[],rowCount:0};
    if(sql.includes('FROM organization_change_requests')&&sql.includes('FOR UPDATE'))return {rows:[{node_id:'department-a',action:'move',expected_version:1,status:'pending_approval',effective_date:'2026-12-05',new_name:null,new_name_tg:null,new_parent_id:'department-b',new_kind:null}],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{id:'v1',node_id:'department-a',parent_id:'ceo',status:'active',effective_from:'2026-01-01',effective_to:null,version:1}],rowCount:1};
    if(sql.includes('WITH RECURSIVE parents'))return {rows:[{cycle:true,target_kind:'unit',source_kind:'unit'}],rowCount:1};
    if(sql.includes('UPDATE organization_nodes SET parent_id=')){moved=true;return {rows:[],rowCount:1};}
    if(sql.includes("SET status='conflicted'")){conflictReason=String(params[2]);return {rows:[],rowCount:1};}
    if(sql.includes('INSERT INTO organization_audit_events'))return {rows:[],rowCount:1};
    if(sql.includes('FROM organization_change_requests'))return {rows:[{id,node_id:'department-a',node_name:'Отдел A',action:'move',new_name:null,new_name_tg:null,new_parent_id:'department-b',new_kind:null,status:'conflicted',effective_date:'2026-12-05',basis:'Новая схема',created_by_name:'HR',created_at:new Date(),decided_by_name:'Director',decided_at:new Date(),rejection_reason:null,conflict_reason:conflictReason,order_number:null,order_date:null}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  };
  const db={pool:{connect:async()=>({query,release:()=>{}}),query}} as unknown as DatabaseService;
  const result=await new OrganizationService(db).decide(id,{decision:'approve'},actor);
  assert.equal(result.status,'conflicted');assert.match(conflictReason,/Подчинение изменилось/);assert.equal(moved,false);
});

test('director cannot archive a position while active staffing units remain',async()=>{
  const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',email:'director@example.invalid',displayName:'Director',role:'general_director'};
  let rolledBack=false;
  const query=async(sql:string)=>{
    if(sql==='BEGIN')return {rows:[],rowCount:0};
    if(sql==='ROLLBACK'){rolledBack=true;return {rows:[],rowCount:0};}
    if(sql.includes('FROM organization_change_requests')&&sql.includes('FOR UPDATE'))return {rows:[{
      node_id:'position-electrician',action:'archive',expected_version:1,status:'pending_approval',
      effective_date:'2026-12-05',new_name:null,new_name_tg:null,new_parent_id:null,new_kind:null,
    }],rowCount:1};
    if(sql.includes('FROM organization_node_versions'))return {rows:[{
      id:'v1',node_id:'position-electrician',parent_id:'unit-technical',status:'active',
      effective_from:'2026-01-01',effective_to:null,version:1,
    }],rowCount:1};
    if(sql.includes('WITH RECURSIVE branch'))return {rows:[{id:'position-electrician',kind:'position'}],rowCount:1};
    if(sql.includes('FROM appointments'))return {rows:[{count:'0'}],rowCount:1};
    if(sql.includes('FROM staffing_slots'))return {rows:[{count:'1'}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  };
  const db={pool:{connect:async()=>({query,release:()=>{}})}} as unknown as DatabaseService;
  await assert.rejects(new OrganizationService(db).decide('00000000-0000-4000-8000-000000000002',
    {decision:'approve'},actor),/Сначала закройте штатные единицы/);
  assert.equal(rolledBack,true);
});
