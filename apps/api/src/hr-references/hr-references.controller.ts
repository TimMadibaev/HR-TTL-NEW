import { BadRequestException, Body, Controller, Delete, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { hrOrganizationProfileSchema, hrReferenceCategorySchema, hrReferenceEntrySchema, hrReferenceUpsertSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { AuthService } from '../auth/auth.service';
import { getConfig } from '../config';
import { HrReferencesService } from './hr-references.service';
import { Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

@Controller('hr-references')
@UseGuards(SessionGuard)
export class HrReferencesController {
  constructor(private readonly references:HrReferencesService, private readonly auth:AuthService) {}
  @Post('logo')
  @UseInterceptors(FileInterceptor('file',{storage:memoryStorage(),limits:{fileSize:2*1024*1024,files:1,fields:0}}))
  async uploadLogo(@Req() req:AuthenticatedRequest,@UploadedFile() file:Express.Multer.File) {
    this.require(req,true);
    if(!file) throw new BadRequestException('Выберите PNG, JPG или SVG');
    return this.references.uploadLogo(file,req.auth.user.id);
  }
  private require(req:AuthenticatedRequest, mutation=false) { if(mutation) this.references.assertManager(req.auth.user); if(mutation && (req.headers.origin!==getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))) throw new BadRequestException('Недопустимый источник запроса'); }
  @Get('catalog') async catalog(@Req() req:AuthenticatedRequest,@Query('category') category:string,@Query('includeArchived') includeArchived?:string) { this.require(req); const parsed=hrReferenceCategorySchema.safeParse(category); if(!parsed.success) throw new BadRequestException('Укажите раздел справочника'); return this.references.catalog(parsed.data,includeArchived==='true'); }
  @Get('profile') async profile(@Req() req:AuthenticatedRequest) { this.require(req); return this.references.profile(); }
  @Put('entries') async upsert(@Req() req:AuthenticatedRequest,@Body() body:unknown) { this.require(req,true); const parsed=hrReferenceUpsertSchema.safeParse(body); if(!parsed.success) throw new BadRequestException('Проверьте код и названия справочника'); return hrReferenceEntrySchema.parse(await this.references.upsert(parsed.data,req.auth.user.id)); }
  @Delete('entries/:id') async archive(@Req() req:AuthenticatedRequest,@Param('id') id:string) { this.require(req,true); if(!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор'); await this.references.archive(id,req.auth.user.id); return {ok:true}; }
  @Put('profile') async updateProfile(@Req() req:AuthenticatedRequest,@Body() body:unknown) { this.require(req,true); const parsed=hrOrganizationProfileSchema.partial().omit({id:true,updatedAt:true}).safeParse(body); if(!parsed.success) throw new BadRequestException('Проверьте профиль организации'); return this.references.updateProfile(parsed.data,req.auth.user.id); }
}
