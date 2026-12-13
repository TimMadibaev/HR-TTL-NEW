import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { storeLegacyProfileUpload,verifyLegacyProfileUploadToken } from './legacy-profile-upload';

const token='A'.repeat(43);
const emptyRecord={sourceKey:'legacy-1',lastNameTg:null,firstNameTg:null,middleNameTg:null,positionNameTg:null,
  phoneOffice:null,phoneShort:null,workEmail:null,workCity:null,workOffice:null,contractUntil:null,badgeIssueDate:null,
  badgeValidUntil:null,birthPlace:null,phoneMobile:null,phoneMobile2:null,telegram:null,address:null,sin:null,children:null,
  driverLicense:null,maritalStatus:null,militaryDuty:null};

test('one-time legacy upload token is strict and constant-length',()=>{
  assert.equal(verifyLegacyProfileUploadToken(token,`Bearer ${token}`),true);
  assert.equal(verifyLegacyProfileUploadToken(token,'Bearer invalid'),false);
  assert.equal(verifyLegacyProfileUploadToken(undefined,`Bearer ${token}`),false);
});

test('legacy profile upload validates and stores a private atomic file',async()=>{
  const root=await mkdtemp(join(tmpdir(),'ttl-profile-upload-'));
  try{
    const body={formatVersion:'ttl-legacy-profile-enrichment-v1',sourceSystem:'ttl2-free-nf',
      exportedAt:'2026-11-30T00:00:00.000Z',records:[emptyRecord]};
    const stored=await storeLegacyProfileUpload(root,body);
    assert.equal(stored.records,1);assert.equal(JSON.parse(await readFile(stored.path,'utf8')).records.length,1);
    if(process.platform!=='win32')assert.equal((await stat(stored.path)).mode&0o777,0o600);
  }finally{await rm(root,{recursive:true,force:true});}
});
