import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { ConflictException } from '@nestjs/common';
import type { Request } from 'express';
import type { DatabaseService } from '../database.service';
import type { DocumentsService } from '../documents/documents.service';
import { LegacyPhotoUploadController } from './legacy-photo-upload.controller';

test('legacy photo endpoint rejects a clean photo already assigned to another employee',async()=>{
  const previous=process.env.LEGACY_PHOTO_UPLOAD_TOKEN;const token='A'.repeat(43);
  process.env.LEGACY_PHOTO_UPLOAD_TOKEN=token;let uploadCalled=false;
  const db={pool:{query:async(sql:string)=>{
    if(sql.includes('FROM legacy_import_records'))return {rows:[{employee_id:'11111111-1111-4111-8111-111111111111'}],rowCount:1};
    if(sql.includes("employee_id=$1 AND document_type='photo'"))return {rows:[],rowCount:0};
    if(sql.includes("FROM users WHERE role='platform_admin'"))return {rows:[{id:'22222222-2222-4222-8222-222222222222',
      email:'admin@example.invalid',display_name:'Admin'}],rowCount:1};
    if(sql.includes("employee_id<>$1 AND sha256=$2"))return {rows:[{}],rowCount:1};
    throw new Error(`Unexpected query: ${sql}`);
  }}} as unknown as DatabaseService;
  const documents={upload:async()=>{uploadCalled=true;throw new Error('upload must not be called');}} as unknown as DocumentsService;
  const request=Readable.from([Buffer.from('duplicate-photo')]) as unknown as Request;
  request.headers={'content-length':String(Buffer.byteLength('duplicate-photo'))};
  try{
    const controller=new LegacyPhotoUploadController(db,documents);
    await assert.rejects(controller.upload(`Bearer ${token}`,'legacy-key','photo.jpg',request),ConflictException);
    assert.equal(uploadCalled,false);
  }finally{
    if(previous===undefined)delete process.env.LEGACY_PHOTO_UPLOAD_TOKEN;else process.env.LEGACY_PHOTO_UPLOAD_TOKEN=previous;
  }
});
