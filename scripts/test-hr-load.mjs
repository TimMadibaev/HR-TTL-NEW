import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = 'ttl-hr-load-' + randomBytes(6).toString('hex');
const origin = 'http://localhost:53101';
const users = 100;
const profiles = 5000;
const rounds = 5;
const periodMs = 12_000;
const env = {
  ...process.env,
  TTL_HR_ROLLBACK_IMAGE: 'ttl-hr-app:local',
  TTL_HR_DRILL_PORT: '0',
  TTL_HR_DRILL_ORIGIN: origin,
};
const reportDir = new URL('../artifacts/load-test/', import.meta.url);

function docker(args, input) {
  const result = spawnSync('docker', args, { cwd: root, encoding: 'utf8', windowsHide: true, env, input, timeout: 180_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Docker ${args[0]} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

if (env.DOCKER_HOST || env.DOCKER_CONTEXT) throw new Error('Run using the selected local Docker context.');
const context = docker(['context', 'show']);
const endpoint = docker(['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}']);
if (!/^(npipe|unix):\/\//.test(endpoint)) throw new Error('The load test requires a local Docker engine.');
const compose = ['--context', context, 'compose', '--project-name', project, '--file', 'infra/compose/rollback-drill.yml'];
const sql = (input) => docker([...compose, 'exec', '-T', 'postgres', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'ttl_hr', '-d', 'ttl_hr'], input);

const samples = {
  list: { limitMs: 2000, elapsed: [], statuses: {}, invalid: 0 },
  card: { limitMs: 2000, elapsed: [], statuses: {}, invalid: 0 },
  save: { limitMs: 1000, elapsed: [], statuses: {}, invalid: 0 },
};
const validUuid = (value) => typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value);
const report = { startedAt: new Date().toISOString(), profiles, users, rounds, periodMs };
let base;

async function request(operation, path, session, expectedStatus, verify, init = {}) {
  const sample = samples[operation];
  const start = performance.now();
  let status = 'network';
  let passed = false;
  try {
    const response = await fetch(base + '/api/v1' + path, {
      ...init, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Cookie: 'ttl_hr_session=' + session.token, ...init.headers },
    });
    status = response.status;
    const body = await response.json();
    passed = status === expectedStatus && verify(body);
  } catch {
    // Transport errors and invalid JSON count as failed samples.
  }
  sample.elapsed.push(performance.now() - start);
  sample.statuses[status] = (sample.statuses[status] ?? 0) + 1;
  if (!passed) sample.invalid++;
}

try {
  report.imageId = docker(['--context', context, 'image', 'inspect', env.TTL_HR_ROLLBACK_IMAGE, '--format', '{{.Id}}']);
  console.log('Preparing an isolated stack and applying migrations.');
  docker([...compose, '--profile', 'tools', 'run', '--rm', 'volume-tools', '-ec',
    'head -c 48 /dev/urandom | base64 > /secrets/database_password && cp /secrets/database_password /secrets/database_password_app && for key in mfa_encryption_key pii_encryption_key csrf_secret; do head -c 32 /dev/urandom | base64 > /secrets/$key; done && chown 70:70 /secrets/database_password && chown 1000:1000 /secrets/database_password_app /secrets/*_key /secrets/csrf_secret /documents && chmod 400 /secrets/*',
  ]);
  docker([...compose, 'up', '-d', '--wait', '--wait-timeout', '120', 'postgres', 'redis', 'api', 'worker', 'web']);
  const binding = docker([...compose, 'port', 'web', '3000']);
  if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error('Expected a loopback-only HTTP endpoint.');
  base = 'http://' + binding;
  report.migration = sql('SELECT max(version) FROM schema_migrations;');

  const sessions = Array.from({ length: users }, () => ({
    id: randomUUID(), token: randomBytes(32).toString('hex'),
  }));
  const userRows = sessions.map(({ id }) => `('${id}','${id}@example.invalid','Load test HR','hr_specialist','fixture-only','fixture-only')`);
  const sessionRows = sessions.map(({ id, token }) => {
    const hash = createHash('sha256').update(token).digest('hex');
    return `('${hash}','${id}',now()+interval '1 hour')`;
  });
  const employeeIds = sql(`
    BEGIN;
    INSERT INTO users(id,email,display_name,role,password_hash,totp_secret_ciphertext)
      VALUES ${userRows.join(',')};
    INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ${sessionRows.join(',')};
    CREATE TEMP TABLE fixture AS
      SELECT n, gen_random_uuid() employee_id, gen_random_uuid() draft_id FROM generate_series(1,${profiles}) n;
    INSERT INTO employees(id,last_name,first_name,birth_date,name_key,status,created_by)
      SELECT employee_id,'Load profile '||n,'Synthetic','1990-01-01','load profile '||n,'active','${sessions[0].id}' FROM fixture;
    INSERT INTO personnel_change_drafts(id,employee_id,type,status,basis,snapshot_version,created_by,effective_date,effective_at)
      SELECT draft_id,employee_id,'hire','applied','Load setup','2026-05-19','${sessions[0].id}',current_date,now() FROM fixture;
    INSERT INTO appointments(id,employee_id,draft_id,kind,position_id,position_name,snapshot_version,fte,effective_from,status,created_by)
      SELECT gen_random_uuid(),employee_id,draft_id,'primary','first-deputy','Load fixture','2026-05-19',1,current_date,'active','${sessions[0].id}' FROM fixture;
    SELECT employee_id FROM fixture ORDER BY n;
    COMMIT;
    ANALYZE employees;
    ANALYZE appointments;
    ANALYZE personnel_change_drafts;
  `).split(/\r?\n/);
  if (employeeIds.length !== profiles || !employeeIds.every(validUuid)) throw new Error('Invalid fixture size or IDs.');

  await Promise.all(sessions.map(async (session) => {
    const response = await fetch(base + '/api/v1/auth/session', {
      headers: { Cookie: 'ttl_hr_session=' + session.token }, signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('Could not initialize all HR sessions.');
    const body = await response.json();
    if (body.user?.id !== session.id || !/^[\da-f]{64}$/.test(body.csrfToken)) throw new Error('Invalid session response.');
    session.csrf = body.csrfToken;
  }));
  const effectiveFrom = sql("SELECT (now() AT TIME ZONE 'Asia/Dushanbe')::date+1;");
  console.log(`Measuring ${profiles} active profiles with ${users} concurrent HR sessions.`);
  const start = performance.now();
  await Promise.all(sessions.map(async (session, index) => {
    for (let round = 0; round < rounds; round++) {
      const slot = round * periodMs + (index * periodMs / users);
      await sleep(Math.max(0, start + slot - performance.now()));
      const offset = ((index * 13 + round * 19) % 100) * 50;
      const employeeId = employeeIds[(index * 29 + round * 137) % profiles];
      await request('list', `/employees?limit=50&offset=${offset}`, session, 200,
        (body) => body.total >= profiles && body.offset === offset && body.items?.length === 50);
      await request('card', '/employees/' + employeeId, session, 200,
        (body) => body.employee?.id === employeeId && body.assignments?.length === 1);
      if (round === index % rounds) {
        await request('save', '/personnel-change-drafts', session, 201,
          (body) => validUuid(body.draftId) && validUuid(body.employeeId) && body.status === 'draft', {
            method: 'POST',
            headers: { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf },
            body: JSON.stringify({
              type: 'hire', employee: { lastName: 'Load draft ' + index, firstName: 'Synthetic', birthDate: '1990-01-02' },
              assignments: [{ kind: 'primary', positionId: 'first-deputy', fte: 1, effectiveFrom }],
              basis: 'Synthetic performance acceptance test',
            }),
          });
      }
    }
  }));
  report.persistedDrafts = Number(sql("SELECT count(*) FROM personnel_change_drafts WHERE basis='Synthetic performance acceptance test' AND status='draft';"));
  report.results = Object.fromEntries(Object.entries(samples).map(([name, sample]) => {
    const sorted = sample.elapsed.sort((a, b) => a - b);
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
    const expected = name === 'save' ? users : users * rounds;
    return [name, { requests: sorted.length, p95Ms: Number(p95.toFixed(2)), limitMs: sample.limitMs,
      statuses: sample.statuses, invalid: sample.invalid, passed: sorted.length === expected && sample.invalid === 0 && p95 <= sample.limitMs }];
  }));
  console.log(JSON.stringify(report.results, null, 2));
  if (report.persistedDrafts !== users || !Object.values(report.results).every((result) => result.passed)) {
    throw new Error('Load acceptance thresholds or data checks failed.');
  }
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.message;
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  try {
    docker([...compose, '--profile', 'tools', 'down', '--volumes']);
  } finally {
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(new URL('load-report.json', reportDir), JSON.stringify(report, null, 2) + '\n');
  }
}
