import { randomUUID } from 'node:crypto';
import { BadRequestException,Body,Controller,ForbiddenException,Get,HttpCode,Param,ParseUUIDPipe,Post,Req,UseGuards } from '@nestjs/common';
import { activateBreakGlassRequestSchema,breakGlassDecisionSchema,breakGlassRequestSchema,breakGlassRequestsSchema,
  closeBreakGlassRequestSchema,createBreakGlassRequestSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { BreakGlassService,type BreakGlassAuditContext } from './break-glass.service';

@Controller('break-glass')
@UseGuards(SessionGuard)
export class BreakGlassController{
  constructor(private readonly breakGlass:BreakGlassService,private readonly auth:AuthService){}
  private context(req:AuthenticatedRequest):BreakGlassAuditContext{
    const requestId=req.headers['x-request-id'];
    return {ip:req.ip??null,userAgent:String(req.headers['user-agent']??'').slice(0,500)||null,
      correlationId:typeof requestId==='string'&&z.uuid().safeParse(requestId).success?requestId:randomUUID()};
  }
  private async mutation(req:AuthenticatedRequest):Promise<void>{
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    await this.auth.requireFreshReauth(req.auth, true);
  }
  @Get()
  async list(@Req() req:AuthenticatedRequest){return breakGlassRequestsSchema.parse(await this.breakGlass.list(req.auth.user));}
  @Post() @HttpCode(201)
  async create(@Req() req:AuthenticatedRequest,@Body() body:unknown){await this.mutation(req);
    const parsed=createBreakGlassRequestSchema.safeParse(body);if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте заявку');
    return breakGlassRequestSchema.parse(await this.breakGlass.create(parsed.data,req.auth.user,this.context(req)));
  }
  @Post(':id/decision') @HttpCode(200)
  async decide(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){await this.mutation(req);
    const parsed=breakGlassDecisionSchema.safeParse(body);if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте решение');
    return breakGlassRequestSchema.parse(await this.breakGlass.decide(id,parsed.data,req.auth.user,this.context(req)));
  }
  @Post(':id/activate') @HttpCode(200)
  async activate(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){await this.mutation(req);
    const parsed=activateBreakGlassRequestSchema.safeParse(body);if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте учётную запись');
    return breakGlassRequestSchema.parse(await this.breakGlass.activate(id,parsed.data.emergencyAccountReference,req.auth.user,this.context(req)));
  }
  @Post(':id/close') @HttpCode(200)
  async close(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){await this.mutation(req);
    const parsed=closeBreakGlassRequestSchema.safeParse(body);if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте итог');
    return breakGlassRequestSchema.parse(await this.breakGlass.close(id,parsed.data.summary,req.auth.user,this.context(req)));
  }
}
