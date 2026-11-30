import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { encryptPii } from '../people/pii.crypto';
import { legacySourceKeyLookup } from './legacy-import-target';

const nullableText=z.string().trim().max(2000).nullable();
const nullableDate=z.iso.date().nullable();
const profileRecordSchema=z.strictObject({
  sourceKey:z.string().trim().min(1).max(128),lastNameTg:nullableText,firstNameTg:nullableText,middleNameTg:nullableText,
  positionNameTg:nullableText,phoneOffice:nullableText,phoneShort:nullableText,workEmail:nullableText,workCity:nullableText,
  workOffice:nullableText,contractUntil:nullableDate,badgeIssueDate:nullableDate,badgeValidUntil:nullableDate,
  birthPlace:nullableText,phoneMobile:nullableText,phoneMobile2:nullableText,telegram:nullableText,address:nullableText,
  sin:nullableText,children:nullableText,driverLicense:nullableText,
  maritalStatus:z.enum(['single','married','divorced','widowed']).nullable(),militaryDuty:z.boolean().nullable(),
});
const profileEnrichmentSchema=z.strictObject({formatVersion:z.literal('ttl-legacy-profile-enrichment-v1'),
  sourceSystem:z.string().regex(/^[a-z0-9][a-z0-9._-]+$/),exportedAt:z.iso.datetime(),records:z.array(profileRecordSchema).max(200_000)});
export type LegacyProfileEnrichment=z.infer<typeof profileEnrichmentSchema>;
export type LegacyProfileEnrichmentReport={formatVersion:'ttl-legacy-profile-enrichment-report-v1';generatedAt:string;
  runId:string;sourceSystem:string;inputSha256:string;reportSha256:string;totalRecords:number;matchedRecords:number;
  unmatchedRecords:number;existingProfiles:number;newProfiles:number;changedProfiles:number;unchangedProfiles:number;
  populated:Record<string,number>};

