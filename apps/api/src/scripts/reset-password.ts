import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { decryptSecret, matchingTotpStep } from '../auth/crypto';

async function hiddenPassword(label: string): Promise<string> {
  if (!stdin.isTTY || !stdin.setRawMode) throw new Error('An interactive terminal is required');
  stdout.write(label);
  return new Promise<string>((resolve, reject) => {
    let value = '';
    const finish = (error?: Error) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error); else resolve(value);
    };
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003') return finish(new Error('Cancelled'));
        if (char === '\u0008' || char === '\u007f') value = value.slice(0, -1);
        else if (char >= ' ') value += char;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const config = getConfig();
  if (config.appEnv !== 'local') throw new Error('Password reset CLI is available only in the local environment');
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Run in a private interactive terminal');

  const io = createInterface({ input: stdin, output: stdout });
  const email = (await io.question('Account email: ')).trim().toLowerCase();
  const code = (await io.question('Current six-digit authenticator code: ')).trim();
  io.close();

  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    const result = await pool.query<{
      id: string;
      totp_secret_ciphertext: string;
      totp_last_step: string | null;
    }>(
      `SELECT id, totp_secret_ciphertext, totp_last_step::text
       FROM users WHERE lower(email)=$1 AND active=true`,
      [email],
    );
    const user = result.rows[0];
    if (!user) throw new Error('Active account was not found');

    const step = matchingTotpStep(decryptSecret(user.totp_secret_ciphertext, config.mfaKey), code);
    const lastStep = user.totp_last_step === null ? null : Number(user.totp_last_step);
    if (step === null || (lastStep !== null && step <= lastStep)) {
      throw new Error('Authenticator code did not match or was already used');
    }

    const password = await hiddenPassword('New password (minimum 12 characters, hidden): ');
    const confirmation = await hiddenPassword('Repeat password (hidden): ');
    if (password.length < 12 || password.length > 1024 || password !== confirmation) {
      throw new Error('Password too short, too long, or confirmation mismatch');
    }

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1,
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802611)');
      await client.query(
        'UPDATE users SET password_hash=$2, totp_last_step=$3 WHERE id=$1 AND active=true',
        [user.id, passwordHash, step],
      );
      await client.query('DELETE FROM sessions WHERE user_id=$1', [user.id]);
      await client.query('DELETE FROM login_failures WHERE lower(email)=$1', [email]);
      await client.query('DELETE FROM reauth_failures WHERE user_id=$1', [user.id]);
      await client.query(
        'INSERT INTO auth_audit_events (user_id, event_type) VALUES ($1, $2)',
        [user.id, 'password_reset_local'],
      );
      await client.query('COMMIT');
      stdout.write('Password changed. Wait for the authenticator code to change, then sign in.\n');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  stderr.write(`Password reset failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
