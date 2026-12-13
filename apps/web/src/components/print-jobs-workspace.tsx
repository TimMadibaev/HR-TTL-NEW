'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBan, faCheck, faDownload, faIdCard, faPrint, faRotateRight, faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, CredentialPrintJob, CredentialPrintJobStatus } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { cancelPrintJob, confirmPrintJob, getPrintJobs, rejectPrintJob } from '@/lib/employment';
import { EmployeeShell } from './employee-shell';

type Filter='all'|CredentialPrintJobStatus;
const filters:Array<[Filter,string]>=[['all','Все'],['queued','В очереди'],['pdf_ready','Готовы к печати'],['operator_confirmed','Напечатаны'],['operator_rejected','Отклонены'],['failed','Ошибки']];
const statusLabels:Record<CredentialPrintJobStatus,string>={queued:'В очереди',claimed:'Принято агентом',rendering:'Формируется PDF',pdf_ready:'PDF готов',failed:'Ошибка',cancelled:'Отменено',operator_confirmed:'Печать подтверждена',operator_rejected:'Отклонено оператором'};
const dateTime=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dushanbe'}).format(new Date(value));

function Queue({session}:{session:AuthSession}){
  const router=useRouter();const [items,setItems]=useState<CredentialPrintJob[]|null>(null);const [filter,setFilter]=useState<Filter>('all');
  const [error,setError]=useState<string|null>(null);const [message,setMessage]=useState<string|null>(null);const [busy,setBusy]=useState<string|null>(null);
  const [action,setAction]=useState<{id:string;mode:'confirm'|'reject'}|null>(null);
  const canOperate=session.user.role==='hr_admin'||session.user.role==='hr_specialist';
  const load=useCallback(async()=>{setItems(null);setError(null);try{setItems(await getPrintJobs(filter==='all'?undefined:filter));}
    catch(cause){if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}setError(cause instanceof Error?cause.message:'Не удалось загрузить очередь.');}},[filter,router]);
  useEffect(()=>{let active=true;getPrintJobs(filter==='all'?undefined:filter).then((value)=>{if(active)setItems(value);}).catch((cause:unknown)=>{
    if(!active)return;if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
    setError(cause instanceof Error?cause.message:'Не удалось загрузить очередь.');});return()=>{active=false;};},[filter,router]);
  async function mutate(id:string,task:()=>Promise<CredentialPrintJob>,success:string){setBusy(id);setError(null);setMessage(null);try{await task();setAction(null);setMessage(success);await load();}catch(cause){setError(cause instanceof Error?cause.message:'Операция не выполнена.');}finally{setBusy(null);}}
  return <>
    <div className="content-heading print-heading"><div><div className="section-eyebrow">УДОСТОВЕРЕНИЯ СОТРУДНИКОВ</div><h1>Очередь печати</h1><p>PDF хранится 24 часа. Фактическая печать фиксируется отдельно после визуальной проверки макета.</p></div><button className="secondary-button" type="button" onClick={()=>void load()}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/> Обновить</button></div>
    <div className="print-security-note" role="note"><FontAwesomeIcon icon={faIdCard} aria-hidden="true"/><span>Система различает формирование PDF и физическую печать. Подтверждайте только проверенные экземпляры.</span></div>
    {message&&<div className="approval-success print-feedback" role="status">{message}</div>}{error&&<div className="workspace-alert print-feedback" role="alert"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/><span>{error}</span></div>}
    <div className="approval-tabs" aria-label="Фильтр заданий">{filters.map(([value,label])=><button key={value} className={filter===value?'approval-tab approval-tab-active':'approval-tab'} type="button" aria-pressed={filter===value} onClick={()=>{setItems(null);setFilter(value);}}>{label}</button>)}</div>
    <section className="print-queue" aria-label="Задания печати">
      {!items?<div className="employee-empty" aria-live="polite">Загружаем очередь…</div>:items.length===0?<div className="employee-empty"><h2>Заданий нет</h2><p>Для выбранного фильтра очередь пуста.</p></div>:
      <ul className="print-job-list">{items.map((job)=><li className="print-job-card" key={job.id}>
        <div className="print-job-main"><span className="print-job-icon"><FontAwesomeIcon icon={faPrint} aria-hidden="true"/></span><span><strong>{job.employeeFullName}</strong><small>Шаблон {job.templateId} · {job.copies} экз. · создано {dateTime(job.createdAt)}</small></span></div>
        <div className="print-job-state"><span className={`record-status print-status-${job.status}`}>{statusLabels[job.status]}</span>{job.agentId&&<small>Агент: {job.agentId}</small>}{job.pdfExpiresAt&&job.status==='pdf_ready'&&<small>PDF до {dateTime(job.pdfExpiresAt)}</small>}</div>
        {job.status==='operator_confirmed'&&<div className="print-result"><strong>{job.printedCopies} экз. · {job.printerName}</strong><small>{job.confirmedByDisplayName} · {job.confirmedAt?dateTime(job.confirmedAt):''}</small>{job.operatorNotes&&<p>{job.operatorNotes}</p>}</div>}
        {job.status==='operator_rejected'&&<div className="print-result print-result-rejected"><strong>Причина отклонения</strong><p>{job.operatorNotes}</p><small>{job.confirmedByDisplayName} · {job.confirmedAt?dateTime(job.confirmedAt):''}</small></div>}
        <div className="print-job-actions">{['pdf_ready','operator_confirmed'].includes(job.status)&&job.pdfExpiresAt&&new Date(job.pdfExpiresAt)>new Date()&&<a className="secondary-button compact-button" href={`/api/v1/credential-print-jobs/${encodeURIComponent(job.id)}/pdf`}><FontAwesomeIcon icon={faDownload} aria-hidden="true"/> Скачать PDF</a>}
          {canOperate&&job.status==='pdf_ready'&&<><button className="primary-button compact-button" type="button" onClick={()=>setAction({id:job.id,mode:'confirm'})}><FontAwesomeIcon icon={faCheck} aria-hidden="true"/> Подтвердить печать</button><button className="secondary-button compact-button print-reject-button" type="button" onClick={()=>setAction({id:job.id,mode:'reject'})}><FontAwesomeIcon icon={faBan} aria-hidden="true"/> Отклонить</button></>}
          {canOperate&&job.status==='queued'&&<button className="secondary-button compact-button" type="button" disabled={busy===job.id} onClick={()=>void mutate(job.id,()=>cancelPrintJob(job.id,session.csrfToken),'Задание отменено.')}><FontAwesomeIcon icon={faBan} aria-hidden="true"/> Отменить</button>}
        </div>
        {action?.id===job.id&&action.mode==='confirm'&&<form className="print-action-form" onSubmit={(event)=>{event.preventDefault();const form=new FormData(event.currentTarget);void mutate(job.id,()=>confirmPrintJob(job.id,{printedCopies:Number(form.get('copies')),printerName:String(form.get('printer')),notes:String(form.get('notes')||'')||undefined},session.csrfToken),'Фактическая печать подтверждена.');}}><h3>Подтверждение физической печати</h3><div><label>Напечатано, экз.<input name="copies" type="number" min="1" max={job.copies} defaultValue={job.copies} required/></label><label>Принтер<input name="printer" minLength={2} maxLength={120} placeholder="Например, Canon C3326i" required/></label></div><label>Примечание<textarea name="notes" maxLength={1000} rows={3}/></label><span><button className="secondary-button" type="button" onClick={()=>setAction(null)}>Закрыть</button><button className="primary-button" disabled={busy===job.id} type="submit">{busy===job.id?'Сохраняем…':'Подтвердить'}</button></span></form>}
        {action?.id===job.id&&action.mode==='reject'&&<form className="print-action-form print-action-reject" onSubmit={(event)=>{event.preventDefault();const form=new FormData(event.currentTarget);void mutate(job.id,()=>rejectPrintJob(job.id,String(form.get('reason')),session.csrfToken),'PDF отклонён оператором.');}}><h3>Отклонение PDF</h3><label>Причина<textarea name="reason" minLength={3} maxLength={1000} rows={3} placeholder="Что нужно исправить перед повторной печатью" required/></label><span><button className="secondary-button" type="button" onClick={()=>setAction(null)}>Закрыть</button><button className="danger-button" disabled={busy===job.id} type="submit">{busy===job.id?'Сохраняем…':'Отклонить PDF'}</button></span></form>}
      </li>)}</ul>}
    </section>
  </>;
}

export function PrintJobsWorkspace(){return <EmployeeShell section="printing">{(session)=><Queue session={session}/>}</EmployeeShell>;}
