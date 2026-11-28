import { createCipheriv, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const inputPath = option('--input');
const mappingPath = option('--mapping');
const outputPath = option('--output');
const keyOutputPath = option('--key-output');
if (!inputPath || !mappingPath || !outputPath || !keyOutputPath) {
  throw new Error('Usage: node scripts/build-encrypted-import-bundle.mjs --input <json> --mapping <json> --output <base64> --key-output <hex>');
}

const [inputText, mappingText] = await Promise.all([
  readFile(inputPath, 'utf8'),
  readFile(mappingPath, 'utf8'),
]);
const payload = gzipSync(Buffer.from(JSON.stringify({
  input: JSON.parse(inputText),
  mapping: JSON.parse(mappingText),
}), 'utf8'), { level: 9 });

const key = randomBytes(32);
const iv = randomBytes(12);
const cipher = createCipheriv('aes-256-gcm', key, iv);
const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
const envelope = Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), ciphertext]);

await Promise.all([
  writeFile(outputPath, envelope.toString('base64'), { encoding: 'utf8', mode: 0o600, flag: 'wx' }),
  writeFile(keyOutputPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600, flag: 'wx' }),
]);

console.log(JSON.stringify({ encryptedBytes: envelope.length, base64Bytes: envelope.toString('base64').length }));
