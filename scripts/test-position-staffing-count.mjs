import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planPositionStaffingCount,positionStaffingState} from '../apps/web/src/lib/position-staffing-count.ts';

const slot=(id,code,occupiedFte=0)=>({id,code,positionId:'position-a',plannedFte:1,occupiedFte,
  vacantFte:1-occupiedFte,status:'active',isCurrent:true});
const base={positionId:'position-a',effectiveDate:'2026-12-04',basis:'Приказ №4',idempotencyKey:'count-batch-12345678'};

test('adding positions generates separate one-FTE requests with unique sequential codes',()=>{
  const slots=[slot('slot-a','TTL-2026-007',1)];
  const plans=planPositionStaffingCount({...base,slots,requests:[],targetCount:3});
  assert.deepEqual(plans.map((item)=>item.code),['TTL-2026-008','TTL-2026-009']);
  assert.deepEqual(plans.map((item)=>item.plannedFte),[1,1]);
  assert.equal(new Set(plans.map((item)=>item.idempotencyKey)).size,2);
});

test('reduction closes only vacant slots and leaves occupied positions intact',()=>{
  const slots=[slot('occupied','TTL-2026-001',1),slot('vacant','TTL-2026-002')];
  const plans=planPositionStaffingCount({...base,slots,requests:[],targetCount:1});
  assert.equal(plans.length,1);
  assert.equal(plans[0].targetSlotId,'vacant');
  assert.throws(()=>planPositionStaffingCount({...base,slots,requests:[],targetCount:0}),/занята/);
});

test('another open request locks count changes for the same position',()=>{
  const requests=[{positionId:'position-a',status:'pending_approval',action:'create',code:'TTL-2026-002'}];
  assert.equal(positionStaffingState('position-a',[],requests).pending.length,1);
  assert.throws(()=>planPositionStaffingCount({...base,slots:[],requests,targetCount:1}),/уже есть проект/);
});
