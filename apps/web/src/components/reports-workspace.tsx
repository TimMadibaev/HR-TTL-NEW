'use client';

import { useCallback,useEffect,useMemo,useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCircleCheck,faClock,faDownload,faFileCsv,faFileExport,faLock,faRotateRight,
  faSpinner,faTriangleExclamation,faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession,CreateEmployeeExport,EmployeeExportCapabilities,EmployeeExportJob,EmployeeExportStatus } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { createEmployeeExport,getEmployeeExportCapabilities,getEmployeeExports } from '@/lib/reports';
import { EmployeeShell } from './employee-shell';
import { ReauthBox } from './reauth-box';

type Filter='all'|EmployeeExportStatus;
const statuses:Record<EmployeeExportStatus,{label:string;icon:typeof faClock}>={
  queued:{label:'В очереди',icon:faClock},processing:{label:'Формируется',icon:faSpinner},ready:{label:'Готов к скачиванию',icon:faCircleCheck},
  failed:{label:'Не выполнен',icon:faTriangleExclamation},expired:{label:'Срок хранения истёк',icon:faClock},
};
const employeeStatuses:Array<[CreateEmployeeExport['employeeStatus'],string]>=[['all','Все сотрудники'],['active','Действующие'],
  ['candidate','Кандидаты'],['on_leave','В отпуске'],['suspended','Приостановлены'],['terminated','Уволенные']];
const dateTime=(value:string)=>new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dushanbe'}).format(new Date(value));
const size=(bytes:number)=>bytes<1024?`${bytes} Б`:bytes<1024*1024?`${(bytes/1024).toFixed(1)} КБ`:`${(bytes/1024/1024).toFixed(1)} МБ`;

