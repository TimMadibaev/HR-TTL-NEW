import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { decryptSecret, encodeBase32, encryptSecret, totp, verifyTotp } from './crypto';

test('TOTP implements RFC 6238 SHA-1 vector', () => {
  const secret = encodeBase32(Buffer.from('12345678901234567890'));
  assert.equal(totp(secret, 59_000, 8), '94287082');
});

test('TOTP accepts current and adjacent windows only', () => {
  const secret = encodeBase32(randomBytes(20));
  const now = 1_700_000_000_000;
  assert.equal(verifyTotp(secret, totp(secret, now), now), true);
  assert.equal(verifyTotp(secret, totp(secret, now - 60_000), now), false);
});

test('MFA secret encryption round trips and detects tampering', () => {
  const key = randomBytes(32);
  const encrypted = encryptSecret('SECRET', key);
  assert.equal(decryptSecret(encrypted, key), 'SECRET');
  const tampered = Buffer.from(encrypted, 'base64');
  tampered[tampered.length - 1]! ^= 1;
  assert.throws(() => decryptSecret(tampered.toString('base64'), key));
});
