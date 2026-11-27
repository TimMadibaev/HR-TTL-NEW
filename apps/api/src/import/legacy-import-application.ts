import { createHash, randomUUID } from 'node:crypto';
import { legacyImportReportFileSchema, legacyImportReportSummarySchema, type OrganizationNode } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { approvedStructure } from '../organization/approved-structure';
import { encryptPii, piiLookup } from '../people/pii.crypto';
import { availableStaffingSlot } from '../staffing/staffing-capacity';
import {
  buildLegacyImportDryRun,
  createLegacyPositionResolver,
  legacyImportReportDigest,
  legacyRecordRef,
  parseLegacyPositionMapping,
  parseLegacyStaffExport,
  type LegacyStaffRecord,
} from './legacy-import';
import { checkLegacyImportTarget, legacySourceKeyLookup } from './legacy-import-target';

type RunRow = {
  id: string;
  status: string;
  source_system: string;
  input_sha256: string;
  mapping_sha256: string;
  report_sha256: string;
  report: unknown;
  created_by: string;
  approved_by: string | null;
  approved_at: Date | null;
  order_number: string | null;
  order_date: string | null;
};

export type LegacyImportApplicationResult = { appliedRecords: number; skippedRecords: number };

function clean(value: string | undefined): string | null { return value?.trim() || null; }
function nameKey(record: LegacyStaffRecord): string {
  return [record.lastName, record.firstName, record.middleName ?? ''].join(' ').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}
function passportKey(series: string | null, number: string | null): string | null {
  return series && number ? `${series.toLocaleUpperCase('ru').replace(/\s/g, '')}:${number.replace(/\s/g, '')}` : null;
}
function position(id: string, nodes: OrganizationNode[] = approvedStructure.roots): OrganizationNode | null {
  for (const node of nodes) {
    if (node.id === id) return node.kind === 'position' ? node : null;
    const found = position(id, node.children);
    if (found) return found;
  }
  return null;
}
function sameCounts(left: ReturnType<typeof legacyImportReportSummarySchema.parse>,
  right: ReturnType<typeof legacyImportReportSummarySchema.parse>): boolean {
  const fields = ['totalRecords','validRecords','applicableRecords','mappedRecords','blockedRecords',
    'alreadyImportedRecords','warnings','targetCheck','result'] as const;
  return fields.every((field) => left[field] === right[field])
    && JSON.stringify(Object.entries(left.issueCounts).sort()) === JSON.stringify(Object.entries(right.issueCounts).sort());
}
export function legacyImportFailureMessage(error: unknown): string {
  const databaseCode = (error as {code?:unknown} | null)?.code;
  if (typeof databaseCode === 'string') return `Database rejected the import transaction (${databaseCode})`;
  const message = error instanceof Error ? error.message.replace(/[\r\n\t]+/g, ' ') : '';
  const safePrefixes = ['Approved import run','Import run must be approved','Restore point reference',
    'Import report fingerprint','Import report content','Input or mapping fingerprint','Source system does not match',
    'Target state changed','Approved mapping is unavailable','Approved staffing capacity is unavailable',
    'Applied record count mismatch'];
  return safePrefixes.some((prefix) => message.startsWith(prefix)) ? message.slice(0, 1000)
    : 'Import application failed validation; generate and approve a new report';
}

