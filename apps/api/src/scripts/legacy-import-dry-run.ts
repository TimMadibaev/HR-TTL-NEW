import { constants } from 'node:fs';
import { access, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { stderr, stdout } from 'node:process';
import { buildLegacyImportDryRun } from '../import/legacy-import';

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
  if (reportPath === inputPath || reportPath === mappingPath) {
    throw new Error('report path must differ from input and mapping paths');
  }
  if (!process.argv.includes('--overwrite')) {
    try { await access(reportPath, constants.F_OK); throw new Error('report already exists; use a new path or --overwrite'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  const [inputRaw, mappingRaw] = await Promise.all([readFile(inputPath, 'utf8'), readFile(mappingPath, 'utf8')]);
  const report = buildLegacyImportDryRun(inputRaw, mappingRaw);
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  stdout.write(`Legacy import dry-run: ${report.result}; records=${report.totalRecords}; blocked=${report.blockedRecords}; warnings=${report.warnings}\n`);
  stdout.write(`Report: ${reportPath}\n`);
  if (report.result === 'blocked') process.exitCode = 2;
}

void main().catch((error: unknown) => {
  stderr.write(`Legacy import dry-run failed: ${error instanceof Error ? error.message : 'unknown error'}\n`);
  process.exitCode = 1;
});
