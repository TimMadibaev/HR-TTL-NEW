import assert from 'node:assert/strict';
import { canonicalMaritalStatus,canonicalWorkCity,canonicalWorkOffice } from './lib/legacy-profile-values.mjs';

assert.equal(canonicalMaritalStatus('ms_001'),'married');
assert.equal(canonicalMaritalStatus('status_2'),'married');
assert.equal(canonicalMaritalStatus('ms_002'),'single');
assert.equal(canonicalMaritalStatus('status'),'single');
assert.equal(canonicalMaritalStatus('ms_003'),'divorced');
assert.equal(canonicalMaritalStatus(null),null);
assert.throws(()=>canonicalMaritalStatus('unexpected'),/unknown marital status/);
assert.equal(canonicalWorkCity('г.Душанбе'),'Душанбе');
assert.equal(canonicalWorkCity('Худжанд'),'Худжанд');
assert.equal(canonicalWorkOffice('Главный офис'),'Головной офис');
assert.equal(canonicalWorkOffice('Офис Радио Наво'),'Офис Радио Наво');

console.log('Legacy profile canonicalization tests passed.');
