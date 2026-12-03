import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HrReferencesService } from './hr-references.service';
import { OrganizationBrandController } from './organization-brand.controller';
import type { DatabaseService } from '../database.service';

test('public brand excludes private organization details',async()=>{
  const service={profile:async()=>({legalNameRu:'Организация',shortName:'ORG',legalNameTg:'TG',legalNameEn:'EN',logoUrl:null,logoAlt:null,taxId:'private',email:'private'})};
  const result=await new OrganizationBrandController(service as HrReferencesService).brand();
  assert.equal(result.shortName,'ORG');assert.ok(!('taxId' in result));assert.ok(!('email' in result));
});
test('logo rejects non-images, forged content and oversized files before persistence',async()=>{
  let writes=0;const service=new HrReferencesService({pool:{query:async()=>{writes++;}}} as unknown as DatabaseService);
  for(const file of [
    {originalname:'logo.svg',mimetype:'image/svg+xml',buffer:Buffer.from('<svg/>')},
    {originalname:'logo.png',mimetype:'image/png',buffer:Buffer.from('<script/>')},
    {originalname:'logo.png',mimetype:'image/png',buffer:Buffer.alloc(2097153)},
  ]) await assert.rejects(service.uploadLogo(file as Express.Multer.File,'actor'));
  assert.equal(writes,0);
});
