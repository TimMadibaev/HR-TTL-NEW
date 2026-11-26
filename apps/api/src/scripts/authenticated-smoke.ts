import { createInterface } from 'node:readline/promises';
import { stderr, stdin, stdout } from 'node:process';
import {
  authSessionSchema, breakGlassRequestsSchema, dashboardSummarySchema, employeeExportCapabilitiesSchema,
  employeeListSchema, notificationsSchema, operationalIncidentsSchema, organizationTreeSchema,
  personnelDraftsSchema, staffingSummarySchema,
} from '@ttl-hr/contracts';
import { getConfig } from '../config';

type ResponseSchema={parse(value:unknown):unknown};

async function hiddenValue(label:string):Promise<string>{
  if(!stdin.isTTY||!stdin.setRawMode)throw new Error('An interactive terminal is required');
  stdout.write(label);
  return new Promise<string>((resolve,reject)=>{
    let value='';
    const finish=(error?:Error)=>{
      stdin.off('data',onData);stdin.setRawMode(false);stdin.pause();stdout.write('\n');
      if(error)reject(error);else resolve(value);
    };
    const onData=(chunk:Buffer)=>{
      for(const char of chunk.toString('utf8')){
        if(char==='\r'||char==='\n')return finish();
        if(char==='\u0003')return finish(new Error('Cancelled'));
        if(char==='\u0008'||char==='\u007f')value=value.slice(0,-1);else if(char>=' ')value+=char;
      }
    };
    stdin.setRawMode(true);stdin.resume();stdin.on('data',onData);
  });
}

async function main():Promise<void>{
  if(!stdin.isTTY||!stdout.isTTY)throw new Error('Run in a private interactive terminal');
  const config=getConfig();
  if(!config.coreModulesEnabled)throw new Error('CORE_MODULES_ENABLED is false');
  const base=process.env.SMOKE_API_ORIGIN??`http://127.0.0.1:${config.port}`;
  const target=new URL(base);
  if(!['127.0.0.1','localhost','::1'].includes(target.hostname))throw new Error('SMOKE_API_ORIGIN must be loopback-only');

  const emailPrompt=createInterface({input:stdin,output:stdout});
  const email=(await emailPrompt.question('Account email: ')).trim().toLowerCase();emailPrompt.close();
  const password=await hiddenValue('Current password (hidden): ');
  const totpCode=await hiddenValue('Fresh six-digit authenticator code (hidden): ');
  if(!/^\d{6}$/.test(totpCode))throw new Error('Authenticator code must contain six digits');

  const common={Origin:config.appOrigin,Accept:'application/json'};
  const login=await fetch(new URL('/api/v1/auth/login',target),{
    method:'POST',headers:{...common,'Content-Type':'application/json'},
    body:JSON.stringify({email,password,totpCode}),signal:AbortSignal.timeout(15_000),
  });
  if(login.status!==200)throw new Error(`Login smoke failed with HTTP ${login.status}`);
  const session=authSessionSchema.parse(await login.json());
  if(!['platform_admin','hr_admin'].includes(session.user.role))throw new Error('Smoke account must be an administrator');
  const expectedCookie=config.appEnv==='production'?'__Host-ttl_hr_session':'ttl_hr_session';
  const cookieHeader=login.headers.get('set-cookie')??'';
  const cookie=cookieHeader.match(new RegExp(`^(${expectedCookie}=[a-f0-9]{64})(?:;|$)`))?.[1];
  if(!cookie)throw new Error('Secure session cookie was not returned');
  stdout.write('AUTH_SMOKE login HTTP 200\n');

  const probe=async(name:string,path:string,schema?:ResponseSchema):Promise<void>=>{
    const response=await fetch(new URL(`/api/v1${path}`,target),{
      headers:{...common,Cookie:cookie},signal:AbortSignal.timeout(15_000),
    });
    if(response.status!==200)throw new Error(`${name} smoke failed with HTTP ${response.status}`);
    if(schema)schema.parse(await response.json());else await response.arrayBuffer();
    stdout.write(`AUTH_SMOKE ${name} HTTP 200\n`);
  };

  let primaryError:unknown;
  try{
    await probe('session','/auth/session',authSessionSchema);
    await probe('dashboard','/dashboard',dashboardSummarySchema);
    await probe('organization','/organization/tree',organizationTreeSchema);
    await probe('employees','/employees?limit=1&offset=0',employeeListSchema);
    await probe('staffing','/staffing',staffingSummarySchema);
    await probe('approvals','/personnel-change-drafts',personnelDraftsSchema);
    await probe('notifications','/notifications?filter=all&limit=1',notificationsSchema);
    await probe('access','/access/users');
    await probe('exports','/exports/capabilities',employeeExportCapabilitiesSchema);
    await probe('operations','/operations/incidents',operationalIncidentsSchema);
    await probe('break-glass','/break-glass',breakGlassRequestsSchema);
    await probe('credentials','/credential-templates');
    await probe('document-alerts','/document-scan-alerts');
  }catch(error){primaryError=error;}

  const logout=await fetch(new URL('/api/v1/auth/logout',target),{
    method:'POST',headers:{...common,Cookie:cookie,'X-CSRF-Token':session.csrfToken},signal:AbortSignal.timeout(15_000),
  });
  if(logout.status!==204&&!primaryError)throw new Error(`Logout smoke failed with HTTP ${logout.status}`);
  stdout.write(`AUTH_SMOKE logout HTTP ${logout.status}\n`);
  if(primaryError)throw primaryError;
  stdout.write('AUTH_SMOKE_OK\n');
}

void main().catch((error:unknown)=>{
  stderr.write(`AUTH_SMOKE_FAILED: ${error instanceof Error?error.message:'unknown error'}\n`);
  process.exitCode=1;
});
