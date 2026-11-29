import { constants, createDecipheriv, createPrivateKey, privateDecrypt } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const bundlePath = option('--bundle');
const privateJwkPath = option('--private-jwk');
const outputDir = option('--output-dir');
if (!bundlePath || !privateJwkPath || !outputDir) {
  throw new Error('Usage: node decode-public-key-import-bundle.mjs --bundle <base64> --private-jwk <json> --output-dir <dir>');
}

const [encoded, privateJwkText] = await Promise.all([
  readFile(resolve(bundlePath), 'utf8'), readFile(resolve(privateJwkPath), 'utf8'),
]);
const envelope = JSON.parse(Buffer.from(encoded.trim(), 'base64').toString('utf8'));
if (envelope.version !== 1) throw new Error('Unsupported encrypted import bundle version');
const key = privateDecrypt({
  key: createPrivateKey({ key: JSON.parse(privateJwkText), format: 'jwk' }),
  oaepHash: 'sha256',
  padding: constants.RSA_PKCS1_OAEP_PADDING,
}, Buffer.from(envelope.wrappedKey, 'base64'));
const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
const compressed = Buffer.concat([
  decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
  decipher.final(),
]);
const payload = JSON.parse(gunzipSync(compressed).toString('utf8'));
if (payload.version !== 1 || !payload.input || !payload.mapping || !payload.report || !payload.source
  || typeof payload.photoFetcher !== 'string') {
  throw new Error('Decrypted import bundle is incomplete');
}

const target = resolve(outputDir);
await mkdir(target, { recursive: false, mode: 0o700 });
await Promise.all([
  writeFile(resolve(target, 'input.json'), JSON.stringify(payload.input), { mode: 0o600, flag: 'wx' }),
  writeFile(resolve(target, 'mapping.json'), JSON.stringify(payload.mapping), { mode: 0o600, flag: 'wx' }),
  writeFile(resolve(target, 'report.json'), JSON.stringify(payload.report), { mode: 0o600, flag: 'wx' }),
  writeFile(resolve(target, 'source.json'), JSON.stringify(payload.source), { mode: 0o600, flag: 'wx' }),
  writeFile(resolve(target, 'fetch-photos.mjs'), payload.photoFetcher, { mode: 0o600, flag: 'wx' }),
]);
console.log('DECRYPT_OK');
