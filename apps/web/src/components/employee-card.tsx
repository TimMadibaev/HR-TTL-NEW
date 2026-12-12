'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowLeft, faArrowRightArrowLeft, faBriefcase, faCalendarXmark,
  faCircleCheck, faCircleExclamation, faUser, faUserMinus,
} from '@fortawesome/free-solid-svg-icons';
import type { AuthSession } from '@ttl-hr/contracts';
import { ApiError, getOrganizationTree } from '@/lib/api';
import {
  createEndSecondaryDraft, createTerminateEmployeeDraft, createTransferPrimaryDraft,
  getEmployee, peakFte, type EmployeeDetail,
} from '@/lib/employees';
import { EmployeeShell } from './employee-shell';
import { EmployeeDocuments } from './employee-documents';
import { EmployeePhotoConsent } from './employee-photo-consent';
import { EmployeeProfileSections } from './employee-profile-sections';
import { EmployeeProfileEditor } from './employee-profile-editor';
import { EmployeePhotoEditor } from './employee-photo-editor';
import { EmployeeEmployment } from './employee-employment';
import { EmployeeAppointmentHistory } from './employee-appointment-history';
import { EmployeeStatusBadge } from './employee-status-badge';
import { organizationDepartments,organizationPositionOptions,type OrganizationPositionOption } from '@/lib/hr-reference-data';

function formatDate(value:string):string {
  const [year,month,day]=value.split('-').map(Number);
  return new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'})
    .format(new Date(Date.UTC(year,month-1,day)));
}
function isIsoDate(value:string):boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed=new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10)===value;
}
const assignmentStatusLabels:Record<string,string>={planned:'Планируется',active:'Действует',ended:'Завершено'};
const missingFieldLabels:Record<string,string>={birthDate:'Дата рождения',hireDate:'Дата приёма',
  positionName:'Должность',departmentName:'Подразделение',terminationDate:'Дата увольнения'};

