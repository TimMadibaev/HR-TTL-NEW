import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { getConfig } from '../config';
import {
  decryptSecret, encryptSecret, matchingTotpStep, newTotpSecret,
} from '../auth/crypto';

async function hiddenValue(label: string): Promise<string> {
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
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Run in a private interactive terminal');

  const emailPrompt = createInterface({ input: stdin, output: stdout });
  const email = (await emailPrompt.question('Account email: ')).trim().toLowerCase();
  emailPrompt.close();
  const password = await hiddenValue('Current password (hidden): ');

  const currentCodePrompt = createInterface({ input: stdin, output: stdout });
  const currentCode = (await currentCodePrompt.question('Current six-digit authenticator code: ')).trim();
  currentCodePrompt.close();

  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    const result = await pool.query<{
      id: string;
      password_hash: string;
      totp_secret_ciphertext: string;
      totp_last_step: string | null;
    }>(
      `SELECT id, password_hash, totp_secret_ciphertext, totp_last_step::text
       FROM users WHERE lower(email)=$1 AND active=true`,
      [email],
    );
    const user = result.rows[0];
    if (!user || !(await argon2.verify(user.password_hash, password))) {
      throw new Error('Account credentials did not match');
    }
    const currentStep = matchingTotpStep(
      decryptSecret(user.totp_secret_ciphertext, config.mfaKey), currentCode,
    );
    const lastStep = user.totp_last_step === null ? null : Number(user.totp_last_step);
    if (currentStep === null || (lastStep !== null && currentStep <= lastStep)) {
      throw new Error('Authenticator code did not match or was already used');
    }

    const newSecret = newTotpSecret();
    const uri = new URL(`otpauth://totp/${encodeURIComponent(`TTL HR:${email}`)}`);
    uri.searchParams.set('secret', newSecret);
    uri.searchParams.set('issuer', 'TTL HR');
    uri.searchParams.set('algorithm', 'SHA1');
    uri.searchParams.set('digits', '6');
    uri.searchParams.set('period', '30');
    stdout.write('\nReplace the account in your authenticator using this one-time URI:\n');
    stdout.write(`${uri.toString()}\n\n`);

    const newCodePrompt = createInterface({ input: stdin, output: stdout });
    const newCode = (await newCodePrompt.question('New authenticator six-digit code: ')).trim();
    newCodePrompt.close();
    const newStep = matchingTotpStep(newSecret, newCode);
    if (newStep === null) throw new Error('New authenticator code did not match; MFA was not changed');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802611)');
      const updated = await client.query(
        `UPDATE users SET totp_secret_ciphertext=$2, totp_last_step=$3
         WHERE id=$1 AND active=true`,
        [user.id, encryptSecret(newSecret, config.mfaKey), newStep],
      );
      if (updated.rowCount !== 1) throw new Error('Active account was not found');
      await client.query('DELETE FROM sessions WHERE user_id=$1', [user.id]);
      await client.query('DELETE FROM login_failures WHERE lower(email)=$1', [email]);
      await client.query('DELETE FROM reauth_failures WHERE user_id=$1', [user.id]);
      await client.query(
        'INSERT INTO auth_audit_events (user_id, event_type) VALUES ($1, $2)',
        [user.id, 'mfa_rotated'],
      );
      await client.query('COMMIT');
      stdout.write('Authenticator replaced and existing sessions revoked.\n');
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
  stderr.write(`MFA rotation failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
