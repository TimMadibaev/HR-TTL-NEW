import { createHmac, hkdfSync } from 'node:crypto';
import type { PoolClient } from 'pg';
import { piiLookup } from '../people/pii.crypto';
import { completeLegacyTargetCheck, legacyRecordRef,
  type LegacyImportDryRunReport, type LegacyImportIssue, type LegacyStaffExport } from './legacy-import';

const chunkSize = 500;

export function legacySourceKeyLookup(key: Buffer, sourceSystem: string, sourceKey: string): string {
  if (key.length !== 32) throw new Error('PII key must be 32 bytes');
  const lookupKey = Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), 'ttl-hr-legacy-source-key-v1', 32));
  return createHmac('sha256', lookupKey).update('ttl-hr:legacy-source-key-v1\u0000', 'utf8')
    .update(sourceSystem, 'utf8').update('\u0000', 'utf8').update(sourceKey, 'utf8').digest('hex');
}

function nameKey(lastName: string, firstName: string, middleName?: string): string {
  return [lastName, firstName, middleName ?? ''].join(' ').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}

function passportKey(series?: string, number?: string): string | null {
  return series && number ? `${series.toLocaleUpperCase('ru').replace(/\s/g, '')}:${number.replace(/\s/g, '')}` : null;
}

export async function checkLegacyImportTarget(client: PoolClient, input: LegacyStaffExport, piiKey: Buffer,
  report: LegacyImportDryRunReport): Promise<LegacyImportDryRunReport> {
  if (report.result === 'blocked') return report;
  const issues: LegacyImportIssue[] = [];
  let alreadyImportedRecords = 0;
  for (let start = 0; start < input.records.length; start += chunkSize) {
    const records = input.records.slice(start, start + chunkSize);
    const sourceLookups = records.map((record) => legacySourceKeyLookup(piiKey, input.sourceSystem, record.sourceKey));
    const innLookups = records.map((record) => record.inn ? piiLookup(piiKey, 'inn', record.inn.trim()) : null)
      .filter((value): value is string => value !== null);
    const passportLookups = records.map((record) => passportKey(record.passportSeries, record.passportNumber))
      .filter((value): value is string => value !== null).map((value) => piiLookup(piiKey, 'passport', value));
    const names = records.map((record) => nameKey(record.lastName, record.firstName, record.middleName));
    const births = records.map((record) => record.birthDate);
    const [imported, identities, namesAndBirths] = await Promise.all([
      client.query<{source_key_lookup: string}>(`SELECT source_key_lookup FROM legacy_import_records
        WHERE source_system=$1 AND source_key_lookup=ANY($2::text[])`, [input.sourceSystem, sourceLookups]),
      client.query<{inn_lookup: string | null; passport_lookup: string | null}>(`SELECT inn_lookup,passport_lookup FROM employees
        WHERE inn_lookup=ANY($1::text[]) OR passport_lookup=ANY($2::text[])`, [innLookups, passportLookups]),
      client.query<{name_key: string; birth_date: string}>(`SELECT DISTINCT e.name_key,e.birth_date::text AS birth_date
        FROM employees e JOIN unnest($1::text[],$2::date[]) AS requested(name_key,birth_date)
          ON requested.name_key=e.name_key AND requested.birth_date=e.birth_date`, [names, births]),
    ]);
    const importedSet = new Set(imported.rows.map((row) => row.source_key_lookup));
    const innSet = new Set(identities.rows.flatMap((row) => row.inn_lookup ? [row.inn_lookup] : []));
    const passportSet = new Set(identities.rows.flatMap((row) => row.passport_lookup ? [row.passport_lookup] : []));
    const nameBirthSet = new Set(namesAndBirths.rows.map((row) => `${row.name_key}\u0000${row.birth_date}`));
    for (const [offset, record] of records.entries()) {
      const index = start + offset;
      const ref = legacyRecordRef(input.sourceSystem, record.sourceKey, index);
      if (importedSet.has(sourceLookups[offset]!)) {
        alreadyImportedRecords += 1;
        issues.push({ recordRef: ref, severity: 'warning', code: 'SOURCE_ALREADY_IMPORTED', path: `$.records.${index}.sourceKey`,
          message: 'source record is already linked to a target employee and will be skipped' });
        continue;
      }
      const innLookup = record.inn ? piiLookup(piiKey, 'inn', record.inn.trim()) : null;
      const passport = passportKey(record.passportSeries, record.passportNumber);
      const passportLookup = passport ? piiLookup(piiKey, 'passport', passport) : null;
      const identityMatch = Boolean((innLookup && innSet.has(innLookup)) || (passportLookup && passportSet.has(passportLookup)));
      if (identityMatch) {
        issues.push({ recordRef: ref, severity: 'error', code: 'TARGET_IDENTITY_DUPLICATE', path: `$.records.${index}`,
          message: 'INN or passport already belongs to an employee in the target system' });
        continue;
      }
      if (nameBirthSet.has(`${names[offset]}\u0000${record.birthDate}`)) {
        issues.push({ recordRef: ref, severity: 'warning', code: 'TARGET_NAME_BIRTH_MATCH', path: `$.records.${index}`,
          message: 'target system contains an employee with the same name and birth date; HR review is required' });
      }
    }
  }
  return completeLegacyTargetCheck(report, issues, alreadyImportedRecords);
}
