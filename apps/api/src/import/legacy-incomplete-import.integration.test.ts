import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {getConfig} from '../config';
import {decryptPii} from '../people/pii.crypto';
import {applyLegacyIncompleteImport,parseLegacyIncompleteInput} from './legacy-incomplete-import';

test('incomplete legacy records keep available values and remain idempotent',async(context)=>{
  const config=getConfig();if(config.appEnv!=='local'||!['localhost','127.0.0.1','[::1]'].includes(new URL(config.databaseUrl).hostname)){
    context.skip('Local PostgreSQL only');return;
  }
  const pool=new Pool({connectionString:config.databaseUrl});const userId=randomUUID(),runId=randomUUID();
  const sourceSystem=`incomplete-test-${randomUUID()}`;const sourceKey=`source-${randomUUID()}`;
  const hash=(value:string)=>createHash('sha256').update(value).digest('hex');let employeeId:string|undefined;
  const input=parseLegacyIncompleteInput({formatVersion:'ttl-legacy-incomplete-v1',sourceSystem,
    exportedAt:'2026-11-30T00:00:00.000Z',records:[{sourceKey,lastName:'Тестов',firstName:'Неполный',middleName:null,
      birthDate:null,photoPath:'/legacy/photo.jpg',positionName:'Специалист',departmentName:'Отдел',hireDate:'2026-01-01',
      employmentStatus:'active',lastNameTg:null,firstNameTg:null,middleNameTg:null,positionNameTg:null,
      phoneOffice:null,phoneShort:null,workEmail:null,workCity:'Душанбе',workOffice:null,contractUntil:null,
      badgeIssueDate:null,badgeValidUntil:null,birthPlace:null,phoneMobile:'+992000000000',phoneMobile2:null,
      telegram:null,address:null,sin:null,children:null,driverLicense:null,maritalStatus:null,militaryDuty:null}]});
  try{
    await pool.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
      VALUES($1,$2,'Incomplete test','platform_admin','test','test')`,[userId,`incomplete-${userId}@example.invalid`]);
    await pool.query(`INSERT INTO legacy_import_runs(id,source_system,input_sha256,mapping_sha256,status,report,created_by,
      approved_by,approved_at,applied_at,order_number,order_date) VALUES($1,$2,$3,$4,'applied','{}',$5,$5,now(),now(),'TEST','2026-01-01')`,
    [runId,sourceSystem,hash('input'),hash('mapping'),userId]);
    const client=await pool.connect();try{await client.query('BEGIN');
      assert.deepEqual(await applyLegacyIncompleteImport(client,input,config.piiKey),{created:1,skipped:0,incomplete:1});
      assert.deepEqual(await applyLegacyIncompleteImport(client,input,config.piiKey),{created:0,skipped:1,incomplete:0});
      await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    const row=(await pool.query<{employee_id:string;status:string;birth_date:string|null;missing_fields:string[];
      source_position_name:string;phone_mobile_ciphertext:string}>(`SELECT e.id employee_id,e.status,e.birth_date,
      i.missing_fields,i.source_position_name,p.phone_mobile_ciphertext FROM legacy_incomplete_employees i
      JOIN employees e ON e.id=i.employee_id JOIN employee_profiles p ON p.employee_id=e.id WHERE i.source_system=$1`,
    [sourceSystem])).rows[0]!;employeeId=row.employee_id;
    assert.equal(row.status,'incomplete');assert.equal(row.birth_date,null);assert.deepEqual(row.missing_fields,['birthDate']);
    assert.equal(row.source_position_name,'Специалист');
    assert.equal(decryptPii(config.piiKey,row.employee_id,'phone_mobile',row.phone_mobile_ciphertext),'+992000000000');
  }finally{
    if(employeeId){
      await pool.query('DELETE FROM legacy_import_records WHERE employee_id=$1',[employeeId]);
      await pool.query('DELETE FROM employees WHERE id=$1',[employeeId]);
    }
    await pool.query('DELETE FROM legacy_import_runs WHERE id=$1',[runId]);
    await pool.query('DELETE FROM users WHERE id=$1',[userId]);await pool.end();
  }
});
