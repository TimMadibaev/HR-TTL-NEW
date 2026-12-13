import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import type { IntegrationEmployeeField } from '@ttl-hr/contracts';
import { getConfig } from '../config';

const MAX_AGE_SECONDS=24*60*60;
const cursorSchema=z.strictObject({
  v:z.literal(1),lastId:z.uuid(),clientId:z.string().min(3).max(80),
  fields:z.array(z.string()).min(1).max(12),status:z.string().nullable(),issuedAt:z.number().int().positive(),
});

export interface IntegrationCursorContext {
  clientId:string;fields:IntegrationEmployeeField[];status:string|null;
}

function key():Buffer {
  return createHmac('sha256',getConfig().csrfKey).update('ttl-hr:integration-cursor:v1').digest();
}

function signature(payload:string):Buffer {
  return createHmac('sha256',key()).update(payload).digest();
}

export function encodeIntegrationCursor(lastId:string,context:IntegrationCursorContext):string {
  const payload=Buffer.from(JSON.stringify({v:1,lastId,clientId:context.clientId,fields:context.fields,
    status:context.status,issuedAt:Math.floor(Date.now()/1000)}),'utf8').toString('base64url');
  return `${payload}.${signature(payload).toString('base64url')}`;
}

export function decodeIntegrationCursor(value:string,context:IntegrationCursorContext):string {
  if(value.length>2048||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))throw new BadRequestException('Неверный cursor');
  const [payload,providedText]=value.split('.',2) as [string,string];
  const provided=Buffer.from(providedText,'base64url');const expected=signature(payload);
  if(provided.toString('base64url')!==providedText||provided.length!==expected.length||!timingSafeEqual(provided,expected))
    throw new BadRequestException('Неверный cursor');
  const payloadBytes=Buffer.from(payload,'base64url');
  if(payloadBytes.toString('base64url')!==payload)throw new BadRequestException('Неверный cursor');
  let decoded:unknown;try{decoded=JSON.parse(payloadBytes.toString('utf8'));}
  catch{throw new BadRequestException('Неверный cursor');}
  const parsed=cursorSchema.safeParse(decoded);if(!parsed.success)throw new BadRequestException('Неверный cursor');
  const now=Math.floor(Date.now()/1000);const cursor=parsed.data;
  if(cursor.issuedAt>now+300||cursor.issuedAt<now-MAX_AGE_SECONDS||cursor.clientId!==context.clientId||
    cursor.status!==context.status||cursor.fields.join('\0')!==context.fields.join('\0')){
    throw new BadRequestException('Cursor истёк или не соответствует запросу');
  }
  return cursor.lastId;
}
