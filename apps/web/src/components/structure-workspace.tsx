'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import type { AuthSession, OrganizationChangeRequest,OrganizationNode, OrganizationTree,StaffingSummary } from '@ttl-hr/contracts';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig,spring,transition as motionTransition,useTempoTransition } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowRightFromBracket,
  faBars,
  faBriefcase,
  faBuilding,
  faChevronDown,
  faChevronRight,
  faCircleExclamation,
  faDiagramProject,
  faList,
  faRotateRight,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { Brand } from '@/components/brand';
import { OrganizationChangePanel } from '@/components/organization-change-panel';
import { WorkspaceNavigation } from '@/components/workspace-navigation';
import { ApiError,getOrganizationChangeRequests,getOrganizationTree,getSession,logout } from '@/lib/api';
import { getStaffing } from '@/lib/staffing';

type LoadState = 'loading' | 'ready' | 'error';

type StaffingMetrics = { plannedFte: number; occupiedFte: number; vacantFte: number; slotCount: number };

const emptyStaffingMetrics = (): StaffingMetrics => ({ plannedFte: 0, occupiedFte: 0, vacantFte: 0, slotCount: 0 });

function formatFte(value: number): string {
  return value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}

function scheduleMetrics(summary: StaffingSummary | null): Map<string, StaffingMetrics> {
  const result = new Map<string, StaffingMetrics>();
  for (const item of summary?.items ?? []) {
    if (!item.isCurrent) continue;
    const current = result.get(item.positionId) ?? emptyStaffingMetrics();
    result.set(item.positionId, {
      plannedFte: current.plannedFte + item.plannedFte,
      occupiedFte: current.occupiedFte + item.occupiedFte,
      vacantFte: current.vacantFte + item.vacantFte,
      slotCount: current.slotCount + 1,
    });
  }
  return result;
}

function nodeMetrics(node: OrganizationNode, byPosition: Map<string, StaffingMetrics>): StaffingMetrics {
  if (node.kind === 'position') return byPosition.get(node.id) ?? emptyStaffingMetrics();
  return node.children.reduce((total, child) => {
    const childMetrics = nodeMetrics(child, byPosition);
    return {
      plannedFte: total.plannedFte + childMetrics.plannedFte,
      occupiedFte: total.occupiedFte + childMetrics.occupiedFte,
      vacantFte: total.vacantFte + childMetrics.vacantFte,
      slotCount: total.slotCount + childMetrics.slotCount,
    };
  }, emptyStaffingMetrics());
}

function flattenPositions(nodes: OrganizationNode[], result: OrganizationNode[] = []): OrganizationNode[] {
  for (const node of nodes) {
    if (node.kind === 'position') result.push(node);
    flattenPositions(node.children, result);
  }
  return result;
}

async function loadStaffingSnapshot(): Promise<{ value: StaffingSummary | null; error: string | null }> {
  try {
    return { value: await getStaffing(), error: null };
  } catch (cause) {
    return { value: null, error: cause instanceof ApiError ? cause.message : 'Не удалось загрузить штатное расписание.' };
  }
}

function findPath(nodes: OrganizationNode[], id: string, parents: OrganizationNode[] = []): OrganizationNode[] | null {
  for (const node of nodes) {
    const next = [...parents, node];
    if (node.id === id) return next;
    const nested = findPath(node.children, id, next);
    if (nested) return nested;
  }
  return null;
}

function Sidebar({ session, onLogout, loggingOut }: { session: AuthSession; onLogout: () => void; loggingOut: boolean }) {
  return (
    <aside className="workspace-sidebar" aria-label="Боковая панель">
      <div className="sidebar-brand"><Brand /></div>
      <WorkspaceNavigation role={session.user.role} />
      <div className="sidebar-bottom">
        <div className="sidebar-account"><span className="account-avatar">{session.user.displayName.slice(0, 1).toLocaleUpperCase('ru')}</span><span className="account-copy"><strong>{session.user.displayName}</strong><small>{session.user.email}</small></span></div>
        <button type="button" className="logout-button" onClick={onLogout} disabled={loggingOut}><FontAwesomeIcon icon={faArrowRightFromBracket} aria-hidden="true" /> {loggingOut ? 'Выходим…' : 'Выйти'}</button>
      </div>
    </aside>
  );
}

