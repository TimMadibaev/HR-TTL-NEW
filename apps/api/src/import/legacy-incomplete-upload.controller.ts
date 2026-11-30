import { BadRequestException,Body,Controller,Headers,HttpCode,NotFoundException,Post,UnauthorizedException } from '@nestjs/common';
import { ZodError } from 'zod';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { applyLegacyIncompleteImport,parseLegacyIncompleteInput } from './legacy-incomplete-import';
import { verifyLegacyProfileUploadToken } from './legacy-profile-upload';

@Controller('legacy-incomplete-import')
export class LegacyIncompleteUploadController{
  constructor(private readonly db:DatabaseService){}
  @Post('apply') @HttpCode(201)
  async apply(@Headers('authorization') authorization:string|undefined,@Body() body:unknown){
    const expected=process.env.LEGACY_INCOMPLETE_UPLOAD_TOKEN;if(!expected)throw new NotFoundException();
    if(!verifyLegacyProfileUploadToken(expected,authorization))throw new UnauthorizedException();
    try{
      const input=parseLegacyIncompleteInput(body);const config=getConfig();const client=await this.db.pool.connect();
      try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['legacy-incomplete-import']);
        const result=await applyLegacyIncompleteImport(client,input,config.piiKey);await client.query('COMMIT');return result;
      }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    }catch(error){if(error instanceof ZodError||error instanceof SyntaxError)
      throw new BadRequestException('Недопустимый формат неполных карточек');throw error;}
  }
}