function Center({session}:{session:AuthSession}){
  const router=useRouter();const [items,setItems]=useState<EmployeeExportJob[]|null>(null);const [filter,setFilter]=useState<Filter>('all');
  const [capabilities,setCapabilities]=useState<EmployeeExportCapabilities|null>(null);
  const [open,setOpen]=useState(false);const [employeeStatus,setEmployeeStatus]=useState<CreateEmployeeExport['employeeStatus']>('all');
  const [verifiedUntil,setVerifiedUntil]=useState<string|null>(null);const [busy,setBusy]=useState(false);
  const [error,setError]=useState<string|null>(null);const [message,setMessage]=useState<string|null>(null);
  const canList=Boolean(capabilities?.listOwn||capabilities?.listAll);const allowed=Boolean(capabilities&&(canList||capabilities.create));
  const load=useCallback(async(silent=false)=>{if(!canList){setItems([]);return;}if(!silent)setItems(null);try{setItems(await getEmployeeExports());setError(null);}
    catch(cause){if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}setError(cause instanceof Error?cause.message:'Не удалось загрузить экспорты.');}},[canList,router]);
  useEffect(()=>{let active=true;getEmployeeExportCapabilities().then(async(value)=>{if(!active)return;setCapabilities(value);
    if(value.listOwn||value.listAll){const exports=await getEmployeeExports();if(active)setItems(exports);}else setItems([]);
  }).catch((cause:unknown)=>{if(!active)return;if(cause instanceof ApiError&&cause.status===401){router.replace('/login');return;}
    setError(cause instanceof Error?cause.message:'Не удалось загрузить права экспорта.');});return()=>{active=false;};},[router]);
  const hasActive=items?.some((item)=>item.status==='queued'||item.status==='processing')??false;
  useEffect(()=>{if(!hasActive)return;const timer=window.setInterval(()=>void load(true),5_000);return()=>window.clearInterval(timer);},[hasActive,load]);
  const visible=useMemo(()=>items?.filter((item)=>filter==='all'||item.status===filter)??null,[filter,items]);
  async function create(){if(!capabilities?.create)return;setBusy(true);setError(null);setMessage(null);try{const job=await createEmployeeExport({employeeStatus,idempotencyKey:crypto.randomUUID()},session.csrfToken);
    setOpen(false);setMessage(`Задание ${job.id} поставлено в очередь.`);if(canList)await load();}catch(cause){setError(cause instanceof Error?cause.message:'Не удалось создать экспорт.');}finally{setBusy(false);}}
  if(!capabilities)return <div className="employee-empty" aria-live="polite">Проверяем права экспорта…</div>;
  if(!allowed)return <div className="employee-empty"><h1>Экспорт недоступен</h1><p>Администратор может предоставить право на странице «Права доступа».</p></div>;
  const verified=Boolean(verifiedUntil&&new Date(verifiedUntil)>new Date());
  return <>
    <div className="content-heading reports-heading"><div><div className="section-eyebrow">КОНТРОЛИРУЕМАЯ ВЫГРУЗКА</div><h1>Отчёты и экспорт</h1><p>Фоновая подготовка CSV с учётом ваших прав доступа и полной фиксацией действий в аудите.</p></div>{capabilities.create&&<button className="primary-button" type="button" onClick={()=>setOpen(true)}><FontAwesomeIcon icon={faFileExport} aria-hidden="true"/> Новый экспорт</button>}</div>
    <div className="report-security-note" role="note"><FontAwesomeIcon icon={faLock} aria-hidden="true"/><span><strong>Защищённый экспорт.</strong> Файл зашифрован на диске, доступен только через систему и автоматически удаляется через 24 часа.</span></div>
    {message&&<div className="approval-success report-feedback" role="status">{message}</div>}{error&&<div className="workspace-alert report-feedback" role="alert"><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true"/><span>{error}</span></div>}
    {canList?<div className="reports-toolbar"><div className="approval-tabs" aria-label="Фильтр экспортов">{([['all','Все'],['queued','В очереди'],['processing','Формируются'],['ready','Готовы'],['failed','Ошибки'],['expired','Истёкшие']] as Array<[Filter,string]>).map(([value,label])=><button key={value} className={filter===value?'approval-tab approval-tab-active':'approval-tab'} type="button" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}</button>)}</div><button className="secondary-button" type="button" onClick={()=>void load()}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true"/> Обновить</button></div>:<div className="workspace-alert report-feedback" role="note"><FontAwesomeIcon icon={faLock} aria-hidden="true"/><span>Создание разрешено, но просмотр списка заданий ограничен администратором.</span></div>}
    <section className="report-list-section" aria-label="Задания экспорта" aria-live="polite">
      {!visible?<div className="employee-empty">Загружаем задания…</div>:visible.length===0?<div className="employee-empty"><FontAwesomeIcon icon={faFileCsv} aria-hidden="true"/><h2>Экспортов пока нет</h2><p>Создайте CSV — система подготовит его в фоновом режиме.</p></div>:
      <ul className="report-job-list">{visible.map((job)=>{const state=statuses[job.status];return <li className="report-job-card" key={job.id}>
        <div className="report-job-icon"><FontAwesomeIcon icon={state.icon} spin={job.status==='processing'} aria-hidden="true"/></div><div className="report-job-copy"><div className="report-job-title"><strong>Реестр сотрудников</strong><span className={`record-status report-status-${job.status}`}>{state.label}</span></div><p>{employeeStatuses.find(([value])=>value===job.employeeStatus)?.[1]} · CSV, UTF‑8</p><dl><div><dt>Создан</dt><dd>{dateTime(job.createdAt)}</dd></div><div><dt>Инициатор</dt><dd>{job.createdByName}</dd></div><div><dt>ID задачи</dt><dd className="report-job-id">{job.id}</dd></div>{job.status==='ready'&&<><div><dt>Строк</dt><dd>{job.rowCount}</dd></div><div><dt>Размер</dt><dd>{size(job.byteSize)}</dd></div><div><dt>Хранится до</dt><dd>{job.expiresAt?dateTime(job.expiresAt):'—'}</dd></div></>}</dl>{job.errorMessage&&<p className="form-error" role="alert">{job.errorMessage}</p>}</div>
        <div className="report-job-actions">{job.canDownload&&job.status==='ready'&&job.expiresAt&&new Date(job.expiresAt)>new Date()&&<a className="primary-button compact-button" href={`/api/v1/exports/${encodeURIComponent(job.id)}/content`}><FontAwesomeIcon icon={faDownload} aria-hidden="true"/> Скачать CSV, {size(job.byteSize)}</a>}</div>
      </li>;})}</ul>}
    </section>
    <Dialog.Root open={open} onOpenChange={setOpen}><Dialog.Portal><Dialog.Overlay className="drawer-overlay"/><Dialog.Content className="report-dialog"><div className="report-dialog-head"><div><Dialog.Title>Новый экспорт сотрудников</Dialog.Title><Dialog.Description>CSV содержит только рабочие данные, доступные вам сейчас. Параметры и результат фиксируются в аудите.</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true"/></button></Dialog.Close></div>
      <fieldset className="report-options"><legend>Состав реестра</legend><label>Статус сотрудника<select value={employeeStatus} onChange={(event)=>setEmployeeStatus(event.target.value as CreateEmployeeExport['employeeStatus'])}>{employeeStatuses.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><div className="report-field-summary"><strong>Поля первой версии</strong><p>ФИО, статус, основная должность, суммарная ставка и количество совмещений. Личные и паспортные данные не экспортируются.</p></div></fieldset>
      {!verified?<ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil}/>:<div className="report-verified" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true"/><span><strong>Личность подтверждена.</strong> Можно создать задание.</span></div>}
      <div className="report-dialog-actions"><Dialog.Close asChild><button className="secondary-button" type="button">Отмена</button></Dialog.Close><button className="primary-button" type="button" disabled={!verified||busy} onClick={()=>void create()}>{busy?'Создаём…':'Создать экспорт'}</button></div>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </>;
}

export function ReportsWorkspace(){return <EmployeeShell section="reports">{(session)=><Center session={session}/>}</EmployeeShell>;}
