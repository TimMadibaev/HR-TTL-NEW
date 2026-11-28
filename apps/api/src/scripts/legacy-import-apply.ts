import { readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stderr, stdout } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { applyApprovedLegacyImport, legacyImportFailureMessage, markLegacyImportFailed } from '../import/legacy-import-application';

function option(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith('--')) throw new Error(`${name} is required`);
  return value;
}

async function main(): Promise<void> {
  const runId = option('--run');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(runId)) {
    throw new Error('--run must be a UUID v4');
  }
  if (option('--confirm-run') !== runId) throw new Error('--confirm-run must exactly match --run');
  const inputPath = resolve(option('--input'));
  const mappingPath = resolve(option('--mapping'));
  const reportPath = resolve(option('--report'));
  const restorePointReference = option('--restore-point');
  const photoRootIndex=process.argv.indexOf('--photos-root');
  const photoRootValue=photoRootIndex>=0 ? process.argv[photoRootIndex+1] : undefined;
  if(photoRootIndex>=0&&(!photoRootValue||photoRootValue.startsWith('--')))throw new Error('--photos-root requires a path');
  const photoRoot=photoRootValue ? resolve(photoRootValue) : undefined;
  if (new Set([inputPath, mappingPath, reportPath].map((value) => process.platform === 'win32'
    ? value.toLocaleLowerCase('en-US') : value)).size !== 3) {
    throw new Error('input, mapping and report must be different files');
  }
  const [inputRaw, mappingRaw, reportRaw] = await Promise.all([
    readFile(inputPath, 'utf8'), readFile(mappingPath, 'utf8'), readFile(reportPath, 'utf8'),
  ]);
  const config = getConfig();
  const pool = new Pool({ connectionString: config.databaseUrl, max: 1, connectionTimeoutMillis: 3000 });
  try {
    let stagedPhotoPaths:string[]=[];
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`legacy-import-apply:${runId}`]);
      const result = await applyApprovedLegacyImport(client,
        { runId, inputRaw, mappingRaw, reportRaw, restorePointReference, piiKey: config.piiKey,
          photoRoot, privateDocumentRoot: config.privateDocumentRoot });
      stagedPhotoPaths=result.stagedPhotoPaths;
      await client.query('COMMIT');
      stdout.write(`Legacy import applied: run=${runId}; applied=${result.appliedRecords}; skipped=${result.skippedRecords}; photos=${result.stagedPhotos}\n`);
    } catch (error) {
      await client.query('ROLLBACK');
      await Promise.all(stagedPhotoPaths.map((path)=>unlink(path).catch(()=>undefined)));
      try {
        await client.query('BEGIN');
        await markLegacyImportFailed(client, runId, error);
        await client.query('COMMIT');
      } catch (auditError) {
        await client.query('ROLLBACK');
        stderr.write(`Could not record import failure: ${auditError instanceof Error ? auditError.message : 'unknown error'}\n`);
      }
      throw error;
    } finally { client.release(); }
  } finally { await pool.end(); }
}

void main().catch((error: unknown) => {
  stderr.write(`Legacy import apply failed: ${legacyImportFailureMessage(error)}\n`);
  process.exitCode = 1;
});
