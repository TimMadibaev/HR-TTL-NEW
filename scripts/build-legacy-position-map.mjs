import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { approvedStructure } from '../packages/contracts/dist/approved-structure.js';
import { initialPositionCatalog } from '../packages/contracts/dist/initial-position-catalog.js';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const reviewPath = option('--review');
const outputPath = option('--output');
const unresolvedPath = option('--unresolved');
const overwrite = process.argv.includes('--overwrite');
if (!reviewPath || !outputPath || !unresolvedPath) {
  throw new Error('Usage: node scripts/build-legacy-position-map.mjs --review <json> --output <json> --unresolved <json> [--overwrite]');
}

const normalized = (value) => String(value).trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
const positionsByName = new Map();
function visit(nodes) {
  for (const node of nodes) {
    if (node.kind === 'position') {
      const key = normalized(node.name);
      positionsByName.set(key, [...(positionsByName.get(key) ?? []), node]);
    }
    visit(node.children);
  }
}
visit(approvedStructure.roots);

const review = JSON.parse(await readFile(resolve(reviewPath), 'utf8'));
if (review.reportVersion !== 'ttl-legacy-source-review-v1' || !Array.isArray(review.positionPairs)) {
  throw new Error('Invalid legacy source review');
}

const mappings = [];
const unresolved = [];
for (const pair of review.positionPairs) {
  const approved = initialPositionCatalog.find((entry) => entry.sourceDepartmentKey === pair.sourceDepartmentKey
    && entry.sourcePositionName === pair.sourcePositionName);
  if (approved) {
    mappings.push({ sourceDepartmentKey: pair.sourceDepartmentKey, sourcePositionName: pair.sourcePositionName,
      targetPositionId: approved.targetPositionId });
    continue;
  }
  const candidates = positionsByName.get(normalized(pair.sourcePositionName)) ?? [];
  if (candidates.length === 1) {
    mappings.push({
      sourceDepartmentKey: pair.sourceDepartmentKey,
      sourcePositionName: pair.sourcePositionName,
      targetPositionId: candidates[0].id,
    });
  } else {
    unresolved.push({ ...pair, reason: candidates.length === 0 ? 'NO_EXACT_TITLE' : 'AMBIGUOUS_EXACT_TITLE' });
  }
}

const mapping = { formatVersion: 'ttl-legacy-position-map-v1', sourceSystem: 'ttl2-free-nf', mappings };
const unresolvedReview = {
  reportVersion: 'ttl-legacy-position-unresolved-v1',
  generatedAt: new Date().toISOString(),
  exactMappings: mappings.length,
  unresolvedPairs: unresolved.length,
  unresolved,
};

for (const [path, value] of [[outputPath, mapping], [unresolvedPath, unresolvedReview]]) {
  if (!overwrite) {
    try { await readFile(resolve(path)); throw new Error(`Refusing to overwrite ${path}`); }
    catch (error) { if (!String(error.message).startsWith('ENOENT')) throw error; }
  }
  await writeFile(resolve(path), `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

console.log(JSON.stringify({ exactMappings: mappings.length, unresolvedPairs: unresolved.length }));
