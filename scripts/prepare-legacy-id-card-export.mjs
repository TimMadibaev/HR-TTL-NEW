import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const inputPath = option('--input');
const outputPath = option('--output');
const reviewPath = option('--review');
const photosManifestPath = option('--photos-manifest');
const overwrite = process.argv.includes('--overwrite');
if (!inputPath || !outputPath || !reviewPath) {
  throw new Error('Usage: node scripts/prepare-legacy-id-card-export.mjs --input <json> --output <json> --review <json> [--overwrite]');
}

const source = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
if (!Array.isArray(source.employees) || source.total !== source.employees.length) {
  throw new Error('Invalid legacy ID-card API export');
}
const photos = new Map();
let photoCounts = {};
if (photosManifestPath) {
  const manifest = JSON.parse(await readFile(resolve(photosManifestPath), 'utf8'));
  if (manifest.formatVersion !== 'ttl-legacy-photo-manifest-v1' || !Array.isArray(manifest.items)) {
    throw new Error('Invalid legacy photo manifest');
  }
  for (const item of manifest.items) {
    photoCounts[item.status] = (photoCounts[item.status] ?? 0) + 1;
    if (item.status === 'downloaded') photos.set(String(item.sourceKey), item);
  }
}

function isoDate(value) {
  const text = String(value ?? '').trim();
  const match = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!match) return undefined;
  const result = `${match[3]}-${match[2]}-${match[1]}`;
  const parsed = new Date(`${result}T00:00:00Z`);
  return parsed.toISOString().slice(0, 10) === result ? result : undefined;
}

function clean(value) {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ');
  return text || undefined;
}

function departmentKey(value) {
  return clean(value)?.toLocaleLowerCase('ru') ?? '';
}

const issueCounts = {
  missingBirthDate: 0,
  missingHireDate: 0,
  missingPosition: 0,
  firedWithoutTerminationDate: 0,
};
const statusCounts = {};
const pairCounts = new Map();
const records = [];

for (const employee of source.employees) {
  const status = clean(employee.status) ?? 'unknown';
  statusCounts[status] = (statusCounts[status] ?? 0) + 1;
  const birthDate = isoDate(employee.birth_date);
  const hireDate = isoDate(employee.hire_date);
  const position = clean(employee.position);
  const department = clean(employee.department);
  if (!birthDate) issueCounts.missingBirthDate += 1;
  if (!hireDate) issueCounts.missingHireDate += 1;
  if (!position) issueCounts.missingPosition += 1;
  if (status === 'fired') issueCounts.firedWithoutTerminationDate += 1;

  if (department && position) {
    const key = `${departmentKey(department)}\u0000${position.toLocaleLowerCase('ru')}`;
    const current = pairCounts.get(key) ?? { sourceDepartmentKey: departmentKey(department), sourceDepartmentName: department, sourcePositionName: position, records: 0 };
    current.records += 1;
    pairCounts.set(key, current);
  }

  if (!birthDate || !hireDate || !position || !department || status === 'fired') continue;
  const sourceKey = clean(employee.public_id) ?? clean(employee.nn);
  if (!sourceKey) continue;
  const photo = photos.get(sourceKey);
  records.push({
    sourceKey,
    lastName: clean(employee.last_name),
    firstName: clean(employee.first_name),
    ...(clean(employee.middle_name) ? { middleName: clean(employee.middle_name) } : {}),
    ...(clean(employee.last_name_tj) ? { lastNameTg: clean(employee.last_name_tj) } : {}),
    ...(clean(employee.first_name_tj) ? { firstNameTg: clean(employee.first_name_tj) } : {}),
    ...(clean(employee.middle_name_tj) ? { middleNameTg: clean(employee.middle_name_tj) } : {}),
    birthDate,
    hireDate,
    sourceDepartmentKey: departmentKey(department),
    sourceDepartmentName: department,
    sourcePositionName: position,
    fte: 1,
    secondaryAssignments: [],
    ...(photo ? { photo: { fileName: photo.fileName, mime: photo.mime, byteSize: photo.byteSize, sha256: photo.sha256 } } : {}),
    status: status === 'absent' ? 'on_leave' : 'active',
  });
}

if (records.some((record) => !record.lastName || !record.firstName)) {
  throw new Error('A prepared record is missing a required name field');
}

const prepared = {
  formatVersion: 'ttl-legacy-staff-v1',
  sourceSystem: 'ttl2-free-nf',
  exportedAt: new Date().toISOString(),
  records,
};
const review = {
  reportVersion: 'ttl-legacy-source-review-v1',
  generatedAt: new Date().toISOString(),
  totalRecords: source.employees.length,
  preparedRecords: records.length,
  requiresClarification: source.employees.length - records.length,
  issueCounts,
  statusCounts,
  photoCounts,
  preparedPhotos: records.filter((record) => record.photo).length,
  positionPairs: [...pairCounts.values()].sort((a, b) => a.sourceDepartmentName.localeCompare(b.sourceDepartmentName, 'ru') || a.sourcePositionName.localeCompare(b.sourcePositionName, 'ru')),
};

for (const [path, value] of [[outputPath, prepared], [reviewPath, review]]) {
  if (!overwrite) {
    try { await readFile(resolve(path)); throw new Error(`Refusing to overwrite ${path}`); }
    catch (error) { if (!String(error.message).startsWith('ENOENT')) throw error; }
  }
  await writeFile(resolve(path), `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

console.log(JSON.stringify({ totalRecords: review.totalRecords, preparedRecords: review.preparedRecords,
  requiresClarification: review.requiresClarification, positionPairs: review.positionPairs.length }));
