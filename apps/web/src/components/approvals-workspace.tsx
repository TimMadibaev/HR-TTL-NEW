'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowRight, faBuilding, faClipboardCheck, faRotateRight } from '@fortawesome/free-solid-svg-icons';
import { ApiError, getOrganizationChangeRequests, getOrganizationTree } from '@/lib/api';
import { draftStatusLabels, getPersonnelDrafts, type PersonnelDraft } from '@/lib/workflow';
import type { AuthSession, OrganizationChangeRequest, OrganizationNode } from '@ttl-hr/contracts';
import { EmployeeShell } from './employee-shell';
import { OrganizationDecisionForm } from './organization-change-panel';
import { ReauthBox } from './reauth-box';

type Filter = 'all' | 'pending_approval' | 'draft';
const date = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Dushanbe' }).format(new Date(value));
const changeLabels:Record<PersonnelDraft['changeType'],string>={
  hire:'Приём',assign_primary:'Назначение',end_secondary:'Завершение совмещения',transfer_primary:'Перевод',terminate_employee:'Увольнение',
  contract_create:'Трудовой договор',
};
function nodeNames(nodes:OrganizationNode[]):Record<string,string>{
  return Object.fromEntries(nodes.flatMap((node)=>[[node.id,node.name],...Object.entries(nodeNames(node.children))]));
}

