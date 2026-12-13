'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CountingNumber } from '@animate-ui/react/primitives/texts/counting-number';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowRight, faBriefcase, faClipboardCheck, faFileContract, faFileShield,
  faLayerGroup, faListCheck, faRotate, faUserClock, faUserPlus, faUsers } from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import type { DashboardActionItem, DashboardSummary } from '@ttl-hr/contracts';
import { EmployeeShell } from './employee-shell';
import { getDashboard } from '@/lib/dashboard';

const metricDefinitions:Array<{key:keyof DashboardSummary['metrics'];label:string;hint:string;icon:IconDefinition;decimals?:boolean}>=[
  {key:'headcount',label:'Действующие сотрудники',hint:'По всей доступной структуре',icon:faUsers},
  {key:'vacantFte',label:'Вакантные ставки',hint:'По утверждённым штатным единицам',icon:faUserPlus,decimals:true},
  {key:'pendingApprovals',label:'Ожидают решения',hint:'Кадровые проекты',icon:faClipboardCheck},
  {key:'totalFte',label:'Общая занятость',hint:'Сумма активных ставок',icon:faBriefcase,decimals:true},
  {key:'activeSecondaryAppointments',label:'Совмещения',hint:'Активные назначения',icon:faLayerGroup},
  {key:'expiringDocuments',label:'Документы',hint:'Истекают в течение 90 дней',icon:faFileShield},
  {key:'expiringContracts',label:'Договоры',hint:'Заканчиваются в течение 30 дней',icon:faFileContract},
  {key:'probationEnding',label:'Испытательный срок',hint:'Завершается в течение 14 дней',icon:faUserClock},
  {key:'openTasks',label:'Открытые задачи',hint:'Сроки и кадровые проекты',icon:faListCheck},
];

const actionIcons:Record<DashboardActionItem['kind'],IconDefinition>={
  approval:faClipboardCheck,document_expiring:faFileShield,contract_expiring:faFileContract,
  probation_expiring:faUserClock,
};

