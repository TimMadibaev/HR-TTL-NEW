import { extname } from 'node:path';
import { BadRequestException } from '@nestjs/common';

export type AllowedMime = 'application/pdf' | 'image/jpeg' | 'image/png';
const signatures: Record<AllowedMime,{extension:string;valid:(value:Buffer)=>boolean}> = {
  'application/pdf': {extension:'.pdf',valid:(value)=>value.subarray(0,5).toString('ascii')==='%PDF-'},
  'image/jpeg': {extension:'.jpg',valid:(value)=>value.length>=4 && value[0]===0xff && value[1]===0xd8 && value[2]===0xff},
  'image/png': {extension:'.png',valid:(value)=>value.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))},
};

export function validateUpload(name:string,mime:string,content:Buffer):AllowedMime {
  if (!name || name.length>180 || /[\\/\x00-\x1f\x7f]/.test(name) || name==='.' || name==='..') {
    throw new BadRequestException('Недопустимое имя файла');
  }
  const kind=signatures[mime as AllowedMime];
  if (!kind || !kind.valid(content)) throw new BadRequestException('Тип файла не подтверждён содержимым');
  const extension=extname(name).toLowerCase();
  if (extension!==kind.extension && !(mime==='image/jpeg' && extension==='.jpeg')) {
    throw new BadRequestException('Расширение файла не соответствует содержимому');
  }
  return mime as AllowedMime;
}
