import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { managedUserMutationSchema, managedUsersSchema, type CreateManagedUser, type ManagedUser, type ResetManagedUserPassword, type UpdateManagedUser } from '@ttl-hr/contracts';
import { DatabaseService } from '../database.service';
import { encryptSecret, newTotpSecret } from '../auth/crypto';
import { getConfig } from '../config';

type ManagedUserRow = {
  id: string; email: string; display_name: string; role: ManagedUser['role']; active: boolean;
  totp_enabled: boolean; employee_id: string | null; employee_name: string | null; created_at: string;
};

function setupUri(email: string, secret: string): string {
  const uri = new URL(`otpauth://totp/${encodeURIComponent(`TTL HR:${email}`)}`);
  uri.searchParams.set('secret', secret);
  uri.searchParams.set('issuer', 'TTL HR');
  uri.searchParams.set('algorithm', 'SHA1');
  uri.searchParams.set('digits', '6');
  uri.searchParams.set('period', '30');
  return uri.toString();
}

function publicUser(row: ManagedUserRow, uri: string | null = null): ManagedUser & { setupUri: string | null } {
  return managedUserMutationSchema.parse({
    id: row.id, email: row.email, displayName: row.display_name, role: row.role, active: row.active,
    totpEnabled: row.totp_enabled, employeeId: row.employee_id, employeeName: row.employee_name,
    createdAt: new Date(row.created_at).toISOString(), setupUri: uri,
  });
}

const userQuery = `SELECT u.id,u.email,u.display_name,u.role,u.active,u.totp_enabled,u.employee_id,
  concat_ws(' ',e.last_name,e.first_name,e.middle_name) AS employee_name,u.created_at::text AS created_at
  FROM users u LEFT JOIN employees e ON e.id=u.employee_id`;

@Injectable()
export class UserManagementService {
  private readonly config = getConfig();

  constructor(private readonly db: DatabaseService) {}

  async list(): Promise<{ items: ManagedUser[] }> {
    const result = await this.db.pool.query<ManagedUserRow>(`${userQuery} ORDER BY u.active DESC,u.display_name,u.email`);
    return managedUsersSchema.parse({ items: result.rows.map((row) => publicUser(row)) });
  }

