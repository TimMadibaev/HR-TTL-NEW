import { createHash, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { DatabaseService } from '../database.service';

export interface IntegrationClientContext {id:string;scopes:string[];allowedUnitIds:string[];}
export interface IntegrationRequest extends Request {integrationClient:IntegrationClientContext;}

function sameHex(left:string,right:string):boolean {
  if(!/^[0-9a-f]{64}$/.test(left)||!/^[0-9a-f]{64}$/.test(right))return false;
  return timingSafeEqual(Buffer.from(left,'hex'),Buffer.from(right,'hex'));
}

@Injectable()
export class IntegrationGuard implements CanActivate {
  constructor(private readonly db:DatabaseService) {}

  private async denied(clientId:string|null,reason:string):Promise<never>{
    try{await this.db.pool.query(`INSERT INTO integration_audit_events
      (client_id,event_type,route,reason_code) VALUES ($1,'authentication_denied','/integrations/employees',$2)`,
    [clientId,reason]);}
    catch{throw new ServiceUnavailableException('Integration authentication audit unavailable');}
    throw new UnauthorizedException('Неверные учётные данные интеграции');
  }

  async canActivate(context:ExecutionContext):Promise<boolean>{
    const request=context.switchToHttp().getRequest<IntegrationRequest>();
    const id=(request.header('x-ttl-integration-id')??'').trim();
    const match=/^Bearer ([A-Za-z0-9_-]{43})$/.exec((request.header('authorization')??'').trim());
    if(!/^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/.test(id)||!match)return this.denied(null,'MALFORMED_CREDENTIALS');
    const found=await this.db.pool.query<{token_hash:string;scopes:string[];allowed_unit_ids:string[]}>(`SELECT
      token_hash,scopes,allowed_unit_ids FROM integration_clients
      WHERE id=$1 AND active=true AND token_expires_at>now()`,[id]);
    const row=found.rows[0];const tokenHash=createHash('sha256').update(match[1]!,'utf8').digest('hex');
    if(!row||!sameHex(row.token_hash,tokenHash))return this.denied(row?id:null,row?'TOKEN_MISMATCH':'CLIENT_UNAVAILABLE');
    await this.db.pool.query('UPDATE integration_clients SET last_used_at=now() WHERE id=$1',[id]);
    request.integrationClient={id,scopes:row.scopes,allowedUnitIds:row.allowed_unit_ids};return true;
  }
}
