import { createHash, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

export interface PrintAgentRequest extends Request { printAgent:{id:string;scopes:string[]}; }

function literal(value:string|undefined):string { return (value ?? '').trim(); }
function sameHex(a:string,b:string):boolean {
  if (!/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
}

@Injectable()
export class PrintAgentGuard implements CanActivate {
  constructor(private readonly db:DatabaseService) {}
  async canActivate(context:ExecutionContext):Promise<boolean> {
    const req=context.switchToHttp().getRequest<PrintAgentRequest>();const config=getConfig();
    const remote=(req.socket.remoteAddress ?? '').replace(/^::ffff:/,'');
    const trusted=config.trustedProxyIps.includes(remote) || config.appEnv==='local' && ['127.0.0.1','::1'].includes(remote);
    if (!trusted) throw new ForbiddenException('Недоверенный шлюз печати');
    if (literal(req.header('x-ttl-client-cert-verified'))!=='SUCCESS') throw new UnauthorizedException('Требуется клиентский сертификат');
    const fingerprint=literal(req.header('x-ttl-client-cert-fingerprint')).replace(/:/g,'').toLowerCase();
    const agentId=literal(req.header('x-ttl-agent-id'));
    const auth=literal(req.header('authorization'));const match=/^Bearer ([A-Za-z0-9._~-]{32,512})$/.exec(auth);
    if (!agentId || !match || !/^[0-9a-f]{64}$/.test(fingerprint)) throw new UnauthorizedException('Неверные учётные данные агента');
    const tokenHash=createHash('sha256').update(match[1]!,'utf8').digest('hex');
    const agent=await this.db.pool.query<{token_hash:string;certificate_fingerprint:string;scopes:string[]}>(
      `SELECT token_hash,certificate_fingerprint,scopes FROM print_agents
       WHERE id=$1 AND active=true AND token_expires_at>now()`,[agentId]);
    const row=agent.rows[0];
    if (!row || !sameHex(row.token_hash,tokenHash) || !sameHex(row.certificate_fingerprint,fingerprint)
      || !['print.jobs.claim','print.jobs.read_payload','print.jobs.submit_result'].every((scope)=>row.scopes.includes(scope))) {
      throw new UnauthorizedException('Неверные учётные данные агента');
    }
    req.printAgent={id:agentId,scopes:row.scopes};return true;
  }
}
