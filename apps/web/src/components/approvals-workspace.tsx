'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowRight, faClipboardCheck, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { ApiError } from '@/lib/api';
import { draftStatusLabels, getPersonnelDrafts, type PersonnelDraft } from '@/lib/workflow';
import { EmployeeShell } from './employee-shell';

type Filter = 'all' | 'pending_approval' | 'draft';
const date = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Dushanbe' }).format(new Date(value));
const changeLabels:Record<PersonnelDraft['changeType'],string>={
  hire:'Приём',assign_primary:'Назначение',end_secondary:'Завершение совмещения',transfer_primary:'Перевод',terminate_employee:'Увольнение',
  contract_create:'Трудовой договор',
};

function Queue() {
  const router = useRouter();
  const [items, setItems] = useState<PersonnelDraft[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getPersonnelDrafts().then((value) => { if (active) { setItems(value); setError(null); } }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить проекты.');
    });
    return () => { active = false; };
  }, [retry, router]);
  const visible = useMemo(() => items?.filter((item) => filter === 'all' || item.status === filter) ?? [], [items, filter]);
  return <>
    <div className="content-heading"><div><div className="section-eyebrow">КАДРОВЫЕ РЕШЕНИЯ</div><h1>Согласования</h1><p>Проекты кадровых изменений, ожидающие решения руководителя или генерального директора.</p></div><button className="secondary-button" type="button" onClick={() => { setItems(null); setRetry((value) => value + 1); }}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>
    <div className="approval-summary" role="note"><FontAwesomeIcon icon={faClipboardCheck} aria-hidden="true" /><span>Кадровые изменения не вступают в силу до окончательного решения генерального директора и установленной даты.</span></div>
    <div className="approval-tabs" aria-label="Фильтр проектов">{([['all', 'Все'], ['pending_approval', 'На согласовании'], ['draft', 'Черновики']] as const).map(([value, label]) => <button key={value} type="button" className={filter === value ? 'approval-tab approval-tab-active' : 'approval-tab'} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
    <div className="employee-list-panel">
      {error ? <div className="employee-empty" role="alert"><h2>Проекты не загрузились</h2><p>{error}</p><button className="secondary-button" type="button" onClick={() => { setItems(null); setRetry((value) => value + 1); }}>Повторить</button></div>
        : !items ? <div className="employee-empty" aria-live="polite">Загружаем проекты…</div>
          : visible.length === 0 ? <div className="employee-empty"><h2>Здесь пока нет проектов</h2><p>{filter === 'all' ? 'Новые проекты появятся после подготовки кадровиком.' : 'Выберите другой фильтр или обновите список.'}</p></div>
            : <ul className="approval-list">{visible.map((item) => <li key={item.id}><Link href={`/approvals/${encodeURIComponent(item.id)}`} className="approval-row"><span className="approval-row-main"><strong>{item.employeeFullName}</strong><small>{changeLabels[item.changeType]} · дата изменения {item.effectiveDate.split('-').reverse().join('.')} · создан {date(item.createdAt)}</small></span><span className={`approval-status approval-status-${item.status}`}>{draftStatusLabels[item.status] ?? item.status}</span><FontAwesomeIcon icon={faArrowRight} aria-hidden="true" /></Link></li>)}</ul>}
    </div>
  </>;
}

export function ApprovalsWorkspace() { return <EmployeeShell section="approvals">{() => <Queue />}</EmployeeShell>; }