function Queue({ session }: { session: AuthSession }) {
  const router = useRouter();
  const isDirector = session.user.role === 'general_director';
  const canSubmit = ['platform_admin', 'hr_specialist', 'hr_admin'].includes(session.user.role);
  const [items, setItems] = useState<PersonnelDraft[] | null>(null);
  const [organizationItems, setOrganizationItems] = useState<OrganizationChangeRequest[] | null>(null);
  const [organizationNames, setOrganizationNames] = useState<Record<string,string>>({});
  const [organizationVerifiedUntil, setOrganizationVerifiedUntil] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>(isDirector ? 'pending_approval' : 'all');
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    getPersonnelDrafts().then((value) => { if (active) { setItems(value); setError(null); } }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить проекты.');
    });
    if (['platform_admin', 'hr_admin', 'hr_specialist', 'general_director'].includes(session.user.role)) {
      getOrganizationChangeRequests().then((value) => { if (active) setOrganizationItems(value); }).catch((cause: unknown) => {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить изменения структуры.');
      });
      getOrganizationTree().then((value)=>{if(active)setOrganizationNames(nodeNames(value.roots));}).catch(()=>{});
    }
    return () => { active = false; };
  }, [retry, router, session.user.role]);
  const pendingCount = items?.filter((item) => item.status === 'pending_approval').length ?? 0;
  const organizationPending = organizationItems?.filter((item) => item.status === 'pending_approval') ?? [];
  const totalPendingCount = pendingCount + organizationPending.length;
  const draftCount = items?.filter((item) => item.status === 'draft').length ?? 0;
  const visible = useMemo(() => items?.filter((item) => {
    // Черновик ещё не является поручением генеральному директору.
    if (isDirector && item.status === 'draft') return false;
    return filter === 'all' || item.status === filter;
  }) ?? [], [items, filter, isDirector]);
  return <>
    <div className="content-heading"><div><div className="section-eyebrow">КАДРОВЫЕ РЕШЕНИЯ</div><h1>{isDirector ? 'Ваша очередь решений' : 'Согласования'}</h1><p>{isDirector ? 'Здесь отображаются только проекты, которые уже отправлены на согласование и требуют вашего решения.' : 'Проекты кадровых изменений, ожидающие решения руководителя или генерального директора.'}</p></div><button className="secondary-button" type="button" onClick={() => { setItems(null); setRetry((value) => value + 1); }}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>
    <div className="approval-summary" role="status"><FontAwesomeIcon icon={faClipboardCheck} aria-hidden="true" /><span>{isDirector ? <>Ожидают вашего решения: <strong>{totalPendingCount}</strong>. Включая кадровые решения и изменения структуры.</> : <>Кадровые изменения не вступают в силу до окончательного решения генерального директора и установленной даты. {canSubmit && draftCount > 0 ? <><strong>Черновиков к отправке: {draftCount}.</strong> Откройте проект и нажмите «Отправить на согласование».</> : null}</>}</span></div>
    <div className="approval-tabs" aria-label="Фильтр проектов">{(isDirector ? [['pending_approval', 'Ожидают решения'], ['all', 'История']] as const : [['all', 'Все'], ['pending_approval', 'На согласовании'], ['draft', 'Черновики']] as const).map(([value, label]) => <button key={value} type="button" className={filter === value ? 'approval-tab approval-tab-active' : 'approval-tab'} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
    {isDirector && organizationItems && organizationPending.length > 0 && <section className="employee-list-panel approval-organization-panel" aria-labelledby="organization-approvals-heading">
      <div className="panel-heading"><div><span className="panel-overline"><FontAwesomeIcon icon={faBuilding} aria-hidden="true" /> СТРУКТУРА КОМПАНИИ</span><h2 id="organization-approvals-heading">Изменения структуры</h2></div></div>
      <p className="detail-muted">Новые должности и подразделения вступят в силу только после вашего решения и приказа.</p>
      <ul className="approval-list">{organizationPending.map((item) => <li key={item.id} className="approval-organization-item">
        <div className="approval-row approval-row-static"><span className="approval-row-main"><strong>{item.action === 'create' ? 'Добавление' : item.action === 'rename' ? 'Переименование' : item.action === 'move' ? 'Перемещение' : item.action === 'archive' ? 'Удаление из структуры' : 'Восстановление'} · {item.nodeName}</strong>{item.action==='move'&&item.newParentId&&<small>Новое подразделение: {organizationNames[item.newParentId]??'Загружается…'}{item.newName?' · новое название: '+item.newName:''}</small>}<small>Дата вступления {item.effectiveDate.split('-').reverse().join('.')} · создан {date(item.createdAt)} · {item.basis}</small></span><span className="approval-status approval-status-pending_approval">Ожидает решения</span></div>
        {organizationVerifiedUntil && new Date(organizationVerifiedUntil) > new Date() ? <OrganizationDecisionForm request={item} session={session} onChanged={async () => { setOrganizationItems(await getOrganizationChangeRequests()); }} /> : null}
      </li>)}</ul>
      {(!organizationVerifiedUntil || new Date(organizationVerifiedUntil) <= new Date()) && <ReauthBox csrfToken={session.csrfToken} onVerified={setOrganizationVerifiedUntil} />}
    </section>}
    <div className="employee-list-panel">
      {error ? <div className="employee-empty" role="alert"><h2>Проекты не загрузились</h2><p>{error}</p><button className="secondary-button" type="button" onClick={() => { setItems(null); setRetry((value) => value + 1); }}>Повторить</button></div>
        : !items ? <div className="employee-empty" aria-live="polite">Загружаем проекты…</div>
          : visible.length === 0 ? <div className="employee-empty"><h2>{isDirector && filter === 'pending_approval' ? 'Решений, ожидающих утверждения, нет' : 'Здесь пока нет проектов'}</h2><p>{isDirector && filter === 'pending_approval' ? 'Когда кадровик отправит проект по маршруту согласования, он появится здесь.' : filter === 'all' ? 'Новые проекты появятся после подготовки кадровиком.' : 'Выберите другой фильтр или обновите список.'}</p></div>
            : <ul className="approval-list">{visible.map((item) => <li key={item.id}><Link href={`/approvals/${encodeURIComponent(item.id)}`} className="approval-row"><span className="approval-row-main"><strong>{item.employeeFullName}</strong><small>{changeLabels[item.changeType]} · дата изменения {item.effectiveDate.split('-').reverse().join('.')} · создан {date(item.createdAt)}</small></span><span className={`approval-status approval-status-${item.status}`}>{draftStatusLabels[item.status] ?? item.status}</span><FontAwesomeIcon icon={faArrowRight} aria-hidden="true" /></Link></li>)}</ul>}
    </div>
  </>;
}

export function ApprovalsWorkspace() { return <EmployeeShell section="approvals">{(session) => <Queue session={session} />}</EmployeeShell>; }