function MobileNavigation({ session, onLogout, loggingOut }: { session: AuthSession; onLogout: () => void; loggingOut: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="icon-button menu-trigger" aria-label="Открыть меню" title="Открыть меню"><FontAwesomeIcon icon={faBars} aria-hidden="true" /></button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <ReducedMotionConfig>
          <Dialog.Overlay className="drawer-overlay" />
          <Dialog.Content className="drawer-panel" aria-describedby={undefined}>
            <div className="drawer-header"><Brand /><Dialog.Close asChild><button type="button" className="icon-button" aria-label="Закрыть меню" title="Закрыть меню"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div>
            <Dialog.Title className="sr-only">Навигация TTL HR</Dialog.Title>
            <WorkspaceNavigation role={session.user.role} onNavigate={() => setOpen(false)} />
            <div className="sidebar-bottom"><div className="sidebar-account"><span className="account-avatar">{session.user.displayName.slice(0, 1).toLocaleUpperCase('ru')}</span><span className="account-copy"><strong>{session.user.displayName}</strong><small>{session.user.email}</small></span></div><button type="button" className="logout-button" onClick={onLogout} disabled={loggingOut}><FontAwesomeIcon icon={faArrowRightFromBracket} aria-hidden="true" /> {loggingOut ? 'Выходим…' : 'Выйти'}</button></div>
          </Dialog.Content>
        </ReducedMotionConfig>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TreeNode({ node, level, expanded, selectedId, onToggle, onSelect }: {
  node: OrganizationNode;
  level: number;
  expanded: Set<string>;
  selectedId: string | null;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = expanded.has(node.id);
  const isSelected = selectedId === node.id;
  const kindLabel = node.kind === 'unit' ? 'Подразделение' : 'Должность';
  const depthClass = `tree-depth-${Math.min(level, 8)}`;
  return (
    <li className="tree-item">
      <div className={`tree-row ${depthClass}${isSelected ? ' tree-row-selected' : ''}${node.effectiveStatus==='archived'?' tree-row-archived':''}`}>
        {hasChildren ? <button className="tree-expand" type="button" onClick={() => onToggle(node.id)} aria-label={`${isOpen ? 'Свернуть' : 'Раскрыть'}: ${node.name}`} title={isOpen ? 'Свернуть ветку' : 'Раскрыть ветку'} aria-expanded={isOpen}><FontAwesomeIcon icon={isOpen ? faChevronDown : faChevronRight} aria-hidden="true" /></button> : <span className="tree-expand-spacer" aria-hidden="true" />}
        <button className="tree-select" type="button" onClick={() => onSelect(node.id)} aria-current={isSelected ? 'true' : undefined}>
          <span className={`tree-kind-icon ${node.kind === 'position' ? 'tree-kind-position' : ''}`}><FontAwesomeIcon icon={node.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></span>
          <span className="tree-node-copy"><span className="tree-node-name">{node.name}</span><span className="tree-node-kind">{kindLabel}{node.effectiveStatus==='archived'?' · Архивная ветка':''}</span></span>
        </button>
      </div>
      {hasChildren && isOpen && <ul className="tree-children" aria-label={`Состав: ${node.name}`}>{node.children.map(child => <TreeNode key={child.id} node={child} level={level + 1} expanded={expanded} selectedId={selectedId} onToggle={onToggle} onSelect={onSelect} />)}</ul>}
    </li>
  );
}

function chartStatus(metrics: StaffingMetrics): { label: string; className: string } {
  if (!metrics.slotCount) return { label: 'Нет штатной единицы', className: 'org-chart-status-empty' };
  if (metrics.vacantFte <= 0.0001) return { label: 'Укомплектовано', className: 'org-chart-status-complete' };
  if (metrics.occupiedFte > 0) return { label: 'Частично занято', className: 'org-chart-status-partial' };
  return { label: 'Есть вакансия', className: 'org-chart-status-vacant' };
}

function OrganizationChartNode({ node, byPosition, level = 0 }: { node: OrganizationNode; byPosition: Map<string, StaffingMetrics>; level?: number }) {
  const metrics = nodeMetrics(node, byPosition);
  const status = node.kind === 'position' ? chartStatus(metrics) : null;
  const kindLabel = node.kind === 'unit' ? 'Подразделение' : 'Должность';
  return (
    <li className={`org-chart-node org-chart-node-${node.kind} org-chart-level-${Math.min(level, 8)}`}>
      <article className={`org-chart-card${node.effectiveStatus === 'archived' ? ' org-chart-card-archived' : ''}`}>
        <div className="org-chart-card-heading">
          <span className={`org-chart-kind-icon ${node.kind === 'position' ? 'org-chart-kind-position' : ''}`}><FontAwesomeIcon icon={node.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></span>
          <div className="org-chart-card-copy"><strong>{node.name}</strong><span>{kindLabel}</span></div>
        </div>
        {node.kind === 'position' ? <>
          <span className={`org-chart-status ${status!.className}`}>{status!.label}</span>
          <dl className="org-chart-metrics" aria-label={`Штатное расписание: ${node.name}`}>
            <div><dt>Занято</dt><dd>{formatFte(metrics.occupiedFte)}</dd></div>
            <div><dt>Штат</dt><dd>{formatFte(metrics.plannedFte)}</dd></div>
            <div><dt>Вакантно</dt><dd>{formatFte(metrics.vacantFte)}</dd></div>
          </dl>
        </> : <p className="org-chart-unit-summary">{metrics.slotCount ? `${formatFte(metrics.occupiedFte)} из ${formatFte(metrics.plannedFte)} ставки занято · вакантно ${formatFte(metrics.vacantFte)}` : 'Штатные единицы ещё не заведены'}</p>}
      </article>
      {node.children.length > 0 && <ul className="org-chart-children" aria-label={`Состав: ${node.name}`}>{node.children.map(child => <OrganizationChartNode key={child.id} node={child} byPosition={byPosition} level={level + 1} />)}</ul>}
    </li>
  );
}

function OrganizationChart({ tree, staffing, staffingError }: { tree: OrganizationTree; staffing: StaffingSummary | null; staffingError: string | null }) {
  const byPosition = useMemo(() => scheduleMetrics(staffing), [staffing]);
  const positions = useMemo(() => flattenPositions(tree.roots), [tree.roots]);
  const move = useTempoTransition(spring.reflow);
  const fade = useTempoTransition(motionTransition.fade);
  // The API summary is the source of truth for the overall staffing totals.
  // The organization tree can have a position as its root with units nested
  // below it, so reducing only root node metrics would omit those descendants.
  const totals = staffing ? {
    plannedFte: staffing.totals.plannedFte,
    occupiedFte: staffing.totals.occupiedFte,
    vacantFte: staffing.totals.vacantFte,
    slotCount: staffing.items.filter((item) => item.isCurrent).length,
  } : tree.roots.reduce((sum, node) => {
    const current = nodeMetrics(node, byPosition);
    return { plannedFte: sum.plannedFte + current.plannedFte, occupiedFte: sum.occupiedFte + current.occupiedFte, vacantFte: sum.vacantFte + current.vacantFte, slotCount: sum.slotCount + current.slotCount };
  }, emptyStaffingMetrics());
  return (
    <ReducedMotionConfig>
      <motion.section className="organization-chart-panel" aria-labelledby="organization-chart-heading" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { ...move, opacity: fade } }}>
        <div className="organization-chart-heading"><div><span className="panel-overline">ГРАФИЧЕСКАЯ СХЕМА</span><h2 id="organization-chart-heading">Штатное расписание по структуре</h2><p>Подразделения и должности показаны по утверждённой иерархии. В карточках должностей отражены текущие ставки.</p></div><div className="organization-chart-legend" aria-label="Легенда диаграммы"><span><i className="legend-dot legend-dot-complete" />Укомплектовано</span><span><i className="legend-dot legend-dot-partial" />Частично занято</span><span><i className="legend-dot legend-dot-vacant" />Вакансия</span></div></div>
        <div className="organization-chart-summary" aria-label="Итоги штатного расписания"><span><strong>{formatFte(totals.occupiedFte)}</strong><small>занято ставок</small></span><span><strong>{formatFte(totals.plannedFte)}</strong><small>ставок по штату</small></span><span><strong>{formatFte(totals.vacantFte)}</strong><small>вакантно</small></span><span><strong>{totals.slotCount}</strong><small>штатных единиц</small></span></div>
        {staffingError && <div className="workspace-alert organization-chart-alert" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><span>{staffingError} Диаграмма показывает структуру без показателей ставок.</span></div>}
        {tree.roots.length ? <ul className="org-chart-root" aria-label="Графическая диаграмма штатного расписания">{tree.roots.map(node => <OrganizationChartNode key={node.id} node={node} byPosition={byPosition} />)}</ul> : <div className="empty-tree">Структура компании пока не загружена.</div>}
        <details className="org-chart-table"><summary>Показать данные таблицей</summary><div className="org-chart-table-wrap"><table><caption className="sr-only">Должности и ставки по штатному расписанию</caption><thead><tr><th scope="col">Должность</th><th scope="col">Штат</th><th scope="col">Занято</th><th scope="col">Вакантно</th><th scope="col">Статус</th></tr></thead><tbody>{positions.map((position) => { const metrics = nodeMetrics(position, byPosition); const status = chartStatus(metrics); return <tr key={position.id}><th scope="row">{position.name}</th><td>{formatFte(metrics.plannedFte)}</td><td>{formatFte(metrics.occupiedFte)}</td><td>{formatFte(metrics.vacantFte)}</td><td>{status.label}</td></tr>; })}</tbody></table></div></details>
      </motion.section>
    </ReducedMotionConfig>
  );
}

function OrganizationView({ tree,session,requests,onRefresh,refreshing,staffing,staffingError }: { tree: OrganizationTree;session:AuthSession;
  requests:OrganizationChangeRequest[];onRefresh: () => Promise<void>;refreshing: boolean;staffing: StaffingSummary | null;staffingError: string | null }) {
  const [selectedId, setSelectedId] = useState<string | null>(tree.roots[0]?.id ?? null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(tree.roots.map(node => node.id)));
  const [viewMode, setViewMode] = useState<'chart' | 'tree'>('chart');
  const selectedPath = useMemo(() => selectedId ? findPath(tree.roots, selectedId) : null, [tree.roots, selectedId]);
  const selected = selectedPath?.at(-1) ?? null;

  function toggle(id: string) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <>
      <div className="content-heading">
        <div><div className="section-eyebrow">ОРГАНИЗАЦИЯ</div><h1>Структура компании</h1><p>Подразделения и должности согласно утверждённой схеме.</p></div>
        <div className="content-heading-actions"><div className="structure-view-switch" role="group" aria-label="Режим просмотра структуры"><button type="button" className={viewMode === 'chart' ? 'is-active' : ''} aria-pressed={viewMode === 'chart'} onClick={() => setViewMode('chart')}><FontAwesomeIcon icon={faDiagramProject} aria-hidden="true" /> Диаграмма</button><button type="button" className={viewMode === 'tree' ? 'is-active' : ''} aria-pressed={viewMode === 'tree'} onClick={() => setViewMode('tree')}><FontAwesomeIcon icon={faList} aria-hidden="true" /> Дерево</button></div><button type="button" className="secondary-button refresh-button" onClick={()=>void onRefresh()} disabled={refreshing}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> {refreshing ? 'Обновляем…' : 'Обновить'}</button></div>
      </div>
      <div className="source-banner"><span className="source-banner-icon"><FontAwesomeIcon icon={faDiagramProject} aria-hidden="true" /></span><span><strong>Актуальная схема TTL</strong><small>Схема от 19.05.2026 · актуальность подтверждена 15.11.2026</small></span></div>
      {viewMode === 'chart' ? <OrganizationChart tree={tree} staffing={staffing} staffingError={staffingError} /> : <div className="structure-grid">
        <section className="structure-tree-panel" aria-labelledby="tree-heading">
          <div className="panel-heading"><div><span className="panel-overline">ОБЗОР СТРУКТУРЫ</span><h2 id="tree-heading">Подразделения и должности</h2></div></div>
          {tree.roots.length ? <ul className="organization-tree" aria-label="Структура компании">{tree.roots.map(node => <TreeNode key={node.id} node={node} level={0} expanded={expanded} selectedId={selectedId} onToggle={toggle} onSelect={setSelectedId} />)}</ul> : <div className="empty-tree">Структура компании пока не загружена.</div>}
        </section>
        <section className="structure-detail-panel" aria-labelledby="detail-heading">
          {selected ? <>
            <div className="detail-breadcrumb" aria-label="Путь в структуре">{selectedPath?.map((node, index) => <span key={node.id}>{index > 0 && <FontAwesomeIcon icon={faChevronRight} aria-hidden="true" />}<span>{node.name}</span></span>)}</div>
            <div className="detail-title-row"><div className={`detail-icon ${selected.kind === 'position' ? 'detail-icon-position' : ''}`}><FontAwesomeIcon icon={selected.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></div><div><span className="detail-kind">{selected.kind === 'unit' ? 'ПОДРАЗДЕЛЕНИЕ' : 'ДОЛЖНОСТЬ'}</span><h2 id="detail-heading">{selected.name}</h2><span className={`organization-node-status organization-node-status-${selected.effectiveStatus}`}>{selected.effectiveStatus==='active'?'Действует':selected.effectiveStatus==='archived'?(selected.status==='archived'?'Архив':'Недоступно: архивирована вышестоящая ветка'):'Реорганизовано'}</span></div></div>
            <div className="detail-divider" />
            <div className="detail-section"><h3>{selected.kind === 'unit' ? 'В составе подразделения' : 'Сведения о должности'}</h3>{selected.children.length ? <ul className="direct-children">{selected.children.map(child => <li key={child.id}><span className={`mini-kind-icon ${child.kind === 'position' ? 'mini-kind-position' : ''}`}><FontAwesomeIcon icon={child.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></span><span>{child.name}</span><small>{child.kind === 'unit' ? 'Подразделение' : 'Должность'}</small></li>)}</ul> : <p className="detail-muted">Вложенных элементов нет.</p>}</div>
            <div className="employees-empty"><span className="empty-people-icon"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true" /></span><div><strong>Сведения о сотрудниках ещё не внесены</strong><p>Когда кадровые данные появятся в системе, они будут доступны здесь с учётом ваших прав.</p></div></div>
          </> : <div className="no-selection"><h2 id="detail-heading">Выберите элемент структуры</h2><p>Нажмите на подразделение или должность слева, чтобы увидеть сведения.</p></div>}
        </section>
      </div>}
      <OrganizationChangePanel session={session} node={selected} roots={tree.roots} requests={requests} onChanged={onRefresh}/>
    </>
  );
}

export function StructureWorkspace() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [tree, setTree] = useState<OrganizationTree | null>(null);
  const [staffing, setStaffing] = useState<StaffingSummary | null>(null);
  const [staffingError, setStaffingError] = useState<string | null>(null);
  const [requests,setRequests]=useState<OrganizationChangeRequest[]>([]);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSession().then(async (currentSession) => {
      const canReadChanges=['platform_admin','hr_admin','hr_specialist','general_director'].includes(currentSession.user.role);
      // The organization tree is the primary page content. Do not hide it when
      // the optional change-request queue is temporarily unavailable.
      const [organization, staffingResult] = await Promise.all([getOrganizationTree(), loadStaffingSnapshot()]);
      if (!active) return;
      setSession(currentSession);
      setTree(organization);
      setStaffing(staffingResult.value);
      setStaffingError(staffingResult.error);
      setState('ready');
      if (canReadChanges) {
        try {
          setRequests(await getOrganizationChangeRequests());
        } catch (cause) {
          if (!active) return;
          setError(cause instanceof ApiError ? cause.message : 'Не удалось загрузить очередь изменений структуры.');
        }
      }
    }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) {
        router.replace('/login');
        return;
      }
      setError(cause instanceof ApiError ? cause.message : 'Не удалось загрузить структуру компании.');
      setState('error');
    });
    return () => { active = false; };
  }, [router, loadVersion]);

  function retryLoad() {
    setState('loading');
    setError(null);
    setLoadVersion((version) => version + 1);
  }

  async function refresh() {
    setRefreshing(true);
    try {
      if(!session)return;
      const canReadChanges=['platform_admin','hr_admin','hr_specialist','general_director'].includes(session.user.role);
      const [organization, staffingResult] = await Promise.all([getOrganizationTree(), loadStaffingSnapshot()]);
      setTree(organization);
      setStaffing(staffingResult.value);
      setStaffingError(staffingResult.error);
      if (canReadChanges) setRequests(await getOrganizationChangeRequests());
      setError(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof ApiError ? cause.message : 'Не удалось обновить структуру.');
    } finally { setRefreshing(false); }
  }

  async function signOut() {
    if (!session || loggingOut) return;
    setLoggingOut(true);
    try {
      await logout(session.csrfToken);
      router.replace('/login');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        router.replace('/login');
        return;
      }
      setError(cause instanceof ApiError ? cause.message : 'Не удалось выйти из системы.');
      setLoggingOut(false);
    }
  }

  if (state === 'loading') return <main id="main-content" className="loading-screen" aria-live="polite"><Brand /><div className="loading-line" /><p>Загружаем рабочее пространство…</p></main>;
  if (!session) return <main id="main-content" className="loading-screen"><Brand /><div className="session-error" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><h1>Не удалось проверить доступ</h1><p>{error ?? 'Проверьте соединение и повторите попытку.'}</p><button type="button" className="primary-button" onClick={retryLoad}>Повторить</button></div></main>;
  return (
    <div className="workspace-shell">
      <Sidebar session={session} onLogout={signOut} loggingOut={loggingOut} />
      <div className="workspace-main-column">
        <header className="workspace-topbar"><div className="topbar-left"><MobileNavigation session={session} onLogout={signOut} loggingOut={loggingOut} /><span className="topbar-location"><FontAwesomeIcon icon={faDiagramProject} aria-hidden="true" /><span>Структура компании</span></span></div><div className="topbar-right"><span className="topbar-company">TTL HR</span><span className="topbar-avatar" aria-label={session.user.displayName}>{session.user.displayName.slice(0, 1).toLocaleUpperCase('ru')}</span></div></header>
        <main id="main-content" className="workspace-content">
          {error && <div className="workspace-alert" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><span>{error}</span>{state === 'error' && <button type="button" onClick={retryLoad}>Повторить</button>}</div>}
          {state === 'ready' && tree && <OrganizationView tree={tree} session={session} requests={requests} onRefresh={refresh} refreshing={refreshing} staffing={staffing} staffingError={staffingError} />}
          {state === 'error' && <section className="load-error"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><h1>Не удалось открыть структуру</h1><p>Проверьте соединение и повторите попытку.</p><button type="button" className="primary-button" onClick={retryLoad}>Повторить загрузку</button></section>}
        </main>
      </div>
    </div>
  );
}
