import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseLegacyProfileEnrichment } from './legacy-profile-enrichment';

const tokenPattern=/^[A-Za-z0-9_-]{43}$/;

export function verifyLegacyProfileUploadToken(expected:string|undefined,authorization:string|undefined):boolean{
  if(!expected||!tokenPattern.test(expected))return false;
  const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization?.trim()??'');
  if(!match)return false;
  const expectedHash=createHash('sha256').update(expected).digest();
  const actualHash=createHash('sha256').update(match[1]!).digest();
  return timingSafeEqual(expectedHash,actualHash);
}

export async function storeLegacyProfileUpload(privateRoot:string,body:unknown):Promise<{path:string;sha256:string;records:number}>{
  const raw=JSON.stringify(body);const parsed=parseLegacyProfileEnrichment(raw);
  const folder=join(privateRoot,'.imports');const path=join(folder,'legacy-profile-enrichment.json');
  const temporary=join(folder,`.legacy-profile-enrichment-${randomUUID()}.tmp`);
  await mkdir(folder,{recursive:true,mode:0o700});
  await writeFile(temporary,raw,{encoding:'utf8',mode:0o600,flag:'wx'});
  await rename(temporary,path);
  return {path,sha256:createHash('sha256').update(raw,'utf8').digest('hex'),records:parsed.records.length};
}
