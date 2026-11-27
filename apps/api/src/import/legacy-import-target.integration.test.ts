import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { encryptPii, piiLookup } from '../people/pii.crypto';
import { buildLegacyImportDryRun, parseLegacyStaffExport } from './legacy-import';
import { checkLegacyImportTarget, legacySourceKeyLookup } from './legacy-import-target';

test('target dry-run detects imported source keys and target identity/name matches without writing', async (context) => {
  const config = getConfig();
  if (config.appEnv !== 'local' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only'); return;
  }
  const pool = new Pool({ connectionString: config.databaseUrl });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const actorId = randomUUID(); const employeeId = randomUUID(); const runId = randomUUID();
    await client.query(`INSERT INTO users (id,email,display_name,role,password_hash,totp_secret_ciphertext)
      VALUES ($1,$2,'Import test','platform_admin','not-used','not-used')`, [actorId, `import-${actorId}@example.invalid`]);
    const existingInn = randomBytes(8).toString('hex');
    await client.query(`INSERT INTO employees
      (id,last_name,first_name,birth_date,inn_ciphertext,inn_lookup,name_key,status,created_by)
      VALUES ($1,'Совпадение','Имени','1990-01-01',$2,$3,'совпадение имени','active',$4)`,
    [employeeId, encryptPii(config.piiKey, employeeId, 'inn', existingInn),
      piiLookup(config.piiKey, 'inn', existingInn), actorId]);
    const inputObject = { formatVersion: 'ttl-legacy-staff-v1', sourceSystem: 'ttl-legacy-php',
      exportedAt: '2026-11-27T08:00:00+05:00', records: [
        { sourceKey: 'ALREADY-1', lastName: 'Ранее', firstName: 'Импортирован', birthDate: '1980-01-01', hireDate: '2020-01-01',
          sourceDepartmentKey: 'D1', sourceDepartmentName: 'Отдел', sourcePositionName: 'Должность', fte: 1, status: 'active' },
        { sourceKey: 'DUPLICATE-1', lastName: 'Другой', firstName: 'Человек', birthDate: '1985-01-01', hireDate: '2020-01-01',
          inn: existingInn, sourceDepartmentKey: 'D1', sourceDepartmentName: 'Отдел', sourcePositionName: 'Должность', fte: 1, status: 'active' },
        { sourceKey: 'NAME-1', lastName: 'Совпадение', firstName: 'Имени', birthDate: '1990-01-01', hireDate: '2020-01-01',
          sourceDepartmentKey: 'D1', sourceDepartmentName: 'Отдел', sourcePositionName: 'Должность', fte: 1, status: 'active' },
        { sourceKey: 'CLEAN-1', lastName: 'Чистая', firstName: 'Запись', birthDate: '1995-01-01', hireDate: '2020-01-01',
          sourceDepartmentKey: 'D1', sourceDepartmentName: 'Отдел', sourcePositionName: 'Должность', fte: 1, status: 'active' },
      ] } as const;
    const inputRaw = JSON.stringify(inputObject);
    const mappingRaw = JSON.stringify({ formatVersion: 'ttl-legacy-position-map-v1', sourceSystem: 'ttl-legacy-php', mappings: [{
      sourceDepartmentKey: 'D1', sourcePositionName: 'Должность', targetPositionId: 'first-deputy',
    }] });
    const base = buildLegacyImportDryRun(inputRaw, mappingRaw, '2026-11-27T03:00:00.000Z');
    assert.equal(base.result, 'ready_for_target_check');
    await client.query(`INSERT INTO legacy_import_runs
      (id,source_system,input_sha256,mapping_sha256,status,report,created_by,approved_by,approved_at,order_number,order_date)
      VALUES ($1,'ttl-legacy-php',$2,$3,'applied','{}'::jsonb,$4,$4,now(),'TEST-1','2026-11-27')`,
    [runId, base.inputSha256, base.mappingSha256, actorId]);
    await client.query(`INSERT INTO legacy_import_records
      (run_id,source_system,source_key_lookup,employee_id,payload_sha256) VALUES ($1,'ttl-legacy-php',$2,$3,$4)`,
    [runId, legacySourceKeyLookup(config.piiKey, 'ttl-legacy-php', 'ALREADY-1'), employeeId, '0'.repeat(64)]);
    const before = await client.query<{count: string}>('SELECT count(*)::text AS count FROM legacy_import_records WHERE run_id=$1', [runId]);
    const report = await checkLegacyImportTarget(client, parseLegacyStaffExport(inputRaw), config.piiKey, base);
    const after = await client.query<{count: string}>('SELECT count(*)::text AS count FROM legacy_import_records WHERE run_id=$1', [runId]);
    assert.equal(report.targetCheck, 'completed'); assert.equal(report.result, 'blocked');
    assert.equal(report.alreadyImportedRecords, 1); assert.equal(report.blockedRecords, 1);
    assert.equal(report.applicableRecords, 2);
    assert.equal(report.issueCounts.SOURCE_ALREADY_IMPORTED, 1);
    assert.equal(report.issueCounts.TARGET_IDENTITY_DUPLICATE, 1);
    assert.equal(report.issueCounts.TARGET_NAME_BIRTH_MATCH, 1);
    assert.equal(before.rows[0]!.count, after.rows[0]!.count);
  } finally {
    await client.query('ROLLBACK'); client.release(); await pool.end();
  }
});
