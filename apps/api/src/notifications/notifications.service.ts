import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { AuthUser, Notification } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { AccessService, type AccessContext } from '../access/access.service';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';

type ReminderType='document_expiring'|'contract_expiring'|'probation_expiring';
type Reminder={type:ReminderType;objectType:'document'|'contract'|'probation';objectId:string;employeeId:string;
  employeeName:string;positionIds:string[];dueOn:string;thresholdDays:3|7|14|30|90;category:'work'|'sensitive'};
type Recipient={id:string;email:string;displayName:string;role:AuthUser['role'];employeeId:string|null;emailConfirmedAt:Date|null};
type NotificationRow={id:string;type:ReminderType;title:string;body:string;href:string;employee_id:string;
  threshold_days:3|7|14|30|90;due_on:string;read_at:Date|null;created_at:Date};
type ScopedNotificationRow=NotificationRow&{object_type:'document'|'contract'|'probation';
  employee_status:string;position_ids:string[]};

function publicNotification(row:NotificationRow):Notification {
  return {id:row.id,type:row.type,title:row.title,body:row.body,href:row.href,employeeId:row.employee_id,
    thresholdDays:row.threshold_days,dueOn:row.due_on,readAt:row.read_at?.toISOString() ?? null,
    createdAt:row.created_at.toISOString()};
}

function threshold(days:number,values:readonly number[]):number|null {
  if (days<0) return null;
  return values.find((value)=>days<=value) ?? null;
}

@Injectable()
export class NotificationsService implements OnModuleInit,OnModuleDestroy {
  private timer?:NodeJS.Timeout;
  private generating=false;
  constructor(private readonly db:DatabaseService,private readonly access:AccessService) {}

  async onModuleInit():Promise<void> {
    if (!getConfig().backgroundJobsEnabled) return;
    this.timer=setInterval(()=>{void this.generateDue().catch((error:unknown)=>process.stderr.write(
      `Notification generation failed: ${error instanceof Error?error.message:'unknown'}\n`));},60*60*1000);
    this.timer.unref();
    await this.generateDue();
  }
  onModuleDestroy():void { if(this.timer) clearInterval(this.timer); }

  private async reminders(client:PoolClient):Promise<Reminder[]> {
    const items:Reminder[]=[];
    const documents=await client.query<{id:string;employee_id:string;employee_name:string;expires_on:string;days:number;position_ids:string[]}>(
      `SELECT d.id,d.employee_id,concat_ws(' ',e.last_name,e.first_name,e.middle_name) employee_name,
        d.expires_on::text,(d.expires_on-(now() AT TIME ZONE 'Asia/Dushanbe')::date)::int days,
        coalesce(array_agg(DISTINCT a.position_id) FILTER (WHERE a.position_id IS NOT NULL),'{}') position_ids
       FROM employee_documents d JOIN employees e ON e.id=d.employee_id
       LEFT JOIN appointments a ON a.employee_id=e.id AND a.status='active'
       WHERE d.status='clean' AND d.expires_on IS NOT NULL AND e.status<>'terminated'
         AND d.expires_on BETWEEN (now() AT TIME ZONE 'Asia/Dushanbe')::date
           AND (now() AT TIME ZONE 'Asia/Dushanbe')::date+90
       GROUP BY d.id,e.id`,[]);
    for (const row of documents.rows) {
      const value=threshold(row.days,[7,30,90]);if(value===null) continue;
      items.push({type:'document_expiring',objectType:'document',objectId:row.id,employeeId:row.employee_id,
        employeeName:row.employee_name,positionIds:row.position_ids,dueOn:row.expires_on,
        thresholdDays:value as 7|30|90,category:'sensitive'});
    }
    const contracts=await client.query<{id:string;employee_id:string;employee_name:string;effective_to:string|null;
      probation_until:string|null;contract_days:number|null;probation_days:number|null;position_ids:string[]}>(
      `SELECT c.id,c.employee_id,concat_ws(' ',e.last_name,e.first_name,e.middle_name) employee_name,
        c.effective_to::text,c.probation_until::text,
        CASE WHEN c.effective_to IS NULL THEN NULL ELSE (c.effective_to-(now() AT TIME ZONE 'Asia/Dushanbe')::date)::int END contract_days,
        CASE WHEN c.probation_until IS NULL THEN NULL ELSE (c.probation_until-(now() AT TIME ZONE 'Asia/Dushanbe')::date)::int END probation_days,
        coalesce(array_agg(DISTINCT a.position_id) FILTER (WHERE a.position_id IS NOT NULL),'{}') position_ids
       FROM contracts c JOIN employees e ON e.id=c.employee_id
       LEFT JOIN appointments a ON a.employee_id=e.id AND a.status='active'
       WHERE c.status='active' AND e.status<>'terminated' AND (
         (c.type='fixed_term' AND c.effective_to BETWEEN (now() AT TIME ZONE 'Asia/Dushanbe')::date
           AND (now() AT TIME ZONE 'Asia/Dushanbe')::date+30)
         OR c.probation_until BETWEEN (now() AT TIME ZONE 'Asia/Dushanbe')::date
           AND (now() AT TIME ZONE 'Asia/Dushanbe')::date+14)
       GROUP BY c.id,e.id`,[]);
    for (const row of contracts.rows) {
      if(row.effective_to&&row.contract_days!==null){const value=threshold(row.contract_days,[7,30]);if(value!==null)items.push({
        type:'contract_expiring',objectType:'contract',objectId:row.id,employeeId:row.employee_id,
        employeeName:row.employee_name,positionIds:row.position_ids,dueOn:row.effective_to,
        thresholdDays:value as 7|30,category:'work'});}
      if(row.probation_until&&row.probation_days!==null){const value=threshold(row.probation_days,[3,14]);if(value!==null)items.push({
        type:'probation_expiring',objectType:'probation',objectId:row.id,employeeId:row.employee_id,
        employeeName:row.employee_name,positionIds:row.position_ids,dueOn:row.probation_until,
        thresholdDays:value as 3|14,category:'work'});}
    }
    return items;
  }

