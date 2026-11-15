import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Req,
  ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { personnelDecisionSchema, personnelDraftDetailSchema, personnelDraftsSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { ApprovalService } from './approval.service';

function localOnly():void {
  if (getConfig().appEnv!=='local') throw new ServiceUnavailableException('Кадровые согласования пока доступны только локально');
}
function assertId(id:string):void { if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор проекта'); }

@Controller('personnel-change-drafts')
@UseGuards(SessionGuard)
export class ApprovalController {
  constructor(private readonly approvals:ApprovalService,private readonly auth:AuthService) {}

  private assertMutation(req:AuthenticatedRequest):void {
    if (req.headers.origin!==getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
  }

  @Get()
  async list(@Req() req:AuthenticatedRequest) {
    localOnly();
    return personnelDraftsSchema.parse(await this.approvals.list(req.auth.user));
  }

  @Get(':id')
  async detail(@Req() req:AuthenticatedRequest,@Param('id') id:string) {
    localOnly();assertId(id);
    return personnelDraftDetailSchema.parse(await this.approvals.detail(id,req.auth.user));
  }

  @Post(':id/submit')
  @HttpCode(200)
  async submit(@Req() req:AuthenticatedRequest,@Param('id') id:string) {
    localOnly();assertId(id);this.assertMutation(req);
    return personnelDraftDetailSchema.parse(await this.approvals.submit(id,req.auth.user));
  }

  @Post(':id/manager-decision')
  @HttpCode(200)
  async managerDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown) {
    localOnly();assertId(id);this.assertMutation(req);
    const parsed=personnelDecisionSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте решение и причину');
    return personnelDraftDetailSchema.parse(await this.approvals.managerDecision(
      id,req.auth.user,parsed.data.decision,parsed.data.reason));
  }

  @Post(':id/director-decision')
  @HttpCode(200)
  async directorDecision(@Req() req:AuthenticatedRequest,@Param('id') id:string,@Body() body:unknown) {
    localOnly();assertId(id);this.assertMutation(req);
    if (req.auth.user.role!=='general_director') throw new ForbiddenException('Окончательное решение принимает генеральный директор');
    await this.auth.requireFreshReauth(req.auth);
    const parsed=personnelDecisionSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте решение и реквизиты приказа');
    return personnelDraftDetailSchema.parse(await this.approvals.directorDecision(
      id,req.auth.user,parsed.data.decision,parsed.data.reason,parsed.data.orderNumber,parsed.data.orderDate));
  }
}
