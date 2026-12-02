'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowRight, faBriefcase, faCircleCheck, faCircleExclamation, faMagnifyingGlass, faUserPlus, faUsers } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, EmployeeList, EmployeePrimaryFilter } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import { getEmployees } from '@/lib/employees';
import { hrRu } from '@/i18n/ru';
import { EmployeeShell } from './employee-shell';

type EmployeeRow=EmployeeList['items'][number];

function primaryPositionLabel(employee:EmployeeRow):string {
  if(employee.primaryAssignmentState==='planned') {
    return `${employee.primaryPositionName??'Основная должность'} · ожидает утверждения`;
  }
  if(employee.primaryAssignmentState==='ended') {
    return `${employee.primaryPositionName??'Основное назначение'} · завершено`;
  }
  if(employee.primaryAssignmentState==='missing') {
    return employee.primaryPositionName
      ? `${employee.primaryPositionName} · не оформлена в штатной структуре`
      : 'Основная должность не назначена';
  }
  return employee.primaryPositionName??'Основная должность';
}

function Directory({ session }: { session: AuthSession }) {
  const router = useRouter();
  const [list, setList] = useState<EmployeeList | null>(null);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [primaryFilter,setPrimaryFilter]=useState<EmployeePrimaryFilter>('all');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    getEmployees(20, page * 20,primaryFilter).then((result) => { if (active) setList(result); }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof Error ? cause.message : 'Не удалось открыть реестр.');
    });
    return () => { active = false; };
  }, [router, reload, page,primaryFilter]);
  const filtered = useMemo(() => list?.items.filter((item) => `${item.fullName} ${item.primaryPositionName ?? ''}`.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru'))) ?? [], [list, query]);
  const canCreate = ['platform_admin', 'hr_specialist', 'hr_admin'].includes(session.user.role);
  const selectPrimaryFilter=(next:EmployeePrimaryFilter)=>{
    if(next===primaryFilter)return;
    setList(null);setError(null);setPage(0);setQuery('');setPrimaryFilter(next);
  };
  return <>
    <div className="content-heading employee-heading"><div><div className="section-eyebrow">КАДРОВЫЙ УЧЁТ</div><h1>{hrRu.directory}</h1><p>Карточки и назначения с учётом ваших прав доступа.</p></div>{canCreate && <Link className="primary-button employee-create" href="/employees/new"><FontAwesomeIcon icon={faUserPlus} aria-hidden="true" /> {hrRu.createDraft}</Link>}</div>
    {!canCreate && <div className="employee-note" role="note">{session.user.role === 'platform_admin' ? hrRu.adminReadOnly : 'В этом разделе доступны карточки в пределах ваших прав. Создание проекта выполняет кадровик.'}</div>}
    {list&&<section className={`employee-audit ${list.audit.currentWithoutPrimary===0?'is-clear':''}`} aria-labelledby="employee-audit-title">
      <span className="employee-audit-icon" aria-hidden="true"><FontAwesomeIcon icon={list.audit.currentWithoutPrimary===0?faCircleCheck:faBriefcase}/></span>
      <div className="employee-audit-copy"><h2 id="employee-audit-title">Контроль основных должностей</h2><p aria-live="polite">{list.audit.currentWithoutPrimary===0
        ?'У всех действующих сотрудников оформлена основная должность.'
        :`Требуют назначения: ${list.audit.currentUnassigned} · ожидают утверждения: ${list.audit.currentPendingPrimary}`}</p></div>
      <div className="employee-filter-group" role="group" aria-label="Фильтр по основной должности">
        <button type="button" className="employee-filter-button" aria-pressed={primaryFilter==='all'} onClick={()=>selectPrimaryFilter('all')}>Все сотрудники</button>
        <button type="button" className="employee-filter-button" aria-pressed={primaryFilter==='unassigned'} onClick={()=>selectPrimaryFilter('unassigned')}>Требуют назначения</button>
        <button type="button" className="employee-filter-button" aria-pressed={primaryFilter==='pending'} onClick={()=>selectPrimaryFilter('pending')}>Ожидают утверждения</button>
      </div>
    </section>}
    <div className="employee-list-panel"><div className="employee-list-toolbar"><label htmlFor="employee-search" className="employee-search-label">Поиск на текущей странице<div className="employee-search"><FontAwesomeIcon icon={faMagnifyingGlass} aria-hidden="true" /><input id="employee-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={hrRu.search} /></div></label>{list && <span className="employee-count">Всего записей: {list.total}</span>}</div>
      {error ? <div className="employee-empty" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><h2>Реестр не загрузился</h2><p>{error}</p><button className="secondary-button" type="button" onClick={() => { setError(null); setReload((n) => n + 1); }}>Повторить</button></div>
        : !list ? <div className="employee-empty" aria-live="polite">Загружаем реестр…</div>
          : filtered.length === 0 ? <div className="employee-empty"><FontAwesomeIcon icon={primaryFilter!=='all'?faCircleCheck:faUsers} aria-hidden="true" /><h2>{query ? 'Ничего не найдено' : primaryFilter==='unassigned'?'Все назначения оформлены':primaryFilter==='pending'?'Нет ожидающих проектов':hrRu.empty}</h2><p>{query ? 'Измените поисковый запрос.' : primaryFilter==='unassigned'?'Нет действующих сотрудников, которым требуется подготовить основное назначение.':primaryFilter==='pending'?'Нет проектов основной должности, ожидающих утверждения.':canCreate ? hrRu.emptyHint : 'Карточки пока не созданы.'}</p></div>
            : <ul className="employee-list">{filtered.map((employee) => <li key={employee.id}><Link href={`/employees/${encodeURIComponent(employee.id)}`} className="employee-row"><span className={`employee-avatar ${employee.photo?'has-photo':''}`} aria-hidden="true">{employee.photo
              ?<Image src={`${employee.photo.url}?v=${encodeURIComponent(employee.photo.documentId)}`} alt="" width={48} height={56} unoptimized/>
              :<span aria-hidden="true">{employee.fullName.slice(0,1).toLocaleUpperCase('ru')}</span>}</span><span className="employee-identity"><strong>{employee.fullName}</strong><small className={employee.primaryAssignmentState==='missing'?'employee-primary-missing':undefined}>{primaryPositionLabel(employee)}</small></span><span className="employee-row-meta"><span className="employee-status">{({incomplete:'Требует заполнения',candidate:'Оформляется',active:'Работает',on_leave:'В отпуске',suspended:'Приостановлен',terminated:'Уволен'} as Record<string,string>)[employee.status]}</span><small>{employee.status === 'candidate' ? 'План: ' : ''}{employee.totalFte.toLocaleString('ru-RU')} ставки · совмещений: {employee.secondaryCount}</small></span><FontAwesomeIcon icon={faArrowRight} aria-hidden="true" className="employee-row-arrow" /></Link></li>)}</ul>}
      {list && list.total > list.limit && <nav className="employee-pagination" aria-label="Страницы реестра"><button className="secondary-button" type="button" disabled={page === 0} onClick={() => { setList(null); setQuery(''); setPage((n) => n - 1); }}>Назад</button><span>Страница {page + 1} из {Math.ceil(list.total / list.limit)}</span><button className="secondary-button" type="button" disabled={(page + 1) * list.limit >= list.total} onClick={() => { setList(null); setQuery(''); setPage((n) => n + 1); }}>Далее</button></nav>}
    </div>
  </>;
}

export function EmployeeDirectory() { return <EmployeeShell>{(session) => <Directory session={session} />}</EmployeeShell>; }
