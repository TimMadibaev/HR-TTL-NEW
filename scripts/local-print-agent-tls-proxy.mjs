import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const host = '127.0.0.1';
const port = Number(required('TTL_E2E_TLS_PORT'));
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('TTL_E2E_TLS_PORT is invalid');
const upstream = new URL(required('TTL_E2E_UPSTREAM_ORIGIN'));
if (upstream.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(upstream.hostname)) {
  throw new Error('TTL_E2E_UPSTREAM_ORIGIN must be a local HTTP origin');
}

const allowedPath = /^\/api\/v1\/print-agent\/jobs(?:\/next|\/[0-9a-f-]+\/(?:rendering|result))$/;
const server = https.createServer({
  cert: readFileSync(required('TTL_E2E_SERVER_CERT')),
  key: readFileSync(required('TTL_E2E_SERVER_KEY')),
  ca: readFileSync(required('TTL_E2E_CA_CERT')),
  minVersion: 'TLSv1.2',
  requestCert: true,
  rejectUnauthorized: true,
}, (request, response) => {
  const requestUrl = new URL(request.url ?? '/', upstream);
  if (!allowedPath.test(requestUrl.pathname) || !['GET', 'POST'].includes(request.method ?? '')) {
    response.writeHead(404, {'content-type': 'application/json'});
    response.end('{"message":"Not found"}');
    return;
  }
  const peer = request.socket.getPeerCertificate(true);
  if (!request.socket.authorized || !peer.raw) {
    response.writeHead(401, {'content-type': 'application/json'});
    response.end('{"message":"Client certificate required"}');
    return;
  }
  const headers = {...request.headers};
  delete headers.host;
  delete headers['x-ttl-client-cert-verified'];
  delete headers['x-ttl-client-cert-fingerprint'];
  delete headers['x-forwarded-for'];
  delete headers['x-forwarded-host'];
  delete headers['x-forwarded-proto'];
  headers['x-ttl-client-cert-verified'] = 'SUCCESS';
  headers['x-ttl-client-cert-fingerprint'] = createHash('sha256').update(peer.raw).digest('hex');
  headers.host = upstream.host;

  const proxy = http.request(new URL(requestUrl.pathname + requestUrl.search, upstream), {
    method: request.method,
    headers,
  }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode ?? 502, upstreamResponse.headers);
    upstreamResponse.pipe(response);
  });
  proxy.on('error', () => {
    if (!response.headersSent) response.writeHead(502, {'content-type': 'application/json'});
    response.end('{"message":"Local API unavailable"}');
  });
  request.pipe(proxy);
});

server.listen(port, host, () => {
  process.stdout.write(`TTL HR local mTLS proxy listening on https://${host}:${port}\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