  async create(input: CreateManagedUser, actorId: string): Promise<ManagedUser & { setupUri: string | null }> {
    const email = input.email.toLowerCase().trim();
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802611)');
      const duplicate = await client.query('SELECT 1 FROM users WHERE lower(email)=$1', [email]);
      if (duplicate.rowCount) throw new ConflictException('Пользователь с таким email уже существует');
      await this.assertEmployeeAvailable(client, input.employeeId ?? null, null);
      const secret = newTotpSecret();
      const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
      const id = randomUUID();
      await client.query(
        `INSERT INTO users (id,email,display_name,role,password_hash,totp_secret_ciphertext,totp_enabled,employee_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, email, input.displayName.trim(), input.role, passwordHash, encryptSecret(secret, this.config.mfaKey), input.totpEnabled, input.employeeId ?? null],
      );
      const row = await client.query<ManagedUserRow>(`${userQuery} WHERE u.id=$1`, [id]);
      await client.query(`INSERT INTO access_audit_events(actor_id,event_type,subject_id,reason)
        VALUES ($1,'user_account_created',$2,$3)`, [actorId, id, 'Создана учётная запись пользователя']);
      await client.query('COMMIT');
      return publicUser(row.rows[0]!, input.totpEnabled ? setupUri(email, secret) : null);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  async update(id: string, input: UpdateManagedUser, actorId: string): Promise<ManagedUser & { setupUri: string | null }> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const currentResult = await client.query<ManagedUserRow & { totp_secret_ciphertext: string; totp_last_step: string | null }>(
        `${userQuery.replace('u.created_at::text AS created_at', 'u.created_at::text AS created_at,u.totp_secret_ciphertext,u.totp_last_step::text')} WHERE u.id=$1 FOR UPDATE OF u`, [id]);
      const current = currentResult.rows[0];
      if (!current) throw new NotFoundException('Пользователь не найден');
      const nextEmail = input.email?.toLowerCase().trim() ?? current.email;
      const nextDisplayName = input.displayName?.trim() ?? current.display_name;
      const nextRole = input.role ?? current.role;
      const nextEmployeeId = Object.prototype.hasOwnProperty.call(input, 'employeeId') ? input.employeeId ?? null : current.employee_id;
      const nextActive = input.active ?? current.active;
      const nextTotpEnabled = input.totpEnabled ?? current.totp_enabled;
      if (id === actorId && (!nextActive || nextRole !== 'platform_admin')) {
        throw new ForbiddenException('Нельзя отключить или понизить роль текущего администратора');
      }
      if (nextRole !== current.role || !nextActive && current.active) await this.assertNotLastAdmin(client, id, nextRole, nextActive);
      await this.assertEmployeeAvailable(client, nextEmployeeId, id);
      const duplicate = await client.query('SELECT 1 FROM users WHERE lower(email)=$1 AND id<>$2', [nextEmail, id]);
      if (duplicate.rowCount) throw new ConflictException('Пользователь с таким email уже существует');
      const enablingMfa = nextTotpEnabled && !current.totp_enabled;
      const secret = enablingMfa ? newTotpSecret() : null;
      await client.query(
        `UPDATE users SET email=$2,display_name=$3,role=$4,employee_id=$5,active=$6,totp_enabled=$7,
          totp_secret_ciphertext=COALESCE($8,totp_secret_ciphertext),totp_last_step=$9 WHERE id=$1`,
        [id, nextEmail, nextDisplayName, nextRole, nextEmployeeId, nextActive, nextTotpEnabled, secret ? encryptSecret(secret, this.config.mfaKey) : null,
          enablingMfa || !nextTotpEnabled ? null : current.totp_last_step],
      );
      // When the administrator changes only their own MFA setting, keep the
      // freshly re-authenticated session alive so the UI can finish the edit.
      // Other account/security changes still invalidate the affected account's sessions.
      const invalidateSessions = id !== actorId && (!nextActive || nextRole !== current.role || nextTotpEnabled !== current.totp_enabled);
      if (invalidateSessions) {
        await client.query('DELETE FROM sessions WHERE user_id=$1', [id]);
      }
      const events: Array<[string, string]> = [];
      if (nextActive !== current.active) events.push(['user_status_changed', nextActive ? 'Учётная запись включена' : 'Учётная запись отключена']);
      if (nextTotpEnabled !== current.totp_enabled) events.push(['user_mfa_changed', nextTotpEnabled ? 'Двухфакторная аутентификация включена' : 'Двухфакторная аутентификация отключена']);
      if (nextEmail !== current.email || nextDisplayName !== current.display_name || nextRole !== current.role || nextEmployeeId !== current.employee_id) events.push(['user_account_updated', 'Профиль учётной записи изменён']);
      for (const [event, reason] of events) await client.query(`INSERT INTO access_audit_events(actor_id,event_type,subject_id,reason) VALUES ($1,$2,$3,$4)`, [actorId, event, id, reason]);
      const updated = await client.query<ManagedUserRow>(`${userQuery} WHERE u.id=$1`, [id]);
      await client.query('COMMIT');
      return publicUser(updated.rows[0]!, enablingMfa && secret ? setupUri(nextEmail, secret) : null);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  async resetPassword(id: string, input: ResetManagedUserPassword, actorId: string): Promise<void> {
    if (id === actorId) throw new ForbiddenException('Для смены собственного пароля используйте отдельный защищённый процесс');
    const hash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1 });
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query('UPDATE users SET password_hash=$2 WHERE id=$1 AND active=true RETURNING id', [id, hash]);
      if (!result.rowCount) throw new NotFoundException('Активный пользователь не найден');
      await client.query('DELETE FROM sessions WHERE user_id=$1', [id]);
      await client.query(`INSERT INTO access_audit_events(actor_id,event_type,subject_id,reason)
        VALUES ($1,'user_password_reset',$2,$3)`, [actorId, id, 'Пароль сброшен администратором']);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  private async assertEmployeeAvailable(client: import('pg').PoolClient, employeeId: string | null, currentUserId: string | null): Promise<void> {
    if (!employeeId) return;
    const employee = await client.query<{ status: string }>('SELECT status FROM employees WHERE id=$1', [employeeId]);
    if (!employee.rowCount || employee.rows[0]!.status === 'terminated') throw new BadRequestException('Выберите действующего сотрудника');
    const account = await client.query('SELECT 1 FROM users WHERE employee_id=$1 AND active=true AND ($2::uuid IS NULL OR id<>$2)', [employeeId, currentUserId]);
    if (account.rowCount) throw new ConflictException('У этого сотрудника уже есть активная учётная запись');
  }

  private async assertNotLastAdmin(client: import('pg').PoolClient, id: string, nextRole: ManagedUser['role'], nextActive: boolean): Promise<void> {
    const target = await client.query<{ role: ManagedUser['role']; active: boolean }>('SELECT role,active FROM users WHERE id=$1', [id]);
    const wasAdmin = target.rows[0]?.role === 'platform_admin' && target.rows[0]?.active;
    const remainsAdmin = nextRole === 'platform_admin' && nextActive;
    if (wasAdmin && !remainsAdmin) {
      const count = await client.query<{ count: string }>("SELECT count(*)::text AS count FROM users WHERE role='platform_admin' AND active=true AND id<>$1", [id]);
      if (Number(count.rows[0]?.count ?? 0) < 1) throw new ForbiddenException('Нельзя оставить систему без активного администратора');
    }
  }
}
