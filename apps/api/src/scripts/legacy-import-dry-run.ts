import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stderr, stdout } from 'node:process';
import { Pool } from 'pg';
import { getConfig } from '../config';
import { buildLegacyImportDryRun, finalizeLegacyImportReport, parseLegacyStaffExport } from '../import/legacy-import';
import { checkLegacyImportTarget } from '../import/legacy-import-target';

function option(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith('--')) throw new Error(`${name} is required`);
  return resolve(value);
}

async function main(): Promise<void> {
  if (process.argv.includes('--apply')) throw new Error('This command is dry-run only; --apply is intentionally unsupported');
  const inputPath = option('--input');
  const mappingPath = option('--mapping');
  const reportPath = option('--report');
  const comparable = (value: string) => process.platform === 'win32' ? value.toLocaleLowerCase('en-US') : value;
  if (comparable(reportPath) === comparable(inputPath) || comparable(reportPath) === comparable(mappingPath)) {
    throw new Error('report path must differ from input and mapping paths');
  }
  const overwrite = process.argv.includes('--overwrite');
  const [inputRaw, mappingRaw] = await Promise.all([readFile(inputPath, 'utf8'), readFile(mappingPath, 'utf8')]);
  let report = buildLegacyImportDryRun(inputRaw, mappingRaw);
  if (process.argv.includes('--check-target') && report.result !== 'blocked') {
    const config = getConfig();
    const pool = new Pool({ connectionString: config.databaseUrl, max: 1, connectionTimeoutMillis: 3000 });
    try {
      const client = await pool.connect();
      try {
        await client.query('BEGIN TRANSACTION READ ONLY');
        report = await checkLegacyImportTarget(client, parseLegacyStaffExport(inputRaw), config.piiKey, report);
        await client.query('ROLLBACK');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    } finally { await pool.end(); }
  }
  try {
    await writeFile(reportPath, `${JSON.stringify(finalizeLegacyImportReport(report), null, 2)}\n`,
      { encoding: 'utf8', mode: 0o600, flag: overwrite ? 'w' : 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error('report already exists; use a new path or --overwrite');
    }
    throw error;
  }
  stdout.write(`Legacy import dry-run: ${report.result}; target=${report.targetCheck}; records=${report.totalRecords}; applicable=${report.applicableRecords}; blocked=${report.blockedRecords}; warnings=${report.warnings}\n`);
  stdout.write(`Report: ${reportPath}\n`);
  if (report.result === 'blocked') process.exitCode = 2;
}

void main().catch((error: unknown) => {
  stderr.write(`Legacy import dry-run failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
