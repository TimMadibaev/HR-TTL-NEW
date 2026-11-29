import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { legacyImportReportSummarySchema } from '@ttl-hr/contracts';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { approvedStructure } from '../organization/approved-structure';
import { applyApprovedLegacyImport } from './legacy-import-application';
import { buildLegacyImportDryRun, finalizeLegacyImportReport, parseLegacyStaffExport } from './legacy-import';
import { checkLegacyImportTarget } from './legacy-import-target';

function firstPosition(nodes = approvedStructure.roots): string {
  for (const node of nodes) {
    if (node.kind === 'position') return node.id;
    const nested = firstPosition(node.children);
    if (nested) return nested;
  }
  throw new Error('Approved structure has no position');
}

test('approved legacy import applies atomically with encrypted identity and an audit trail', async (context) => {
  const config = getConfig();
  if (config.appEnv !== 'local' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.databaseUrl).hostname)) {
    context.skip('Local PostgreSQL only'); return;
  }
  const pool = new Pool({ connectionString: config.databaseUrl });
  const client = await pool.connect();
  const privateRoot=await mkdtemp(join(tmpdir(),'ttl-legacy-import-private-'));
  const photoRoot=await mkdtemp(join(tmpdir(),'ttl-legacy-import-photos-'));
  await client.query('BEGIN');
  try {
    const runId = randomUUID(); const hrId = randomUUID(); const directorId = randomUUID();
    const suffix = randomBytes(6).toString('hex'); const inn = randomBytes(8).toString('hex');
    for (const [id, role] of [[hrId, 'hr_specialist'], [directorId, 'general_director']] as const) {
      await client.query(`INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
        VALUES ($1,$2,$3,$4,'test','test')`, [id, `${role}-${suffix}@example.invalid`, role, role]);
    }
    const sourceSystem = `legacy-${suffix}`;
    const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const photoName=`${suffix}.png`;await writeFile(join(photoRoot,photoName),photo);
    const inputRaw = JSON.stringify({ formatVersion: 'ttl-legacy-staff-v1', sourceSystem,
      exportedAt: '2026-11-27T08:00:00+05:00', records: [{ sourceKey: `SRC-${suffix}`, lastName: `Импорт-${suffix}`,
        firstName: 'Синтетический', birthDate: '1990-01-01', hireDate: '2020-01-10', inn,
        sourceDepartmentKey: 'SYN-DEPT', sourceDepartmentName: 'Тестовый отдел',
        sourcePositionName: 'Тестовая должность', fte: 1, status: 'active', photo:{fileName:photoName,
          mime:'image/png',byteSize:photo.length,sha256:createHash('sha256').update(photo).digest('hex')}, secondaryAssignments: [{
          sourceDepartmentKey: 'SYN-SECONDARY', sourceDepartmentName: 'Второй отдел',
          sourcePositionName: 'Совмещаемая должность', fte: 0.5, effectiveFrom: '2021-01-01',
        }] }] });
    const mappingRaw = JSON.stringify({ formatVersion: 'ttl-legacy-position-map-v1', sourceSystem, mappings: [{
      sourceDepartmentKey: 'SYN-DEPT', sourcePositionName: 'Тестовая должность', targetPositionId: firstPosition(),
    }, { sourceDepartmentKey: 'SYN-SECONDARY', sourcePositionName: 'Совмещаемая должность',
      targetPositionId: firstPosition() }] });
    const base = buildLegacyImportDryRun(inputRaw, mappingRaw, '2026-11-27T03:00:00.000Z');
    const checked = await checkLegacyImportTarget(client, parseLegacyStaffExport(inputRaw), config.piiKey, base);
    assert.equal(checked.result, 'ready_for_review');
    const report = finalizeLegacyImportReport(checked);
    const { issues: _issues, ...summaryValues } = report;
    const summary = legacyImportReportSummarySchema.parse(summaryValues);
    await client.query(`INSERT INTO legacy_import_runs
      (id,source_system,input_sha256,mapping_sha256,report_sha256,status,report,created_by,approved_by,approved_at,
       order_number,order_date) VALUES ($1,$2,$3,$4,$5,'approved',$6,$7,$8,now(),'IMP-TEST','2026-11-27')`,
    [runId, sourceSystem, report.inputSha256, report.mappingSha256, report.reportSha256, summary, hrId, directorId]);

    const result = await applyApprovedLegacyImport(client, { runId, inputRaw, mappingRaw,
      reportRaw: JSON.stringify(report), restorePointReference: `local-test-${suffix}`, piiKey: config.piiKey,
      photoRoot,privateDocumentRoot:privateRoot });
    assert.equal(result.appliedRecords,1);assert.equal(result.skippedRecords,0);assert.equal(result.stagedPhotos,1);
    assert.equal(result.stagedPhotoPaths.length,1);assert.equal((await stat(result.stagedPhotoPaths[0]!)).size,photo.length);
    assert.equal((await stat(join(privateRoot,'clean'))).isDirectory(),true);
    const run = await client.query<{status:string;restore_point_reference:string;applied_at:Date|null}>(
      'SELECT status,restore_point_reference,applied_at FROM legacy_import_runs WHERE id=$1', [runId]);
    assert.equal(run.rows[0]!.status, 'applied'); assert.ok(run.rows[0]!.applied_at);
    assert.equal(run.rows[0]!.restore_point_reference, `local-test-${suffix}`);
    const employee = await client.query<{id:string;inn:string|null;inn_ciphertext:string|null;status:string}>(`SELECT
      e.id,e.inn,e.inn_ciphertext,e.status FROM employees e JOIN legacy_import_records r ON r.employee_id=e.id WHERE r.run_id=$1`,[runId]);
    assert.equal(employee.rowCount, 1); assert.equal(employee.rows[0]!.inn, null);
    assert.match(employee.rows[0]!.inn_ciphertext ?? '', /^v1:/); assert.equal(employee.rows[0]!.status, 'active');
    const appointments = await client.query<{kind:string;fte:string}>(
      'SELECT kind,fte::text FROM appointments WHERE employee_id=$1 ORDER BY kind', [employee.rows[0]!.id]);
    assert.deepEqual(appointments.rows, [{ kind: 'primary', fte: '1.00' }, { kind: 'secondary', fte: '0.50' }]);
    const importedPhoto=await client.query<{status:string;sha256:string}>(`SELECT status,sha256 FROM employee_documents
      WHERE employee_id=$1 AND document_type='photo'`,[employee.rows[0]!.id]);
    assert.deepEqual(importedPhoto.rows,[{status:'pending',sha256:createHash('sha256').update(photo).digest('hex')}]);
    const audit = await client.query<{event_type:string}>('SELECT event_type FROM legacy_import_audit_events WHERE run_id=$1 ORDER BY id',[runId]);
    assert.deepEqual(audit.rows.map((row) => row.event_type), ['application_started','applied']);
    await assert.rejects(applyApprovedLegacyImport(client, { runId, inputRaw, mappingRaw,
      reportRaw: JSON.stringify(report), restorePointReference: `local-test-${suffix}`, piiKey: config.piiKey }),
    /must be approved/);
  } finally {
    await client.query('ROLLBACK'); client.release(); await pool.end();
    await Promise.all([rm(privateRoot,{recursive:true,force:true}),rm(photoRoot,{recursive:true,force:true})]);
  }
});
