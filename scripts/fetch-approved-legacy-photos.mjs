import { createDecipheriv, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const sourcePath = option('--source');
const inputPath = option('--input');
const outputDir = option('--output-dir');
const origin = new URL(option('--origin') ?? 'https://ttl2.free.nf');
const overwrite = process.argv.includes('--overwrite');
if (!sourcePath || !inputPath || !outputDir) {
  throw new Error('Usage: node fetch-approved-legacy-photos.mjs --source <json> --input <json> --output-dir <dir> [--origin <url>] [--overwrite]');
}
if (origin.protocol !== 'https:') throw new Error('Legacy photo origin must use HTTPS');

const [source, input] = await Promise.all([
  readFile(resolve(sourcePath), 'utf8').then(JSON.parse),
  readFile(resolve(inputPath), 'utf8').then(JSON.parse),
]);
if (!Array.isArray(source.employees) || source.total !== source.employees.length || !Array.isArray(input.records)) {
  throw new Error('Legacy photo source or approved import input is invalid');
}
const sourceByKey = new Map();
for (const employee of source.employees) {
  const key = String(employee.public_id || employee.nn || '').trim();
  if (!key || sourceByKey.has(key)) throw new Error('Legacy photo source contains a missing or duplicate source key');
  sourceByKey.set(key, employee);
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

function detectedMime(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  return null;
}

const target = resolve(outputDir);
await mkdir(target, { recursive: true, mode: 0o700 });
let expected = 0;
for (const record of input.records) {
  if (!record.photo) continue;
  expected += 1;
  if (basename(record.photo.fileName) !== record.photo.fileName || !/^[A-Za-z0-9._-]+$/.test(record.photo.fileName)) {
    throw new Error('Approved photo file name is unsafe');
  }
  const employee = sourceByKey.get(String(record.sourceKey));
  const photoUrl = String(employee?.photo_url || '').trim();
  if (!photoUrl) throw new Error('Approved photo has no source URL');
  const sourceUrl = new URL(photoUrl, origin);
  // The legacy API emits internal 127.0.0.1 URLs. Ignore that authority and reuse only the path on the pinned HTTPS origin.
  const fetchUrl = new URL(`${sourceUrl.pathname}${sourceUrl.search}`, origin);
  const { response, body } = await request(fetchUrl);
  const mime = detectedMime(body);
  const sha256 = createHash('sha256').update(body).digest('hex');
  if (!response.ok || !mime || mime !== record.photo.mime || body.length !== record.photo.byteSize || sha256 !== record.photo.sha256) {
    throw new Error('Approved photo failed HTTP, type, size, or SHA-256 verification');
  }
  await writeFile(resolve(target, record.photo.fileName), body, { flag: overwrite ? 'w' : 'wx', mode: 0o600 });
}
console.log(JSON.stringify({ expected, verified: expected }));
