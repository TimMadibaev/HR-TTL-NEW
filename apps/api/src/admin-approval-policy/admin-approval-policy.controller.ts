import { BadRequestException, Body, Controller, ForbiddenException, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { AdminApprovalPolicyService } from './admin-approval-policy.service';

@Controller('admin-approval-policy')
@UseGuards(SessionGuard)
export class AdminApprovalPolicyController {
  constructor(private readonly policy: AdminApprovalPolicyService, private readonly auth: AuthService) {}

  @Get()
  async get(@Req() req: AuthenticatedRequest) {
    if (req.auth.user.role !== 'platform_admin') throw new ForbiddenException('Настройка доступна только системному администратору');
    return {enabled: await this.policy.enabled()};
  }

  @Patch()
  async update(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    if (req.headers.origin !== getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken,req.headers['x-csrf-token']))
      throw new ForbiddenException('Недопустимый источник запроса');
    const parsed = z.strictObject({enabled:z.boolean()}).safeParse(body);
    if (!parsed.success) throw new BadRequestException('Укажите состояние настройки');
    return this.policy.update(req.auth.user,parsed.data.enabled);
  }
}
