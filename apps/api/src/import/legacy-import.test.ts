import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approvedStructure } from '../organization/approved-structure';
import { buildLegacyImportDryRun, finalizeLegacyImportReport, legacyImportReportDigest } from './legacy-import';

function firstPosition(nodes = approvedStructure.roots): string {
  for (const node of nodes) {
    if (node.kind === 'position') return node.id;
    const nested = firstPosition(node.children);
    if (nested) return nested;
  }
  return '';
}

const sourceSystem = 'ttl-legacy-php';
const baseRecord = {
  sourceKey: 'SYN-001', lastName: 'Тестов', firstName: 'Синтетический', birthDate: '1990-01-01',
  hireDate: '2020-01-10', sourceDepartmentKey: 'SYN-DEPT', sourceDepartmentName: 'Тестовый отдел',
  sourcePositionName: 'Тестовая должность', fte: 1, status: 'active' as const,
};

function input(records: unknown[]): string {
  return JSON.stringify({ formatVersion: 'ttl-legacy-staff-v1', sourceSystem,
    exportedAt: '2026-11-27T08:00:00+05:00', records });
}

function mapping(targetPositionId = firstPosition()): string {
  return JSON.stringify({ formatVersion: 'ttl-legacy-position-map-v1', sourceSystem, mappings: [{
    sourceDepartmentKey: 'SYN-DEPT', sourcePositionName: 'Тестовая должность', targetPositionId,
  }] });
}

test('dry run accepts a fully mapped synthetic record without exposing identity fields', () => {
  const report = buildLegacyImportDryRun(input([baseRecord]), mapping(), '2026-11-27T03:00:00.000Z');
  assert.equal(report.result, 'ready_for_target_check');
  assert.equal(report.targetCheck, 'not_run');
  assert.equal(report.totalRecords, 1);
  assert.equal(report.validRecords, 1);
  assert.equal(report.mappedRecords, 1);
  assert.equal(report.blockedRecords, 0);
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes(baseRecord.lastName), false);
  assert.equal(serialized.includes(baseRecord.firstName), false);
  assert.equal(serialized.includes(baseRecord.sourceKey), false);
});

test('final report fingerprint is deterministic and detects content changes', () => {
  const report = buildLegacyImportDryRun(input([baseRecord]), mapping(), '2026-11-27T03:00:00.000Z');
  const file = finalizeLegacyImportReport(report);
  assert.equal(file.reportSha256, legacyImportReportDigest(file));
  assert.equal(file.reportSha256, finalizeLegacyImportReport(report).reportSha256);
  assert.notEqual(file.reportSha256, legacyImportReportDigest({ ...file, totalRecords: 2 }));
});

test('dry run blocks unmapped records and reports only a pseudonymous record reference', () => {
  const report = buildLegacyImportDryRun(input([baseRecord]), JSON.stringify({
    formatVersion: 'ttl-legacy-position-map-v1', sourceSystem, mappings: [],
  }), '2026-11-27T03:00:00.000Z');
  assert.equal(report.result, 'blocked');
  assert.equal(report.blockedRecords, 1);
  assert.equal(report.issueCounts.POSITION_NOT_MAPPED, 1);
  assert.match(report.issues[0]!.recordRef ?? '', /^[a-f0-9]{16}$/);
});

test('dry run detects duplicate identity values inside the export', () => {
  const report = buildLegacyImportDryRun(input([
    { ...baseRecord, inn: '123456789012' },
    { ...baseRecord, sourceKey: 'SYN-002', firstName: 'Другой', inn: '123456789012' },
  ]), mapping(), '2026-11-27T03:00:00.000Z');
  assert.equal(report.result, 'blocked');
  assert.equal(report.issueCounts.DUPLICATE_INN_IN_EXPORT, 2);
  assert.equal(report.blockedRecords, 2);
});

test('dry run supports secondary appointments up to a total of 2.0 FTE', () => {
  const secondary = { sourceDepartmentKey: 'SYN-SECONDARY', sourceDepartmentName: 'Второй отдел',
    sourcePositionName: 'Совмещаемая должность', fte: 1, effectiveFrom: '2021-01-01' };
  const report = buildLegacyImportDryRun(input([{ ...baseRecord, secondaryAssignments: [secondary] }]), JSON.stringify({
    formatVersion: 'ttl-legacy-position-map-v1', sourceSystem, mappings: [
      { sourceDepartmentKey: 'SYN-DEPT', sourcePositionName: 'Тестовая должность', targetPositionId: firstPosition() },
      { sourceDepartmentKey: 'SYN-SECONDARY', sourcePositionName: 'Совмещаемая должность', targetPositionId: firstPosition() },
    ],
  }), '2026-11-27T03:00:00.000Z');
  assert.equal(report.result, 'ready_for_target_check');
  const blocked = buildLegacyImportDryRun(input([{ ...baseRecord, fte: 1,
    secondaryAssignments: [{ ...secondary, fte: 1 }, { ...secondary, sourcePositionName: 'Ещё одна', fte: 0.01 }] }]),
  mapping(), '2026-11-27T03:00:00.000Z');
  assert.equal(blocked.result, 'blocked');
  assert.ok(Object.keys(blocked.issueCounts).some((code) => code.startsWith('INPUT_')));
});

test('dry run rejects a mapping outside the approved company structure', () => {
  const report = buildLegacyImportDryRun(input([baseRecord]), mapping('unknown-position'), '2026-11-27T03:00:00.000Z');
  assert.equal(report.result, 'blocked');
  assert.equal(report.issueCounts.UNKNOWN_TARGET_POSITION, 1);
});

test('dry run rejects malformed dates and incomplete passports', () => {
  const report = buildLegacyImportDryRun(input([{ ...baseRecord, birthDate: '1990-02-31', passportSeries: 'AB' }]),
    mapping(), '2026-11-27T03:00:00.000Z');
  assert.equal(report.result, 'blocked');
  assert.ok(Object.keys(report.issueCounts).some((code) => code.startsWith('INPUT_')));
});