const fields=Object.keys(profileRecordSchema.shape).filter((field)=>field!=='sourceKey');
function digest(value:unknown):string{return createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');}
export function parseLegacyProfileEnrichment(raw:string):LegacyProfileEnrichment {
  const input=profileEnrichmentSchema.parse(JSON.parse(raw) as unknown);
  if(new Set(input.records.map((record)=>record.sourceKey)).size!==input.records.length)throw new Error('Profile source keys are not unique');
  return input;
}
function finalizeReport(report:Omit<LegacyProfileEnrichmentReport,'reportSha256'>):LegacyProfileEnrichmentReport {
  return {...report,reportSha256:digest(report)};
}

export async function checkLegacyProfileEnrichment(client:PoolClient,raw:string,piiKey:Buffer,runId:string,
  generatedAt=new Date().toISOString()):Promise<LegacyProfileEnrichmentReport> {
  const input=parseLegacyProfileEnrichment(raw);
  const run=await client.query<{source_system:string}>(
    `SELECT source_system FROM legacy_import_runs WHERE id=$1 AND status='applied'`,[runId]);
  if(!run.rowCount)throw new Error('Applied legacy import run was not found');
  if(run.rows[0]!.source_system!==input.sourceSystem)throw new Error('Profile source system does not match import run');
  const lookups=input.records.map((record)=>legacySourceKeyLookup(piiKey,input.sourceSystem,record.sourceKey));
  const targets=await client.query<{source_key_lookup:string;profile_exists:boolean;source_payload_sha256:string|null}>(
    `SELECT r.source_key_lookup,(p.employee_id IS NOT NULL) AS profile_exists,p.source_payload_sha256
     FROM legacy_import_records r LEFT JOIN employee_profiles p ON p.employee_id=r.employee_id
     WHERE r.run_id=$1 AND r.source_system=$2 AND r.source_key_lookup=ANY($3::text[])`,[runId,input.sourceSystem,lookups]);
  const targetMap=new Map(targets.rows.map((row)=>[row.source_key_lookup,row]));
  let existingProfiles=0,newProfiles=0,changedProfiles=0,unchangedProfiles=0;
  for(const [index,record] of input.records.entries()){
    const target=targetMap.get(lookups[index]!);if(!target)continue;
    const payloadSha=digest(record);
    if(!target.profile_exists)newProfiles+=1;
    else if(target.source_payload_sha256===payloadSha)unchangedProfiles+=1;
    else{existingProfiles+=1;changedProfiles+=1;}
  }
  existingProfiles+=unchangedProfiles;
  const matchedRecords=targetMap.size;
  const populated=Object.fromEntries(fields.map((field)=>[field,
    input.records.filter((record)=>record[field as keyof typeof record]!==null).length]));
  return finalizeReport({formatVersion:'ttl-legacy-profile-enrichment-report-v1',generatedAt,runId,
    sourceSystem:input.sourceSystem,inputSha256:createHash('sha256').update(raw,'utf8').digest('hex'),
    totalRecords:input.records.length,matchedRecords,unmatchedRecords:input.records.length-matchedRecords,
    existingProfiles,newProfiles,changedProfiles,unchangedProfiles,populated});
}

export async function applyLegacyProfileEnrichment(client:PoolClient,inputRaw:string,reportRaw:string,piiKey:Buffer,
  runId:string,restorePointReference:string):Promise<{inserted:number;updated:number;unchanged:number;unmatched:number}> {
  if(!/^[A-Za-z0-9][A-Za-z0-9._:/-]{2,199}$/.test(restorePointReference))throw new Error('Restore point reference has an invalid format');
  const approved=JSON.parse(reportRaw) as LegacyProfileEnrichmentReport;
  const {reportSha256,...reportBody}=approved;
  if(reportSha256!==digest(reportBody))throw new Error('Profile enrichment report fingerprint is invalid');
  const current=await checkLegacyProfileEnrichment(client,inputRaw,piiKey,runId,approved.generatedAt);
  if(JSON.stringify(current)!==JSON.stringify(approved))throw new Error('Profile enrichment input or target state changed after dry-run');
  const input=parseLegacyProfileEnrichment(inputRaw);
  const run=(await client.query<{created_by:string;approved_by:string|null}>(
    `SELECT created_by,approved_by FROM legacy_import_runs WHERE id=$1 AND status='applied' FOR UPDATE`,[runId])).rows[0];
  if(!run)throw new Error('Applied legacy import run was not found');
  const actorId=run.approved_by??run.created_by;
  let inserted=0,updated=0,unchanged=0,matched=0;
  for(const record of input.records){
    const lookup=legacySourceKeyLookup(piiKey,input.sourceSystem,record.sourceKey);
    const target=(await client.query<{employee_id:string;profile_exists:boolean;source_payload_sha256:string|null}>(
      `SELECT r.employee_id,(p.employee_id IS NOT NULL) AS profile_exists,p.source_payload_sha256
       FROM legacy_import_records r LEFT JOIN employee_profiles p ON p.employee_id=r.employee_id
       WHERE r.run_id=$1 AND r.source_system=$2 AND r.source_key_lookup=$3`,[runId,input.sourceSystem,lookup])).rows[0];
    if(!target)continue;matched+=1;
    const payloadSha=digest(record);if(target.source_payload_sha256===payloadSha){unchanged+=1;continue;}
    const encrypted=(value:string|null,field:Parameters<typeof encryptPii>[2])=>value?encryptPii(piiKey,target.employee_id,field,value):null;
    await client.query(`INSERT INTO employee_profiles (employee_id,last_name_tg,first_name_tg,middle_name_tg,
      position_name_tg,phone_office,phone_short,work_email,work_city,work_office,contract_until,badge_issue_date,
      badge_valid_until,birth_place_ciphertext,phone_mobile_ciphertext,phone_mobile2_ciphertext,telegram_ciphertext,
      address_ciphertext,sin_ciphertext,children_ciphertext,driver_license_ciphertext,marital_status,military_duty,
      source_system,source_payload_sha256,source_updated_at,updated_at,updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,now(),$27)
      ON CONFLICT (employee_id) DO UPDATE SET
      last_name_tg=COALESCE(employee_profiles.last_name_tg,EXCLUDED.last_name_tg),
      first_name_tg=COALESCE(employee_profiles.first_name_tg,EXCLUDED.first_name_tg),
      middle_name_tg=COALESCE(employee_profiles.middle_name_tg,EXCLUDED.middle_name_tg),
      position_name_tg=COALESCE(employee_profiles.position_name_tg,EXCLUDED.position_name_tg),
      phone_office=COALESCE(employee_profiles.phone_office,EXCLUDED.phone_office),
      phone_short=COALESCE(employee_profiles.phone_short,EXCLUDED.phone_short),
      work_email=COALESCE(employee_profiles.work_email,EXCLUDED.work_email),
      work_city=COALESCE(employee_profiles.work_city,EXCLUDED.work_city),
      work_office=COALESCE(employee_profiles.work_office,EXCLUDED.work_office),
      contract_until=COALESCE(employee_profiles.contract_until,EXCLUDED.contract_until),
      badge_issue_date=COALESCE(employee_profiles.badge_issue_date,EXCLUDED.badge_issue_date),
      badge_valid_until=COALESCE(employee_profiles.badge_valid_until,EXCLUDED.badge_valid_until),
      birth_place_ciphertext=COALESCE(employee_profiles.birth_place_ciphertext,EXCLUDED.birth_place_ciphertext),
      phone_mobile_ciphertext=COALESCE(employee_profiles.phone_mobile_ciphertext,EXCLUDED.phone_mobile_ciphertext),
      phone_mobile2_ciphertext=COALESCE(employee_profiles.phone_mobile2_ciphertext,EXCLUDED.phone_mobile2_ciphertext),
      telegram_ciphertext=COALESCE(employee_profiles.telegram_ciphertext,EXCLUDED.telegram_ciphertext),
      address_ciphertext=COALESCE(employee_profiles.address_ciphertext,EXCLUDED.address_ciphertext),
      sin_ciphertext=COALESCE(employee_profiles.sin_ciphertext,EXCLUDED.sin_ciphertext),
      children_ciphertext=COALESCE(employee_profiles.children_ciphertext,EXCLUDED.children_ciphertext),
      driver_license_ciphertext=COALESCE(employee_profiles.driver_license_ciphertext,EXCLUDED.driver_license_ciphertext),
      marital_status=COALESCE(employee_profiles.marital_status,EXCLUDED.marital_status),
      military_duty=COALESCE(employee_profiles.military_duty,EXCLUDED.military_duty),
      source_system=COALESCE(employee_profiles.source_system,EXCLUDED.source_system),
      source_payload_sha256=EXCLUDED.source_payload_sha256,source_updated_at=EXCLUDED.source_updated_at,
      updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by`,[target.employee_id,record.lastNameTg,record.firstNameTg,
      record.middleNameTg,record.positionNameTg,record.phoneOffice,record.phoneShort,record.workEmail,record.workCity,
      record.workOffice,record.contractUntil,record.badgeIssueDate,record.badgeValidUntil,encrypted(record.birthPlace,'birth_place'),
      encrypted(record.phoneMobile,'phone_mobile'),encrypted(record.phoneMobile2,'phone_mobile2'),encrypted(record.telegram,'telegram'),
      encrypted(record.address,'address'),encrypted(record.sin,'sin'),encrypted(record.children,'children'),
      encrypted(record.driverLicense,'driver_license'),record.maritalStatus,record.militaryDuty,input.sourceSystem,payloadSha,input.exportedAt,actorId]);
    await client.query(`INSERT INTO employee_profile_audit_events
      (employee_id,actor_id,event_type,changed_fields,source_system,reference) VALUES ($1,$2,'legacy_enriched',$3,$4,$5)`,
    [target.employee_id,actorId,fields,input.sourceSystem,restorePointReference]);
    if(target.profile_exists)updated+=1;else inserted+=1;
  }
  return {inserted,updated,unchanged,unmatched:input.records.length-matched};
}
