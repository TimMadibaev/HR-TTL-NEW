import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { organizationTreeSchema } from '@ttl-hr/contracts';
import { AppModule } from '../app.module';
import { getConfig } from '../config';
import { encryptSecret, newTotpSecret, totp } from './crypto';

test('real login, MFA replay prevention, session, CSRF, and protected organization route', async (context) => {
  const config = getConfig();
  const dbHost = new URL(config.databaseUrl).hostname;
  if (config.appEnv !== 'local' || !['localhost', '127.0.0.1', '[::1]'].includes(dbHost)) {
    context.skip('Integration test requires a local development PostgreSQL');
    return;
  }
  const pool = new Pool({ connectionString: config.databaseUrl });
  const userId = randomUUID();
  const email = `test-${userId}@example.invalid`;
  const password = randomBytes(32).toString('hex');
  const secret = newTotpSecret();
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2 });
  let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
  try {
    await pool.query(
      `INSERT INTO users (id, email, display_name, role, password_hash, totp_secret_ciphertext)
       VALUES ($1, $2, $3, 'platform_admin', $4, $5)`,
      [userId, email, 'API integration test', passwordHash, encryptSecret(secret, config.mfaKey)],
    );
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const orgUrl = `${base}/api/v1/organization/tree`;
    const loginUrl = `${base}/api/v1/auth/login`;
    const sessionUrl = `${base}/api/v1/auth/session`;
    const logoutUrl = `${base}/api/v1/auth/logout`;

    assert.equal((await fetch(orgUrl)).status, 401);
    const wrongPassword = await fetch(loginUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.appOrigin },
      body: JSON.stringify({ email, password: 'wrong password', totpCode: totp(secret) }),
    });
    assert.equal(wrongPassword.status, 401);
    const code = totp(secret);
    const wrongCode = [totp(secret, Date.now() - 30_000), code, totp(secret, Date.now() + 30_000)].includes('000000')
      ? '999999' : '000000';
    const invalid = await fetch(loginUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.appOrigin },
      body: JSON.stringify({ email, password, totpCode: wrongCode }),
    });
    assert.equal(invalid.status, 401);

    const validCode = totp(secret);
    const valid = await fetch(loginUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.appOrigin },
      body: JSON.stringify({ email, password, totpCode: validCode }),
    });
    assert.equal(valid.status, 200);
    const cookie = valid.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    assert.ok(cookie.startsWith('ttl_hr_session='));
    const loginBody = await valid.json() as { csrfToken: string; user: { id: string } };
    assert.equal(loginBody.user.id, userId);
    assert.match(loginBody.csrfToken, /^[a-f0-9]{64}$/);

    const replay = await fetch(loginUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.appOrigin },
      body: JSON.stringify({ email, password, totpCode: validCode }),
    });
    assert.equal(replay.status, 401);

    const session = await fetch(sessionUrl, { headers: { Cookie: cookie } });
    assert.equal(session.status, 200);
    const organization = await fetch(orgUrl, { headers: { Cookie: cookie } });
    assert.equal(organization.status, 200);
    organizationTreeSchema.parse(await organization.json());

    await pool.query("UPDATE users SET role='hr_specialist' WHERE id=$1", [userId]);
    const roleChanged = await fetch(sessionUrl, { headers: { Cookie: cookie } });
    assert.equal(roleChanged.status, 200);
    assert.equal(((await roleChanged.json()) as { user: { role: string } }).user.role, 'hr_specialist');

    await pool.query('UPDATE users SET active=false WHERE id=$1', [userId]);
    assert.equal((await fetch(sessionUrl, { headers: { Cookie: cookie } })).status, 401);
    const disabledLogin = await fetch(loginUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: config.appOrigin },
      body: JSON.stringify({ email, password, totpCode: totp(secret, Date.now() + 30_000) }),
    });
    assert.equal(disabledLogin.status, 401);
    await pool.query("UPDATE users SET active=true,role='platform_admin' WHERE id=$1", [userId]);

    const forgedLogout = await fetch(logoutUrl, {
      method: 'POST', headers: { Cookie: cookie, Origin: config.appOrigin },
    });
    assert.equal(forgedLogout.status, 401);
    const logout = await fetch(logoutUrl, {
      method: 'POST', headers: { Cookie: cookie, Origin: config.appOrigin, 'X-CSRF-Token': loginBody.csrfToken },
    });
    assert.equal(logout.status, 204);
    assert.equal((await fetch(sessionUrl, { headers: { Cookie: cookie } })).status, 401);
  } finally {
    await app?.close();
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    await pool.query('DELETE FROM login_failures WHERE email = $1', [email]);
    await pool.end();
  }
});
