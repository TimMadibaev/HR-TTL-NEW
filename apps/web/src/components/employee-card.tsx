'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowLeft, faArrowRightArrowLeft, faBriefcase, faCalendarXmark,
  faCircleCheck, faCircleExclamation, faUser,
} from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, OrganizationNode } from '@ttl-hr/contracts';
import { ApiError, getOrganizationTree } from '@/lib/api';
import {
  createEndSecondaryDraft, createTransferPrimaryDraft, getEmployee, peakFte, type EmployeeDetail,
} from '@/lib/employees';
import { EmployeeShell } from './employee-shell';
import { EmployeeDocuments } from './employee-documents';

function formatDate(value:string):string {
  const [year,month,day]=value.split('-').map(Number);
  return new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'})
    .format(new Date(Date.UTC(year,month-1,day)));
}
function positions(nodes:OrganizationNode[]):Array<{id:string;name:string}> {
  return nodes.flatMap((node)=>[
    ...(node.kind==='position' ? [{id:node.id,name:node.name}] : []),...positions(node.children),
  ]);
}

const assignmentStatusLabels:Record<string,string>={planned:'Планируется',active:'Действует',ended:'Завершено'};
const employeeStatusLabels:Record<string,string>={
  candidate:'Оформляется',active:'Работает',on_leave:'В отпуске',suspended:'Приостановлен',terminated:'Уволен',
};

