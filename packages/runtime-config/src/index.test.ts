import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { databaseConnectionString, readSecret } from './index';

test('secret files are read without exposing the value through environment variables', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ttl-hr-secret-'));
  const secretPath = join(directory, 'value');
  writeFileSync(secretPath, 'private-value\n', { mode: 0o600 });
  const previous = { value: process.env.TEST_SECRET, file: process.env.TEST_SECRET_FILE };
  delete process.env.TEST_SECRET;
  process.env.TEST_SECRET_FILE = secretPath;
  try {
    assert.equal(readSecret('TEST_SECRET', { fileOnly: true }), 'private-value');
    process.env.TEST_SECRET = 'also-set';
    assert.throws(() => readSecret('TEST_SECRET'), /cannot be set together/);
  } finally {
    if (previous.value === undefined) delete process.env.TEST_SECRET; else process.env.TEST_SECRET = previous.value;
    if (previous.file === undefined) delete process.env.TEST_SECRET_FILE; else process.env.TEST_SECRET_FILE = previous.file;
    chmodSync(secretPath, 0o600);
    rmSync(directory, { recursive: true, force: true });
  }
});

test('database URL is assembled from a file-backed password', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ttl-hr-db-secret-'));
  const secretPath = join(directory, 'password');
  writeFileSync(secretPath, 'p@ss word', { mode: 0o600 });
  const names = ['DATABASE_URL', 'DATABASE_URL_FILE', 'DATABASE_PASSWORD', 'DATABASE_PASSWORD_FILE',
    'DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER'] as const;
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  for (const name of names) delete process.env[name];
  Object.assign(process.env, {
    DATABASE_PASSWORD_FILE: secretPath,
    DATABASE_HOST: 'postgres',
    DATABASE_PORT: '5432',
    DATABASE_NAME: 'ttl_hr',
    DATABASE_USER: 'ttl_hr',
  });
  try {
    assert.equal(databaseConnectionString(true), 'postgresql://ttl_hr:p%40ss%20word@postgres:5432/ttl_hr');
  } finally {
    for (const name of names) {
      const value = previous[name];
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    rmSync(directory, { recursive: true, force: true });
  }
});

test('production rejects a direct secret environment value', () => {
  const previous = process.env.TEST_PRODUCTION_SECRET;
  const previousFile = process.env.TEST_PRODUCTION_SECRET_FILE;
  process.env.TEST_PRODUCTION_SECRET = 'must-not-be-in-inspect';
  delete process.env.TEST_PRODUCTION_SECRET_FILE;
  try {
    assert.throws(() => readSecret('TEST_PRODUCTION_SECRET', { fileOnly: true }), /must be supplied through/);
  } finally {
    if (previous === undefined) delete process.env.TEST_PRODUCTION_SECRET; else process.env.TEST_PRODUCTION_SECRET = previous;
    if (previousFile === undefined) delete process.env.TEST_PRODUCTION_SECRET_FILE; else process.env.TEST_PRODUCTION_SECRET_FILE = previousFile;
  }
});
