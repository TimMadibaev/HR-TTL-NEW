import { createHash } from 'node:crypto';
import { BadRequestException,ConflictException,Controller,Headers,HttpCode,NotFoundException,Post,Req,UnauthorizedException } from '@nestjs/common';
import type { AuthUser } from '@ttl-hr/contracts';
import type { Request } from 'express';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { DocumentsService } from '../documents/documents.service';
import { legacySourceKeyLookup } from './legacy-import-target';
import { verifyLegacyProfileUploadToken } from './legacy-profile-upload';

const MAX_PHOTO_BYTES=5*1024*1024;

@Controller('legacy-photo-import')
export class LegacyPhotoUploadController{
  constructor(private readonly db:DatabaseService,private readonly documents:DocumentsService){}

  @Post('photo') @HttpCode(201)
  async upload(@Headers('authorization') authorization:string|undefined,
    @Headers('x-legacy-source-key') sourceKey:string|undefined,
    @Headers('x-file-name') fileNameHeader:string|undefined,@Req() req:Request){
    const expected=process.env.LEGACY_PHOTO_UPLOAD_TOKEN;if(!expected)throw new NotFoundException();
    if(!verifyLegacyProfileUploadToken(expected,authorization))throw new UnauthorizedException();
    if(!sourceKey?.trim()||sourceKey.length>128||!fileNameHeader)throw new BadRequestException('Укажите ключ и имя фотографии');
    let fileName:string;try{fileName=decodeURIComponent(fileNameHeader);}catch{throw new BadRequestException('Неверное имя фотографии');}
    const config=getConfig();const lookup=legacySourceKeyLookup(config.piiKey,'ttl2-free-nf',sourceKey.trim());
    const target=(await this.db.pool.query<{employee_id:string}>(`SELECT employee_id FROM legacy_import_records
      WHERE source_system='ttl2-free-nf' AND source_key_lookup=$1 LIMIT 1`,[lookup])).rows[0];
    if(!target)throw new NotFoundException('Сотрудник для фотографии не найден');
    const existing=await this.db.pool.query(`SELECT 1 FROM employee_documents
      WHERE employee_id=$1 AND document_type='photo' AND status='clean' LIMIT 1`,[target.employee_id]);
    if(existing.rowCount)return {accepted:true,skipped:true,status:'clean'};
    const actor=(await this.db.pool.query<{id:string;email:string;display_name:string}>(`SELECT id,email,display_name
      FROM users WHERE role='platform_admin' AND active=true ORDER BY created_at,id LIMIT 1`)).rows[0];
    if(!actor)throw new NotFoundException('Активный администратор не найден');
    const declared=Number(req.headers['content-length']??0);
    if(declared>MAX_PHOTO_BYTES)throw new BadRequestException('Фотография больше 5 МБ');
    const parts:Buffer[]=[];let size=0;
    for await(const chunk of req){const part=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk as Uint8Array);size+=part.length;
      if(size>MAX_PHOTO_BYTES)throw new BadRequestException('Фотография больше 5 МБ');parts.push(part);}
    const content=Buffer.concat(parts,size);const sha256=createHash('sha256').update(content).digest('hex');
    const duplicate=await this.db.pool.query(`SELECT 1 FROM employee_documents WHERE document_type='photo'
      AND status='clean' AND employee_id<>$1 AND sha256=$2 LIMIT 1`,[target.employee_id,sha256]);
    if(duplicate.rowCount)throw new ConflictException('Фотография совпадает с фотографией другого сотрудника');
    const user:AuthUser={id:actor.id,email:actor.email,displayName:actor.display_name,role:'platform_admin'};
    const document=await this.documents.upload(target.employee_id,user,{name:fileName,mime:'image/jpeg',type:'photo',
      expiresOn:null,content});
    return {accepted:true,skipped:false,status:document.status};
  }
}
