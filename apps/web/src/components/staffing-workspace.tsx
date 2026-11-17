'use client';

import { useEffect,useMemo,useState,type FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBriefcase,faCircleExclamation,faCirclePlus,faRotate,faUserCheck,faUserPlus } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,OrganizationNode,StaffingSummary } from '@ttl-hr/contracts';
import { EmployeeShell } from './employee-shell';
import { getOrganizationTree } from '@/lib/api';
import { createStaffingSlot,getStaffing } from '@/lib/staffing';
import { reauthenticate } from '@/lib/workflow';

function positions(nodes:OrganizationNode[]):Array<{id:string;name:string}>{return nodes.flatMap((node)=>[
  ...(node.kind==='position'?[{id:node.id,name:node.name}]:[]),...positions(node.children)]);}
const number=(value:number)=>value.toLocaleString('ru-RU',{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2});

function Workspace({session}:{session:AuthSession}){
  const [summary,setSummary]=useState<StaffingSummary|null>(null);const [options,setOptions]=useState<Array<{id:string;name:string}>>([]);
  const [error,setError]=useState<string|null>(null);const [notice,setNotice]=useState<string|null>(null);const [busy,setBusy]=useState(false);const [retry,setRetry]=useState(0);
  useEffect(()=>{let active=true;Promise.all([getStaffing(),getOrganizationTree()]).then(([data,tree])=>{if(active){setSummary(data);setOptions(positions(tree.roots));setError(null);}})
    .catch((cause:unknown)=>{if(active)setError(cause instanceof Error?cause.message:'Не удалось загрузить штатное расписание.');});return()=>{active=false;};},[retry]);
  const active=useMemo(()=>summary?.items.filter((item)=>item.status==='active')??[],[summary]);
  async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(busy)return;setBusy(true);setError(null);setNotice(null);
    const form=event.currentTarget;const data=new FormData(form);
    try{await reauthenticate(String(data.get('password')),session.csrfToken);await createStaffingSlot({code:String(data.get('code')),positionId:String(data.get('positionId')),
      plannedFte:Number(data.get('plannedFte')),effectiveFrom:String(data.get('effectiveFrom')),notes:String(data.get('notes')||'')||undefined,reason:String(data.get('reason'))},session.csrfToken);
      setSummary(await getStaffing());form.reset();setNotice('Штатная единица утверждена и добавлена в расписание.');}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось добавить штатную единицу.');}finally{setBusy(false);}}
  return <>
    <div className="content-heading"><div><span className="section-eyebrow">ШТАТНОЕ ПЛАНИРОВАНИЕ</span><h1>Штатные единицы и вакансии</h1><p>Утверждённые ставки сопоставляются с действующими назначениями сотрудников.</p></div><button className="secondary-button" type="button" onClick={()=>{setSummary(null);setRetry((value)=>value+1);}}><FontAwesomeIcon icon={faRotate} aria-hidden="true"/> Обновить</button></div>
    {error&&<div className="workspace-alert" role="alert">{error}</div>}{notice&&<div className="staffing-success" role="status">{notice}</div>}
    {!summary?<div className="employee-empty" aria-live="polite">Загружаем штатное расписание…</div>:<>
      <section className="staffing-totals" aria-label="Итоги штатного расписания"><article><FontAwesomeIcon icon={faBriefcase} aria-hidden="true"/><span>Утверждено ставок<strong>{number(summary.totals.plannedFte)}</strong></span></article><article><FontAwesomeIcon icon={faUserCheck} aria-hidden="true"/><span>Занято ставок<strong>{number(summary.totals.occupiedFte)}</strong></span></article><article><FontAwesomeIcon icon={faUserPlus} aria-hidden="true"/><span>Вакантно ставок<strong>{number(summary.totals.vacantFte)}</strong></span></article>{summary.totals.overstaffedFte>0&&<article className="staffing-over"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true"/><span>Сверх плана<strong>{number(summary.totals.overstaffedFte)}</strong></span></article>}</section>
      <section className="staffing-panel" aria-labelledby="staffing-list-title"><div className="dashboard-panel-heading"><div><span className="panel-overline">АКТУАЛЬНО НА СЕГОДНЯ</span><h2 id="staffing-list-title">Реестр штатных единиц</h2></div><span className="dashboard-panel-count">{active.length}</span></div>
        {active.length?<div className="staffing-table-wrap"><table className="staffing-table"><thead><tr><th>Код</th><th>Должность</th><th>План</th><th>Занято</th><th>Вакантно</th><th>С даты</th></tr></thead><tbody>{active.map((item)=><tr key={item.id}><td><strong>{item.code}</strong></td><td>{item.positionName}</td><td>{number(item.plannedFte)}</td><td>{item.isCurrent?number(item.occupiedFte):'—'}</td><td><span className={item.isCurrent&&item.vacantFte>0?'staffing-vacant':''}>{item.isCurrent?number(item.vacantFte):'Запланировано'}</span></td><td>{item.effectiveFrom.split('-').reverse().join('.')}</td></tr>)}</tbody></table></div>
          :<div className="dashboard-empty"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true"/><strong>Штатные единицы ещё не внесены</strong><p>Показатель вакансий появится после ввода утверждённого штатного расписания.</p></div>}</section>
      {session.user.role==='general_director'&&<section className="staffing-form-panel" aria-labelledby="staffing-create-title"><div><span className="panel-overline">РЕШЕНИЕ ГЕНЕРАЛЬНОГО ДИРЕКТОРА</span><h2 id="staffing-create-title">Утвердить штатную единицу</h2><p>Действие требует повторного подтверждения пароля и сохраняется в аудите.</p></div><form onSubmit={submit}><div className="staffing-form-grid"><label>Код единицы<input name="code" required minLength={2} maxLength={50} pattern="[A-Za-z0-9._-]+" placeholder="TTL-HR-001"/></label><label>Должность<select name="positionId" required><option value="">Выберите должность</option>{options.map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Размер ставки<input name="plannedFte" required type="number" min="0.01" max="1" step="0.01" defaultValue="1"/></label><label>Действует с<input name="effectiveFrom" required type="date"/></label><label className="staffing-wide">Примечание<textarea name="notes" maxLength={1000}/></label><label className="staffing-wide">Основание решения<textarea name="reason" required minLength={3} maxLength={1000}/></label><label className="staffing-wide">Пароль для подтверждения<input name="password" required type="password" autoComplete="current-password"/></label></div><button className="primary-button" disabled={busy}><FontAwesomeIcon icon={faCirclePlus} aria-hidden="true"/> {busy?'Сохраняем…':'Утвердить и добавить'}</button></form></section>}
    </>}
  </>;
}

export function StaffingWorkspace(){return <EmployeeShell section="staffing">{(session)=><Workspace session={session}/>}</EmployeeShell>;}
