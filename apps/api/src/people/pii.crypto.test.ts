import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { decryptPii, encryptPii, piiLookup } from './pii.crypto';

test('PII ciphertext is randomized, authenticated, and bound to employee and field', () => {
  const key=randomBytes(32); const employeeId=randomUUID(); const value='123456789012';
  const a=encryptPii(key,employeeId,'inn',value);
  const b=encryptPii(key,employeeId,'inn',value);
  assert.notEqual(a,b);
  assert.equal(decryptPii(key,employeeId,'inn',a),value);
  assert.throws(()=>decryptPii(key,randomUUID(),'inn',a));
  assert.throws(()=>decryptPii(key,employeeId,'passport_number',a));
  assert.throws(()=>decryptPii(randomBytes(32),employeeId,'inn',a));
  const payload=Buffer.from(a.slice(3),'base64'); payload[28]=payload[28]!^1;
  assert.throws(()=>decryptPii(key,employeeId,'inn',`v1:${payload.toString('base64')}`));
  assert.notEqual(piiLookup(key,'inn',value),piiLookup(key,'passport',value));
  assert.equal(piiLookup(key,'inn',value),piiLookup(key,'inn',value));
});
