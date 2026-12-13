import { BadRequestException, Controller, ForbiddenException, Get, HttpCode, Param, Post, Req, Res, UploadedFiles,
  UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { credentialPrintResultMetadataSchema } from '@ttl-hr/contracts';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { type PrintAgentRequest, PrintAgentGuard } from './print-agent.guard';
import { PrintAgentService } from './print-agent.service';

@Controller('print-agent/jobs')
@UseGuards(PrintAgentGuard)
export class PrintAgentController {
  constructor(private readonly service:PrintAgentService) {}
  @Get('next')
  async next(@Req() req:PrintAgentRequest):Promise<unknown> {
    return this.service.next(req.printAgent.id,req.printAgent.scopes.includes('print.photos.read_once'));
  }

  @Get(':id/photo')
  async photo(@Param('id') id:string,@Req() req:PrintAgentRequest,
    @Res() response:Response):Promise<void> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор задания');
    if (!req.printAgent.scopes.includes('print.photos.read_once')) {
      throw new ForbiddenException('Агенту не разрешено получать фотографии');
    }
    const photo=await this.service.photo(id,req.header('x-ttl-photo-token') ?? '',req.printAgent.id);
    response.setHeader('Content-Type',photo.mime);
    response.setHeader('Content-Length',String(photo.content.length));
    response.setHeader('Cache-Control','private, no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.end(photo.content);
  }

  @Post(':id/rendering')
  @HttpCode(200)
  async rendering(@Param('id') id:string,@Req() req:PrintAgentRequest):Promise<unknown> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор задания');
    return this.service.beginRendering(id,req.printAgent.id);
  }

  @Post(':id/result')
  @HttpCode(200)
  @UseInterceptors(FileFieldsInterceptor([{name:'metadata',maxCount:1},{name:'pdf',maxCount:1}],{
    storage:memoryStorage(),limits:{files:2,fileSize:10_485_760,fields:0},
  }))
  async result(@Param('id') id:string,@Req() req:PrintAgentRequest,
    @UploadedFiles() files:{metadata?:Express.Multer.File[];pdf?:Express.Multer.File[]}):Promise<unknown> {
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор задания');
    const metadataFile=files?.metadata?.[0];
    if (!metadataFile || metadataFile.size>16_384) throw new BadRequestException('Метаданные результата отсутствуют или слишком велики');
    let raw:unknown;try {raw=JSON.parse(metadataFile.buffer.toString('utf8'));}
    catch {throw new BadRequestException('Метаданные результата не являются JSON');}
    const parsed=credentialPrintResultMetadataSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Неверные метаданные результата');
    return this.service.result(id,req.printAgent.id,parsed.data,files.pdf?.[0]?.buffer);
  }
}