  private copy(reminder:Reminder):{title:string;body:string} {
    const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeZone:'Asia/Dushanbe'}).format(new Date(`${reminder.dueOn}T12:00:00+05:00`));
    if(reminder.type==='document_expiring')return {title:'Истекает срок документа',body:`${reminder.employeeName}: срок действия документа истекает ${date}.`};
    if(reminder.type==='contract_expiring')return {title:'Заканчивается срочный договор',body:`${reminder.employeeName}: договор действует до ${date}.`};
    return {title:'Заканчивается испытательный срок',body:`${reminder.employeeName}: испытательный срок завершается ${date}.`};
  }

  private async recipients():Promise<Recipient[]> {
    const result=await this.db.pool.query<{id:string;email:string;display_name:string;role:AuthUser['role'];
      employee_id:string|null;email_confirmed_at:Date|null}>(`SELECT id,email,display_name,role,employee_id,email_confirmed_at
      FROM users WHERE active=true AND (role IN ('hr_admin','hr_specialist','department_manager') OR employee_id IS NOT NULL)`);
    return result.rows.map((row)=>({id:row.id,email:row.email,displayName:row.display_name,role:row.role,
      employeeId:row.employee_id,emailConfirmedAt:row.email_confirmed_at}));
  }

  async generateDue():Promise<number> {
    if(!getConfig().backgroundJobsEnabled||this.generating)return 0;
    this.generating=true;let created=0;
    const client=await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const locked=await client.query<{locked:boolean}>('SELECT pg_try_advisory_xact_lock(19802621) locked');
      if(!locked.rows[0]?.locked){await client.query('ROLLBACK');return 0;}
      const [reminders,recipients]=await Promise.all([this.reminders(client),this.recipients()]);
      const contexts=new Map<string,AccessContext>();
      for(const recipient of recipients)contexts.set(recipient.id,await this.access.context({id:recipient.id,email:recipient.email,
        displayName:recipient.displayName,role:recipient.role}));
      for(const reminder of reminders)for(const recipient of recipients){
        const self=recipient.employeeId===reminder.employeeId;
        const operational=recipient.role==='hr_admin'||recipient.role==='hr_specialist'||
          (recipient.role==='department_manager'&&reminder.type!=='document_expiring');
        if(!self&&!operational)continue;
        const context=contexts.get(recipient.id)!;
        if(!this.access.canView(context,reminder.category,reminder.positionIds))continue;
        const key=`${reminder.type}:${reminder.objectId}:${reminder.thresholdDays}:${reminder.dueOn}`;
        const copy=this.copy(reminder);const notificationId=randomUUID();
        const inserted=await client.query<{id:string}>(`INSERT INTO notifications
          (id,user_id,type,title,body,href,object_type,object_id,employee_id,threshold_days,due_on,idempotency_key)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
          ON CONFLICT (user_id,idempotency_key) DO NOTHING RETURNING id`,[notificationId,recipient.id,reminder.type,
          copy.title,copy.body,`/employees/${reminder.employeeId}`,reminder.objectType,reminder.objectId,reminder.employeeId,
          reminder.thresholdDays,reminder.dueOn,key]);
        if(!inserted.rowCount)continue;
        created++;
        if(recipient.emailConfirmedAt)await client.query(`INSERT INTO notification_email_outbox
          (id,notification_id,recipient_email,subject,body) VALUES ($1,$2,$3,$4,$5)`,[randomUUID(),notificationId,
          recipient.email,'Новое уведомление TTL HR',`В TTL HR появилось новое уведомление: ${getConfig().appOrigin}/notifications`]);
      }
      await client.query('COMMIT');return created;
    } catch(error){await client.query('ROLLBACK');throw error;}
    finally{client.release();this.generating=false;}
  }

  private async visibleRows(user:AuthUser,filter:'all'|'unread',id?:string):Promise<ScopedNotificationRow[]> {
    const result=await this.db.pool.query<ScopedNotificationRow>(`SELECT n.id,n.type,n.title,n.body,n.href,n.employee_id,
      n.threshold_days,n.due_on::text,n.read_at,n.created_at,n.object_type,e.status employee_status,
      coalesce(array_agg(DISTINCT a.position_id) FILTER (WHERE a.position_id IS NOT NULL),'{}') position_ids
      FROM notifications n JOIN employees e ON e.id=n.employee_id
      LEFT JOIN appointments a ON a.employee_id=e.id
        AND (a.status='active' OR (e.status='terminated' AND a.status='ended'))
      WHERE n.user_id=$1 AND ($2='all' OR n.read_at IS NULL) AND ($3::uuid IS NULL OR n.id=$3)
      GROUP BY n.id,e.status ORDER BY n.created_at DESC,n.id DESC`,[user.id,filter,id??null]);
    const context=await this.access.context(user);
    return result.rows.filter((row)=>this.access.canView(context,row.object_type==='document'?'sensitive':'work',
      row.position_ids,false,!(user.role==='department_manager'&&row.employee_status==='terminated')));
  }

  async list(user:AuthUser,filter:'all'|'unread',limit:number):Promise<{items:Notification[]}> {
    return {items:(await this.visibleRows(user,filter)).slice(0,limit).map(publicNotification)};
  }
  async unreadCount(user:AuthUser):Promise<{count:number}> {
    return {count:(await this.visibleRows(user,'unread')).length};
  }
  async read(id:string,user:AuthUser):Promise<Notification> {
    if(!(await this.visibleRows(user,'all',id)).length)throw new NotFoundException('Уведомление не найдено');
    const result=await this.db.pool.query<NotificationRow>(`UPDATE notifications SET read_at=coalesce(read_at,now())
      WHERE id=$1 AND user_id=$2 RETURNING id,type,title,body,href,employee_id,threshold_days,due_on::text,read_at,created_at`,[id,user.id]);
    if(!result.rowCount)throw new NotFoundException('Уведомление не найдено');
    return publicNotification(result.rows[0]!);
  }
  async readAll(user:AuthUser):Promise<{count:number}> {
    const ids=(await this.visibleRows(user,'unread')).map((row)=>row.id);
    if(!ids.length)return {count:0};
    const result=await this.db.pool.query(`UPDATE notifications SET read_at=now()
      WHERE user_id=$1 AND id=ANY($2::uuid[]) AND read_at IS NULL`,[user.id,ids]);
    return {count:result.rowCount ?? 0};
  }
}