function Card({id,session}:{id:string;session:AuthSession}) {
  const router=useRouter();
  const canCreate=session.user.role==='hr_specialist' || session.user.role==='hr_admin';
  const [record,setRecord]=useState<EmployeeDetail|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [actionError,setActionError]=useState<string|null>(null);
  const [positionsList,setPositionsList]=useState<Array<{id:string;name:string}>>([]);
  const [positionsError,setPositionsError]=useState<string|null>(null);
  const [closingId,setClosingId]=useState<string|null>(null);
  const [closingDate,setClosingDate]=useState('');
  const [closingBasis,setClosingBasis]=useState('');
  const [transferringId,setTransferringId]=useState<string|null>(null);
  const [transferPosition,setTransferPosition]=useState('');
  const [transferFte,setTransferFte]=useState('1');
  const [transferDate,setTransferDate]=useState('');
  const [transferBasis,setTransferBasis]=useState('');
  const [busy,setBusy]=useState(false);
  const [createdDraft,setCreatedDraft]=useState<{id:string;label:string}|null>(null);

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
    getOrganizationTree().then((tree)=>{if(active)setPositionsList(positions(tree.roots));})
      .catch(()=>{if(active)setPositionsError('Не удалось загрузить список должностей. Обновите страницу.');});
    return ()=>{active=false;};
  },[canCreate]);

  const primary=record?.assignments.find((assignment)=>assignment.kind==='primary' && assignment.status!=='ended')
    ?? record?.assignments.find((assignment)=>assignment.kind==='primary');
  const secondaryCount=record?.assignments.filter((assignment)=>assignment.kind==='secondary'
    && assignment.status===(record.employee.status==='candidate'?'planned':'active')).length ?? 0;
  const totalFte=record ? record.employee.status==='candidate'
    ? peakFte(record.assignments.filter((assignment)=>assignment.status==='planned'))
    : record.assignments.filter((assignment)=>assignment.status==='active')
      .reduce((sum,assignment)=>sum+assignment.fte,0) : 0;

  function openEnd(appointmentId:string) {
    setTransferringId(null);setClosingId(appointmentId);setClosingDate('');setClosingBasis('');
    setCreatedDraft(null);setActionError(null);
  }
  function openTransfer(appointmentId:string,fte:number) {
    setClosingId(null);setTransferringId(appointmentId);setTransferPosition('');setTransferFte(String(fte));
    setTransferDate('');setTransferBasis('');setCreatedDraft(null);setActionError(null);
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
        <div className="employee-card-header"><span className="employee-card-avatar"><FontAwesomeIcon icon={faUser} aria-hidden="true" /></span><div className="employee-card-headline"><div className="section-eyebrow">КАРТОЧКА СОТРУДНИКА</div><h1>{record.employee.fullName}</h1><div className="employee-card-summary"><span className="employee-status">{employeeStatusLabels[record.employee.status]}</span><span>{primary ? `${record.employee.status==='candidate'?'Планируется: ':''}${primary.positionName}` : 'Основная должность не назначена'}</span><span>Совмещений: {secondaryCount}</span><span>{record.employee.status==='candidate'?'План: ':''}Ставка: {totalFte.toLocaleString('ru-RU')}</span></div></div></div>
        {record.employee.status==='candidate' && <div className="employee-note" role="note">Проект приёма сохранён и ещё не отправлен на согласование. Назначения пока не действуют.</div>}
        {actionError && <div className="form-error approval-feedback" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /> {actionError}</div>}
        {createdDraft && <div className="approval-success approval-feedback" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> {createdDraft.label} <Link href={`/approvals/${encodeURIComponent(createdDraft.id)}`}>Открыть и отправить на согласование</Link></div>}
        <div className="employee-card-grid"><section className="employee-info-panel" aria-labelledby="personal-heading"><h2 id="personal-heading">Личные сведения</h2><dl><div><dt>Дата рождения</dt><dd>{record.visibility?.personal===false?'Нет доступа':record.employee.birthDate?formatDate(record.employee.birthDate):'Не указана'}</dd></div><div><dt>ИНН</dt><dd>{record.visibility?.sensitive===false?'Нет доступа':record.employee.inn??'Не указан'}</dd></div><div><dt>Паспорт</dt><dd>{record.visibility?.sensitive===false?'Нет доступа':[record.employee.passportSeries,record.employee.passportNumber].filter(Boolean).join(' ')||'Не указан'}</dd></div></dl></section>
          <section className="employee-info-panel" aria-labelledby="assignment-heading"><h2 id="assignment-heading">Назначения и совмещения</h2>{record.assignments.length===0?<p className="detail-muted">Назначений пока нет.</p>:<ul className="assignment-list">{record.assignments.map((assignment)=><li className="assignment-list-item" key={assignment.id}><div className="assignment-row-main"><span className="assignment-icon"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true" /></span><span><strong>{assignment.positionName}</strong><small>{assignment.kind==='primary'?'Основная должность':'Совмещение'} · Ставка: {assignment.fte.toLocaleString('ru-RU')}</small><small>С {formatDate(assignment.effectiveFrom)}{assignment.effectiveTo?` по ${formatDate(assignment.effectiveTo)}`:''} · {assignmentStatusLabels[assignment.status]??assignment.status}</small></span></div>
            {canCreate && assignment.status==='active' && assignment.kind==='primary' && transferringId!==assignment.id && <button className="secondary-button assignment-end-button" type="button" onClick={()=>openTransfer(assignment.id,assignment.fte)}><FontAwesomeIcon icon={faArrowRightArrowLeft} aria-hidden="true" /> Перевести</button>}
            {canCreate && assignment.status==='active' && assignment.kind==='secondary' && closingId!==assignment.id && <button className="secondary-button assignment-end-button" type="button" onClick={()=>openEnd(assignment.id)}><FontAwesomeIcon icon={faCalendarXmark} aria-hidden="true" /> Завершить</button>}
            {transferringId===assignment.id && <form className="assignment-end-form assignment-transfer-form" onSubmit={(event)=>void transferPrimary(event,assignment.id)}><p>Текущая должность сохранится до утверждения генеральным директором и наступления даты перевода.</p><label>Новая должность<select required value={transferPosition} onChange={(event)=>setTransferPosition(event.target.value)}><option value="">Выберите должность</option>{positionsList.filter((item)=>item.id!==assignment.positionId).map((item)=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Ставка<input required type="number" min="0.01" max="1" step="0.01" value={transferFte} onChange={(event)=>setTransferFte(event.target.value)} /></label><label>Дата перевода<input required type="date" min={assignment.effectiveFrom} value={transferDate} onChange={(event)=>setTransferDate(event.target.value)} /></label><label>Основание<textarea required minLength={3} maxLength={2000} rows={3} value={transferBasis} onChange={(event)=>setTransferBasis(event.target.value)} /></label>{positionsError && <p className="form-error" role="alert">{positionsError}</p>}<div><button className="primary-button" type="submit" disabled={busy||Boolean(positionsError)||!positionsList.length}>{busy?'Сохраняем…':'Создать проект'}</button><button className="secondary-button" type="button" disabled={busy} onClick={()=>setTransferringId(null)}>Отмена</button></div></form>}
            {closingId===assignment.id && <form className="assignment-end-form" onSubmit={(event)=>void endSecondary(event,assignment.id)}><p>Совмещение останется действующим до окончательного решения генерального директора.</p><label>Дата завершения<input required type="date" min={assignment.effectiveFrom} value={closingDate} onChange={(event)=>setClosingDate(event.target.value)} /></label><label>Основание<textarea required minLength={3} maxLength={2000} rows={3} value={closingBasis} onChange={(event)=>setClosingBasis(event.target.value)} /></label><div><button className="primary-button" type="submit" disabled={busy}>{busy?'Сохраняем…':'Создать проект'}</button><button className="secondary-button" type="button" disabled={busy} onClick={()=>setClosingId(null)}>Отмена</button></div></form>}
          </li>)}</ul>}</section></div>
        <EmployeeDocuments employeeId={id} session={session} visible={record.visibility?.sensitive??false} />
      </>}
  </>;
}

export function EmployeeCard({id}:{id:string}) {
  return <EmployeeShell>{(session)=><Card id={id} session={session} />}</EmployeeShell>;
}
