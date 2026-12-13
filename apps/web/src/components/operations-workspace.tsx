'use client';

import { useCallback,useEffect,useMemo,useState } from 'react';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowsRotate,faCircleCheck,faClockRotateLeft,faRotateRight,faServer,faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,OperationalIncident,OperationalIncidents } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { getOperationalIncidents,retryOperationalIncident } from '@/lib/operations';
import { EmployeeShell } from './employee-shell';

type Filter='open'|'all'|'resolved';
const sourceLabels:Record<OperationalIncident['sourceType'],string>={
  personnel_application:'Применение кадровых решений',outbox_publish:'Передача экспорта в очередь',employee_export:'Формирование экспорта',
  audit_anchor:'Внешнее закрепление аудита',
};
const dateTime=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dushanbe'}).format(new Date(value));

function Center({session}:{session:AuthSession}){
  const router=useRouter();const [data,setData]=useState<OperationalIncidents|null>(null);const [filter,setFilter]=useState<Filter>('open');
  const [busy,setBusy]=useState<string|null>(null);const [error,setError]=useState<string|null>(null);const [message,setMessage]=useState<string|null>(null);
  const load=useCallback(async(silent=false)=>{if(!silent)setData(null);try{setData(await getOperationalIncidents());setError(null);}
    catch(cause){if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}setError(cause instanceof Error?cause.message:'Не удалось загрузить состояние системы.');}},[router]);
  useEffect(()=>{let active=true;getOperationalIncidents().then((value)=>{if(active){setData(value);setError(null);}}).catch((cause:unknown)=>{
    if(!active)return;if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
    setError(cause instanceof Error?cause.message:'Не удалось загрузить состояние системы.');});return()=>{active=false;};},[router]);
  useEffect(()=>{if(!data?.items.some((item)=>item.status==='open'&&item.retryMode==='automatic'))return;
    const timer=window.setInterval(()=>void load(true),15_000);return()=>window.clearInterval(timer);},[data?.items,load]);
  const items=useMemo(()=>data?.items.filter((item)=>filter==='all'||item.status===filter)??null,[data,filter]);
  async function retry(item:OperationalIncident){setBusy(item.id);setError(null);setMessage(null);try{
    await retryOperationalIncident(item.id,session.csrfToken);setMessage('Повторный запуск поставлен в очередь. Инцидент закроется после успешного выполнения.');await load(true);
  }catch(cause){setError(cause instanceof Error?cause.message:'Не удалось повторить задачу.');}finally{setBusy(null);}}
  return <>
    <div className="content-heading operations-heading"><div><div className="section-eyebrow">НАДЁЖНОСТЬ И ФОНОВЫЕ ПРОЦЕССЫ</div><h1>Контроль системы</h1><p>Здесь администратор видит задачи, которым нужна проверка, и результат автоматического восстановления.</p></div><button className="secondary-button" type="button" onClick={()=>void load()}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/> Обновить</button></div>
    {error&&<div className="workspace-alert operations-feedback" role="alert"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/><span>{error}</span></div>}
    {message&&<div className="approval-success operations-feedback" role="status">{message}</div>}
    <section className="operations-summary" aria-label="Сводка операционного контроля">
      <article><span className="operations-metric-icon operations-metric-open"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/></span><span><small>Открытые проблемы</small><strong>{data?.summary.open??'—'}</strong></span></article>
      <article><span className="operations-metric-icon operations-metric-critical"><FontAwesomeIcon icon={faServer} aria-hidden="true"/></span><span><small>Критические</small><strong>{data?.summary.critical??'—'}</strong></span></article>
      <article><span className="operations-metric-icon operations-metric-auto"><FontAwesomeIcon icon={faArrowsRotate} aria-hidden="true"/></span><span><small>Повторятся автоматически</small><strong>{data?.summary.automaticRetry??'—'}</strong></span></article>
    </section>
    <div className="operations-toolbar"><div className="approval-tabs" aria-label="Фильтр инцидентов">{([['open','Открытые'],['all','Все'],['resolved','Закрытые']] as Array<[Filter,string]>).map(([value,label])=><button key={value} className={filter===value?'approval-tab approval-tab-active':'approval-tab'} type="button" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}</button>)}</div><small>Показываются последние 200 событий</small></div>
    <section className="operations-list-section" aria-label="Операционные инциденты" aria-live="polite">
      {!items?<div className="employee-empty">Проверяем фоновые процессы…</div>:items.length===0?<div className="employee-empty"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true"/><h2>{filter==='open'?'Система работает штатно':'Событий пока нет'}</h2><p>{filter==='open'?'Открытых операционных проблем нет.':'В выбранной группе нет событий.'}</p></div>:
      <ul className="operations-list">{items.map((item)=><li key={item.id} className={item.status==='open'?'operations-card operations-card-open':'operations-card'}>
        <span className={`operations-state-icon operations-state-${item.status}`}><FontAwesomeIcon icon={item.status==='open'?faTriangleExclamation:faCircleCheck} aria-hidden="true"/></span>
        <div className="operations-copy"><div className="operations-title"><strong>{item.title}</strong><span className={`record-status operations-status-${item.status}`}>{item.status==='open'?'Требует внимания':'Закрыт'}</span>{item.severity==='critical'&&<span className="operations-critical">Критично</span>}</div><p>{item.summary}</p><dl><div><dt>Процесс</dt><dd>{sourceLabels[item.sourceType]}</dd></div><div><dt>Попыток</dt><dd>{item.attemptCount}</dd></div><div><dt>Последнее событие</dt><dd>{dateTime(item.lastOccurredAt)}</dd></div><div><dt>Код</dt><dd className="operations-code">{item.errorCode}</dd></div></dl>{item.status==='open'&&item.retryMode==='automatic'&&<div className="operations-retry-note"><FontAwesomeIcon icon={faClockRotateLeft} aria-hidden="true"/> Следующая автоматическая попытка: {item.nextRetryAt?dateTime(item.nextRetryAt):'в ближайшее время'}</div>}</div>
        <div className="operations-actions">{item.canRetry&&<button className="primary-button compact-button" type="button" disabled={busy===item.id} onClick={()=>void retry(item)}><FontAwesomeIcon icon={faRotateRight} spin={busy===item.id} aria-hidden="true"/> {busy===item.id?'Запускаем…':'Повторить'}</button>}</div>
      </li>)}</ul>}
    </section>
  </>;
}

export function OperationsWorkspace(){return <EmployeeShell section="operations">{(session)=><Center session={session}/>}</EmployeeShell>;}
