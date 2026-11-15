'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faBriefcase, faCircleExclamation, faUser } from '@fortawesome/free-solid-svg-icons';
import { ApiError } from '@/lib/api';
import { getEmployee, peakFte, type EmployeeDetail } from '@/lib/employees';
import type { AuthSession } from '@ttl-hr/contracts';
import { EmployeeShell } from './employee-shell';
import { EmployeeDocuments } from './employee-documents';

function formatDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, day)));
}
const assignmentStatusLabels: Record<string, string> = { planned: 'Планируется', active: 'Действует', ended: 'Завершено', cancelled: 'Отменено' };
const employeeStatusLabels: Record<string, string> = { candidate: 'Оформляется', active: 'Работает', on_leave: 'В отпуске', suspended: 'Приостановлен', terminated: 'Уволен' };

function Card({ id, session }: { id: string; session: AuthSession }) {
  const router = useRouter();
  const [record, setRecord] = useState<EmployeeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getEmployee(id).then((value) => { if (active) setRecord(value); }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof ApiError && cause.status === 404 ? 'Карточка не найдена.' : cause instanceof Error ? cause.message : 'Карточка не загрузилась.');
    });
    return () => { active = false; };
  }, [id, router]);
  const primary = record?.assignments.find((assignment) => assignment.kind === 'primary');
  const secondaryCount = record?.assignments.filter((assignment) => assignment.kind === 'secondary').length ?? 0;
  const totalFte = record ? peakFte(record.assignments) : 0;
  return <>
    <Link className="employee-back" href="/employees"><FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> К реестру</Link>
    {error ? <div className="employee-empty" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><h1>Карточка недоступна</h1><p>{error}</p></div> : !record ? <div className="employee-empty" aria-live="polite">Загружаем карточку…</div> : <>
      <div className="employee-card-header"><span className="employee-card-avatar"><FontAwesomeIcon icon={faUser} aria-hidden="true" /></span><div className="employee-card-headline"><div className="section-eyebrow">КАРТОЧКА СОТРУДНИКА</div><h1>{record.employee.fullName}</h1><div className="employee-card-summary"><span className="employee-status">{employeeStatusLabels[record.employee.status]}</span><span>{primary ? `${record.employee.status === 'candidate' ? 'Планируется: ' : ''}${primary.positionName}` : 'Основная должность не назначена'}</span><span>Совмещений: {secondaryCount}</span><span>{record.employee.status === 'candidate' ? 'План: ' : ''}Ставка: {totalFte.toLocaleString('ru-RU')}</span></div></div></div>
      {record.employee.status === 'candidate' && <div className="employee-note" role="note">Проект приёма сохранён и ещё не отправлен на согласование. Назначения пока не действуют.</div>}
      <div className="employee-card-grid"><section className="employee-info-panel" aria-labelledby="personal-heading"><h2 id="personal-heading">Личные сведения</h2><dl><div><dt>Дата рождения</dt><dd>{record.visibility?.personal === false ? 'Нет доступа' : record.employee.birthDate ? formatDate(record.employee.birthDate) : 'Не указана'}</dd></div><div><dt>ИНН</dt><dd>{record.visibility?.sensitive === false ? 'Нет доступа' : record.employee.inn ?? 'Не указан'}</dd></div><div><dt>Паспорт</dt><dd>{record.visibility?.sensitive === false ? 'Нет доступа' : [record.employee.passportSeries, record.employee.passportNumber].filter(Boolean).join(' ') || 'Не указан'}</dd></div></dl></section>
      <section className="employee-info-panel" aria-labelledby="assignment-heading"><h2 id="assignment-heading">Назначения и совмещения</h2>{record.assignments.length === 0 ? <p className="detail-muted">Назначений пока нет.</p> : <ul className="assignment-list">{record.assignments.map((assignment) => <li key={assignment.id}><span className="assignment-icon"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true" /></span><span><strong>{assignment.positionName}</strong><small>{assignment.kind === 'primary' ? 'Основная должность' : 'Совмещение'} · Ставка: {assignment.fte.toLocaleString('ru-RU')}</small><small>С {formatDate(assignment.effectiveFrom)}{assignment.effectiveTo ? ` по ${formatDate(assignment.effectiveTo)}` : ''} · {assignmentStatusLabels[assignment.status] ?? assignment.status}</small></span></li>)}</ul>}</section></div>
      <EmployeeDocuments employeeId={id} session={session} visible={record.visibility?.sensitive ?? false} />
    </>}
  </>;
}
export function EmployeeCard({ id }: { id: string }) { return <EmployeeShell>{(session) => <Card id={id} session={session} />}</EmployeeShell>; }
