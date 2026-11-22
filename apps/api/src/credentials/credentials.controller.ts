import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param,
  Post, Query, Req, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { confirmCredentialPrintJobRequestSchema, createCredentialPrintJobRequestSchema, createEmployeeIdCardRequestSchema,
  credentialPrintJobSchema,credentialPrintJobsSchema,credentialPrintJobStatusSchema,employeeIdCardSchema,
  employeePhotoConsentSchema,recordEmployeePhotoConsentSchema,
  employeeIdCardsSchema, publicEmployeeIdCardSchema, rejectCredentialPrintJobRequestSchema, revokeEmployeeIdCardRequestSchema,
  type CredentialPrintJob, type EmployeeIdCard, type PublicEmployeeIdCard } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import { type AuthenticatedRequest, SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { CredentialsService } from './credentials.service';

function localOnly():void { if (getConfig().appEnv!=='local') throw new ServiceUnavailableException('Модуль удостоверений пока доступен только локально'); }

@Controller()
@UseGuards(SessionGuard)
export class CredentialsController {
  constructor(private readonly credentials:CredentialsService,private readonly auth:AuthService) {}
  private mutation(req:AuthenticatedRequest):void {
    if (!['hr_specialist','hr_admin'].includes(req.auth.user.role)) throw new ForbiddenException('Операция доступна кадровику');
    if (req.headers.origin!==getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token'])) throw new ForbiddenException('Недопустимый источник запроса');
  }
  private uuid(value:string):void { if (!z.uuid().safeParse(value).success) throw new BadRequestException('Неверный идентификатор'); }

  @Get('credential-templates')
  async templates(@Req() req:AuthenticatedRequest):Promise<{items:Array<{id:string;version:string;pdfPreset:string}>}> {
    localOnly();return this.credentials.templates(req.auth.user);
  }

  @Get('employees/:employeeId/id-cards')
  async cards(@Param('employeeId') id:string,@Req() req:AuthenticatedRequest):Promise<{items:EmployeeIdCard[]}> {
    localOnly();this.uuid(id);return employeeIdCardsSchema.parse(await this.credentials.cards(id,req.auth.user));
  }
  @Post('employees/:employeeId/id-cards') @HttpCode(201)
  async create(@Param('employeeId') id:string,@Body() body:unknown,@Req() req:AuthenticatedRequest):Promise<EmployeeIdCard> {
    localOnly();this.uuid(id);this.mutation(req);const parsed=createEmployeeIdCardRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте данные удостоверения');
    return employeeIdCardSchema.parse(await this.credentials.createCard(id,parsed.data,req.auth.user));
  }
  @Post('id-cards/:id/publish')
  @HttpCode(200)
  async publish(@Param('id') id:string,@Req() req:AuthenticatedRequest):Promise<EmployeeIdCard> {
    localOnly();this.uuid(id);this.mutation(req);return employeeIdCardSchema.parse(await this.credentials.publishCard(id,req.auth.user));
  }
  @Post('id-cards/:id/revoke')
  @HttpCode(200)
  async revoke(@Param('id') id:string,@Body() body:unknown,@Req() req:AuthenticatedRequest):Promise<EmployeeIdCard> {
    localOnly();this.uuid(id);this.mutation(req);const parsed=revokeEmployeeIdCardRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Укажите причину отзыва');
    return employeeIdCardSchema.parse(await this.credentials.revokeCard(id,parsed.data.reason,req.auth.user));
  }
  @Get('employees/:employeeId/photo-consent')
  async photoConsent(@Param('employeeId') id:string,@Req() req:AuthenticatedRequest){
    localOnly();this.uuid(id);return employeePhotoConsentSchema.parse(await this.credentials.photoConsent(id,req.auth.user));
  }
  @Post('employees/:employeeId/photo-consent')
  @HttpCode(200)
  async recordPhotoConsent(@Param('employeeId') id:string,@Body() body:unknown,@Req() req:AuthenticatedRequest){
    localOnly();this.uuid(id);this.mutation(req);const parsed=recordEmployeePhotoConsentSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException('Проверьте решение и основание согласия');
    return employeePhotoConsentSchema.parse(await this.credentials.recordPhotoConsent(id,parsed.data,req.auth.user));
  }
  @Post('credential-print-jobs') @HttpCode(201)
  async createJob(@Body() body:unknown,@Req() req:AuthenticatedRequest):Promise<CredentialPrintJob> {
    localOnly();this.mutation(req);const parsed=createCredentialPrintJobRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте параметры печати');
    return credentialPrintJobSchema.parse(await this.credentials.createJob(parsed.data,req.auth.user));
  }
  @Get('credential-print-jobs')
  async jobs(@Query('status') status:unknown,@Req() req:AuthenticatedRequest):Promise<{items:CredentialPrintJob[]}> {
    localOnly();const parsed=status===undefined?undefined:credentialPrintJobStatusSchema.safeParse(status);
    if (parsed && !parsed.success) throw new BadRequestException('Неизвестный статус печати');
    return credentialPrintJobsSchema.parse(await this.credentials.jobs(req.auth.user,parsed?.data));
  }
  @Get('credential-print-jobs/:id')
  async job(@Param('id') id:string,@Req() req:AuthenticatedRequest):Promise<CredentialPrintJob> {
    localOnly();this.uuid(id);return credentialPrintJobSchema.parse(await this.credentials.job(id,req.auth.user));
  }
  @Get('credential-print-jobs/:id/pdf')
  async pdf(@Param('id') id:string,@Req() req:AuthenticatedRequest,@Res() response:Response):Promise<void> {
    localOnly();this.uuid(id);const pdf=await this.credentials.jobPdf(id,req.auth.user);
    response.setHeader('Content-Type','application/pdf');response.setHeader('Content-Length',String(pdf.length));
    response.setHeader('Content-Disposition',`attachment; filename="credential-${id}.pdf"`);response.send(pdf);
  }
  @Post('credential-print-jobs/:id/cancel')
  @HttpCode(200)
  async cancel(@Param('id') id:string,@Req() req:AuthenticatedRequest):Promise<CredentialPrintJob> {
    localOnly();this.uuid(id);this.mutation(req);return credentialPrintJobSchema.parse(await this.credentials.cancelJob(id,req.auth.user));
  }
  @Post('credential-print-jobs/:id/confirm')
  @HttpCode(200)
  async confirm(@Param('id') id:string,@Body() body:unknown,@Req() req:AuthenticatedRequest):Promise<CredentialPrintJob> {
    localOnly();this.uuid(id);this.mutation(req);const parsed=confirmCredentialPrintJobRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте данные о фактической печати');
    return credentialPrintJobSchema.parse(await this.credentials.confirmJob(id,parsed.data,req.auth.user));
  }
  @Post('credential-print-jobs/:id/reject')
  @HttpCode(200)
  async reject(@Param('id') id:string,@Body() body:unknown,@Req() req:AuthenticatedRequest):Promise<CredentialPrintJob> {
    localOnly();this.uuid(id);this.mutation(req);const parsed=rejectCredentialPrintJobRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Укажите причину отклонения PDF');
    return credentialPrintJobSchema.parse(await this.credentials.rejectJob(id,parsed.data.reason,req.auth.user));
  }
}

@Controller('public/id-cards')
export class PublicCredentialsController {
  constructor(private readonly credentials:CredentialsService) {}
  @Get(':token')
  async card(@Param('token') token:string,@Res({passthrough:true}) response:Response):Promise<PublicEmployeeIdCard> {
    response.setHeader('Cache-Control','no-store');response.setHeader('X-Robots-Tag','noindex, nofollow');
    localOnly();const result=await this.credentials.publicCard(token);
    if (!result) throw new NotFoundException({valid:false,message:'Удостоверение недействительно или не найдено'});
    return publicEmployeeIdCardSchema.parse(result);
  }
  @Get(':token/photo')
  async photo(@Param('token') token:string,@Res() response:Response):Promise<void>{
    localOnly();const result=await this.credentials.publicPhoto(token);
    if(!result)throw new NotFoundException({valid:false,message:'Фотография недоступна'});
    response.setHeader('Content-Type',result.mime);response.setHeader('Content-Length',String(result.content.length));
    response.setHeader('Cache-Control','no-store');response.setHeader('X-Robots-Tag','noindex, nofollow');
    response.setHeader('X-Content-Type-Options','nosniff');response.end(result.content);
  }
}
