import { createHash } from 'node:crypto';
import { CanActivate, ExecutionContext, HttpException, Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

interface ConsumedWindow {
  request_count: number;
  retry_after: number;
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sessionHash(cookieHeader: string | undefined): string | null {
  const raw=cookieHeader?.split(';').map((part)=>part.trim()).find((part)=>
    part.startsWith('ttl_hr_session=') || part.startsWith('__Host-ttl_hr_session='))?.split('=',2)[1];
  return raw && /^[a-f0-9]{64}$/.test(raw) ? digest(raw) : null;
}

function routeKey(request:Request):string {
  const route=(request.route as {path?:unknown}|undefined)?.path;
  const resolved=typeof route==='string' ? route : request.path;
  return resolved.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi,':id').slice(0,300);
}

@Injectable()
export class ApiRateLimitGuard implements CanActivate, OnModuleDestroy {
  private readonly config=getConfig();
  private readonly cleanupTimer:NodeJS.Timeout;

  constructor(private readonly db:DatabaseService) {
    this.cleanupTimer=setInterval(()=>{void this.cleanup();},60*60*1000);
    this.cleanupTimer.unref();
  }

  async canActivate(context:ExecutionContext):Promise<boolean> {
    const request=context.switchToHttp().getRequest<Request>();
    const response=context.switchToHttp().getResponse<Response>();
    if(request.method==='OPTIONS' || request.path==='/api/v1/health' || request.path==='/health') return true;
    const route=routeKey(request);
    const ip=request.ip || request.socket.remoteAddress || 'unknown';
    const key=digest(`v1\0${ip}\0${request.method}\0${route}`);
    let consumed:ConsumedWindow;
    try {
      const result=await this.db.pool.query<ConsumedWindow>(`WITH current_window AS (
        SELECT date_bin($2::int * interval '1 second',statement_timestamp(),
          timestamptz '1970-01-01 00:00:00+00') AS window_start
      ), consumed AS (
        INSERT INTO api_rate_limit_buckets(key_hash,window_start,request_count)
        SELECT $1,window_start,1 FROM current_window
        ON CONFLICT(key_hash,window_start) DO UPDATE
          SET request_count=api_rate_limit_buckets.request_count+1
        RETURNING request_count,window_start
      ) SELECT request_count,greatest(1,ceil(extract(epoch FROM
        (window_start+$2::int * interval '1 second'-statement_timestamp()))))::int AS retry_after
        FROM consumed`,[key,this.config.apiRateLimitWindowSeconds]);
      consumed=result.rows[0]!;
    } catch {
      throw new ServiceUnavailableException('API protection unavailable');
    }
    const remaining=Math.max(0,this.config.apiRateLimitRequests-consumed.request_count);
    response.setHeader('X-RateLimit-Limit',String(this.config.apiRateLimitRequests));
    response.setHeader('X-RateLimit-Remaining',String(remaining));
    response.setHeader('X-RateLimit-Reset',String(consumed.retry_after));
    if(consumed.request_count<=this.config.apiRateLimitRequests) return true;
    response.setHeader('Retry-After',String(consumed.retry_after));
    if(consumed.request_count===this.config.apiRateLimitRequests+1) {
      try {
        await this.db.pool.query(`INSERT INTO api_rate_limit_audit_events
          (key_hash,session_hash,ip,method,route,request_limit,window_seconds,observed_count)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[key,sessionHash(request.headers.cookie),ip,request.method,route,
          this.config.apiRateLimitRequests,this.config.apiRateLimitWindowSeconds,consumed.request_count]);
      } catch {
        throw new ServiceUnavailableException('API protection audit unavailable');
      }
    }
    throw new HttpException('Слишком много запросов. Повторите позже.',429);
  }

  onModuleDestroy():void { clearInterval(this.cleanupTimer); }

  private async cleanup():Promise<void> {
    try {
      await this.db.pool.query(`DELETE FROM api_rate_limit_buckets
        WHERE window_start < now()-$1::int * interval '1 second'`,[this.config.apiRateLimitWindowSeconds*2]);
    } catch {
      // A failed cleanup never weakens request enforcement; the next scheduled pass retries it.
    }
  }
}
