import { BadRequestException,Body,Controller,Headers,HttpCode,NotFoundException,Post,UnauthorizedException } from '@nestjs/common';
import { ZodError } from 'zod';
import { getConfig } from '../config';
import { storeLegacyProfileUpload,verifyLegacyProfileUploadToken } from './legacy-profile-upload';

@Controller('legacy-profile-enrichment')
export class LegacyProfileUploadController{
  @Post('intake') @HttpCode(201)
  async upload(@Headers('authorization') authorization:string|undefined,@Body() body:unknown){
    const expected=process.env.LEGACY_PROFILE_UPLOAD_TOKEN;
    if(!expected)throw new NotFoundException();
    if(!verifyLegacyProfileUploadToken(expected,authorization))throw new UnauthorizedException();
    try{
      const stored=await storeLegacyProfileUpload(getConfig().privateDocumentRoot,body);
      return {accepted:true,sha256:stored.sha256,records:stored.records};
    }catch(error){
      if(error instanceof ZodError||error instanceof SyntaxError)throw new BadRequestException('Недопустимый формат файла профилей');
      throw error;
    }
  }
}
