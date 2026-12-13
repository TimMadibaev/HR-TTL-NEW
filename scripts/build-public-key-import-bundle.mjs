import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const inputPath = option('--input');
const mappingPath = option('--mapping');
const reportPath = option('--report');
const sourcePath = option('--source');
const photoFetcherPath = option('--photo-fetcher');
const publicJwkPath = option('--public-jwk');
const outputPath = option('--output');
if (!inputPath || !mappingPath || !reportPath || !sourcePath || !photoFetcherPath || !publicJwkPath || !outputPath) {
  throw new Error('Usage: node scripts/build-public-key-import-bundle.mjs --input <json> --mapping <json> --report <json> --source <json> --photo-fetcher <mjs> --public-jwk <json> --output <base64>');
}

const [inputText, mappingText, reportText, sourceText, photoFetcher, publicJwkText] = await Promise.all([
  readFile(inputPath, 'utf8'), readFile(mappingPath, 'utf8'), readFile(reportPath, 'utf8'),
  readFile(sourcePath, 'utf8'), readFile(photoFetcherPath, 'utf8'), readFile(publicJwkPath, 'utf8'),
]);
const payload = gzipSync(Buffer.from(JSON.stringify({
  version: 1,
  input: JSON.parse(inputText),
  mapping: JSON.parse(mappingText),
  report: JSON.parse(reportText),
  source: JSON.parse(sourceText),
  photoFetcher,
}), 'utf8'), { level: 9 });

const key = randomBytes(32);
const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
const wrappedKey = publicEncrypt({
  key: createPublicKey({ key: JSON.parse(publicJwkText), format: 'jwk' }),
  oaepHash: 'sha256',
  padding: constants.RSA_PKCS1_OAEP_PADDING,
}, key);
const envelope = {
  version: 1,
  wrappedKey: wrappedKey.toString('base64'),
  iv: iv.toString('base64'),
  tag: cipher.getAuthTag().toString('base64'),
  ciphertext: ciphertext.toString('base64'),
};
const encoded = Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64');
await writeFile(outputPath, encoded, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
console.log(JSON.stringify({ payloadBytes: payload.length, encryptedBytes: ciphertext.length, base64Bytes: encoded.length }));
