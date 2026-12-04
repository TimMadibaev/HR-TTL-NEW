import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { createStaffingChangeRequestSchema,staffingChangeDecisionSchema,staffingChangeRequestSchema,
  staffingChangeRequestsSchema,staffingSummarySchema } from '@ttl-hr/contracts';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { StaffingService } from './staffing.service';
import { assertCoreModulesEnabled } from '../release-gates';
import { AdminApprovalPolicyService } from '../admin-approval-policy/admin-approval-policy.service';

function localOnly():void { assertCoreModulesEnabled(); }

@Controller('staffing')
@UseGuards(SessionGuard)
export class StaffingController {
  constructor(private readonly staffing:StaffingService,private readonly auth:AuthService,private readonly policy:AdminApprovalPolicyService){}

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
    if(!await this.policy.canDecide(req.auth.user))throw new ForbiddenException('Решение принимает генеральный директор или администратор при включённой настройке');
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    const parsed=staffingChangeDecisionSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException(parsed.error.issues[0]?.message??'Проверьте решение');
    return staffingChangeRequestSchema.parse(await this.staffing.decide(id,parsed.data,req.auth.user));
  }
}
