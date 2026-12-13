import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseMysqlTableInserts } from './lib/mysql-dump.mjs';
import { canonicalMaritalStatus,canonicalWorkCity,canonicalWorkOffice } from './lib/legacy-profile-values.mjs';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
function clean(value) {
  if (value === null || value === undefined) return null;
  const normalized = String(value).trim().replace(/\s+/g, ' ');
  return normalized || null;
}
function date(value) {
  const normalized = clean(value);
  if (normalized === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)
    || new Date(`${normalized}T00:00:00Z`).toISOString().slice(0, 10) !== normalized) {
    throw new Error('Legacy profile contains an invalid date');
  }
  return normalized;
}
function boolean(value) {
  const normalized = clean(value);
  if (normalized === null) return null;
  if (normalized === '1') return true;
  if (normalized === '0') return false;
  throw new Error('Legacy profile contains an invalid boolean');
}

const inputPath = option('--input');
const outputPath = option('--output');
const reviewPath = option('--review');
if (!inputPath || !outputPath || !reviewPath) {
  throw new Error('Usage: node scripts/prepare-legacy-profile-enrichment.mjs --input <dump.sql> --output <json> --review <json> [--overwrite]');
}
const targets = [resolve(outputPath), resolve(reviewPath)];
if (targets[0] === targets[1]) throw new Error('output and review paths must differ');
const content = await readFile(resolve(inputPath), 'utf8');
const rows = parseMysqlTableInserts(content, 'staff');
const records = rows.map((row) => ({
  sourceKey: clean(row.public_id) ?? clean(row.nn),
  lastNameTg: clean(row.last_name_tj), firstNameTg: clean(row.first_name_tj), middleNameTg: clean(row.middle_name_tj),
  positionNameTg: clean(row.position_tj), phoneOffice: clean(row.phone_office), phoneShort: clean(row.phone_short),
  workEmail: clean(row.email), workCity: canonicalWorkCity(clean(row.work_city)), workOffice: canonicalWorkOffice(clean(row.work_office)),
  contractUntil: date(row.contract_until), badgeIssueDate: date(row.badge_issue_date), badgeValidUntil: date(row.badge_valid_until),
  birthPlace: clean(row.birth_place), phoneMobile: clean(row.phone_mobile), phoneMobile2: clean(row.phone_mobile2),
  telegram: clean(row.telegram), address: clean(row.address), sin: clean(row.sin), children: clean(row.children),
  driverLicense: clean(row.driver_license), maritalStatus: canonicalMaritalStatus(clean(row.marital_status)), militaryDuty: boolean(row.military_duty),
}));
if (records.some((record) => !record.sourceKey)) throw new Error('A legacy profile is missing its source key');
if (new Set(records.map((record) => record.sourceKey)).size !== records.length) throw new Error('Legacy profile source keys are not unique');

const prepared = { formatVersion:'ttl-legacy-profile-enrichment-v1', sourceSystem:'ttl2-free-nf',
  exportedAt:new Date().toISOString(), records };
const profileFields=Object.keys(records[0]).filter((field)=>field!=='sourceKey');
const review={formatVersion:'ttl-legacy-profile-enrichment-review-v1',generatedAt:new Date().toISOString(),
  inputSha256:createHash('sha256').update(content,'utf8').digest('hex'),totalRecords:records.length,
  populated:Object.fromEntries(profileFields.map((field)=>[field,records.filter((record)=>record[field]!==null).length]))};
const overwrite=process.argv.includes('--overwrite');
for(const [path,value] of [[targets[0],prepared],[targets[1],review]]){
  try{await writeFile(path,`${JSON.stringify(value,null,2)}\n`,{encoding:'utf8',mode:0o600,flag:overwrite?'w':'wx'});}
  catch(error){if(error.code==='EEXIST')throw new Error(`Refusing to overwrite ${path}`);throw error;}
}
console.log(JSON.stringify({totalRecords:records.length,populated:review.populated}));
