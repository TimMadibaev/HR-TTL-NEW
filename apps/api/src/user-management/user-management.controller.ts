import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Req, UseGuards, ForbiddenException } from '@nestjs/common';
import { createManagedUserSchema, managedUserMutationSchema, managedUsersSchema, resetManagedUserPasswordSchema, updateManagedUserSchema } from '@ttl-hr/contracts';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../auth/session.guard';
import { SessionGuard } from '../auth/session.guard';
import { AuthService } from '../auth/auth.service';
import { getConfig } from '../config';
import { AccessService } from '../access/access.service';
import { UserManagementService } from './user-management.service';

@Controller('user-management')
@UseGuards(SessionGuard)
export class UserManagementController {
  constructor(
    private readonly users: UserManagementService,
    private readonly access: AccessService,
    private readonly auth: AuthService,
  ) {}

  private async requireAdmin(req: AuthenticatedRequest, mutation = false): Promise<void> {
    this.access.assertAdmin(req.auth.user);
    if (!mutation) return;
    if (req.headers.origin !== getConfig().appOrigin || !this.auth.verifyCsrf(req.auth.rawToken, req.headers['x-csrf-token'])) {
      throw new ForbiddenException('Недопустимый источник запроса');
    }
    await this.auth.requireFreshReauth(req.auth);
  }

  @Get('users')
  async list(@Req() req: AuthenticatedRequest) {
    await this.requireAdmin(req);
    return managedUsersSchema.parse(await this.users.list());
  }

  @Post('users')
  async create(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    await this.requireAdmin(req, true);
    const parsed = createManagedUserSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте email, имя, роль, пароль и настройки 2FA');
    return managedUserMutationSchema.parse(await this.users.create(parsed.data, req.auth.user.id));
  }

  @Patch('users/:id')
  async update(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown) {
    await this.requireAdmin(req, true);
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор пользователя');
    const parsed = updateManagedUserSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте изменяемые данные пользователя');
    return managedUserMutationSchema.parse(await this.users.update(id, parsed.data, req.auth.user.id));
  }

  @Post('users/:id/password')
  async resetPassword(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() body: unknown): Promise<void> {
    await this.requireAdmin(req, true);
    if (!z.uuid().safeParse(id).success) throw new BadRequestException('Неверный идентификатор пользователя');
    const parsed = resetManagedUserPasswordSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Пароль должен содержать минимум 12 символов, а подтверждение должно совпадать');
    await this.users.resetPassword(id, parsed.data, req.auth.user.id);
  }
}
