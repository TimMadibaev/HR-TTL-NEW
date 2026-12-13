'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faCircleCheck, faCircleExclamation, faPaperPlane } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { decidePersonnelDraft, draftStatusLabels, getPersonnelDraft, submitPersonnelDraft, type PersonnelDraftDetail } from '@/lib/workflow';
import { EmployeeShell } from './employee-shell';
import { ReauthBox } from './reauth-box';
import { getAdminApprovalPolicy } from '@/lib/admin-approval-policy';

const date = (value: string) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, day)));
};
const timestampDate = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Dushanbe' }).format(new Date(value));

function Detail({ id, session }: { id: string; session: AuthSession }) {
  const router = useRouter();
  const [record, setRecord] = useState<PersonnelDraftDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [verifiedUntil, setVerifiedUntil] = useState<string | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [reason, setReason] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [adminDirect,setAdminDirect]=useState(false);
  useEffect(()=>{if(session.user.role==='platform_admin')void getAdminApprovalPolicy().then(setAdminDirect).catch(()=>setAdminDirect(false));},[session.user.role]);
  useEffect(() => {
    let active = true;
    getPersonnelDraft(id).then((value) => { if (active) setRecord(value); }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить проект.');
    });
    return () => { active = false; };
  }, [id, router]);
  const canSubmit = record?.status === 'draft' && ['platform_admin', 'hr_specialist', 'hr_admin'].includes(String(session.user.role));
  const canManage = record?.status === 'pending_approval' && record.managerApprovals.some((step) => step.userId === session.user.id && step.status === 'pending');
  const canDirector = record?.status === 'pending_approval' && ((record.readyForDirector && session.user.role === 'general_director') || adminDirect);
  const managerRejected = record?.managerApprovals.some((step) => step.status === 'rejected') ?? false;
  const finalDecision = canDirector && managerRejected ? 'reject' : decision;
  const verified = Boolean(verifiedUntil);
  const isSecondaryEnd=record?.changeType==='end_secondary';
  const isTransfer=record?.changeType==='transfer_primary';
  const isTermination=record?.changeType==='terminate_employee';
  const isContract=record?.changeType==='contract_create';
  const changeTitle=isSecondaryEnd?'Завершение совмещения':isTransfer?'Перевод':isTermination?'Увольнение':isContract?'Трудовой договор':'Приём';
  useEffect(() => {
    if (!verifiedUntil) return;
    const timer = window.setTimeout(() => setVerifiedUntil(null), Math.max(0, new Date(verifiedUntil).getTime() - Date.now()));
    return () => window.clearTimeout(timer);
  }, [verifiedUntil]);

  async function submit() {
    if (!record || busy) return;
    setBusy(true); setError(null); setNotice(null);
    try { setRecord(await submitPersonnelDraft(record.id, session.csrfToken)); setNotice('Проект отправлен по маршруту согласования.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось отправить проект.'); }
    finally { setBusy(false); }
  }
  async function decide(event: FormEvent<HTMLFormElement>, actor: 'manager' | 'director') {
    event.preventDefault();
    if (!record || busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      setRecord(await decidePersonnelDraft(record.id, actor, {
        decision: finalDecision, reason: reason.trim() || undefined,
        ...(actor === 'director' && finalDecision === 'approve' ? { orderNumber: orderNumber.trim(), orderDate } : {}),
      }, session.csrfToken));
      setReason(''); setOrderNumber(''); setOrderDate('');
      setNotice(finalDecision === 'approve' ? actor === 'director' ? 'Решение утверждено.' : 'Согласование записано.' : 'Отклонение записано.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось записать решение.'); }
    finally { setBusy(false); }
  }

  return <>
    <Link className="employee-back" href="/approvals"><FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> К согласованиям</Link>
    {error && <div className="form-error approval-feedback" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /> {error}</div>}
    {notice && <div className="approval-success approval-feedback" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> {notice}</div>}
    {!record ? <div className="employee-empty" aria-live="polite">{error ? 'Проект недоступен.' : 'Загружаем проект…'}</div> : <>
      <div className="content-heading"><div><div className="section-eyebrow">ПРОЕКТ КАДРОВОГО ИЗМЕНЕНИЯ</div><h1>{changeTitle}: {record.employeeFullName}</h1><p>{isTermination?'Последний рабочий день':'Дата изменения'} {date(record.effectiveDate)} · создан {timestampDate(record.createdAt)} · {draftStatusLabels[record.status] ?? record.status}</p></div><Link className="secondary-button" href={`/employees/${encodeURIComponent(record.employeeId)}`}>Карточка сотрудника</Link></div>
      {isTermination && (record.status==='draft' || record.status==='pending_approval') && <div className="approval-summary" role="note">До решения генерального директора сотрудник и назначения сохраняют текущий статус. После утверждения увольнение вступит в силу в последний рабочий день в 23:59:59 по времени Душанбе.</div>}
      {record.status === 'draft' && session.user.role === 'general_director' && <div className="approval-summary approval-state-note" role="status">Этот проект ещё не отправлен кадровиком на согласование. После отправки он появится в вашей очереди решений.</div>}
      <div className="approval-detail-grid"><section className="employee-info-panel"><h2>{isTermination ? 'Затрагиваемые назначения' : isSecondaryEnd ? 'Завершаемое совмещение' : isTransfer ? 'Текущая и новая должности' : 'Планируемые назначения'}</h2><ul className="approval-assignment-list">{record.assignments.map((assignment, index) => { const current=isTransfer && assignment.id===record.targetAppointmentId;const cancelPlanned=isTermination && assignment.status==='planned' && assignment.effectiveFrom>record.effectiveDate;return <li key={assignment.id ?? `${assignment.positionName}-${index}`}><div><strong>{assignment.positionName}</strong><span>{isTransfer ? current ? 'Текущая основная должность' : 'Новая основная должность' : assignment.kind === 'primary' ? 'Основная должность' : 'Совмещение'}</span></div><div><strong>{isTermination ? cancelPlanned ? `Отменить до начала ${date(assignment.effectiveFrom)}` : `Завершить ${date(record.effectiveDate)} в 23:59:59` : isSecondaryEnd ? `Завершить ${date(record.effectiveDate)}` : isTransfer ? `${current ? 'Завершить' : 'Начать'} ${date(record.effectiveDate)}` : `Ставка: ${assignment.fte.toLocaleString('ru-RU')}`}</strong><span>{isTermination || isSecondaryEnd || isTransfer ? `Ставка: ${assignment.fte.toLocaleString('ru-RU')}` : `С ${date(assignment.effectiveFrom)}${assignment.effectiveTo ? ` по ${date(assignment.effectiveTo)}` : ''}`}</span></div></li>;})}</ul></section><section className="employee-info-panel"><h2>Основание и маршрут</h2><p className="approval-basis">{record.basis}</p>{record.orderNumber && <p className="approval-order-summary">Приказ № {record.orderNumber}{record.orderDate ? ` от ${date(record.orderDate)}` : ''}</p>}{record.rejectionReason && <p className="form-error">Причина отклонения: {record.rejectionReason}</p>}<div className="approval-steps"><span>Согласование руководителей</span>{record.managerApprovals.length ? record.managerApprovals.map((step) => <div key={step.userId}><strong>{step.displayName}</strong><small>{step.status === 'approved' ? 'Согласовано' : step.status === 'rejected' ? 'Отклонено' : 'Ожидает решения'}</small>{step.reason && <small className="approval-review-reason">Причина: {step.reason}</small>}</div>) : <p>Промежуточное согласование не требуется.</p>}<div><strong>Генеральный директор</strong><small>{record.status === 'applied' || record.status === 'approved' ? 'Утверждено' : record.status === 'rejected' ? 'Отклонено' : 'Ожидает решения'}</small></div></div></section></div>
      {record.status === 'approved' && <div className="approval-summary approval-state-note" role="note">{isTermination?`Проект утверждён. Увольнение вступит в силу ${date(record.effectiveDate)} в 23:59:59 по времени Душанбе.`:'Проект утверждён. Изменение вступит в силу в запланированную дату.'}</div>}
      {record.status === 'applied' && <div className="approval-success approval-state-note" role="note">{isTermination?'Увольнение вступило в силу. Назначения завершены.':'Кадровое изменение вступило в силу.'}</div>}
      {record.status === 'pending_approval' && !canManage && !canDirector && <div className="approval-summary approval-state-note" role="note">{record.readyForDirector ? managerRejected ? 'Руководитель отклонил проект. Окончательное решение ожидается от генерального директора.' : 'Проект ожидает решения генерального директора.' : 'Проект ожидает согласования руководителей.'}</div>}
      {record.status === 'draft' && <div className="approval-action-panel"><div><h2>Отправить проект</h2><p>После отправки проект пройдёт необходимые согласования. Изменения ещё не вступят в силу.</p></div>{canSubmit && <button className="primary-button" type="button" disabled={busy} onClick={() => void submit()}><FontAwesomeIcon icon={faPaperPlane} aria-hidden="true" /> {busy ? 'Отправляем…' : 'Отправить на согласование'}</button>}</div>}
      {(canManage || canDirector) && <section className="approval-action-panel approval-decision-panel"><div><h2>{canDirector ? adminDirect?'Решение администратора':'Решение генерального директора' : 'Согласование руководителя'}</h2><p>{canDirector ? managerRejected ? 'Руководитель отклонил проект. Для утверждения нужен новый маршрут согласования; сейчас доступно окончательное отклонение.' : 'После утверждения кадровое изменение вступит в силу по указанной дате.' : 'Ваше решение передаст проект дальше по маршруту.'}</p></div>{canDirector && !verified && !adminDirect ? <ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil} /> : <form className="approval-decision-form" onSubmit={(event) => void decide(event, canDirector ? 'director' : 'manager')}><fieldset><legend>Решение</legend>{!(canDirector && managerRejected) && <label><input type="radio" name="decision" value="approve" checked={decision === 'approve'} onChange={() => setDecision('approve')} /> Согласовать</label>}<label><input type="radio" name="decision" value="reject" checked={finalDecision === 'reject'} onChange={() => setDecision('reject')} /> Отклонить</label></fieldset>{canDirector && finalDecision === 'approve' && <div className="approval-order-fields"><label>Номер приказа<input required maxLength={100} value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} /></label><label>Дата приказа<input required type="date" value={orderDate} onChange={(event) => setOrderDate(event.target.value)} /></label></div>}<label>Причина или комментарий<textarea required={finalDecision === 'reject'} maxLength={1000} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Записать решение'}</button></form>}</section>}
    </>}
  </>;
}

export function ApprovalDetail({ id }: { id: string }) { return <EmployeeShell section="approvals">{(session) => <Detail id={id} session={session} />}</EmployeeShell>; }
