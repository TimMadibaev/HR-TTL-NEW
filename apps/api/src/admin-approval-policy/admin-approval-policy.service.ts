import { ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthUser } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';

@Injectable()
export class AdminApprovalPolicyService {
  constructor(private readonly db: DatabaseService) {}

  async enabled(): Promise<boolean> {
    const result = await this.db.pool.query<{enabled:boolean}>('SELECT enabled FROM admin_approval_policy WHERE id=true');
    return result.rows[0]?.enabled ?? false;
  }

  async canDecide(user: AuthUser): Promise<boolean> {
    return user.role === 'general_director' || (user.role === 'platform_admin' && await this.enabled());
  }

  async update(user: AuthUser, enabled: boolean): Promise<{enabled:boolean}> {
    if (user.role !== 'platform_admin') throw new ForbiddenException('Настройка доступна только системному администратору');
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query<{enabled:boolean}>('SELECT enabled FROM admin_approval_policy WHERE id=true FOR UPDATE');
      const previous = current.rows[0]?.enabled ?? false;
      if (previous !== enabled) {
        await client.query('UPDATE admin_approval_policy SET enabled=$1,updated_by=$2,updated_at=now() WHERE id=true',[enabled,user.id]);
        await client.query('INSERT INTO admin_approval_policy_events(actor_id,previous_enabled,enabled) VALUES ($1,$2,$3)',[user.id,previous,enabled]);
      }
      await client.query('COMMIT');
      return {enabled};
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
