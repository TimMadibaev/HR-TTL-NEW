import { createDecipheriv, createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const outputPath = option('--output');
const origin = option('--origin') ?? 'https://ttl2.free.nf';
const overwrite = process.argv.includes('--overwrite');
const apiKey = process.env.TTL_LEGACY_API_KEY?.trim();

if (!outputPath || !apiKey) {
  throw new Error('Usage: TTL_LEGACY_API_KEY=<secret> node scripts/fetch-legacy-id-card-export.mjs --output <json> [--origin <url>] [--overwrite]');
}

const headers = {
  accept: 'application/json',
  'user-agent': 'Mozilla/5.0',
  'x-api-key': apiKey,
};
let challengeCookie;

async function request(url) {
  let response = await fetch(url, { headers: challengeCookie ? { ...headers, cookie: challengeCookie } : headers });
  let body = Buffer.from(await response.arrayBuffer());
  const text = body.subarray(0, 8192).toString('utf8');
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

const url = new URL('/id_card_api.php', origin);
url.searchParams.set('format', 'json');
url.searchParams.set('active', '0');
const { response, body } = await request(url);
if (!response.ok) throw new Error(`Legacy API returned HTTP ${response.status}`);
if (body.length === 0 || body.length > 20 * 1024 * 1024) throw new Error('Legacy API returned an invalid payload size');

let source;
try { source = JSON.parse(body.toString('utf8')); }
catch { throw new Error('Legacy API did not return JSON'); }
if (!Array.isArray(source.employees) || source.total !== source.employees.length) {
  throw new Error('Legacy API export failed schema validation');
}

const target = resolve(outputPath);
await mkdir(dirname(target), { recursive: true, mode: 0o700 });
await writeFile(target, `${JSON.stringify(source, null, 2)}\n`, {
  encoding: 'utf8', mode: 0o600, flag: overwrite ? 'w' : 'wx',
});
console.log(JSON.stringify({ total: source.total, sha256: createHash('sha256').update(body).digest('hex') }));
