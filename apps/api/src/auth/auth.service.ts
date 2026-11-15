import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { AuthSession, AuthUser, LoginRequest } from '@ttl-hr/contracts';
import type { PoolClient } from 'pg';
import { getConfig } from '../config';
import { DatabaseService } from '../database.service';
import { decryptSecret, matchingTotpStep } from './crypto';

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: AuthUser['role'];
  password_hash: string;
  totp_secret_ciphertext: string;
}

export interface AuthContext {
  user: AuthUser;
  rawToken: string;
}

const MAX_FAILURES = 10;

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function publicUser(row: UserRow): AuthUser {
  return { id: row.id, email: row.email, displayName: row.display_name, role: row.role };
}

@Injectable()
export class AuthService {
  private readonly config = getConfig();

  constructor(private readonly db: DatabaseService) {}

  async login(input: LoginRequest, ip: string): Promise<AuthContext> {
    const email = input.email.toLowerCase().trim();
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize attempts from one address so concurrent requests cannot bypass the counter.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`hr-login:${ip}`]);
      await client.query("DELETE FROM login_failures WHERE attempted_at <= now() - interval '15 minutes'");
      const failures = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM login_failures WHERE (email = $1 OR ip = $2) AND attempted_at > now() - interval '15 minutes'",
        [email, ip],
      );
      if (Number(failures.rows[0]?.count ?? 0) >= MAX_FAILURES) {
        await client.query('COMMIT');
        throw new HttpException('Слишком много попыток. Повторите через 15 минут.', 429);
      }
      const result = await client.query<UserRow>(
        'SELECT id, email, display_name, role, password_hash, totp_secret_ciphertext FROM users WHERE lower(email) = $1 AND active = true',
        [email],
      );
      const user = result.rows[0];
      const passwordOkay = user ? await argon2.verify(user.password_hash, input.password) : false;
      const totpStep = user && passwordOkay
        ? matchingTotpStep(decryptSecret(user.totp_secret_ciphertext, this.config.mfaKey), input.totpCode)
        : null;
      let mfaOkay = totpStep !== null;
      if (user && mfaOkay) {
        const consumed = await client.query(
          'UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)',
          [user.id, totpStep],
        );
        mfaOkay = consumed.rowCount === 1;
      }
      if (!user || !passwordOkay || !mfaOkay) {
        await client.query('INSERT INTO login_failures (email, ip) VALUES ($1, $2)', [email, ip]);
        await audit(client, null, 'login_failure', ip);
        await client.query('COMMIT');
        throw new UnauthorizedException('Неверные учётные данные или код подтверждения');
      }
      const rawToken = randomBytes(32).toString('hex');
      await client.query(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '12 hours')",
        [tokenHash(rawToken), user.id],
      );
      await client.query('DELETE FROM login_failures WHERE email = $1 AND ip = $2', [email, ip]);
      await audit(client, user.id, 'login_success', ip);
      await client.query('COMMIT');
      return { user: publicUser(user), rawToken };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* transaction may already be committed */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async session(rawToken: string | undefined): Promise<AuthContext> {
    if (!rawToken || !/^[a-f0-9]{64}$/.test(rawToken)) throw new UnauthorizedException();
    const result = await this.db.pool.query<UserRow>(
      `SELECT u.id, u.email, u.display_name, u.role, u.password_hash, u.totp_secret_ciphertext
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()
         AND s.last_seen_at > now() - interval '30 minutes' AND u.active = true`,
      [tokenHash(rawToken)],
    );
    const user = result.rows[0];
    if (!user) throw new UnauthorizedException();
    await this.db.pool.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [tokenHash(rawToken)]);
    return { user: publicUser(user), rawToken };
  }

  csrfToken(rawToken: string): string {
    return createHmac('sha256', this.config.csrfKey).update(`csrf:${rawToken}`).digest('hex');
  }

  verifyCsrf(rawToken: string, candidate: unknown): boolean {
    if (typeof candidate !== 'string' || !/^[a-f0-9]{64}$/.test(candidate)) return false;
    return timingSafeEqual(Buffer.from(candidate), Buffer.from(this.csrfToken(rawToken)));
  }

  response(context: AuthContext): AuthSession {
    return { user: context.user, csrfToken: this.csrfToken(context.rawToken) };
  }

  async logout(context: AuthContext, ip: string): Promise<void> {
    await this.db.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(context.rawToken)]);
    await this.db.pool.query(
      'INSERT INTO auth_audit_events (user_id, event_type, ip) VALUES ($1, $2, $3)',
      [context.user.id, 'logout', ip],
    );
  }
}

async function audit(client: PoolClient, userId: string | null, type: string, ip: string): Promise<void> {
  await client.query(
    'INSERT INTO auth_audit_events (user_id, event_type, ip) VALUES ($1, $2, $3)',
    [userId, type, ip],
  );
}
