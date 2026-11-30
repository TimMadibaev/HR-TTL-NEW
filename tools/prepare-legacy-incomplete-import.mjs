import {readFile,writeFile} from 'node:fs/promises';

const [,,inputPath,outputPath]=process.argv;
if(!inputPath||!outputPath)throw new Error('Usage: node tools/prepare-legacy-incomplete-import.mjs INPUT.sql OUTPUT.json');
const sql=await readFile(inputPath,'utf8');

function parseValue(text){const value=text.trim();if(value.toUpperCase()==='NULL')return null;
  if(value.startsWith("'")){let out='';for(let i=1;i<value.length-1;i++){if(value[i]==='\\'){i+=1;const c=value[i];out+=c==='n'?'\n':c==='r'?'\r':c==='t'?'\t':c;}else out+=value[i];}return out;}
  return Number(value);
}
function tableRows(table){const marker=`INSERT INTO \`${table}\``;const rows=[];let searchFrom=0,start;
  while((start=sql.indexOf(marker,searchFrom))>=0){
  const headerEnd=sql.indexOf(' VALUES',start);const header=sql.slice(start,headerEnd);const columns=[...header.matchAll(/`([^`]+)`/g)].slice(1).map((m)=>m[1]);
  const end=sql.indexOf(';',headerEnd);const body=sql.slice(headerEnd+7,end);let tuple=[],token='',quoted=false,escaped=false,depth=0;
  for(const char of body){if(quoted){token+=char;if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==="'")quoted=false;continue;}
    if(char==="'"){quoted=true;token+=char;continue;}if(char==='('){if(depth++===0){tuple=[];token='';}continue;}
    if(char===')'){if(--depth===0){tuple.push(parseValue(token));rows.push(Object.fromEntries(columns.map((c,i)=>[c,tuple[i]])));token='';}continue;}
    if(char===','&&depth===1){tuple.push(parseValue(token));token='';continue;}if(depth>0)token+=char;
  }searchFrom=end+1;}if(!rows.length)throw new Error(`${table} insert not found`);return rows;
}
const departments=new Map(tableRows('departments').map((row)=>[row.id,row.name]));
const marital=(value)=>value==='ms_001'?'married':value==='ms_002'?'single':value==='ms_003'?'divorced':null;
const nullable=(value)=>typeof value==='string'&&value.trim()?value.trim():null;
const records=tableRows('staff').map((row)=>({sourceKey:String(row.public_id||row.nn),lastName:nullable(row.last_name),
  firstName:nullable(row.first_name),middleName:nullable(row.middle_name),birthDate:nullable(row.birth_date),photoPath:nullable(row.photo),
  positionName:nullable(row.position),departmentName:nullable(departments.get(row.department_id)),hireDate:nullable(row.hire_date),
  employmentStatus:nullable(row.employment_status),lastNameTg:nullable(row.last_name_tj),firstNameTg:nullable(row.first_name_tj),
  middleNameTg:nullable(row.middle_name_tj),positionNameTg:nullable(row.position_tj),phoneOffice:nullable(row.phone_office),
  phoneShort:row.phone_short===null?null:String(row.phone_short),workEmail:nullable(row.email),workCity:nullable(row.work_city),
  workOffice:nullable(row.work_office),contractUntil:nullable(row.contract_until),badgeIssueDate:nullable(row.badge_issue_date),
  badgeValidUntil:nullable(row.badge_valid_until),birthPlace:nullable(row.birth_place),phoneMobile:nullable(row.phone_mobile),
  phoneMobile2:nullable(row.phone_mobile2),telegram:nullable(row.telegram),address:nullable(row.address),sin:nullable(row.sin),
  children:nullable(row.children),driverLicense:nullable(row.driver_license),maritalStatus:marital(row.marital_status),
  militaryDuty:row.military_duty===null?null:Boolean(row.military_duty)}));
if(records.some((record)=>!record.lastName||!record.firstName))throw new Error('Every record must have a first and last name');
await writeFile(outputPath,JSON.stringify({formatVersion:'ttl-legacy-incomplete-v1',sourceSystem:'ttl2-free-nf',
  exportedAt:new Date().toISOString(),records},null,2),{encoding:'utf8',mode:0o600});
process.stdout.write(`Prepared ${records.length} records.\n`);
