import { execFileSync } from 'node:child_process';

const composeArgs = [
  'compose',
  '--env-file', '.env',
  '-f', 'infra/compose/local.yml',
  '-f', 'infra/compose/docker-desktop.yml',
  '--profile', 'documents',
];
const expectedServices = ['postgres', 'redis', 'clamav', 'api', 'worker', 'web'];

function docker(args) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const configuredServices = docker([...composeArgs, 'config', '--services']).split(/\r?\n/);
if (configuredServices.includes('documents-init')) {
  throw new Error('Root documents-init service must not be present.');
}

for (const service of expectedServices) {
  if (!configuredServices.includes(service)) throw new Error(`Missing service: ${service}`);

  const containerId = docker([...composeArgs, 'ps', '-q', service]);
  if (!containerId) throw new Error(`Service is not running: ${service}`);

  const details = JSON.parse(docker(['inspect', containerId]))[0];
  const user = String(details.Config.User ?? '').trim().toLowerCase();
  const numericUser = user.split(':', 1)[0];
  if (!user || user === 'root' || numericUser === '0') {
    throw new Error(`${service} runs as root (${user || 'implicit root'}).`);
  }
  if (!details.Config.Healthcheck) throw new Error(`${service} has no healthcheck.`);
  if (details.State?.Health?.Status !== 'healthy') {
    throw new Error(`${service} is not healthy (${details.State?.Health?.Status ?? 'missing'}).`);
  }
}

docker([...composeArgs, 'exec', '-T', 'api', 'sh', '-lc',
  'test -w /data/documents && test -w /data/documents/exports']);

console.log('Docker runtime gate passed: 6/6 services are non-root, healthy, and document storage is writable.');
