import { createHash,randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { encryptPii } from '../people/pii.crypto';
import { legacySourceKeyLookup } from './legacy-import-target';

const text=z.string().trim().max(2000).nullable();
const date=z.iso.date().nullable();
const recordSchema=z.strictObject({
  sourceKey:z.string().trim().min(1).max(128),lastName:z.string().trim().min(1).max(120),
  firstName:z.string().trim().min(1).max(120),middleName:text,birthDate:date,photoPath:text,
  positionName:text,departmentName:text,hireDate:date,employmentStatus:text,
  lastNameTg:text,firstNameTg:text,middleNameTg:text,positionNameTg:text,phoneOffice:text,phoneShort:text,
  workEmail:text,workCity:text,workOffice:text,contractUntil:date,badgeIssueDate:date,badgeValidUntil:date,
  birthPlace:text,phoneMobile:text,phoneMobile2:text,telegram:text,address:text,sin:text,children:text,
  driverLicense:text,maritalStatus:z.enum(['single','married','divorced','widowed']).nullable(),
  militaryDuty:z.boolean().nullable(),
});
const inputSchema=z.strictObject({formatVersion:z.literal('ttl-legacy-incomplete-v1'),
  sourceSystem:z.string().regex(/^[a-z0-9][a-z0-9._-]+$/),exportedAt:z.iso.datetime(),records:z.array(recordSchema).max(200_000)});
export type LegacyIncompleteInput=z.infer<typeof inputSchema>;

export function parseLegacyIncompleteInput(body:unknown):LegacyIncompleteInput{
  const input=inputSchema.parse(body);
  if(new Set(input.records.map((record)=>record.sourceKey)).size!==input.records.length)
    throw new Error('Legacy source keys are not unique');
  return input;
}

function digest(value:unknown):string{return createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');}
function clean(value:string|null):string|null{return value?.trim()||null;}

export async function applyLegacyIncompleteImport(client:PoolClient,input:LegacyIncompleteInput,piiKey:Buffer):Promise<{
  created:number;skipped:number;incomplete:number;
}>{
  const run=(await client.query<{id:string;created_by:string;approved_by:string|null}>(`SELECT id,created_by,approved_by
    FROM legacy_import_runs WHERE source_system=$1 AND status='applied' ORDER BY applied_at DESC NULLS LAST,created_at DESC LIMIT 1`,
  [input.sourceSystem])).rows[0];
  if(!run)throw new Error('Applied legacy import run was not found');
  const actorId=run.approved_by??run.created_by;
  let created=0,skipped=0;
  for(const record of input.records){
    const lookup=legacySourceKeyLookup(piiKey,input.sourceSystem,record.sourceKey);
    const existing=await client.query('SELECT 1 FROM legacy_import_records WHERE source_system=$1 AND source_key_lookup=$2',
      [input.sourceSystem,lookup]);
    if(existing.rowCount){skipped+=1;continue;}
    const employeeId=randomUUID();const missing:string[]=[];
    if(!record.birthDate)missing.push('birthDate');if(!record.hireDate)missing.push('hireDate');
    if(!record.positionName)missing.push('positionName');if(!record.departmentName)missing.push('departmentName');
    if(record.employmentStatus==='fired')missing.push('terminationDate');
    const payloadSha=digest(record);
    const nameKey=[record.lastName,record.firstName,record.middleName??''].join(' ').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
    await client.query(`INSERT INTO employees (id,last_name,first_name,middle_name,birth_date,name_key,status,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,'incomplete',$7)`,[employeeId,record.lastName,record.firstName,clean(record.middleName),
      record.birthDate,nameKey,actorId]);
    const encrypted=(value:string|null,field:Parameters<typeof encryptPii>[2])=>value?encryptPii(piiKey,employeeId,field,value):null;
    await client.query(`INSERT INTO employee_profiles (employee_id,last_name_tg,first_name_tg,middle_name_tg,
      position_name_tg,phone_office,phone_short,work_email,work_city,work_office,contract_until,badge_issue_date,
      badge_valid_until,birth_place_ciphertext,phone_mobile_ciphertext,phone_mobile2_ciphertext,telegram_ciphertext,
      address_ciphertext,sin_ciphertext,children_ciphertext,driver_license_ciphertext,marital_status,military_duty,
      source_system,source_payload_sha256,source_updated_at,updated_at,updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,now(),$27)`,
    [employeeId,clean(record.lastNameTg),clean(record.firstNameTg),clean(record.middleNameTg),clean(record.positionNameTg),
      clean(record.phoneOffice),clean(record.phoneShort),clean(record.workEmail),clean(record.workCity),clean(record.workOffice),
      record.contractUntil,record.badgeIssueDate,record.badgeValidUntil,encrypted(record.birthPlace,'birth_place'),
      encrypted(record.phoneMobile,'phone_mobile'),encrypted(record.phoneMobile2,'phone_mobile2'),encrypted(record.telegram,'telegram'),
      encrypted(record.address,'address'),encrypted(record.sin,'sin'),encrypted(record.children,'children'),
      encrypted(record.driverLicense,'driver_license'),record.maritalStatus,record.militaryDuty,input.sourceSystem,payloadSha,input.exportedAt,actorId]);
    await client.query(`INSERT INTO legacy_incomplete_employees (employee_id,source_system,source_key_lookup,
      source_department_name,source_position_name,source_photo_path,source_hire_date,source_employment_status,
      missing_fields,source_payload_sha256,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [employeeId,input.sourceSystem,lookup,clean(record.departmentName),clean(record.positionName),clean(record.photoPath),
      record.hireDate,clean(record.employmentStatus),missing,payloadSha,actorId]);
    await client.query(`INSERT INTO legacy_import_records (run_id,source_system,source_key_lookup,employee_id,payload_sha256)
      VALUES ($1,$2,$3,$4,$5)`,[run.id,input.sourceSystem,lookup,employeeId,payloadSha]);
    await client.query(`INSERT INTO employee_profile_audit_events
      (employee_id,actor_id,event_type,changed_fields,source_system,reference)
      VALUES ($1,$2,'legacy_enriched',$3,$4,'incomplete-record-import')`,[employeeId,actorId,Object.keys(recordSchema.shape),input.sourceSystem]);
    created+=1;
  }
  return {created,skipped,incomplete:created};
}
