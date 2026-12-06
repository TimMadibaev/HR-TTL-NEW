import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextBirthday, type AuthUser } from '@ttl-hr/contracts';
import type { AccessService } from '../access/access.service';
import type { DatabaseService } from '../database.service';
import type { OrganizationService } from '../organization/organization.service';
import { PeopleService } from './people.service';

test('upcoming birthdays cross year end and handle leap days',()=>{
  assert.deepEqual(nextBirthday('01-01','2026-12-31'),{nextDate:'2027-01-01',daysUntil:1});
  assert.deepEqual(nextBirthday('02-29','2027-02-27'),{nextDate:'2027-02-28',daysUntil:1});
  assert.deepEqual(nextBirthday('02-29','2028-02-28'),{nextDate:'2028-02-29',daysUntil:1});
  assert.deepEqual(nextBirthday('12-31','2026-12-31'),{nextDate:'2026-12-31',daysUntil:0});
});

test('birthday list includes full birth year only for employees with personal access',async()=>{
  const rows=[
    {id:'00000000-0000-4000-8000-000000000001',full_name:'Первый Сотрудник',birth_date:'1991-01-01',
      birth_month_day:'01-01',position_ids:['allowed']},
    {id:'00000000-0000-4000-8000-000000000002',full_name:'Закрытый Сотрудник',birth_date:'1988-12-31',
      birth_month_day:'12-31',position_ids:['private']},
  ];
  const db={pool:{query:async(sql:string)=>{
    return sql.includes('AS today')?{rows:[{today:'2026-12-31'}]}:{rows};
  }}} as unknown as DatabaseService;
  const access={context:async()=>({}),canView:(_context:unknown,category:string,positionIds:string[])=>
    category==='work'||positionIds.includes('allowed')} as unknown as AccessService;
  const service=new PeopleService(db,access,{} as OrganizationService);
  const result=await service.birthdays({id:'00000000-0000-4000-8000-000000000003',role:'department_manager'} as AuthUser);
  assert.equal(result.items.length,1);
  assert.deepEqual(result.items[0],{
    id:rows[0]!.id,fullName:'Первый Сотрудник',birthDate:'1991-01-01',birthMonthDay:'01-01',
    nextDate:'2027-01-01',daysUntil:1,
  });
});
