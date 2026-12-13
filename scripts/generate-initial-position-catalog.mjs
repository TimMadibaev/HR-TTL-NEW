import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { approvedStructure } from '../packages/contracts/dist/approved-structure.js';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
const reviewPath=option('--review');
const outputPath=option('--output');
if(!reviewPath||!outputPath)throw new Error('Usage: node scripts/generate-initial-position-catalog.mjs --review <json> --output <ts>');

const parentByDepartment={
  'Административный департамент':'admin-household',
  'Бухгалтерия':'accounting',
  'Департамент клиентского обслуживания':'client-service',
  'Департамент маркетинга':'marketing',
  'Департамент продаж':'sales',
  'Информационное агентство "Наво"':'navo-agency',
  'Контакт-центр':'client-service',
  'Отдел биллинга':'billing',
  'Отдел В2С':'sales',
  'Отдел информационных технологий':'it',
  'Отдел новых технологий (NGN/SIP, IPTV)':'new-technologies',
  'Отдел оперативно-технического управления и интернет-сервиса':'otu-internet',
  'Отдел подключений и технического обслуживания':'connections-service',
  'Отдел развития и проектирования':'development-design',
  'Отдел энергетики':'energy',
  'Представительство по Согдийской области':'sughd',
  'Представительство по Хатлонской области':'khatlon',
  'Радио "Наво"':'navo-radio',
  'Руководство':'ceo',
  'Служба безопасности':'security',
  'Технический департамент':'technical-director',
  'Финансовый департамент':'accounting',
  'Юридическая служба':'legal',
};
const normalized=(value)=>String(value).trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
const existing=new Map();
function visit(nodes){for(const node of nodes){if(node.kind==='position'){
  const key=normalized(node.name);existing.set(key,[...(existing.get(key)??[]),node.id]);}visit(node.children);}}
visit(approvedStructure.roots);

const review=JSON.parse(await readFile(resolve(reviewPath),'utf8'));
if(review.reportVersion!=='ttl-legacy-source-review-v1'||!Array.isArray(review.positionPairs))throw new Error('Invalid review');
const entries=review.positionPairs.map((pair)=>{
  const exact=existing.get(normalized(pair.sourcePositionName))??[];
  if(exact.length===1)return {sourceDepartmentKey:pair.sourceDepartmentKey,sourcePositionName:pair.sourcePositionName,
    targetPositionId:exact[0],targetParentId:null,targetPositionName:pair.sourcePositionName};
  const override=pair.sourceDepartmentName==='Руководство'&&pair.sourcePositionName==='Специалист по кадровым вопросам'?'hr':undefined;
  const targetParentId=override??parentByDepartment[pair.sourceDepartmentName];
  if(!targetParentId)throw new Error(`No target parent for ${pair.sourceDepartmentName}`);
  const digest=createHash('sha256').update(`${pair.sourceDepartmentKey}\0${pair.sourcePositionName}`,'utf8').digest('hex').slice(0,12);
  return {sourceDepartmentKey:pair.sourceDepartmentKey,sourcePositionName:pair.sourcePositionName,
    targetPositionId:`legacy-pos-${digest}`,targetParentId,targetPositionName:pair.sourcePositionName};
});
const serialized=JSON.stringify(entries,null,2).replace(/"([^"\\]+)":/g,'$1:');
const content=`// Generated from the director-approved legacy position review. No employee data.\n`+
  `export type InitialPositionCatalogEntry={sourceDepartmentKey:string;sourcePositionName:string;targetPositionId:string;targetParentId:string|null;targetPositionName:string};\n`+
  `export const initialPositionCatalog:InitialPositionCatalogEntry[]=${serialized};\n`;
await writeFile(resolve(outputPath),content,'utf8');
console.log(JSON.stringify({entries:entries.length,existing:entries.filter((entry)=>!entry.targetParentId).length,
  added:entries.filter((entry)=>entry.targetParentId).length}));
