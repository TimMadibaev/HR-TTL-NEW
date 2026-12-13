import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseMysqlTableInserts } from './lib/mysql-dump.mjs';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const inputPath = option('--input');
if (!inputPath) throw new Error('Usage: node scripts/analyze-legacy-staff-sql.mjs --input <dump.sql>');

const content = await readFile(resolve(inputPath), 'utf8');
const rows = parseMysqlTableInserts(content, 'staff');
const relevantFields = [
  'public_id', 'last_name_tj', 'first_name_tj', 'middle_name_tj', 'position_tj', 'birth_place',
  'phone_mobile', 'phone_mobile2', 'email', 'telegram', 'phone_office', 'phone_short', 'contract_until',
  'work_city', 'work_office', 'address', 'military_duty', 'sin', 'marital_status', 'children',
  'driver_license', 'badge_issue_date', 'badge_valid_until',
];
const populated = Object.fromEntries(relevantFields.map((field) => [field,
  rows.filter((row) => row[field] !== null && String(row[field]).trim() !== '').length]));
const uniqueSourceKeys = new Set(rows.map((row) => String(row.public_id || row.nn || '').trim()).filter(Boolean));

console.log(JSON.stringify({
  formatVersion: 'ttl-legacy-staff-sql-analysis-v1',
  inputSha256: createHash('sha256').update(content, 'utf8').digest('hex'),
  records: rows.length,
  uniqueSourceKeys: uniqueSourceKeys.size,
  duplicateSourceKeys: rows.length - uniqueSourceKeys.size,
  populated,
}, null, 2));
