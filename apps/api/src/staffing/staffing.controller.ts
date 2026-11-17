import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Post, Req,
  ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { createStaffingSlotSchema, staffingSlotSchema, staffingSummarySchema } from '@ttl-hr/contracts';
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

  @Post('slots')
  @HttpCode(201)
  async create(@Req() req:AuthenticatedRequest,@Body() body:unknown){
    localOnly();
    if(req.auth.user.role!=='general_director')throw new ForbiddenException('Штатную единицу утверждает генеральный директор');
    if(req.headers.origin!==getConfig().appOrigin||!this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    await this.auth.requireFreshReauth(req.auth);
    const parsed=createStaffingSlotSchema.safeParse(body);
    if(!parsed.success)throw new BadRequestException('Проверьте код, должность, ставку, дату и основание');
    return staffingSlotSchema.parse(await this.staffing.create(parsed.data,req.auth.user));
  }
}
