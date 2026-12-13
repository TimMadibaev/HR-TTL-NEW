import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { OrganizationNode } from '@ttl-hr/contracts';
import { approvedStructure } from '../organization/approved-structure';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const date = z.string().regex(datePattern, 'expected YYYY-MM-DD').refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, 'invalid calendar date');

const optionalText = (max: number) => z.string().trim().min(1).max(max).optional();
const legacyPhotoSchema = z.object({
  fileName: z.string().trim().min(1).max(255).regex(/^[A-Za-z0-9._-]+$/),
  mime: z.enum(['image/jpeg', 'image/png']),
  byteSize: z.number().int().positive().max(5 * 1024 * 1024),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
const legacyAssignmentSchema = z.object({
  sourceDepartmentKey: z.string().trim().min(1).max(128),
  sourceDepartmentName: z.string().trim().min(1).max(255),
  sourcePositionName: z.string().trim().min(1).max(255),
  fte: z.number().positive().max(1).multipleOf(0.01),
  effectiveFrom: date,
  effectiveTo: date.optional(),
}).strict().superRefine((assignment, context) => {
  if (assignment.effectiveTo && assignment.effectiveTo < assignment.effectiveFrom) {
    context.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'assignment end cannot precede its start' });
  }
});

export const legacyStaffRecordSchema = z.object({
  sourceKey: z.string().trim().min(1).max(128),
  lastName: z.string().trim().min(1).max(100),
  firstName: z.string().trim().min(1).max(100),
  middleName: optionalText(100),
  lastNameTg: optionalText(100),
  firstNameTg: optionalText(100),
  middleNameTg: optionalText(100),
  birthDate: date,
  hireDate: date,
  inn: optionalText(64),
  passportSeries: optionalText(32),
  passportNumber: optionalText(64),
  sourceDepartmentKey: z.string().trim().min(1).max(128),
  sourceDepartmentName: z.string().trim().min(1).max(255),
  sourcePositionName: z.string().trim().min(1).max(255),
  fte: z.number().positive().max(1).multipleOf(0.01).default(1),
  secondaryAssignments: z.array(legacyAssignmentSchema).max(20).default([]),
  photo: legacyPhotoSchema.optional(),
  status: z.enum(['active', 'on_leave', 'suspended', 'terminated']),
  terminationDate: date.optional(),
}).strict().superRefine((record, context) => {
  if (Boolean(record.passportSeries) !== Boolean(record.passportNumber)) {
    context.addIssue({ code: 'custom', path: ['passportSeries'], message: 'passport series and number must be supplied together' });
  }
  if (record.birthDate >= record.hireDate) {
    context.addIssue({ code: 'custom', path: ['hireDate'], message: 'hire date must be after birth date' });
  }
  if (record.status === 'terminated' && !record.terminationDate) {
    context.addIssue({ code: 'custom', path: ['terminationDate'], message: 'termination date is required for terminated staff' });
  }
  if (record.status !== 'terminated' && record.terminationDate) {
    context.addIssue({ code: 'custom', path: ['terminationDate'], message: 'termination date is allowed only for terminated staff' });
  }
  if (record.terminationDate && record.terminationDate < record.hireDate) {
    context.addIssue({ code: 'custom', path: ['terminationDate'], message: 'termination date cannot precede hire date' });
  }
  for (const [index, assignment] of record.secondaryAssignments.entries()) {
    if (assignment.effectiveFrom < record.hireDate) context.addIssue({ code: 'custom',
      path: ['secondaryAssignments', index, 'effectiveFrom'], message: 'secondary assignment cannot precede hire date' });
    if (record.terminationDate && (!assignment.effectiveTo || assignment.effectiveTo > record.terminationDate)) {
      context.addIssue({ code: 'custom', path: ['secondaryAssignments', index, 'effectiveTo'],
        message: 'secondary assignment must end no later than termination date' });
    }
  }
  const boundaries = new Set([record.hireDate, ...record.secondaryAssignments.map((item) => item.effectiveFrom)]);
  for (const boundary of boundaries) {
    const primaryActive = boundary >= record.hireDate && (!record.terminationDate || boundary <= record.terminationDate);
    const total = (primaryActive ? Math.round(record.fte * 100) : 0) + record.secondaryAssignments
      .filter((item) => item.effectiveFrom <= boundary && (!item.effectiveTo || item.effectiveTo >= boundary))
      .reduce((sum, item) => sum + Math.round(item.fte * 100), 0);
    if (total > 200) context.addIssue({ code: 'custom', path: ['secondaryAssignments'],
      message: 'total employment cannot exceed 2.0 FTE' });
  }
});

