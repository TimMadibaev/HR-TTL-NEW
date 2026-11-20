import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Post, Req,
  ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { createStaffingChangeRequestSchema,staffingChangeDecisionSchema,staffingChangeRequestSchema,
  staffingChangeRequestsSchema,staffingSummarySchema } from '@ttl-hr/contracts';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { StaffingService } from './staffing.service';

function localOnly():void {
  if(getConfig().appEnv!=='local')throw new ServiceUnavailableException('Штатное расписание пока доступно только локально');
}

@Controller('staffing')
@UseGuards(SessionGuard)
export class StaffingController {
  constructor(private readonly staffing:StaffingService,private readonly auth:AuthService){}

  @Get()
  async summary(@Req() req:AuthenticatedRequest){localOnly();return staffingSummarySchema.parse(await this.staffing.summary(req.auth.user));}

  @Get('change-requests')
  async requests(@Req() req:AuthenticatedRequest){localOnly();return staffingChangeRequestsSchema.parse(await this.staffing.requests(req.auth.user));}

  @Post('change-requests')
  @HttpCode(201)
  async createRequest(@Req() req:AuthenticatedRequest,@Body() body:unknown){
    localOnly();
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    const parsed=createStaffingChangeRequestSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте данные проекта изменения');
    return staffingChangeRequestSchema.parse(await this.staffing.createRequest(parsed.data,req.auth.user));
  }

  @Post('change-requests/:id/director-decision')
  @HttpCode(200)
  async decide(@Req() req:AuthenticatedRequest,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){
    localOnly();
    if(req.auth.user.role!=='general_director')throw new ForbiddenException('Решение принимает генеральный директор');
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    await this.auth.requireFreshReauth(req.auth);
    const parsed=staffingChangeDecisionSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте решение');
    return staffingChangeRequestSchema.parse(await this.staffing.decide(id,parsed.data,req.auth.user));
  }
}
