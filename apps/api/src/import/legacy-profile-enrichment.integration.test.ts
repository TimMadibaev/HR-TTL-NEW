import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { decryptPii, encryptPii } from '../people/pii.crypto';
import { applyLegacyProfileEnrichment, checkLegacyProfileEnrichment } from './legacy-profile-enrichment';
import { legacySourceKeyLookup } from './legacy-import-target';

test('legacy profile enrichment is dry-run gated, encrypted, audited and idempotent',async(context)=>{
  const config=getConfig();
  if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const userId=randomUUID(),employeeId=randomUUID(),runId=randomUUID();
  const sourceKey=`profile-${randomUUID()}`;const missingKey=`missing-${randomUUID()}`;
  const sourceSystem=`profile-test-${randomUUID()}`;const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
  try{
    await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
      VALUES($1,$2,'Profile test','platform_admin','test','test')`,[userId,`profile-${userId}@example.invalid`]);
    await pool.query(`INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      VALUES($1,'Тест','Профиль','1990-01-01','тест профиль','active',$2)`,[employeeId,userId]);
    await pool.query(`INSERT INTO legacy_import_runs(id,source_system,input_sha256,mapping_sha256,status,report,created_by,
      approved_by,approved_at,applied_at,order_number,order_date) VALUES($1,$2,$3,$4,'applied','{}',$5,$5,now(),now(),'TEST','2026-01-01')`,
    [runId,sourceSystem,hash(`${runId}:input`),hash(`${runId}:mapping`),userId]);
    await pool.query(`INSERT INTO legacy_import_records(run_id,source_system,source_key_lookup,employee_id,payload_sha256)
      VALUES($1,$2,$3,$4,$5)`,[runId,sourceSystem,legacySourceKeyLookup(config.piiKey,sourceSystem,sourceKey),employeeId,hash('payload')]);
    const preservedBirthPlace=encryptPii(config.piiKey,employeeId,'birth_place','Внесено вручную');
    await pool.query(`INSERT INTO employee_profiles(employee_id,work_office,birth_place_ciphertext,updated_by)
      VALUES($1,'Ручной офис',$2,$3)`,[employeeId,preservedBirthPlace,userId]);
    const record={lastNameTg:'Санҷиш',firstNameTg:'Корманд',middleNameTg:null,positionNameTg:'Мутахассис',
      phoneOffice:'100',phoneShort:'10',workEmail:'employee@example.invalid',workCity:'Душанбе',workOffice:'101',
      contractUntil:'2027-12-31',badgeIssueDate:null,badgeValidUntil:null,birthPlace:'Душанбе',
      phoneMobile:'+992000000000',phoneMobile2:null,telegram:null,address:'Test address',sin:'TEST-SIN',children:null,
      driverLicense:null,maritalStatus:'married',militaryDuty:true};
    const raw=JSON.stringify({formatVersion:'ttl-legacy-profile-enrichment-v1',sourceSystem,
      exportedAt:'2026-11-29T00:00:00.000Z',records:[{sourceKey,...record},{sourceKey:missingKey,...record}]});
    const client=await pool.connect();try{await client.query('BEGIN');
      const report=await checkLegacyProfileEnrichment(client,raw,config.piiKey,runId,'2026-11-29T01:00:00.000Z');
      assert.equal(report.matchedRecords,1);assert.equal(report.unmatchedRecords,1);assert.equal(report.changedProfiles,1);
      const applied=await applyLegacyProfileEnrichment(client,raw,JSON.stringify(report),config.piiKey,runId,'test-backup-001');
      assert.deepEqual(applied,{inserted:0,updated:1,unchanged:0,unmatched:1});await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    const stored=await pool.query<{work_office:string;birth_place_ciphertext:string;phone_mobile_ciphertext:string;source_payload_sha256:string}>(
      `SELECT work_office,birth_place_ciphertext,phone_mobile_ciphertext,source_payload_sha256 FROM employee_profiles WHERE employee_id=$1`,[employeeId]);
    assert.ok(stored.rows[0]!.birth_place_ciphertext.startsWith('v1:'));
    assert.equal(stored.rows[0]!.work_office,'Ручной офис');
    assert.equal(decryptPii(config.piiKey,employeeId,'birth_place',stored.rows[0]!.birth_place_ciphertext),'Внесено вручную');
    assert.equal(decryptPii(config.piiKey,employeeId,'phone_mobile',stored.rows[0]!.phone_mobile_ciphertext),'+992000000000');
    const audit=await pool.query<{changed_fields:string[];reference:string}>(
      `SELECT changed_fields,reference FROM employee_profile_audit_events WHERE employee_id=$1`,[employeeId]);
    assert.equal(audit.rows.length,1);assert.equal(audit.rows[0]!.reference,'test-backup-001');
    assert.ok(!JSON.stringify(audit.rows[0]).includes('+992000000000'));
    const secondClient=await pool.connect();try{await secondClient.query('BEGIN TRANSACTION READ ONLY');
      const second=await checkLegacyProfileEnrichment(secondClient,raw,config.piiKey,runId,'2026-11-29T01:00:00.000Z');
      assert.equal(second.unchangedProfiles,1);assert.equal(second.changedProfiles,0);await secondClient.query('ROLLBACK');
    }finally{secondClient.release();}
  }finally{
    await pool.query('DELETE FROM employee_profile_audit_events WHERE employee_id=$1',[employeeId]);
    await pool.query('DELETE FROM employee_profiles WHERE employee_id=$1',[employeeId]);
    await pool.query('DELETE FROM legacy_import_records WHERE run_id=$1',[runId]);
    await pool.query('DELETE FROM legacy_import_runs WHERE id=$1',[runId]);
    await pool.query('DELETE FROM employees WHERE id=$1',[employeeId]);
    await pool.query('DELETE FROM users WHERE id=$1',[userId]);await pool.end();
  }
});