export const legacyStaffExportSchema = z.object({
  formatVersion: z.literal('ttl-legacy-staff-v1'),
  sourceSystem: z.string().trim().min(2).max(64).regex(/^[a-z0-9][a-z0-9._-]+$/),
  exportedAt: z.iso.datetime({ offset: true }),
  records: z.array(legacyStaffRecordSchema).max(100_000),
}).strict();

export const legacyPositionMappingSchema = z.object({
  formatVersion: z.literal('ttl-legacy-position-map-v1'),
  sourceSystem: z.string().trim().min(2).max(64),
  mappings: z.array(z.object({
    sourceDepartmentKey: z.string().trim().min(1).max(128),
    sourcePositionName: z.string().trim().min(1).max(255),
    targetPositionId: z.string().trim().min(1).max(255),
  }).strict()).max(20_000),
}).strict();

export type LegacyStaffExport = z.infer<typeof legacyStaffExportSchema>;
export type LegacyPositionMapping = z.infer<typeof legacyPositionMappingSchema>;
export type LegacyStaffRecord = z.infer<typeof legacyStaffRecordSchema>;

export type LegacyImportIssue = {
  recordRef: string | null;
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
};

export type LegacyImportDryRunReport = {
  reportVersion: 'ttl-legacy-import-report-v1';
  generatedAt: string;
  inputSha256: string;
  mappingSha256: string;
  sourceSystem: string | null;
  totalRecords: number;
  validRecords: number;
  applicableRecords: number;
  mappedRecords: number;
  blockedRecords: number;
  alreadyImportedRecords: number;
  warnings: number;
  targetCheck: 'not_run' | 'completed';
  result: 'ready_for_target_check' | 'ready_for_review' | 'blocked';
  issueCounts: Record<string, number>;
  issues: LegacyImportIssue[];
};
export type LegacyImportDryRunFile = LegacyImportDryRunReport & { reportSha256: string };

function normalized(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}

