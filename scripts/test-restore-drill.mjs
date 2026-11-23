import { spawnSync } from 'node:child_process';
import { mkdirSync,writeFileSync } from 'node:fs';
import { dirname,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const composeFile=resolve(root,'infra/compose/restore-drill.yml');
const project='ttl-hr-restore-drill';
const compose=['compose','--project-name',project,'--file',composeFile];
const cleanup=['--profile','restore','--profile','tools','down','--volumes','--remove-orphans'];
const startedAt=Date.now();
const report={status:'running',startedAt:new Date(startedAt).toISOString(),database:{},documents:{}};

function docker(args,{allowFailure=false,quiet=false}={}){
  const result=spawnSync('docker',args,{cwd:root,encoding:'utf8',windowsHide:true});
  if(!quiet&&result.stdout)process.stdout.write(result.stdout);
  if(!quiet&&result.stderr)process.stderr.write(result.stderr);
  if(result.error)throw result.error;
  if(result.status!==0&&!allowFailure)throw new Error(`docker ${args.join(' ')} failed with exit code ${result.status}`);
  return {status:result.status,stdout:(result.stdout??'').trim(),stderr:(result.stderr??'').trim()};
}

function composeRun(args,options){return docker([...compose,...args],options);}
function exec(service,args,options){return composeRun(['exec','-T',service,...args],options);}
function sql(service,statement){return exec(service,['psql','-v','ON_ERROR_STOP=1','-U','drill','-d','drill','-Atc',statement],{quiet:true}).stdout;}
async function pause(ms){await new Promise((resolvePromise)=>setTimeout(resolvePromise,ms));}

async function waitFor(service,attempts=60){
  for(let attempt=0;attempt<attempts;attempt+=1){
    const ready=exec(service,['pg_isready','-U','drill','-d','drill'],{allowFailure:true,quiet:true});
    if(ready.status===0)return;
    await pause(1000);
  }
  throw new Error(`${service} did not become ready`);
}

async function waitForArchived(segment){
  if(!/^[0-9A-F]{24}$/.test(segment))throw new Error(`Unexpected WAL segment name: ${segment}`);
  for(let attempt=0;attempt<60;attempt+=1){
    const archived=exec('source',['sh','-ec',`test -f /archive/${segment}`],{allowFailure:true,quiet:true});
    if(archived.status===0)return;
    await pause(500);
  }
  throw new Error(`WAL segment ${segment} was not archived`);
}

function restic(args,options){return composeRun(['--profile','tools','run','--rm','restic','-r','/repository','--password-file','/secrets/password',...args],options);}

try{
  composeRun(cleanup,{allowFailure:true,quiet:true});
  composeRun(['--profile','tools','run','--rm','--user','0:0','volume-tools','-ec',
    'chown -R 70:70 /backup /restore /archive && head -c 48 /dev/urandom | base64 > /db-secrets/database_password && chown 70:70 /db-secrets/database_password && chmod 400 /db-secrets/database_password']);
  composeRun(['up','--detach','source']);
  await waitFor('source');

  sql('source',"CREATE TABLE recovery_probe(label text PRIMARY KEY,created_at timestamptz NOT NULL DEFAULT clock_timestamp()); INSERT INTO recovery_probe(label) VALUES ('base');");
  exec('source',['sh','-ec','rm -rf /backup/base && mkdir /backup/base && pg_basebackup -D /backup/base -U drill -X stream -c fast'],{quiet:true});
  sql('source',"INSERT INTO recovery_probe(label) VALUES ('before-loss');");
  sql('source',"SELECT pg_create_restore_point('ttl_hr_before_loss');");
  const targetAt=sql('source','SELECT clock_timestamp()');
  const targetSegment=sql('source','SELECT pg_walfile_name(pg_switch_wal())');
  await waitForArchived(targetSegment);
  await pause(1100);
  sql('source',"INSERT INTO recovery_probe(label) VALUES ('after-loss');");
  const lossAt=sql('source','SELECT clock_timestamp()');
  const lossSegment=sql('source','SELECT pg_walfile_name(pg_switch_wal())');
  await waitForArchived(lossSegment);
  const sourceRows=sql('source',"SELECT string_agg(label,',' ORDER BY label) FROM recovery_probe");
  if(sourceRows!=='after-loss,base,before-loss')throw new Error(`Unexpected source rows: ${sourceRows}`);
  composeRun(['stop','source']);

  const databaseRestoreStarted=Date.now();
  composeRun(['--profile','tools','run','--rm','--user','0:0','volume-tools','-ec',
    "cp -a /backup/base/. /restore/ && chown -R 70:70 /restore && chmod 700 /restore && touch /restore/recovery.signal && printf \"\\nrestore_command = 'cp /archive/%%f %%p'\\nrecovery_target_name = 'ttl_hr_before_loss'\\nrecovery_target_action = 'promote'\\nrecovery_target_timeline = 'current'\\n\" >> /restore/postgresql.auto.conf"]);
  composeRun(['--profile','restore','up','--detach','restore']);
  await waitFor('restore');
  const restoredRows=sql('restore',"SELECT string_agg(label,',' ORDER BY label) FROM recovery_probe");
  if(restoredRows!=='base,before-loss')throw new Error(`PITR restored unexpected rows: ${restoredRows}`);
  const databaseRtoSeconds=(Date.now()-databaseRestoreStarted)/1000;
  const databaseRpoSeconds=Math.max(0,(new Date(lossAt).getTime()-new Date(targetAt).getTime())/1000);
  report.database={engine:'PostgreSQL 17',method:'pg_basebackup + archived WAL + named recovery target',targetAt,lossAt,
    targetSegment,lossSegment,sourceRows,restoredRows,rpoSeconds:databaseRpoSeconds,rtoSeconds:databaseRtoSeconds,
    rpoTargetSeconds:900,rtoTargetSeconds:14_400,passed:databaseRpoSeconds<=900&&databaseRtoSeconds<=14_400};

  const documentSeed=composeRun(['--profile','tools','run','--rm','documents','-ec',
    "mkdir -p /source/documents /secrets && printf 'TTL HR synthetic contract\\n' > /source/documents/contract.txt && printf 'TTL HR synthetic photo\\n' > /source/documents/photo.txt && head -c 48 /dev/urandom | base64 > /secrets/password && chmod 600 /secrets/password && sha256sum /source/documents/contract.txt /source/documents/photo.txt"],{quiet:true}).stdout;
  restic(['init'],{quiet:true});
  restic(['backup','/source','--tag','ttl-hr-restore-drill'],{quiet:true});
  restic(['check','--read-data-subset=100%'],{quiet:true});
  const backupCompletedAt=new Date().toISOString();
  composeRun(['--profile','tools','run','--rm','documents','-ec',
    "printf 'corrupted after snapshot\\n' > /source/documents/contract.txt && rm /source/documents/photo.txt"]);
  const documentLossAt=new Date().toISOString();
  const documentRestoreStarted=Date.now();
  restic(['restore','latest','--target','/restore'],{quiet:true});
  const restoredDocumentHash=composeRun(['--profile','tools','run','--rm','documents','-ec',
    'sha256sum /restore/source/documents/contract.txt /restore/source/documents/photo.txt'],{quiet:true}).stdout;
  const normalize=(value)=>value.split(/\r?\n/).filter(Boolean).map((line)=>line.replace(/\s+\/[^ ]+\//,'  /')).sort();
  if(JSON.stringify(normalize(documentSeed))!==JSON.stringify(normalize(restoredDocumentHash)))
    throw new Error('Restored document hashes do not match the protected snapshot');
  const documentRtoSeconds=(Date.now()-documentRestoreStarted)/1000;
  const documentRpoSeconds=Math.max(0,(new Date(documentLossAt).getTime()-new Date(backupCompletedAt).getTime())/1000);
  report.documents={engine:'restic 0.20.0',method:'encrypted repository + full data check + SHA-256 comparison',backupCompletedAt,
    lossAt:documentLossAt,rpoSeconds:documentRpoSeconds,rtoSeconds:documentRtoSeconds,rpoTargetSeconds:3600,
    rtoTargetSeconds:14_400,sourceHashes:documentSeed.split(/\r?\n/).filter(Boolean),restoredHashes:restoredDocumentHash.split(/\r?\n/).filter(Boolean),
    passed:documentRpoSeconds<=3600&&documentRtoSeconds<=14_400};

  report.status=report.database.passed&&report.documents.passed?'passed':'failed';
  report.completedAt=new Date().toISOString();
  report.totalDurationSeconds=(Date.now()-startedAt)/1000;
  if(report.status!=='passed')throw new Error('RPO/RTO targets were not met');
  console.log(`Restore drill passed: DB RPO ${databaseRpoSeconds.toFixed(3)}s, DB RTO ${databaseRtoSeconds.toFixed(3)}s; documents RPO ${documentRpoSeconds.toFixed(3)}s, documents RTO ${documentRtoSeconds.toFixed(3)}s.`);
}catch(error){
  report.status='failed';report.completedAt=new Date().toISOString();report.totalDurationSeconds=(Date.now()-startedAt)/1000;
  report.error=error instanceof Error?error.message:String(error);
  composeRun(['logs','--no-color'],{allowFailure:true});
  throw error;
}finally{
  mkdirSync(resolve(root,'artifacts/restore-drill'),{recursive:true});
  writeFileSync(resolve(root,'artifacts/restore-drill/restore-drill-report.json'),`${JSON.stringify(report,null,2)}\n`,{encoding:'utf8'});
  composeRun(cleanup,{allowFailure:true,quiet:true});
}
