import { spawnSync } from 'node:child_process';
import { mkdirSync,mkdtempSync,rmSync,writeFileSync } from 'node:fs';
import { dirname,resolve,sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const artifactsRoot=resolve(root,'artifacts/rollback-drill');
mkdirSync(artifactsRoot,{recursive:true});
const checkout=mkdtempSync(resolve(artifactsRoot,'checkout-'));
if(!checkout.startsWith(`${artifactsRoot}${sep}`))throw new Error('Unsafe temporary checkout path');
const composeFile=resolve(root,'infra/compose/rollback-drill.yml');
const project='ttl-hr-rollback-drill';
const configuredRollbackRef=process.env.TTL_HR_ROLLBACK_REF;
if(configuredRollbackRef!==undefined&&!/^[0-9a-f]{40}$/.test(configuredRollbackRef))
  throw new Error('TTL_HR_ROLLBACK_REF must be a full Git commit hash');
const startedAt=Date.now();
const report={status:'running',startedAt:new Date(startedAt).toISOString()};
let candidateImage='';let previousImage='';let composeImage='ttl-hr-app:rollback-placeholder';

function run(command,args,{cwd=root,allowFailure=false,quiet=false,env={}}={}){
  const result=spawnSync(command,args,{cwd,encoding:'utf8',windowsHide:true,env:{...process.env,...env}});
  if(!quiet&&result.stdout)process.stdout.write(result.stdout);
  if(!quiet&&result.stderr)process.stderr.write(result.stderr);
  if(result.error)throw result.error;
  if(result.status!==0&&!allowFailure)throw new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
  return {status:result.status,stdout:(result.stdout??'').trim(),stderr:(result.stderr??'').trim()};
}

const composeBase=['compose','--project-name',project,'--file',composeFile];
function docker(args,options={}){return run('docker',args,{...options,env:{TTL_HR_ROLLBACK_IMAGE:composeImage,...options.env}});}
function compose(args,options){return docker([...composeBase,...args],options);}
function exec(service,args,options){return compose(['exec','-T',service,...args],options);}
function sql(statement){return exec('postgres',['psql','-v','ON_ERROR_STOP=1','-U','ttl_hr','-d','ttl_hr','-Atc',statement],{quiet:true}).stdout;}
async function pause(ms){await new Promise((resolvePromise)=>setTimeout(resolvePromise,ms));}

async function waitForUrl(url,expected,attempts=90){
  let last=0;
  for(let attempt=0;attempt<attempts;attempt+=1){
    try{const response=await fetch(url,{redirect:'manual'});last=response.status;if(expected.includes(last))return last;}catch{}
    await pause(1000);
  }
  throw new Error(`${url} did not return ${expected.join('/')} (last status ${last})`);
}

async function waitForService(service,attempts=90){
  for(let attempt=0;attempt<attempts;attempt+=1){
    const id=compose(['ps','--quiet',service],{quiet:true}).stdout;
    if(id){const health=docker(['inspect','--format','{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}',id],{quiet:true}).stdout;
      if(health==='healthy'||health==='running')return;}
    await pause(1000);
  }
  throw new Error(`${service} did not become healthy`);
}

const cleanup=['--profile','tools','down','--volumes','--remove-orphans'];
try{
  const candidateRef=run('git',['rev-parse','HEAD'],{quiet:true}).stdout;
  const previousRef=configuredRollbackRef??run('git',['rev-parse','HEAD^'],{quiet:true}).stdout;
  if(!/^[0-9a-f]{40}$/.test(candidateRef)||!/^[0-9a-f]{40}$/.test(previousRef))
    throw new Error('Candidate and rollback refs must resolve to full Git commit hashes');
  if(candidateRef===previousRef)throw new Error('Rollback ref must differ from the candidate ref');
  candidateImage=`ttl-hr-app:rollback-${candidateRef.slice(0,12)}`;
  previousImage=`ttl-hr-app:rollback-${previousRef.slice(0,12)}`;
  report.candidateRef=candidateRef;report.previousRef=previousRef;

  run('git',['clone','--quiet','--shared','--no-checkout',root,checkout]);
  run('git',['checkout','--quiet','--detach',candidateRef],{cwd:checkout});
  docker(['build','--file','Dockerfile.app','--tag',candidateImage,'.'],{cwd:checkout,quiet:true});
  run('git',['checkout','--quiet','--detach',previousRef],{cwd:checkout});
  docker(['build','--file','Dockerfile.app','--tag',previousImage,'.'],{cwd:checkout,quiet:true});

  compose(cleanup,{allowFailure:true,quiet:true});
  compose(['--profile','tools','run','--rm','--user','0:0','volume-tools','-ec',
    "head -c 48 /dev/urandom | base64 > /secrets/database_password && cp /secrets/database_password /secrets/database_password_app && head -c 32 /dev/urandom | base64 > /secrets/mfa_encryption_key && head -c 32 /dev/urandom | base64 > /secrets/pii_encryption_key && head -c 32 /dev/urandom | base64 > /secrets/csrf_secret && chown 70:70 /secrets/database_password && chown 1000:1000 /secrets/database_password_app /secrets/mfa_encryption_key /secrets/pii_encryption_key /secrets/csrf_secret && chmod 400 /secrets/* && mkdir -p /documents && printf 'TTL HR rollback persistence proof\\n' > /documents/rollback-proof.txt && chown -R 1000:1000 /documents"]);

  composeImage=candidateImage;
  compose(['up','--detach','postgres','redis','api','worker','web']);
  await waitForUrl('http://127.0.0.1:53100/login',[200]);
  await waitForService('worker');
  const candidateHealthStatus=await waitForUrl('http://127.0.0.1:53100/api/v1/health',[200]);
  const candidateApplyScript=compose(['exec','-T','api','test','-f','/app/apps/api/dist/scripts/legacy-import-apply.js'],
    {quiet:true}).status===0;
  if(!candidateApplyScript)throw new Error('Candidate legacy import application script is missing');
  sql("CREATE TABLE rollback_probe(id text PRIMARY KEY,created_at timestamptz NOT NULL DEFAULT now()); INSERT INTO rollback_probe(id) VALUES ('must-survive-release-rollback');");
  const migrationBefore=sql("SELECT max(version) FROM schema_migrations");
  if(migrationBefore!=='036')throw new Error(`Candidate did not apply expected migration 036 (found ${migrationBefore})`);
  const migrationColumnsBefore=sql("SELECT string_agg(column_name,',' ORDER BY column_name) FROM information_schema.columns WHERE table_name='legacy_import_runs' AND column_name IN ('failed_at','failure_reason','restore_point_reference')");
  if(migrationColumnsBefore!=='failed_at,failure_reason,restore_point_reference')throw new Error('Migration 036 columns are incomplete');
  const documentHashBefore=compose(['--profile','tools','run','--rm','volume-tools','-ec','sha256sum /documents/rollback-proof.txt'],{quiet:true}).stdout.split(/\s+/)[0];

  const rollbackStarted=Date.now();
  compose(['stop','web','worker','api']);
  composeImage=previousImage;
  compose(['up','--detach','--no-deps','api','worker','web']);
  await waitForUrl('http://127.0.0.1:53100/login',[200]);
  await waitForService('worker');
  const previousHealthStatus=await waitForUrl('http://127.0.0.1:53100/api/v1/health',[200]);
  const rollbackRtoSeconds=(Date.now()-rollbackStarted)/1000;
  const markerAfter=sql("SELECT id FROM rollback_probe");
  const migrationAfter=sql("SELECT max(version) FROM schema_migrations");
  const migrationColumnsAfter=sql("SELECT string_agg(column_name,',' ORDER BY column_name) FROM information_schema.columns WHERE table_name='legacy_import_runs' AND column_name IN ('failed_at','failure_reason','restore_point_reference')");
  const documentHashAfter=compose(['--profile','tools','run','--rm','volume-tools','-ec','sha256sum /documents/rollback-proof.txt'],{quiet:true}).stdout.split(/\s+/)[0];
  if(markerAfter!=='must-survive-release-rollback')throw new Error('Database marker was lost during release rollback');
  if(migrationBefore!=='036'||migrationAfter!=='036')throw new Error(`Unexpected migration state ${migrationBefore}/${migrationAfter}`);
  if(migrationColumnsAfter!==migrationColumnsBefore)throw new Error('Migration 036 schema changed during rollback');
  if(documentHashBefore!==documentHashAfter)throw new Error('Document changed during release rollback');

  report.status='passed';report.completedAt=new Date().toISOString();report.totalDurationSeconds=(Date.now()-startedAt)/1000;
  report.result={candidateImage,previousImage,candidateHealthStatus,previousHealthStatus,candidateApplyScript,
    rollbackRtoSeconds,markerAfter,migrationBefore,migrationAfter,migrationColumns:migrationColumnsAfter,
    documentSha256:documentHashAfter,apiHealthy:true,workerHealthy:true,webHealthy:true};
  console.log(`Release rollback drill passed in ${rollbackRtoSeconds.toFixed(3)}s; database migration ${migrationAfter} and document ${documentHashAfter.slice(0,12)}… were preserved.`);
}catch(error){
  report.status='failed';report.completedAt=new Date().toISOString();report.totalDurationSeconds=(Date.now()-startedAt)/1000;
  report.error=error instanceof Error?error.message:String(error);
  compose(['logs','--no-color'],{allowFailure:true});
  throw error;
}finally{
  writeFileSync(resolve(artifactsRoot,'rollback-drill-report.json'),`${JSON.stringify(report,null,2)}\n`,'utf8');
  compose(cleanup,{allowFailure:true,quiet:true});
  for(const image of [candidateImage,previousImage])if(image)docker(['image','rm',image],{allowFailure:true,quiet:true});
  rmSync(checkout,{recursive:true,force:true});
}