export async function applyApprovedLegacyImport(client: PoolClient, input: {
  runId: string;
  inputRaw: string;
  mappingRaw: string;
  reportRaw: string;
  restorePointReference: string;
  piiKey: Buffer;
}): Promise<LegacyImportApplicationResult> {
  const runResult = await client.query<RunRow>(`SELECT id,status,source_system,input_sha256,mapping_sha256,report_sha256,
    report,created_by,approved_by,approved_at,order_number,order_date::text
    FROM legacy_import_runs WHERE id=$1 FOR UPDATE`, [input.runId]);
  const run = runResult.rows[0];
  if (!run) throw new Error('Approved import run was not found');
  if (run.status !== 'approved') throw new Error(`Import run must be approved, current status is ${run.status}`);
  if (!run.approved_by || !run.approved_at || !run.order_number || !run.order_date) {
    throw new Error('Approved import run has incomplete director decision metadata');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{2,199}$/.test(input.restorePointReference)) {
    throw new Error('Restore point reference has an invalid format');
  }

  const report = legacyImportReportFileSchema.parse(JSON.parse(input.reportRaw) as unknown);
  if (legacyImportReportDigest(report) !== report.reportSha256 || report.reportSha256 !== run.report_sha256) {
    throw new Error('Import report fingerprint does not match the approved run');
  }
  const approvedReport = legacyImportReportSummarySchema.parse(run.report);
  const { issues: _issues, ...reportSummary } = report;
  if (JSON.stringify(approvedReport) !== JSON.stringify(legacyImportReportSummarySchema.parse(reportSummary))) {
    throw new Error('Import report content does not match the approved summary');
  }

  const dryRun = buildLegacyImportDryRun(input.inputRaw, input.mappingRaw, report.generatedAt);
  if (dryRun.inputSha256 !== run.input_sha256 || dryRun.mappingSha256 !== run.mapping_sha256
    || dryRun.inputSha256 !== report.inputSha256 || dryRun.mappingSha256 !== report.mappingSha256) {
    throw new Error('Input or mapping fingerprint does not match the approved run');
  }
  const staff = parseLegacyStaffExport(input.inputRaw);
  const mapping = parseLegacyPositionMapping(input.mappingRaw);
  if (staff.sourceSystem !== run.source_system || mapping.sourceSystem !== run.source_system) {
    throw new Error('Source system does not match the approved run');
  }
  const currentReport = await checkLegacyImportTarget(client, staff, input.piiKey, dryRun);
  const { issues: _currentIssues, ...currentReportValues } = currentReport;
  const currentSummary = legacyImportReportSummarySchema.parse({ ...currentReportValues, reportSha256: report.reportSha256 });
  if (currentReport.result !== 'ready_for_review' || !sameCounts(currentSummary, approvedReport)) {
    throw new Error('Target state changed after approval; create and approve a new dry-run report');
  }

  await client.query(`UPDATE legacy_import_runs SET status='applying',restore_point_reference=$2 WHERE id=$1`,
    [run.id, input.restorePointReference]);
  await client.query(`INSERT INTO legacy_import_audit_events(run_id,actor_id,event_type,details)
    VALUES ($1,$2,'application_started',$3)`, [run.id, run.approved_by,
    { restorePointReference: input.restorePointReference, applicableRecords: currentReport.applicableRecords }]);

  const resolvePosition = createLegacyPositionResolver(mapping);
  const skipped = new Set(currentReport.issues.filter((issue) => issue.code === 'SOURCE_ALREADY_IMPORTED' && issue.recordRef)
    .map((issue) => issue.recordRef as string));
  const confirmedNameMatches = new Set(currentReport.issues
    .filter((issue) => issue.code === 'TARGET_NAME_BIRTH_MATCH' && issue.recordRef).map((issue) => issue.recordRef as string));
  const today = (await client.query<{today:string}>(
    "SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date::text AS today")).rows[0]!.today;
  let appliedRecords = 0;
  for (const [index, record] of staff.records.entries()) {
    const recordRef = legacyRecordRef(staff.sourceSystem, record.sourceKey, index);
    if (skipped.has(recordRef)) continue;
    const employeeId = randomUUID();
    const draftId = randomUUID();
    const inn = clean(record.inn);
    const series = clean(record.passportSeries);
    const number = clean(record.passportNumber);
    const passport = passportKey(series, number);
    const confirmedNameBirthMatch = confirmedNameMatches.has(recordRef);
    await client.query(`INSERT INTO employees (id,last_name,first_name,middle_name,birth_date,
      inn_ciphertext,inn_lookup,passport_series_ciphertext,passport_number_ciphertext,passport_lookup,name_key,status,created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [employeeId, record.lastName, record.firstName,
      clean(record.middleName), record.birthDate, inn ? encryptPii(input.piiKey, employeeId, 'inn', inn) : null,
      inn ? piiLookup(input.piiKey, 'inn', inn) : null,
      series ? encryptPii(input.piiKey, employeeId, 'passport_series', series) : null,
      number ? encryptPii(input.piiKey, employeeId, 'passport_number', number) : null,
      passport ? piiLookup(input.piiKey, 'passport', passport) : null, nameKey(record), record.status, run.created_by]);
    await client.query(`INSERT INTO personnel_change_drafts
      (id,employee_id,type,status,basis,confirmed_name_birth_match,snapshot_version,created_by,created_at,
       submitted_at,decided_at,decided_by,order_number,order_date,applied_at,effective_date,effective_at)
      VALUES ($1,$2,'hire','applied',$3,$4,$5,$6,$7,$7,$7,$8,$9,$10,now(),$11,
        $11::date::timestamp AT TIME ZONE 'Asia/Dushanbe')`, [draftId, employeeId,
      `Контролируемый импорт ${staff.sourceSystem}; приказ ${run.order_number} от ${run.order_date}`,
      confirmedNameBirthMatch, approvedStructure.snapshotVersion, run.created_by, run.approved_at, run.approved_by,
      run.order_number, run.order_date, record.hireDate]);
    await client.query(`INSERT INTO personnel_audit_events(draft_id,actor_id,event_type) VALUES
      ($1,$2,'draft_created'),($1,$3,'director_approved'),($1,$3,'hire_applied')`,
    [draftId, run.created_by, run.approved_by]);
    const assignments = [{ kind: 'primary' as const, sourceDepartmentKey: record.sourceDepartmentKey,
      sourcePositionName: record.sourcePositionName, fte: record.fte, effectiveFrom: record.hireDate,
      effectiveTo: record.terminationDate }, ...record.secondaryAssignments.map((assignment) => ({
      kind: 'secondary' as const, ...assignment,
    }))];
    for (const assignment of assignments) {
      const targetPositionId = resolvePosition(assignment);
      const targetPosition = targetPositionId ? position(targetPositionId) : null;
      if (!targetPositionId || !targetPosition) throw new Error(`Approved mapping is unavailable for record ${recordRef}`);
      const appointmentStatus = record.status === 'terminated' || (assignment.effectiveTo && assignment.effectiveTo <= today)
        ? 'ended' : assignment.effectiveFrom > today ? 'planned' : 'active';
      const allocation = appointmentStatus === 'active'
        ? await availableStaffingSlot(client, targetPositionId, today, assignment.fte)
        : { managed: false, slotId: null };
      if (allocation.managed && !allocation.slotId) {
        throw new Error(`Approved staffing capacity is unavailable for record ${recordRef}`);
      }
      await client.query(`INSERT INTO appointments
        (id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,effective_to,status,
         staffing_slot_id,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, [randomUUID(), employeeId, draftId, assignment.kind,
        targetPositionId, targetPosition.name, approvedStructure.snapshotVersion, assignment.fte,
        assignment.effectiveFrom, assignment.effectiveTo ?? null, appointmentStatus, allocation.slotId, run.created_by]);
      if (appointmentStatus !== 'planned') await client.query(`INSERT INTO personnel_audit_events
        (draft_id,actor_id,event_type) VALUES ($1,$2,$3)`, [draftId, run.approved_by,
        appointmentStatus === 'active' ? 'appointment_activated' : 'appointment_ended']);
    }
    if (confirmedNameBirthMatch) await client.query(`INSERT INTO personnel_audit_events(draft_id,actor_id,event_type)
      VALUES ($1,$2,'name_birth_match_confirmed')`, [draftId, run.created_by]);
    await client.query(`INSERT INTO legacy_import_records
      (run_id,source_system,source_key_lookup,employee_id,payload_sha256) VALUES ($1,$2,$3,$4,$5)`,
    [run.id, staff.sourceSystem, legacySourceKeyLookup(input.piiKey, staff.sourceSystem, record.sourceKey), employeeId,
      createHash('sha256').update(JSON.stringify(record), 'utf8').digest('hex')]);
    appliedRecords += 1;
  }
  if (appliedRecords !== currentReport.applicableRecords) {
    throw new Error(`Applied record count mismatch: expected ${currentReport.applicableRecords}, received ${appliedRecords}`);
  }
  await client.query(`UPDATE legacy_import_runs SET status='applied',applied_at=now() WHERE id=$1`, [run.id]);
  await client.query(`INSERT INTO legacy_import_audit_events(run_id,actor_id,event_type,details)
    VALUES ($1,$2,'applied',$3)`, [run.id, run.approved_by,
    { appliedRecords, skippedRecords: skipped.size, restorePointReference: input.restorePointReference }]);
  return { appliedRecords, skippedRecords: skipped.size };
}

export async function markLegacyImportFailed(client: PoolClient, runId: string, error: unknown): Promise<void> {
  const run = await client.query<{status:string;approved_by:string|null}>(
    'SELECT status,approved_by FROM legacy_import_runs WHERE id=$1 FOR UPDATE', [runId]);
  if (!run.rowCount || !['approved','applying'].includes(run.rows[0]!.status)) return;
  const failureReason = legacyImportFailureMessage(error);
  await client.query(`UPDATE legacy_import_runs SET status='failed',failure_reason=$2,failed_at=now() WHERE id=$1`,
    [runId, failureReason]);
  await client.query(`INSERT INTO legacy_import_audit_events(run_id,actor_id,event_type,details)
    VALUES ($1,$2,'failed',$3)`, [runId, run.rows[0]!.approved_by, { failureReason }]);
}
