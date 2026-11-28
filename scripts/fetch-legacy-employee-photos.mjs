import { createDecipheriv, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const inputPath = option('--input');
const outputDir = option('--output-dir');
const manifestPath = option('--manifest');
const origin = option('--origin') ?? 'https://ttl2.free.nf';
const overwrite = process.argv.includes('--overwrite');
if (!inputPath || !outputDir || !manifestPath) {
  throw new Error('Usage: node scripts/fetch-legacy-employee-photos.mjs --input <json> --output-dir <dir> --manifest <json> [--origin <url>] [--overwrite]');
}

const source = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
if (!Array.isArray(source.employees) || source.total !== source.employees.length) {
  throw new Error('Invalid legacy ID-card API export');
}

const headers = { accept: 'image/jpeg,image/png', 'user-agent': 'Mozilla/5.0' };
let challengeCookie;

async function request(url) {
  let response = await fetch(url, { headers: challengeCookie ? { ...headers, cookie: challengeCookie } : headers });
  let body = Buffer.from(await response.arrayBuffer());
  const text = body.subarray(0, 4096).toString('utf8');
  if (text.includes('slowAES.decrypt')) {
    const parts = text.match(/toNumbers\("([0-9a-f]+)"\),b=toNumbers\("([0-9a-f]+)"\),c=toNumbers\("([0-9a-f]+)"\)/i);
    if (!parts) throw new Error('Unsupported hosting browser challenge');
    const decipher = createDecipheriv('aes-128-cbc', Buffer.from(parts[1], 'hex'), Buffer.from(parts[2], 'hex'));
    decipher.setAutoPadding(false);
    const value = Buffer.concat([decipher.update(Buffer.from(parts[3], 'hex')), decipher.final()]).toString('hex');
    challengeCookie = `__test=${value}`;
    const retry = new URL(url);
    retry.searchParams.set('i', '1');
    response = await fetch(retry, { headers: { ...headers, cookie: challengeCookie } });
    body = Buffer.from(await response.arrayBuffer());
  }
  return { response, body };
}

function detectImage(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', extension: 'jpg' };
  }
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  if (buffer.length >= png.length && buffer.subarray(0, png.length).equals(png)) {
    return { mime: 'image/png', extension: 'png' };
  }
  return null;
}

await mkdir(resolve(outputDir), { recursive: true, mode: 0o700 });
const items = [];
for (const employee of source.employees) {
  const sourceKey = String(employee.public_id || employee.nn || '').trim();
  const photoUrl = String(employee.photo_url || '').trim();
  if (!sourceKey || !photoUrl) {
    items.push({ sourceKey: sourceKey || null, status: 'missing_url' });
    continue;
  }
  const sourceUrl = new URL(photoUrl);
  const targetUrl = new URL(`${sourceUrl.pathname}${sourceUrl.search}`, origin);
  try {
    const { response, body } = await request(targetUrl);
    const detected = detectImage(body);
    if (!response.ok || !detected || body.length === 0 || body.length > 5 * 1024 * 1024) {
      items.push({ sourceKey, status: 'invalid', httpStatus: response.status, byteSize: body.length });
      continue;
    }
    const fileName = `${sourceKey}.${detected.extension}`;
    const path = join(resolve(outputDir), fileName);
    if (!overwrite) {
      try { await readFile(path); throw new Error(`Refusing to overwrite ${path}`); }
      catch (error) { if (!String(error.message).startsWith('ENOENT')) throw error; }
    }
    await writeFile(path, body, { flag: overwrite ? 'w' : 'wx', mode: 0o600 });
    items.push({ sourceKey, status: 'downloaded', fileName, originalName: basename(sourceUrl.pathname) || fileName,
      sourceExtension: extname(sourceUrl.pathname).slice(1).toLowerCase() || null, mime: detected.mime,
      byteSize: body.length, sha256: createHash('sha256').update(body).digest('hex') });
  } catch (error) {
    items.push({ sourceKey, status: 'error', error: error instanceof Error ? error.message.slice(0, 200) : 'unknown' });
  }
}

const hashes = new Map();
for (const item of items) {
  if (!item.sha256) continue;
  hashes.set(item.sha256, [...(hashes.get(item.sha256) ?? []), item.sourceKey]);
}
for (const item of items) {
  if (item.sha256 && (hashes.get(item.sha256)?.length ?? 0) > 1) item.status = 'duplicate_review';
}
const manifest = {
  formatVersion: 'ttl-legacy-photo-manifest-v1',
  sourceSystem: 'ttl2-free-nf',
  generatedAt: new Date().toISOString(),
  items,
};
await writeFile(resolve(manifestPath), `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
const counts = items.reduce((result, item) => ({ ...result, [item.status]: (result[item.status] ?? 0) + 1 }), {});
console.log(JSON.stringify({ total: items.length, counts, duplicateGroups: [...hashes.values()].filter((group) => group.length > 1).length }));
