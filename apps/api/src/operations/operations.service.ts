import { ConflictException,ForbiddenException,Injectable,NotFoundException } from '@nestjs/common';
import type { AuthUser,OperationalIncident,OperationalIncidents } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';

type IncidentRow={id:string;source_type:OperationalIncident['sourceType'];source_id:string|null;
  status:OperationalIncident['status'];severity:OperationalIncident['severity'];title:string;summary:string;error_code:string;
  attempt_count:number;retry_mode:OperationalIncident['retryMode'];next_retry_at:Date|null;first_occurred_at:Date;
  last_occurred_at:Date;resolved_at:Date|null};

function publicIncident(row:IncidentRow):OperationalIncident{
  return {id:String(row.id),sourceType:row.source_type,sourceId:row.source_id,status:row.status,severity:row.severity,
    title:row.title,summary:row.summary,errorCode:row.error_code,attemptCount:row.attempt_count,retryMode:row.retry_mode,
    nextRetryAt:row.next_retry_at?.toISOString()??null,firstOccurredAt:row.first_occurred_at.toISOString(),
    lastOccurredAt:row.last_occurred_at.toISOString(),resolvedAt:row.resolved_at?.toISOString()??null,
    canRetry:row.status==='open'&&row.retry_mode==='manual'&&Boolean(row.source_id)};
}

@Injectable()
export class OperationsService{
  constructor(private readonly db:DatabaseService){}

  private assertAdmin(user:AuthUser):void{
    if(user.role!=='platform_admin')throw new ForbiddenException('Операционный контроль доступен администратору');
  }

  async list(user:AuthUser):Promise<OperationalIncidents>{
    this.assertAdmin(user);
    const [rows,totals]=await Promise.all([this.db.pool.query<IncidentRow>(`SELECT id::text,source_type,source_id,status,severity,title,summary,
      error_code,attempt_count,retry_mode,next_retry_at,first_occurred_at,last_occurred_at,resolved_at
      FROM operational_incidents ORDER BY (status='open') DESC,last_occurred_at DESC,id DESC LIMIT 200`),
    this.db.pool.query<{open:number;critical:number;automatic_retry:number}>(`SELECT
      count(*) FILTER (WHERE status='open')::int AS open,
      count(*) FILTER (WHERE status='open' AND severity='critical')::int AS critical,
      count(*) FILTER (WHERE status='open' AND retry_mode='automatic')::int AS automatic_retry
      FROM operational_incidents`)]);
    const items=rows.rows.map(publicIncident);
    return {summary:{open:totals.rows[0]!.open,critical:totals.rows[0]!.critical,
      automaticRetry:totals.rows[0]!.automatic_retry},items};
  }

  async retry(id:string,user:AuthUser):Promise<OperationalIncident>{
    this.assertAdmin(user);const client=await this.db.pool.connect();
    try{await client.query('BEGIN');
      const found=await client.query<IncidentRow>(`SELECT id::text,source_type,source_id,status,severity,title,summary,
        error_code,attempt_count,retry_mode,next_retry_at,first_occurred_at,last_occurred_at,resolved_at
        FROM operational_incidents WHERE id=$1 FOR UPDATE`,[id]);
      const incident=found.rows[0];if(!incident)throw new NotFoundException('Операционный инцидент не найден');
      if(incident.status!=='open')throw new ConflictException('Инцидент уже закрыт');
      if(incident.retry_mode!=='manual'||!incident.source_id)throw new ConflictException('Этот процесс повторяется автоматически');
      if(incident.next_retry_at&&incident.next_retry_at.getTime()>Date.now()-30_000)
        throw new ConflictException('Повторный запуск уже поставлен в очередь');
      const outbox=incident.source_type==='outbox_publish'
        ? await client.query<{aggregate_id:string}>('SELECT aggregate_id FROM outbox_messages WHERE id=$1 FOR UPDATE',[incident.source_id])
        : incident.source_type==='employee_export'
          ? await client.query<{aggregate_id:string}>('SELECT aggregate_id FROM outbox_messages WHERE aggregate_id=$1 FOR UPDATE',[incident.source_id])
          : null;
      if(!outbox?.rowCount)throw new ConflictException('Исходная задача экспорта больше недоступна');
      const aggregateId=outbox.rows[0]!.aggregate_id;
      await client.query(`UPDATE employee_export_jobs SET status='queued',attempts=0,next_attempt_at=now(),
        started_at=NULL,last_error=NULL,updated_at=now() WHERE id=$1 AND status IN ('queued','failed','processing')`,[aggregateId]);
      await client.query(`UPDATE outbox_messages SET status='pending',attempts=0,retry_generation=retry_generation+1,
        next_attempt_at=now(),published_at=NULL,last_error=NULL,locked_by=NULL,locked_at=NULL WHERE aggregate_id=$1`,[aggregateId]);
      await client.query(`UPDATE operational_incidents SET next_retry_at=now(),updated_at=now() WHERE id=$1`,[id]);
      await client.query(`INSERT INTO operational_incident_events(incident_id,actor_id,event_type)
        VALUES ($1,$2,'retry_requested')`,[id,user.id]);
      await client.query('COMMIT');
      const refreshed=await this.db.pool.query<IncidentRow>(`SELECT id::text,source_type,source_id,status,severity,title,summary,
        error_code,attempt_count,retry_mode,next_retry_at,first_occurred_at,last_occurred_at,resolved_at
        FROM operational_incidents WHERE id=$1`,[id]);
      return publicIncident(refreshed.rows[0]!);
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
}
