import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

function derived(key:Buffer):Buffer {
  if (key.length!==32) throw new Error('Card token key must be 32 bytes');
  return Buffer.from(hkdfSync('sha256',key,Buffer.alloc(0),'ttl-hr-id-card-token-v1',32));
}

export function newCardToken():string { return randomBytes(32).toString('base64url'); }
export function cardTokenHash(token:string):string { return createHash('sha256').update(token,'utf8').digest('hex'); }

export function encryptCardToken(key:Buffer,cardId:string,token:string):string {
  const nonce=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',derived(key),nonce);
  cipher.setAAD(Buffer.from(`ttl-hr:id-card:${cardId}`,'utf8'));
  const encrypted=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);
  return `v1:${Buffer.concat([nonce,cipher.getAuthTag(),encrypted]).toString('base64')}`;
}

export function decryptCardToken(key:Buffer,cardId:string,encoded:string|null):string|null {
  if (!encoded) return null;
  if (!encoded.startsWith('v1:')) throw new Error('Unsupported card token ciphertext version');
  const payload=Buffer.from(encoded.slice(3),'base64');
  if (payload.length<29 || payload.toString('base64')!==encoded.slice(3)) throw new Error('Invalid card token ciphertext');
  const decipher=createDecipheriv('aes-256-gcm',derived(key),payload.subarray(0,12));
  decipher.setAAD(Buffer.from(`ttl-hr:id-card:${cardId}`,'utf8'));decipher.setAuthTag(payload.subarray(12,28));
  return Buffer.concat([decipher.update(payload.subarray(28)),decipher.final()]).toString('utf8');
}
