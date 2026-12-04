import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { personnelDecisionSchema, personnelDraftDetailSchema, personnelDraftsSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { ApprovalService } from './approval.service';
import { assertCoreModulesEnabled } from '../release-gates';
import { AdminApprovalPolicyService } from '../admin-approval-policy/admin-approval-policy.service';

function localOnly():void { assertCoreModulesEnabled(); }
function assertId(id:string):void { if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор проекта'); }

@Controller('personnel-change-drafts')
@UseGuards(SessionGuard)
export class ApprovalController {
  constructor(private readonly approvals:ApprovalService,private readonly auth:AuthService,private readonly policy:AdminApprovalPolicyService) {}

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
    if (!await this.policy.canDecide(req.auth.user)) throw new ForbiddenException('Окончательное решение принимает генеральный директор или администратор при включённой настройке');
    const parsed=personnelDecisionSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте решение и реквизиты приказа');
    return personnelDraftDetailSchema.parse(await this.approvals.directorDecision(
      id,req.auth.user,parsed.data.decision,parsed.data.reason,parsed.data.orderNumber,parsed.data.orderDate));
  }
}
