import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { getConfig } from '../config';
import { AuthContext, AuthService } from './auth.service';

export interface AuthenticatedRequest extends Request {
  auth: AuthContext;
}

export function readSessionCookie(req: Request): string | undefined {
  const name = getConfig().appEnv === 'local' ? 'ttl_hr_session' : '__Host-ttl_hr_session';
  const pair = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    req.auth = await this.auth.session(readSessionCookie(req));
    return true;
  }
}
