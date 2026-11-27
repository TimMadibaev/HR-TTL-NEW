import { BadRequestException,Body,Controller,ForbiddenException,Get,HttpCode,Param,ParseUUIDPipe,Post,Req,UseGuards } from '@nestjs/common';
import { createLegacyImportRunSchema,legacyImportDecisionSchema,legacyImportRunSchema,legacyImportRunsSchema } from '@ttl-hr/contracts';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { assertCoreModulesEnabled } from '../release-gates';
import { LegacyImportService } from './legacy-import.service';

@Controller('legacy-import-runs')
@UseGuards(SessionGuard)
export class LegacyImportController{
  constructor(private readonly imports:LegacyImportService,private readonly auth:AuthService){}
  private async mutation(req:AuthenticatedRequest):Promise<void>{
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    await this.auth.requireFreshReauth(req.auth);
  }
  @Get()
  async list(@Req() req:AuthenticatedRequest){assertCoreModulesEnabled();return legacyImportRunsSchema.parse(await this.imports.list(req.auth.user));}
  @Post() @HttpCode(201)
  async create(@Req() req:AuthenticatedRequest,@Body() body:unknown){assertCoreModulesEnabled();await this.mutation(req);
    const parsed=createLegacyImportRunSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте отчёт импорта');
    return legacyImportRunSchema.parse(await this.imports.create(parsed.data,req.auth.user));
  }
  @Post(':id/decision') @HttpCode(200)
  async decide(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){
    assertCoreModulesEnabled();await this.mutation(req);const parsed=legacyImportDecisionSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте решение');
    return legacyImportRunSchema.parse(await this.imports.decide(id,parsed.data,req.auth.user));
  }
}
