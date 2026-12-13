import {
  createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual,
} from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function encodeBase32(input: Buffer): string {
  let bits = 0;
  let value = 0;
  let result = '';
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) result += BASE32[(value << (5 - bits)) & 31];
  return result;
}

function decodeBase32(input: string): Buffer {
  if (!/^[A-Z2-7]+$/.test(input)) throw new Error('Invalid TOTP secret');
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const char of input) {
    value = (value << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function newTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

export function totp(secret: string, timeMs = Date.now(), digits = 6): string {
  const step = Math.floor(timeMs / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  const binary = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return String(binary).padStart(digits, '0');
}

export function matchingTotpStep(secret: string, candidate: string, timeMs = Date.now()): number | null {
  if (!/^\d{6}$/.test(candidate)) return null;
  const input = Buffer.from(candidate);
  for (const offset of [0, -30_000, 30_000]) {
    const expected = Buffer.from(totp(secret, timeMs + offset));
    if (timingSafeEqual(input, expected)) return Math.floor((timeMs + offset) / 30_000);
  }
  return null;
}

export function verifyTotp(secret: string, candidate: string, timeMs = Date.now()): boolean {
  return matchingTotpStep(secret, candidate, timeMs) !== null;
}

export function encryptSecret(secret: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function decryptSecret(encoded: string, key: Buffer): string {
  const data = Buffer.from(encoded, 'base64');
  if (data.length < 29) throw new Error('Invalid encrypted secret');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}
