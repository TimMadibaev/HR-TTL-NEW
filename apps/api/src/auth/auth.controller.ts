import {
  BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode,
  Post, Req, Res, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { loginRequestSchema, reauthRequestSchema, reauthResponseSchema, type AuthSession } from '@ttl-hr/contracts';
import type { Request, Response } from 'express';
import { getConfig } from '../config';
import { AuthService } from './auth.service';
import { AuthenticatedRequest, SessionGuard } from './session.guard';

function assertSameOrigin(req: Request): void {
  if (req.headers.origin !== getConfig().appOrigin) throw new ForbiddenException('Недопустимый источник запроса');
}

function cookieName(): string {
  return getConfig().appEnv === 'local' ? 'ttl_hr_session' : '__Host-ttl_hr_session';
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: getConfig().appEnv === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AuthSession> {
    assertSameOrigin(req);
    const parsed = loginRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Проверьте email и пароль; код 2FA указывается только для аккаунтов с включённой защитой');
    const context = await this.auth.login(parsed.data, req.ip ?? req.socket.remoteAddress ?? 'unknown');
    res.cookie(cookieName(), context.rawToken, { ...cookieOptions(), maxAge: 12 * 60 * 60 * 1000 });
    return this.auth.response(context);
  }

  @Get('session')
  @UseGuards(SessionGuard)
  async session(@Req() req: AuthenticatedRequest): Promise<AuthSession> {
    return this.auth.response(req.auth);
  }

  @Post('reauth')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async reauth(@Body() body: unknown, @Req() req: AuthenticatedRequest): Promise<{ reauthenticatedUntil: string }> {
    assertSameOrigin(req);
    if (!this.auth.verifyCsrf(req.auth.rawToken, req.headers['x-csrf-token'])) throw new ForbiddenException('Недействительный CSRF токен');
    const parsed = reauthRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Введите пароль');
    return reauthResponseSchema.parse(await this.auth.reauthenticate(req.auth, parsed.data.password, req.ip ?? req.socket.remoteAddress ?? 'unknown'));
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  async logout(@Req() req: AuthenticatedRequest, @Res({ passthrough: true }) res: Response): Promise<void> {
    assertSameOrigin(req);
    if (!this.auth.verifyCsrf(req.auth.rawToken, req.headers['x-csrf-token'])) {
      throw new UnauthorizedException('Недействительный CSRF токен');
    }
    await this.auth.logout(req.auth, req.ip ?? req.socket.remoteAddress ?? 'unknown');
    res.clearCookie(cookieName(), cookieOptions());
  }
}
