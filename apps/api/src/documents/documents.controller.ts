import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { documentScanAlertsSchema, employeeDocumentSchema, employeeDocumentsSchema } from '@ttl-hr/contracts';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { DocumentsService } from './documents.service';
import { assertCoreModulesEnabled } from '../release-gates';

const typeSchema=z.enum(['contract','order','identity','photo','other']);
const archiveSchema=z.strictObject({reason:z.string().trim().min(3).max(500)});
const MAX_BYTES=20*1024*1024;
function localOnly():void { assertCoreModulesEnabled(); }
function uuid(value:string):void { if (!z.uuid().safeParse(value).success) throw new BadRequestException('Неверный идентификатор'); }

@Controller('employees/:employeeId/documents')
@UseGuards(SessionGuard)
export class DocumentsController {
  constructor(private readonly documents:DocumentsService,private readonly auth:AuthService) {}

  private mutation(req:AuthenticatedRequest):void {
    if (req.headers.origin!==getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
  }

  @Get()
  async list(@Req() req:AuthenticatedRequest,@Param('employeeId') employeeId:string) {
    localOnly();uuid(employeeId);
    return employeeDocumentsSchema.parse(await this.documents.list(employeeId,req.auth.user));
  }

  @Get('photo')
  async photo(@Req() req:AuthenticatedRequest,@Param('employeeId') employeeId:string,
    @Res() res:Response):Promise<void> {
    localOnly();uuid(employeeId);
    const photo=await this.documents.latestPhoto(employeeId,req.auth.user);
    if(!photo) throw new NotFoundException('Фотография не загружена или ещё не прошла проверку');
    res.setHeader('Content-Type',photo.mime);res.setHeader('Content-Length',String(photo.content.length));
    res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.end(photo.content);
  }

  @Post()
  async upload(@Req() req:AuthenticatedRequest & Request,@Param('employeeId') employeeId:string) {
    localOnly();uuid(employeeId);this.mutation(req);
    const type=typeSchema.safeParse(req.headers['x-document-type']);
    const rawName=req.headers['x-file-name'];
    const expires=req.headers['x-expires-on'];
    if (!type.success || typeof rawName!=='string' || typeof req.headers['content-type']!=='string' ||
      (expires!==undefined && (typeof expires!=='string' || !z.iso.date().safeParse(expires).success))) {
      throw new BadRequestException('Укажите тип, имя файла и срок действия');
    }
    await this.documents.assertUploadAccess(employeeId,req.auth.user);
    let name:string;
    try { name=decodeURIComponent(rawName); } catch { throw new BadRequestException('Неверное имя файла'); }
    const maxBytes=type.data==='photo'?5*1024*1024:MAX_BYTES;
    const declared=Number(req.headers['content-length'] ?? 0);
    if (declared>maxBytes) throw new BadRequestException(type.data==='photo'?'Фотография больше 5 МБ':'Документ больше 20 МБ');
    const parts:Buffer[]=[];let size=0;
    for await (const chunk of req) {
      const part=Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size+=part.length;
      if (size>maxBytes) throw new BadRequestException(type.data==='photo'?'Фотография больше 5 МБ':'Документ больше 20 МБ');
      parts.push(part);
    }
    return employeeDocumentSchema.parse(await this.documents.upload(employeeId,req.auth.user,{
      name,mime:req.headers['content-type'],type:type.data,expiresOn:expires ?? null,content:Buffer.concat(parts,size),
    }));
  }

  @Get(':id/content')
  async download(@Req() req:AuthenticatedRequest,@Param('employeeId') employeeId:string,
    @Param('id') id:string,@Res() res:Response):Promise<void> {
    localOnly();uuid(employeeId);uuid(id);
    const document=await this.documents.download(employeeId,id,req.auth.user);
    res.setHeader('Content-Type',document.mime);
    res.setHeader('Content-Length',document.content.length);
    const filename=encodeURIComponent(document.name).replace(/[!'()*]/g,(character)=>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    res.setHeader('Content-Disposition',`attachment; filename*=UTF-8''${filename}`);
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.end(document.content);
  }

  @Post(':id/archive')
  @HttpCode(200)
  async archive(@Req() req:AuthenticatedRequest,@Param('employeeId') employeeId:string,
    @Param('id') id:string,@Body() body:unknown) {
    localOnly();uuid(employeeId);uuid(id);this.mutation(req);
    const parsed=archiveSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Укажите причину архивирования');
    return employeeDocumentSchema.parse(await this.documents.archive(employeeId,id,req.auth.user,parsed.data.reason));
  }
}

@Controller('document-scan-alerts')
@UseGuards(SessionGuard)
export class DocumentAlertsController {
  constructor(private readonly documents:DocumentsService) {}

  @Get()
  async list(@Req() req:AuthenticatedRequest) {
    localOnly();
    return documentScanAlertsSchema.parse(await this.documents.alerts(req.auth.user));
  }
}
