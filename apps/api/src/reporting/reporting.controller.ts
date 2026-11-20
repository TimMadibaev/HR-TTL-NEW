import { BadRequestException,Body,Controller,ForbiddenException,Get,HttpCode,Param,Post,Req,Res,UseGuards } from '@nestjs/common';
import { createEmployeeExportSchema,employeeExportCapabilitiesSchema,employeeExportJobSchema,employeeExportJobsSchema,
  type EmployeeExportCapabilities,type EmployeeExportJob } from '@ttl-hr/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { ReportingService } from './reporting.service';

@Controller('exports')
@UseGuards(SessionGuard)
export class ReportingController {
  constructor(private readonly reporting:ReportingService,private readonly auth:AuthService) {}
  private assertMutation(req:AuthenticatedRequest):void {
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
  }
  @Post() @HttpCode(201)
  async create(@Body() body:unknown,@Req() req:AuthenticatedRequest):Promise<EmployeeExportJob>{
    this.assertMutation(req);await this.auth.requireFreshReauth(req.auth);const parsed=createEmployeeExportSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException('Проверьте параметры экспорта');
    return employeeExportJobSchema.parse(await this.reporting.create(parsed.data,req.auth.user,
      req.ip??req.socket.remoteAddress??'unknown',req.headers['user-agent']??null));
  }
  @Get()
  async list(@Req() req:AuthenticatedRequest):Promise<{items:EmployeeExportJob[]}>{
    return employeeExportJobsSchema.parse(await this.reporting.list(req.auth.user));
  }
  @Get('capabilities')
  async capabilities(@Req() req:AuthenticatedRequest):Promise<EmployeeExportCapabilities>{
    return employeeExportCapabilitiesSchema.parse(await this.reporting.capabilities(req.auth.user));
  }
  @Get(':id/content')
  async download(@Param('id') id:string,@Req() req:AuthenticatedRequest,@Res() res:Response):Promise<void>{
    if(!z.uuid().safeParse(id).success)throw new BadRequestException('Неверный идентификатор экспорта');
    const file=await this.reporting.download(id,req.auth.user,req.ip??req.socket.remoteAddress??'unknown',req.headers['user-agent']??null);
    res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Disposition',`attachment; filename="${file.name}"`);res.end(file.content);
  }
}