function mappingKey(department: string, position: string): string {
  return `${normalized(department)}\u0000${normalized(position)}`;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

export function legacyImportReportDigest(report: LegacyImportDryRunReport | LegacyImportDryRunFile): string {
  const { reportSha256: _ignored, ...unsigned } = report as LegacyImportDryRunFile;
  return createHash('sha256').update(canonicalJson(unsigned), 'utf8').digest('hex');
}

export function finalizeLegacyImportReport(report: LegacyImportDryRunReport): LegacyImportDryRunFile {
  return { ...report, reportSha256: legacyImportReportDigest(report) };
}

export function legacyRecordRef(sourceSystem: string, sourceKey: string, index: number): string {
  return createHash('sha256').update(`${sourceSystem}\u0000${sourceKey}\u0000${index}`, 'utf8').digest('hex').slice(0, 16);
}

function identityKey(record: LegacyStaffRecord): string {
  return normalized([record.lastName, record.firstName, record.middleName ?? '', record.birthDate].join('|'));
}

function flattenPositions(nodes: OrganizationNode[] = approvedStructure.roots, result = new Set<string>()): Set<string> {
  for (const node of nodes) {
    if (node.kind === 'position') result.add(node.id);
    flattenPositions(node.children, result);
  }
  return result;
}

function issueCode(path: (string | number | symbol)[], prefix: string): string {
  const field = path.map(String).filter((part) => !/^\d+$/.test(part)).at(-1);
  return `${prefix}_${(field ?? 'payload').replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}`;
}

function fingerprint(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function buildLegacyImportDryRun(inputRaw: string, mappingRaw: string, generatedAt = new Date().toISOString()): LegacyImportDryRunReport {
  const issues: LegacyImportIssue[] = [];
  let inputJson: unknown;
  let mappingJson: unknown;
  try { inputJson = JSON.parse(inputRaw) as unknown; }
  catch { issues.push({ recordRef: null, severity: 'error', code: 'INPUT_JSON', path: '$', message: 'input is not valid JSON' }); }
  try { mappingJson = JSON.parse(mappingRaw) as unknown; }
  catch { issues.push({ recordRef: null, severity: 'error', code: 'MAPPING_JSON', path: '$', message: 'mapping is not valid JSON' }); }

  const input = legacyStaffExportSchema.safeParse(inputJson);
  const mapping = legacyPositionMappingSchema.safeParse(mappingJson);
  if (!input.success) {
    for (const problem of input.error.issues) issues.push({
      recordRef: null, severity: 'error', code: issueCode(problem.path, 'INPUT'),
      path: problem.path.length ? `$.${problem.path.join('.')}` : '$', message: problem.message,
    });
  }
  if (!mapping.success) {
    for (const problem of mapping.error.issues) issues.push({
      recordRef: null, severity: 'error', code: issueCode(problem.path, 'MAPPING'),
      path: problem.path.length ? `$.${problem.path.join('.')}` : '$', message: problem.message,
    });
  }

  if (!input.success || !mapping.success) return finishReport(inputRaw, mappingRaw, null, 0, 0, 0, issues, generatedAt);
  return validateParsed(input.data, mapping.data, inputRaw, mappingRaw, issues, generatedAt);
}

function validateParsed(input: LegacyStaffExport, mapping: LegacyPositionMapping, inputRaw: string, mappingRaw: string,
  issues: LegacyImportIssue[], generatedAt: string): LegacyImportDryRunReport {
  if (input.sourceSystem !== mapping.sourceSystem) {
    issues.push({ recordRef: null, severity: 'error', code: 'SOURCE_SYSTEM_MISMATCH', path: '$.sourceSystem',
      message: 'input and mapping source systems differ' });
  }
  const positions = flattenPositions();
  const mappings = new Map<string, string>();
  for (const entry of mapping.mappings) {
    const key = mappingKey(entry.sourceDepartmentKey, entry.sourcePositionName);
    if (mappings.has(key)) issues.push({ recordRef: null, severity: 'error', code: 'DUPLICATE_MAPPING', path: '$.mappings',
      message: 'mapping contains a duplicate department and position pair' });
    mappings.set(key, entry.targetPositionId);
    if (!positions.has(entry.targetPositionId)) issues.push({ recordRef: null, severity: 'error', code: 'UNKNOWN_TARGET_POSITION',
      path: '$.mappings', message: 'mapping refers to a target position outside the approved structure' });
  }

  const sourceKeys = new Map<string, { index: number; ref: string }>();
  const innKeys = new Map<string, { index: number; ref: string }>();
  const passportKeys = new Map<string, { index: number; ref: string }>();
  const nameBirthKeys = new Map<string, string>();
  const blocked = new Set<string>();
  let mappedRecords = 0;
  const add = (record: LegacyStaffRecord, index: number, severity: 'error' | 'warning', code: string, path: string, message: string) => {
    const ref = legacyRecordRef(input.sourceSystem, record.sourceKey, index);
    issues.push({ recordRef: ref, severity, code, path, message });
    if (severity === 'error') blocked.add(ref);
  };
  const addPrevious = (entry: { index: number; ref: string }, code: string, path: string, message: string) => {
    if (!issues.some((issue) => issue.recordRef === entry.ref && issue.code === code)) {
      issues.push({ recordRef: entry.ref, severity: 'error', code, path, message });
    }
    blocked.add(entry.ref);
  };

  for (const [index, record] of input.records.entries()) {
    const ref = legacyRecordRef(input.sourceSystem, record.sourceKey, index);
    const existingSource = sourceKeys.get(record.sourceKey);
    if (existingSource) {
      add(record, index, 'error', 'DUPLICATE_SOURCE_KEY', `$.records.${index}.sourceKey`, 'source key is repeated in the export');
      addPrevious(existingSource, 'DUPLICATE_SOURCE_KEY', `$.records.${existingSource.index}.sourceKey`,
        'source key is repeated in the export');
    } else sourceKeys.set(record.sourceKey, { index, ref });

    let fullyMapped = true;
    const assignments = [{ sourceDepartmentKey: record.sourceDepartmentKey, sourcePositionName: record.sourcePositionName,
      path: `$.records.${index}.sourcePositionName` }, ...record.secondaryAssignments.map((assignment, assignmentIndex) => ({
      sourceDepartmentKey: assignment.sourceDepartmentKey, sourcePositionName: assignment.sourcePositionName,
      path: `$.records.${index}.secondaryAssignments.${assignmentIndex}.sourcePositionName`,
    }))];
    for (const assignment of assignments) {
      const target = mappings.get(mappingKey(assignment.sourceDepartmentKey, assignment.sourcePositionName));
      if (!target) {
        fullyMapped = false;
        add(record, index, 'error', 'POSITION_NOT_MAPPED', assignment.path,
          'legacy department and position pair has no approved target mapping');
      } else if (!positions.has(target)) fullyMapped = false;
    }
    if (fullyMapped) mappedRecords += 1;

    const inn = record.inn ? normalized(record.inn) : null;
    if (inn) {
      const previous = innKeys.get(inn);
      if (previous && previous.ref !== ref) {
        add(record, index, 'error', 'DUPLICATE_INN_IN_EXPORT', `$.records.${index}.inn`, 'INN is repeated in another export record');
        addPrevious(previous, 'DUPLICATE_INN_IN_EXPORT', `$.records.${previous.index}.inn`,
          'INN is repeated in another export record');
      } else innKeys.set(inn, { index, ref });
    }
    const passport = record.passportSeries && record.passportNumber
      ? `${normalized(record.passportSeries)}:${normalized(record.passportNumber)}` : null;
    if (passport) {
      const previous = passportKeys.get(passport);
      if (previous && previous.ref !== ref) {
        add(record, index, 'error', 'DUPLICATE_PASSPORT_IN_EXPORT', `$.records.${index}.passportNumber`,
          'passport is repeated in another export record');
        addPrevious(previous, 'DUPLICATE_PASSPORT_IN_EXPORT', `$.records.${previous.index}.passportNumber`,
          'passport is repeated in another export record');
      } else passportKeys.set(passport, { index, ref });
    }
    const nameBirth = identityKey(record);
    const previousName = nameBirthKeys.get(nameBirth);
    if (previousName && previousName !== ref) add(record, index, 'warning', 'NAME_BIRTH_MATCH_IN_EXPORT', `$.records.${index}`,
      'another export record has the same name and birth date');
    else nameBirthKeys.set(nameBirth, ref);
  }
  return finishReport(inputRaw, mappingRaw, input.sourceSystem, input.records.length,
    input.records.length - blocked.size, mappedRecords, issues, generatedAt);
}

function finishReport(inputRaw: string, mappingRaw: string, sourceSystem: string | null, totalRecords: number,
  validRecords: number, mappedRecords: number, issues: LegacyImportIssue[], generatedAt: string): LegacyImportDryRunReport {
  const issueCounts: Record<string, number> = {};
  for (const issue of issues) issueCounts[issue.code] = (issueCounts[issue.code] ?? 0) + 1;
  const blockedRefs = new Set(issues.filter((issue) => issue.severity === 'error' && issue.recordRef).map((issue) => issue.recordRef));
  const globalError = issues.some((issue) => issue.severity === 'error' && issue.recordRef === null);
  const blockedRecords = globalError ? totalRecords : blockedRefs.size;
  return {
    reportVersion: 'ttl-legacy-import-report-v1', generatedAt,
    inputSha256: fingerprint(inputRaw), mappingSha256: fingerprint(mappingRaw), sourceSystem,
    totalRecords, validRecords: globalError ? 0 : Math.max(0, validRecords),
    applicableRecords: globalError ? 0 : Math.max(0, validRecords), mappedRecords: globalError ? 0 : mappedRecords,
    blockedRecords, alreadyImportedRecords: 0,
    warnings: issues.filter((issue) => issue.severity === 'warning').length, targetCheck: 'not_run',
    result: issues.some((issue) => issue.severity === 'error') ? 'blocked' : 'ready_for_target_check', issueCounts, issues,
  };
}

export function parseLegacyStaffExport(inputRaw: string): LegacyStaffExport {
  return legacyStaffExportSchema.parse(JSON.parse(inputRaw) as unknown);
}

export function parseLegacyPositionMapping(mappingRaw: string): LegacyPositionMapping {
  return legacyPositionMappingSchema.parse(JSON.parse(mappingRaw) as unknown);
}

export function createLegacyPositionResolver(mapping: LegacyPositionMapping):
  (assignment: Pick<LegacyStaffRecord, 'sourceDepartmentKey' | 'sourcePositionName'>) => string | null {
  const targets = new Map(mapping.mappings.map((item) => [
    mappingKey(item.sourceDepartmentKey, item.sourcePositionName), item.targetPositionId,
  ]));
  return (assignment) => targets.get(mappingKey(assignment.sourceDepartmentKey, assignment.sourcePositionName)) ?? null;
}

export function completeLegacyTargetCheck(report: LegacyImportDryRunReport, targetIssues: LegacyImportIssue[],
  alreadyImportedRecords: number): LegacyImportDryRunReport {
  if (report.result === 'blocked') return report;
  const issues = [...report.issues, ...targetIssues];
  const issueCounts: Record<string, number> = {};
  for (const issue of issues) issueCounts[issue.code] = (issueCounts[issue.code] ?? 0) + 1;
  const blockedRefs = new Set(issues.filter((issue) => issue.severity === 'error' && issue.recordRef).map((issue) => issue.recordRef));
  const globalError = issues.some((issue) => issue.severity === 'error' && issue.recordRef === null);
  const blockedRecords = globalError ? report.totalRecords : blockedRefs.size;
  const validRecords = globalError ? 0 : Math.max(0, report.totalRecords - blockedRecords);
  return { ...report, validRecords, applicableRecords: Math.max(0, validRecords - alreadyImportedRecords), blockedRecords,
    alreadyImportedRecords, warnings: issues.filter((issue) => issue.severity === 'warning').length,
    targetCheck: 'completed', result: issues.some((issue) => issue.severity === 'error') ? 'blocked' : 'ready_for_review',
    issueCounts, issues };
}