function formatDate(value:string|null):string{
  if(!value)return 'Без срока';
  return new Intl.DateTimeFormat('ru-RU',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Dushanbe'})
    .format(new Date(`${value}T12:00:00+05:00`));
}

function DashboardSkeleton(){return <div className="dashboard-skeleton" role="status" aria-busy="true">
  <span className="sr-only">Загружаем показатели</span>
  <div className="dashboard-skeleton-heading"/><div className="dashboard-skeleton-grid">{Array.from({length:9},(_,index)=><div className="dashboard-skeleton-card" key={index}/>)}</div>
  <div className="dashboard-skeleton-panel"/>
</div>;}

function DashboardContent({canCreate}:{canCreate:boolean}){
  const [summary,setSummary]=useState<DashboardSummary|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [refreshing,setRefreshing]=useState(false);
  const [attempt,setAttempt]=useState(0);
  async function refresh(){
    setRefreshing(true);setError(null);
    try{setSummary(await getDashboard());}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось загрузить дашборд.');}
    finally{setRefreshing(false);}
  }
  useEffect(()=>{
    let active=true;
    getDashboard().then((value)=>{if(active)setSummary(value);}).catch((cause:unknown)=>{
      if(active)setError(cause instanceof Error?cause.message:'Не удалось загрузить дашборд.');
    });
    return()=>{active=false;};
  },[attempt]);

  if(!summary&&!error)return <DashboardSkeleton/>;
  if(!summary)return <div className="load-error" role="alert"><h1>Дашборд недоступен</h1><p>{error}</p><button className="primary-button" type="button" onClick={()=>{setError(null);setAttempt((value)=>value+1);}}>Повторить</button></div>;
  return <>
    <div className="content-heading dashboard-heading"><div><h1>Дашборд</h1><p>{summary.scope==='company'?'Показатели по всей компании':'Показатели только по вашей организационной ветке'} · обновлено {new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Dushanbe'}).format(new Date(summary.generatedAt))}</p></div>
      <div className="content-heading-actions"><button className="secondary-button refresh-button" type="button" onClick={()=>void refresh()} disabled={refreshing} aria-busy={refreshing}><FontAwesomeIcon icon={faRotate} spin={refreshing} aria-hidden="true"/>{refreshing?'Обновляем…':'Обновить'}</button>{canCreate&&<Link className="primary-button" href="/employees/new"><FontAwesomeIcon icon={faUserPlus} aria-hidden="true"/>Создать проект приёма</Link>}</div></div>
    {error&&<div className="workspace-alert" role="alert"><span>{error}</span><button type="button" onClick={()=>void refresh()}>Повторить</button></div>}
    <section className="dashboard-metrics" aria-label="Ключевые показатели">
      {metricDefinitions.slice(0,3).map((metric)=>{const value=summary.metrics[metric.key];return <article className="dashboard-metric-card dashboard-metric-card-featured" key={metric.key}>
        <div className="dashboard-metric-icon"><FontAwesomeIcon icon={metric.icon} aria-hidden="true"/></div><div className="dashboard-metric-copy"><span>{metric.label}</span><strong className="tabular-nums"><CountingNumber number={value} decimalPlaces={metric.decimals&&!Number.isInteger(value)?2:0} decimalSeparator="," thousandSeparator=" "/></strong><small>{metric.hint}</small></div>
      </article>;})}
    </section>
    <div className="dashboard-lower-grid">
      <section className="dashboard-action-panel" aria-labelledby="dashboard-actions-title"><div className="dashboard-panel-heading"><div><span className="panel-overline">ТРЕБУЕТ ВНИМАНИЯ</span><h2 id="dashboard-actions-title">Ближайшие события</h2></div><span className="dashboard-panel-count">{summary.actionItems.length}</span></div>
        {summary.actionItems.length?<ul className="dashboard-action-list">{summary.actionItems.map((item)=><li key={item.id}><Link href={item.href} className="dashboard-action-link"><span className={`dashboard-action-icon urgency-${item.urgency}`}><FontAwesomeIcon icon={actionIcons[item.kind]} aria-hidden="true"/></span><span className="dashboard-action-copy"><strong>{item.title}</strong><small>{item.detail}</small></span><time dateTime={item.dueOn??undefined}>{formatDate(item.dueOn)}</time><FontAwesomeIcon className="dashboard-action-arrow" icon={faArrowRight} aria-hidden="true"/></Link></li>)}</ul>
          :<div className="dashboard-empty"><FontAwesomeIcon icon={faListCheck} aria-hidden="true"/><strong>Срочных событий нет</strong><p>Новые кадровые согласования и ближайшие сроки появятся здесь автоматически.</p></div>}
      </section>
      <aside className="dashboard-readiness" aria-labelledby="dashboard-readiness-title"><span className="panel-overline">ПОКРЫТИЕ ДАННЫХ</span><h2 id="dashboard-readiness-title">Что учитывает сводка</h2><ul><li><FontAwesomeIcon icon={faUsers} aria-hidden="true"/><span><strong>Сотрудники и FTE</strong><small>Только действующие назначения в пределах ваших прав.</small></span></li><li><FontAwesomeIcon icon={faFileShield} aria-hidden="true"/><span><strong>Сроки и документы</strong><small>Документы учитываются только при доступе к чувствительным данным.</small></span></li><li><FontAwesomeIcon icon={faLayerGroup} aria-hidden="true"/><span><strong>Штатные вакансии</strong><small>Считаются только по внесённым и действующим штатным единицам.</small></span></li></ul></aside>
    </div>
    <section className="dashboard-secondary-metrics" aria-labelledby="dashboard-secondary-title">
      <h2 id="dashboard-secondary-title">Дополнительные показатели</h2>
      <div className="dashboard-metrics">{metricDefinitions.slice(3).map((metric)=>{const value=summary.metrics[metric.key];return <article className="dashboard-metric-card" key={metric.key}>
        <div className="dashboard-metric-icon"><FontAwesomeIcon icon={metric.icon} aria-hidden="true"/></div><div className="dashboard-metric-copy"><span>{metric.label}</span><strong className="tabular-nums"><CountingNumber number={value} decimalPlaces={metric.decimals&&!Number.isInteger(value)?2:0} decimalSeparator="," thousandSeparator=" "/></strong><small>{metric.hint}</small></div>
      </article>;})}</div>
    </section>
  </>;
}

export function DashboardWorkspace(){return <EmployeeShell section="dashboard">{(session)=> <DashboardContent canCreate={['platform_admin','hr_admin','hr_specialist'].includes(session.user.role)}/>}</EmployeeShell>;}
