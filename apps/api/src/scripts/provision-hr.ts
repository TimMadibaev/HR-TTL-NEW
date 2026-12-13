import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import * as argon2 from 'argon2';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { encryptSecret, newTotpSecret, verifyTotp } from '../auth/crypto';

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
      const input = chunk.toString('utf8');
      for (const char of input) {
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
  if (config.appEnv !== 'local') throw new Error('Role provisioning is local-only until account management is available');
  const role=process.argv[2] ?? 'hr_specialist';
  if (!['hr_specialist','hr_admin','general_director','department_manager'].includes(role)) throw new Error('Unsupported role');
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Run in a private interactive terminal');
  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    const io = createInterface({ input: stdin, output: stdout });
    const email = (await io.question(`${role} work email: `)).trim().toLowerCase();
    const displayName = (await io.question('Display name: ')).trim();
    const employeeId = role==='department_manager'
      ? (await io.question('Existing employee UUID for this manager: ')).trim()
      : null;
    io.close();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !displayName || displayName.length > 200) {
      throw new Error('Invalid email or display name');
    }
    if(employeeId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(employeeId))
      throw new Error('Manager employee UUID is invalid');
    const password = await hiddenPassword('New password (minimum 12 characters, hidden): ');
    const confirmation = await hiddenPassword('Repeat password (hidden): ');
    if (password.length < 12 || password.length > 1024 || password !== confirmation) {
      throw new Error('Password too short, too long, or confirmation mismatch');
    }
    const secret = newTotpSecret();
    const uri = new URL(`otpauth://totp/${encodeURIComponent(`TTL HR:${email}`)}`);
    uri.searchParams.set('secret', secret);
    uri.searchParams.set('issuer', 'TTL HR');
    uri.searchParams.set('algorithm', 'SHA1');
    uri.searchParams.set('digits', '6');
    uri.searchParams.set('period', '30');
    stdout.write('\nAdd the account to your authenticator using this one-time URI:\n');
    stdout.write(`${uri.toString()}\n\n`);
    const codePrompt = createInterface({ input: stdin, output: stdout });
    const code = (await codePrompt.question('Current six-digit code: ')).trim();
    codePrompt.close();
    if (!verifyTotp(secret, code)) throw new Error('Authenticator code did not match; no account was created');

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1,
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(19802611)');
      const recheck = await client.query('SELECT 1 FROM users WHERE lower(email)=$1', [email]);
      if (recheck.rowCount) throw new Error('Email already exists');
      if(employeeId){
        const employee=await client.query(`SELECT 1 FROM employees e WHERE e.id=$1 AND e.status<>'terminated'
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.employee_id=e.id)`,[employeeId]);
        if(!employee.rowCount)throw new Error('Employee does not exist, is terminated, or already has an account');
      }
      const userId = randomUUID();
      await client.query(
        `INSERT INTO users (id, email, display_name, role, password_hash, totp_secret_ciphertext,employee_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [userId,email,displayName,role,passwordHash,encryptSecret(secret,config.mfaKey),employeeId],
      );
      await client.query('INSERT INTO auth_audit_events (user_id, event_type) VALUES ($1, $2)',
        [userId, role==='hr_specialist'?'hr_user_created':'privileged_user_created']);
      await client.query('COMMIT');
      stdout.write(`${role} account created. Sign in with your password and authenticator.\n`);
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
  stderr.write(`Role provisioning failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