function Card({id,session}:{id:string;session:AuthSession}) {
  const router=useRouter();
  const canCreate=['platform_admin','hr_specialist','hr_admin'].includes(session.user.role);
  const [record,setRecord]=useState<EmployeeDetail|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [actionError,setActionError]=useState<string|null>(null);
  const [positionsList,setPositionsList]=useState<OrganizationPositionOption[]>([]);
  const [positionsError,setPositionsError]=useState<string|null>(null);
  const [closingId,setClosingId]=useState<string|null>(null);
  const [closingDate,setClosingDate]=useState('');
  const [closingBasis,setClosingBasis]=useState('');
  const [transferringId,setTransferringId]=useState<string|null>(null);
  const [transferDepartment,setTransferDepartment]=useState('');
  const [transferPosition,setTransferPosition]=useState('');
  const [transferFte,setTransferFte]=useState('1');
  const [transferDate,setTransferDate]=useState('');
  const [transferBasis,setTransferBasis]=useState('');
  const [terminating,setTerminating]=useState(false);
  const [terminationDate,setTerminationDate]=useState('');
  const [terminationBasis,setTerminationBasis]=useState('');
  const [terminationErrors,setTerminationErrors]=useState<{date?:string;basis?:string}>({});
  const [minimumTerminationDate,setMinimumTerminationDate]=useState('');
  const terminationHeadingRef=useRef<HTMLHeadingElement>(null);
  const actionErrorRef=useRef<HTMLDivElement>(null);
  const [busy,setBusy]=useState(false);
  const [createdDraft,setCreatedDraft]=useState<{id:string;label:string}|null>(null);
  const [activeCardTab,setActiveCardTab]=useState<'profile'|'appointments'|'documents'>('profile');

  const refreshRecord=useCallback(async()=>{
    const value=await getEmployee(id);setRecord(value);return value;
  },[id]);

  useEffect(()=>{
    let active=true;
    getEmployee(id).then((value)=>{if(active)setRecord(value);}).catch((cause:unknown)=>{
      if (!active) return;
      if (cause instanceof ApiError && cause.status===401) {router.replace('/login');return;}
      setError(cause instanceof ApiError && cause.status===404 ? 'Карточка не найдена.'
        : cause instanceof Error ? cause.message : 'Карточка не загрузилась.');
    });
    return ()=>{active=false;};
  },[id,router]);
  useEffect(()=>{
    if (!canCreate) return;
    let active=true;
    getOrganizationTree().then((tree)=>{if(active)setPositionsList(organizationPositionOptions(tree.roots));})
      .catch(()=>{if(active)setPositionsError('Не удалось загрузить список должностей. Обновите страницу.');});
    return ()=>{active=false;};
  },[canCreate]);
  useEffect(()=>{if(terminating)terminationHeadingRef.current?.focus();},[terminating]);
  useEffect(()=>{
    if (!terminating || (!terminationDate && !terminationBasis)) return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[terminating,terminationDate,terminationBasis]);
  useEffect(()=>{if(actionError)actionErrorRef.current?.focus();},[actionError]);

  const primary=record?.assignments.find((assignment)=>assignment.kind==='primary' && assignment.status==='active')
    ?? record?.assignments.find((assignment)=>assignment.kind==='primary' && assignment.status==='planned')
    ?? record?.assignments.filter((assignment)=>assignment.kind==='primary' && assignment.status==='ended').at(-1);
  const secondaryCount=record?.assignments.filter((assignment)=>assignment.kind==='secondary'
    && assignment.status===(record.employee.status==='candidate'?'planned':'active')).length ?? 0;
  const totalFte=record ? record.employee.status==='candidate'
    ? peakFte(record.assignments.filter((assignment)=>assignment.status==='planned'))
    : record.assignments.filter((assignment)=>assignment.status==='active')
      .reduce((sum,assignment)=>sum+assignment.fte,0) : 0;
  const canTerminate=canCreate && Boolean(record && ['active','on_leave','suspended'].includes(record.employee.status));
  const affectedAssignments=record?.assignments.filter((assignment)=>
    assignment.status==='active' || assignment.status==='planned') ?? [];
  const departments=organizationDepartments(positionsList);

  function openEnd(appointmentId:string) {
    setTerminating(false);setTransferringId(null);setClosingId(appointmentId);setClosingDate('');setClosingBasis('');
    setCreatedDraft(null);setActionError(null);
  }
  function openTransfer(appointmentId:string,fte:number) {
    const current=record?.assignments.find((assignment)=>assignment.id===appointmentId);
    const currentOption=positionsList.find((option)=>option.id===current?.positionId);
    setTerminating(false);setClosingId(null);setTransferringId(appointmentId);setTransferDepartment(currentOption?.departmentId??'');setTransferPosition('');setTransferFte(String(fte));
    setTransferDate('');setTransferBasis('');setCreatedDraft(null);setActionError(null);
  }
  function openTermination() {
    setClosingId(null);setTransferringId(null);setTerminating(true);
    setMinimumTerminationDate(new Intl.DateTimeFormat('en-CA',{
      timeZone:'Asia/Dushanbe',year:'numeric',month:'2-digit',day:'2-digit',
    }).format(new Date()));
    setTerminationDate('');setTerminationBasis('');setTerminationErrors({});
    setCreatedDraft(null);setActionError(null);
  }
  function cancelTermination() {
    if ((terminationDate || terminationBasis) && !window.confirm('Несохранённые данные проекта увольнения будут потеряны. Закрыть форму?')) return;
    setTerminating(false);setTerminationErrors({});
  }
  async function terminateEmployee(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy || !canTerminate)return;
    const errors:{date?:string;basis?:string}={};
    if (!isIsoDate(terminationDate))
      errors.date='Укажите дату последнего рабочего дня.';
    else if (minimumTerminationDate && terminationDate<minimumTerminationDate)
      errors.date='Последний рабочий день не может быть в прошлом.';
    if (terminationBasis.trim().length<3 || terminationBasis.trim().length>2000)
      errors.basis='Укажите основание от 3 до 2000 символов.';
    setTerminationErrors(errors);
    if (Object.keys(errors).length) {
      requestAnimationFrame(()=>document.getElementById(errors.date?'termination-date':'termination-basis')?.focus());
      return;
    }
    setBusy(true);setActionError(null);setCreatedDraft(null);
    try {
      const result=await createTerminateEmployeeDraft(id,{
        effectiveDate:terminationDate,basis:terminationBasis.trim(),
      },session.csrfToken);
      setCreatedDraft({id:result.draftId,label:'Проект увольнения создан. Статус сотрудника и назначения пока не изменились.'});
      setTerminating(false);setTerminationDate('');setTerminationBasis('');setTerminationErrors({});
    } catch(cause) {setActionError(cause instanceof Error ? cause.message : 'Проект не сохранён.');}
    finally {setBusy(false);}
  }
  async function endSecondary(event:FormEvent<HTMLFormElement>,appointmentId:string) {
    event.preventDefault();if(busy)return;
    setBusy(true);setActionError(null);setCreatedDraft(null);
    try {
      const result=await createEndSecondaryDraft(id,appointmentId,{
        effectiveDate:closingDate,basis:closingBasis.trim(),
      },session.csrfToken);
      setCreatedDraft({id:result.draftId,label:'Проект завершения совмещения создан.'});
      setClosingId(null);setClosingDate('');setClosingBasis('');
    } catch(cause) {setActionError(cause instanceof Error ? cause.message : 'Проект не сохранён.');}
    finally {setBusy(false);}
  }
  async function transferPrimary(event:FormEvent<HTMLFormElement>,appointmentId:string) {
    event.preventDefault();if(busy)return;
    setBusy(true);setActionError(null);setCreatedDraft(null);
    try {
      const result=await createTransferPrimaryDraft(id,appointmentId,{
        positionId:transferPosition,fte:Number(transferFte),effectiveDate:transferDate,basis:transferBasis.trim(),
      },session.csrfToken);
      setCreatedDraft({id:result.draftId,label:'Проект перевода создан.'});
      setTransferringId(null);setTransferPosition('');setTransferDate('');setTransferBasis('');
    } catch(cause) {setActionError(cause instanceof Error ? cause.message : 'Проект не сохранён.');}
    finally {setBusy(false);}
  }

  return <>
    <Link className="employee-back" href="/employees"><FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> К реестру</Link>
    {error ? <div className="employee-empty" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><h1>Карточка недоступна</h1><p>{error}</p></div>
      : !record ? <div className="employee-empty" aria-live="polite">Загружаем карточку…</div> : <>
        <div className="employee-card-header"><div className="employee-card-photo"><span className={`employee-card-avatar ${record.photo?'has-photo':''}`}>{record.photo
          ?<Image src={`${record.photo.url}?v=${encodeURIComponent(record.photo.documentId)}`} alt={`Фотография сотрудника ${record.employee.fullName}`} width={156} height={208} unoptimized/>
          :<FontAwesomeIcon icon={faUser} aria-hidden="true" />}</span>{record.actions.manageDocuments&&<EmployeePhotoEditor employeeId={id}
            employeeName={record.employee.fullName} currentPhotoUrl={record.photo?`${record.photo.url}?v=${encodeURIComponent(record.photo.documentId)}`:null}
            session={session} onSaved={()=>void refreshRecord().catch(()=>undefined)}/>}</div><div className="employee-card-headline"><div className="section-eyebrow">КАРТОЧКА СОТРУДНИКА</div><h1>{record.employee.fullName}</h1><div className="employee-card-summary"><EmployeeStatusBadge status={record.employee.status}/><span>{primary ? `${record.employee.status==='candidate'?'Планируется: ':''}${primary.positionName}` : 'Основная должность не назначена'}</span><span>Совмещений: {secondaryCount}</span><span>{record.employee.status==='candidate'?'План: ':''}Ставка: {totalFte.toLocaleString('ru-RU')}</span></div></div></div>
        {(record.actions.updateProfile||canTerminate)&&!terminating&&!closingId&&!transferringId&&<div className="employee-card-actions">
          {record.actions.updateProfile&&<EmployeeProfileEditor record={record} session={session} onSaved={setRecord}
            canCreateDraft={canCreate} positions={positionsList} positionsError={positionsError}
            primary={record.assignments.find((assignment)=>assignment.kind==='primary'&&assignment.status==='active')??null}
            hasPlannedPrimary={record.assignments.some((assignment)=>assignment.kind==='primary'&&assignment.status==='planned')}
            onDraftCreated={(draft)=>{setCreatedDraft(draft);void refreshRecord().catch(()=>undefined);}}/>}
          {canTerminate&&<button className="secondary-button termination-trigger" type="button" disabled={busy} onClick={openTermination}><FontAwesomeIcon icon={faUserMinus} aria-hidden="true" /> Подготовить увольнение</button>}
        </div>}
        {record.employee.status==='candidate' && <div className="employee-note" role="note">Проект приёма сохранён и ещё не отправлен на согласование. Назначения пока не действуют.</div>}
        {record.legacyIncomplete && <div className="employee-note" role="note">
          <strong>Карточка перенесена из старой системы и требует проверки.</strong>{' '}
          Доступные исходные сведения сохранены. Заполните недостающие поля: {record.legacyIncomplete.missingFields
            .map((field)=>missingFieldLabels[field]??field).join(', ')}.
          {(record.legacyIncomplete.departmentName||record.legacyIncomplete.positionName||record.legacyIncomplete.hireDate)&&<span>{' '}
            Исходные кадровые данные: {[record.legacyIncomplete.departmentName,record.legacyIncomplete.positionName,
              record.legacyIncomplete.hireDate?`приём ${formatDate(record.legacyIncomplete.hireDate)}`:null].filter(Boolean).join(' · ')}.</span>}
        </div>}
        {actionError && <div className="form-error approval-feedback" role="alert" tabIndex={-1} ref={actionErrorRef}><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /> {actionError}</div>}
        {createdDraft && <div className="approval-success approval-feedback" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> {createdDraft.label} <Link href={`/approvals/${encodeURIComponent(createdDraft.id)}`}>Открыть и отправить на согласование</Link></div>}
        {canTerminate && terminating && <section id="termination-panel" className="employee-info-panel termination-panel" aria-labelledby="termination-heading"><div className="termination-panel-heading"><div><div className="section-eyebrow">КАДРОВЫЙ ПРОЕКТ</div><h2 id="termination-heading" ref={terminationHeadingRef} tabIndex={-1}>Подготовить увольнение</h2><p>Проект не меняет статус сотрудника. После согласований и решения генерального директора увольнение вступит в силу в выбранный последний рабочий день в 23:59:59 по времени Душанбе.</p></div><button className="secondary-button" type="button" disabled={busy} onClick={cancelTermination}>Закрыть</button></div><div className="termination-impact" role="note"><h3>Затрагиваемые назначения</h3><p>Действующие назначения завершатся, а будущие планируемые — будут отменены.</p>{affectedAssignments.length ? <ul>{affectedAssignments.map((assignment)=><li key={assignment.id}><strong>{assignment.positionName}</strong><span>{assignment.kind==='primary'?'Основная должность':'Совмещение'} · {assignment.fte.toLocaleString('ru-RU')} ставки · {assignment.status==='planned'?`планируется с ${formatDate(assignment.effectiveFrom)}`:'действует'}</span></li>)}</ul> : <p>Действующих и запланированных назначений в карточке нет. Проверьте сведения перед созданием проекта.</p>}</div><form className="termination-form" onSubmit={(event)=>void terminateEmployee(event)} noValidate><label htmlFor="termination-date">Последний рабочий день<input id="termination-date" required type="date" min={minimumTerminationDate||undefined} value={terminationDate} aria-invalid={Boolean(terminationErrors.date)} aria-describedby={terminationErrors.date?'termination-date-error':'termination-date-hint'} onChange={(event)=>{setTerminationDate(event.target.value);setTerminationErrors((current)=>({...current,date:undefined}));}} /></label><p id="termination-date-hint" className="field-hint">Увольнение вступит в силу в 23:59:59 выбранного дня по времени Душанбе.</p>{terminationErrors.date && <p id="termination-date-error" className="form-error" role="alert">{terminationErrors.date}</p>}<label htmlFor="termination-basis">Основание<textarea id="termination-basis" required minLength={3} maxLength={2000} rows={4} value={terminationBasis} aria-invalid={Boolean(terminationErrors.basis)} aria-describedby={terminationErrors.basis?'termination-basis-error':'termination-basis-hint'} onChange={(event)=>{setTerminationBasis(event.target.value);setTerminationErrors((current)=>({...current,basis:undefined}));}} /></label><p id="termination-basis-hint" className="field-hint">Укажите документ или обстоятельства, на основании которых подготовлен проект.</p>{terminationErrors.basis && <p id="termination-basis-error" className="form-error" role="alert">{terminationErrors.basis}</p>}<div className="termination-form-actions"><button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':'Создать проект увольнения'}</button><button className="secondary-button" type="button" disabled={busy} onClick={cancelTermination}>Отмена</button></div></form></section>}
        <div className="employee-card-tabs" role="tablist" aria-label="Разделы карточки сотрудника" onKeyDown={(event)=>{if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;event.preventDefault();const tabs=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));const current=tabs.indexOf(document.activeElement as HTMLButtonElement);const next=tabs[(current+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];next?.focus();next?.click();}}>
          {([['profile','Кадровые данные'],['appointments','Назначения'],['documents','Документы']] as const).map(([tab,label])=><button key={tab} id={`employee-tab-${tab}`} type="button" role="tab" aria-selected={activeCardTab===tab} aria-controls={`employee-panel-${tab}`} tabIndex={activeCardTab===tab?0:-1} onClick={()=>setActiveCardTab(tab)}>{label}</button>)}
        </div>
        <div id="employee-panel-profile" className="employee-card-tab-panel" role="tabpanel" aria-labelledby="employee-tab-profile" hidden={activeCardTab!=='profile'} tabIndex={0}><EmployeeProfileSections record={record} /></div>
        <div id="employee-panel-appointments" className="employee-card-tab-panel" role="tabpanel" aria-labelledby="employee-tab-appointments" hidden={activeCardTab!=='appointments'} tabIndex={0}>
        <div className="employee-card-grid"><section className="employee-info-panel employee-assignment-panel" aria-labelledby="assignment-heading"><h2 id="assignment-heading">Назначения и совмещения</h2>{record.assignments.length===0?<p className="detail-muted">Назначений пока нет.</p>:<ul className="assignment-list">{record.assignments.map((assignment)=><li className="assignment-list-item" key={assignment.id}><div className="assignment-row-main"><span className="assignment-icon"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true" /></span><span><strong>{assignment.positionName}</strong><small>{assignment.organizationPath?.length?`${assignment.organizationPath.join(' / ')} · `:''}{assignment.kind==='primary'?'Основная должность':'Совмещение'} · Ставка: {assignment.fte.toLocaleString('ru-RU')}</small><small>С {formatDate(assignment.effectiveFrom)}{assignment.effectiveTo?` по ${formatDate(assignment.effectiveTo)}`:''} · {assignmentStatusLabels[assignment.status]??assignment.status}</small></span></div>
            {canCreate && !terminating && assignment.status==='active' && assignment.kind==='primary' && transferringId!==assignment.id && <button className="secondary-button assignment-end-button" type="button" onClick={()=>openTransfer(assignment.id,assignment.fte)}><FontAwesomeIcon icon={faArrowRightArrowLeft} aria-hidden="true" /> Перевести</button>}
            {canCreate && !terminating && assignment.status==='active' && assignment.kind==='secondary' && closingId!==assignment.id && <button className="secondary-button assignment-end-button" type="button" onClick={()=>openEnd(assignment.id)}><FontAwesomeIcon icon={faCalendarXmark} aria-hidden="true" /> Завершить</button>}
            {transferringId===assignment.id && <form className="assignment-end-form assignment-transfer-form" onSubmit={(event)=>void transferPrimary(event,assignment.id)}><p>Текущая должность сохранится до утверждения генеральным директором и наступления даты перевода.</p><label>Новый отдел<select required value={transferDepartment} onChange={(event)=>{setTransferDepartment(event.target.value);setTransferPosition('');}}><option value="">Выберите отдел</option>{departments.map((department)=><option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Новая должность<select required disabled={!transferDepartment} value={transferPosition} onChange={(event)=>setTransferPosition(event.target.value)}><option value="">{transferDepartment?'Выберите должность':'Сначала выберите отдел'}</option>{positionsList.filter((item)=>item.departmentId===transferDepartment&&item.id!==assignment.positionId).map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Ставка<input required type="number" min="0.01" max="1" step="0.01" value={transferFte} onChange={(event)=>setTransferFte(event.target.value)} /></label><label>Дата перевода<input required type="date" min={assignment.effectiveFrom} value={transferDate} onChange={(event)=>setTransferDate(event.target.value)} /></label><label>Основание<textarea required minLength={3} maxLength={2000} rows={3} value={transferBasis} onChange={(event)=>setTransferBasis(event.target.value)} /></label>{positionsError && <p className="form-error" role="alert">{positionsError}</p>}<div><button className="primary-button" type="submit" disabled={busy||Boolean(positionsError)||!positionsList.length}>{busy?'Сохраняем…':'Создать проект'}</button><button className="secondary-button" type="button" disabled={busy} onClick={()=>setTransferringId(null)}>Отмена</button></div></form>}
            {closingId===assignment.id && <form className="assignment-end-form" onSubmit={(event)=>void endSecondary(event,assignment.id)}><p>Совмещение останется действующим до окончательного решения генерального директора.</p><label>Дата завершения<input required type="date" min={assignment.effectiveFrom} value={closingDate} onChange={(event)=>setClosingDate(event.target.value)} /></label><label>Основание<textarea required minLength={3} maxLength={2000} rows={3} value={closingBasis} onChange={(event)=>setClosingBasis(event.target.value)} /></label><div><button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':'Создать проект'}</button><button className="secondary-button" type="button" disabled={busy} onClick={()=>setClosingId(null)}>Отмена</button></div></form>}
          </li>)}</ul>}</section></div>
        <EmployeeAppointmentHistory employeeId={id} />
        <EmployeeEmployment employeeId={id} employeeStatus={record.employee.status} session={session}
          onDraft={(draft)=>setCreatedDraft(draft)} />
        </div>
        <div id="employee-panel-documents" className="employee-card-tab-panel" role="tabpanel" aria-labelledby="employee-tab-documents" hidden={activeCardTab!=='documents'} tabIndex={0}>
        <EmployeeDocuments employeeId={id} session={session} visible={record.visibility?.sensitive??false}
          canWrite={record.actions.manageDocuments} onPhotoChanged={()=>void refreshRecord().catch(()=>undefined)} />
        <EmployeePhotoConsent employeeId={id} session={session} visible={record.visibility?.sensitive??false} />
        </div>
      </>}
  </>;
}

export function EmployeeCard({id}:{id:string}) {
  return <EmployeeShell>{(session)=><Card id={id} session={session} />}</EmployeeShell>;
}
