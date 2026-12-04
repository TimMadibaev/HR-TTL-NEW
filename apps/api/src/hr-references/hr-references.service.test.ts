import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DatabaseService } from '../database.service';
import { HrReferencesService } from './hr-references.service';

test('renaming a city updates existing employee cards and keeps its code stable',async()=>{
  const previous={id:'00000000-0000-4000-8000-000000000001',category:'city',code:'DUSHANBE',
    name_ru:'Душанбе',name_tg:null,name_en:null,source_node_id:null,sort_order:10,is_active:true,
    created_at:new Date('2026-01-01T00:00:00Z'),updated_at:new Date('2026-01-01T00:00:00Z'),usage_count:'2'};
  let lookup=0;let propagated=false;
  const client={query:async(sql:string,params:unknown[]=[])=>{
    if(sql.includes('UPDATE employee_profiles')){
      assert.deepEqual(params,['Душанбе','DUSHANBE','Душанбе шаҳри']);propagated=true;
    }
    return {rows:[],rowCount:1};
  },release:()=>undefined};
  const db={pool:{connect:async()=>client,query:async()=>({rows:[lookup++===0?previous:{...previous,name_ru:'Душанбе шаҳри'}],rowCount:1})}} as unknown as DatabaseService;
  const service=new HrReferencesService(db);
  const updated=await service.upsert({category:'city',code:'DUSHANBE',nameRu:'Душанбе шаҳри',nameTg:null},
    '00000000-0000-4000-8000-000000000002');
  assert.equal(updated.nameRu,'Душанбе шаҳри');assert.equal(updated.code,'DUSHANBE');assert.equal(propagated,true);
});

test('structure catalog omits archived branches unless archive is requested',async()=>{
  const createdAt=new Date('2026-01-01T00:00:00Z');
  const rows=[
    {id:'00000000-0000-4000-8000-000000000010',category:'position',code:'position-active',
      name_ru:'Бухгалтер',name_tg:null,name_en:null,source_node_id:'position-active',sort_order:0,
      is_active:true,own_status:'active',created_at:createdAt,updated_at:createdAt,usage_count:'1'},
    {id:'00000000-0000-4000-8000-000000000011',category:'position',code:'position-archived',
      name_ru:'Кассир',name_tg:null,name_en:null,source_node_id:'position-archived',sort_order:0,
      is_active:false,own_status:'archived',created_at:createdAt,updated_at:createdAt,usage_count:'0'},
  ];
  const db={pool:{query:async(sql:string)=>{
    if(sql.startsWith('UPDATE hr_reference_entries')||sql.startsWith('INSERT INTO hr_reference_entries'))return {rows:[],rowCount:0};
    if(sql.includes('FROM organization_nodes n JOIN hr_reference_entries')){
      assert.match(sql,/slot.status='active'/);
      assert.match(sql,/slot.effective_from<=/);
      return {rows,rowCount:rows.length};
    }
    if(sql.includes('FROM organization_nodes n JOIN LATERAL'))return {rows:[
      {id:'unit-root',parent_id:null,status:'active',kind:'unit',name:'Бухгалтерия'},
      {id:'position-active',parent_id:'unit-root',status:'active',kind:'position',name:'Бухгалтер'},
      {id:'position-archived',parent_id:'unit-root',status:'archived',kind:'position',name:'Кассир'},
    ],rowCount:3};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const service=new HrReferencesService(db);
  const current=await service.catalog('position');
  assert.deepEqual(current.items.map((item)=>item.code),['position-active']);
  assert.equal(current.items[0]?.parentName,'Бухгалтерия');
  const archive=await service.catalog('position',true);
  assert.deepEqual(archive.items.map((item)=>item.code),['position-active','position-archived']);
  assert.equal(archive.items[1]?.canRestore,true);
});
