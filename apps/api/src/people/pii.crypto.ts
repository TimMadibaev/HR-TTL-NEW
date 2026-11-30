import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

export type PiiField = 'inn' | 'passport_series' | 'passport_number' | 'birth_place' | 'phone_mobile'
  | 'phone_mobile2' | 'telegram' | 'address' | 'sin' | 'children' | 'driver_license';

function derived(key: Buffer, purpose: 'encrypt' | 'lookup'): Buffer {
  if (key.length !== 32) throw new Error('PII key must be 32 bytes');
  return Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), `ttl-hr-pii-v1:${purpose}`, 32));
}

export function encryptPii(key: Buffer, employeeId: string, field: PiiField, value: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derived(key, 'encrypt'), nonce, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(`ttl-hr:employee:${employeeId}:${field}`, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `v1:${Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64')}`;
}

export function decryptPii(key: Buffer, employeeId: string, field: PiiField, encoded: string | null): string | null {
  if (encoded === null) return null;
  if (!encoded.startsWith('v1:')) throw new Error('Unsupported PII ciphertext version');
  const payload = Buffer.from(encoded.slice(3), 'base64');
  if (payload.length < 29 || payload.toString('base64') !== encoded.slice(3)) throw new Error('Invalid PII ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', derived(key, 'encrypt'), payload.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(`ttl-hr:employee:${employeeId}:${field}`, 'utf8'));
  decipher.setAuthTag(payload.subarray(12, 28));
  return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8');
}

export function piiLookup(key: Buffer, field: 'inn' | 'passport', normalizedValue: string): string {
  return createHmac('sha256', derived(key, 'lookup'))
    .update(`ttl-hr:${field}:`, 'utf8').update(normalizedValue, 'utf8').digest('hex');
}
