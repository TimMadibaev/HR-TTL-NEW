import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Put, Query, Req,
  ServiceUnavailableException, UseGuards, ForbiddenException } from '@nestjs/common';
import { accessPolicySchema, deleteAccessPolicySchema, managerMappingSchema, putAccessPolicySchema,
  putManagerMappingSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import { AuthService } from '../auth/auth.service';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { getConfig } from '../config';
import { AccessService } from './access.service';

function localOnly(): void {
  if (getConfig().appEnv !== 'local') throw new ServiceUnavailableException('Настройка доступа пока доступна только локально');
}

@Controller('access')
@UseGuards(SessionGuard)
export class AccessController {
  constructor(private readonly access: AccessService, private readonly auth: AuthService) {}

  private async requireAdmin(req: AuthenticatedRequest, mutation = false): Promise<void> {
    localOnly(); this.access.assertAdmin(req.auth.user);
    if (!mutation) return;
    if (req.headers.origin !== getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken, req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
    await this.auth.requireFreshReauth(req.auth);
  }

  @Get('users')
  async users(@Req() req: AuthenticatedRequest) { await this.requireAdmin(req); return this.access.users(); }

  @Get('policies')
  async policies(@Req() req: AuthenticatedRequest) { await this.requireAdmin(req); return this.access.policies(); }

  @Get('managers')
  async managers(@Req() req: AuthenticatedRequest) { await this.requireAdmin(req); return this.access.managers(); }

  @Get('effective')
  async effective(@Req() req: AuthenticatedRequest, @Query('userId') userId: string, @Query('employeeId') employeeId: string) {
    await this.requireAdmin(req);
    if (!z.uuid().safeParse(userId).success || !z.uuid().safeParse(employeeId).success) throw new BadRequestException('Укажите пользователя и карточку');
    return this.access.effective(userId,employeeId);
  }

  @Put('policies')
  async putPolicy(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    await this.requireAdmin(req,true);
    const parsed = putAccessPolicySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте правило доступа и причину');
    return accessPolicySchema.parse(await this.access.putPolicy(parsed.data, req.auth.user.id));
  }

  @Delete('policies/:id')
  @HttpCode(204)
  async deletePolicy(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    await this.requireAdmin(req,true);
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверное правило');
    const parsed = deleteAccessPolicySchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Укажите причину удаления правила');
    await this.access.deletePolicy(id,parsed.data.reason,req.auth.user.id);
  }

  @Put('managers/:nodeId')
  async putManager(@Req() req: AuthenticatedRequest, @Param('nodeId') nodeId: string, @Body() body: unknown) {
    await this.requireAdmin(req,true);
    const parsed=putManagerMappingSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Выберите руководителя и укажите причину');
    return managerMappingSchema.parse(await this.access.putManager(nodeId,parsed.data.userId,parsed.data.reason,req.auth.user.id));
  }
}
