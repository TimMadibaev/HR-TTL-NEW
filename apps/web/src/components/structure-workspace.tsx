'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { AuthSession, OrganizationNode, OrganizationTree } from '@ttl-hr/contracts';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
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
  faRotateRight,
  faUsers,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { Brand } from '@/components/brand';
import { ApiError, getOrganizationTree, getSession, logout } from '@/lib/api';

type LoadState = 'loading' | 'ready' | 'error';

function findPath(nodes: OrganizationNode[], id: string, parents: OrganizationNode[] = []): OrganizationNode[] | null {
  for (const node of nodes) {
    const next = [...parents, node];
    if (node.id === id) return next;
    const nested = findPath(node.children, id, next);
    if (nested) return nested;
  }
  return null;
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Основная навигация" className="workspace-nav">
      <div className="nav-group-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
      <Link href="/structure" className="nav-link nav-link-active" aria-current="page" onClick={onNavigate}>
        <FontAwesomeIcon icon={faDiagramProject} aria-hidden="true" />
        <span>Структура компании</span>
      </Link>
      <Link href="/employees" className="nav-link" onClick={onNavigate}><FontAwesomeIcon icon={faUsers} aria-hidden="true" /><span>Сотрудники</span></Link>
    </nav>
  );
}

function Sidebar({ session, onLogout, loggingOut }: { session: AuthSession; onLogout: () => void; loggingOut: boolean }) {
  return (
    <aside className="workspace-sidebar" aria-label="Боковая панель">
      <div className="sidebar-brand"><Brand /></div>
      <Navigation />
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
        <button type="button" className="icon-button menu-trigger" aria-label="Открыть меню"><FontAwesomeIcon icon={faBars} aria-hidden="true" /></button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <ReducedMotionConfig>
          <Dialog.Overlay className="drawer-overlay" />
          <Dialog.Content className="drawer-panel" aria-describedby={undefined}>
            <div className="drawer-header"><Brand /><Dialog.Close asChild><button type="button" className="icon-button" aria-label="Закрыть меню"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div>
            <Dialog.Title className="sr-only">Навигация TTL HR</Dialog.Title>
            <Navigation onNavigate={() => setOpen(false)} />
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
  return (
    <li className="tree-item">
      <div className={`tree-row${isSelected ? ' tree-row-selected' : ''}`} style={{ paddingInlineStart: `${10 + level * 18}px` }}>
        {hasChildren ? <button className="tree-expand" type="button" onClick={() => onToggle(node.id)} aria-label={`${isOpen ? 'Свернуть' : 'Раскрыть'}: ${node.name}`} aria-expanded={isOpen}><FontAwesomeIcon icon={isOpen ? faChevronDown : faChevronRight} aria-hidden="true" /></button> : <span className="tree-expand-spacer" aria-hidden="true" />}
        <button className="tree-select" type="button" onClick={() => onSelect(node.id)} aria-current={isSelected ? 'true' : undefined}>
          <span className={`tree-kind-icon ${node.kind === 'position' ? 'tree-kind-position' : ''}`}><FontAwesomeIcon icon={node.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></span>
          <span className="tree-node-copy"><span className="tree-node-name">{node.name}</span><span className="tree-node-kind">{kindLabel}</span></span>
        </button>
      </div>
      {hasChildren && isOpen && <ul className="tree-children" aria-label={`Состав: ${node.name}`}>{node.children.map(child => <TreeNode key={child.id} node={child} level={level + 1} expanded={expanded} selectedId={selectedId} onToggle={onToggle} onSelect={onSelect} />)}</ul>}
    </li>
  );
}

function OrganizationView({ tree, onRefresh, refreshing }: { tree: OrganizationTree; onRefresh: () => void; refreshing: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(tree.roots[0]?.id ?? null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(tree.roots.map(node => node.id)));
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
        <button type="button" className="secondary-button refresh-button" onClick={onRefresh} disabled={refreshing}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> {refreshing ? 'Обновляем…' : 'Обновить'}</button>
      </div>
      <div className="source-banner"><span className="source-banner-icon"><FontAwesomeIcon icon={faDiagramProject} aria-hidden="true" /></span><span><strong>Актуальная схема TTL</strong><small>Схема от 19.05.2026 · актуальность подтверждена 15.11.2026</small></span></div>
      <div className="structure-grid">
        <section className="structure-tree-panel" aria-labelledby="tree-heading">
          <div className="panel-heading"><div><span className="panel-overline">ОБЗОР СТРУКТУРЫ</span><h2 id="tree-heading">Подразделения и должности</h2></div></div>
          {tree.roots.length ? <ul className="organization-tree" aria-label="Структура компании">{tree.roots.map(node => <TreeNode key={node.id} node={node} level={0} expanded={expanded} selectedId={selectedId} onToggle={toggle} onSelect={setSelectedId} />)}</ul> : <div className="empty-tree">Структура компании пока не загружена.</div>}
        </section>
        <section className="structure-detail-panel" aria-labelledby="detail-heading">
          {selected ? <>
            <div className="detail-breadcrumb" aria-label="Путь в структуре">{selectedPath?.map((node, index) => <span key={node.id}>{index > 0 && <FontAwesomeIcon icon={faChevronRight} aria-hidden="true" />}<span>{node.name}</span></span>)}</div>
            <div className="detail-title-row"><div className={`detail-icon ${selected.kind === 'position' ? 'detail-icon-position' : ''}`}><FontAwesomeIcon icon={selected.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></div><div><span className="detail-kind">{selected.kind === 'unit' ? 'ПОДРАЗДЕЛЕНИЕ' : 'ДОЛЖНОСТЬ'}</span><h2 id="detail-heading">{selected.name}</h2></div></div>
            <div className="detail-divider" />
            <div className="detail-section"><h3>{selected.kind === 'unit' ? 'В составе подразделения' : 'Сведения о должности'}</h3>{selected.children.length ? <ul className="direct-children">{selected.children.map(child => <li key={child.id}><span className={`mini-kind-icon ${child.kind === 'position' ? 'mini-kind-position' : ''}`}><FontAwesomeIcon icon={child.kind === 'unit' ? faBuilding : faBriefcase} aria-hidden="true" /></span><span>{child.name}</span><small>{child.kind === 'unit' ? 'Подразделение' : 'Должность'}</small></li>)}</ul> : <p className="detail-muted">Вложенных элементов нет.</p>}</div>
            <div className="employees-empty"><span className="empty-people-icon"><FontAwesomeIcon icon={faBriefcase} aria-hidden="true" /></span><div><strong>Сведения о сотрудниках ещё не внесены</strong><p>Когда кадровые данные появятся в системе, они будут доступны здесь с учётом ваших прав.</p></div></div>
          </> : <div className="no-selection"><h2 id="detail-heading">Выберите элемент структуры</h2><p>Нажмите на подразделение или должность слева, чтобы увидеть сведения.</p></div>}
        </section>
      </div>
    </>
  );
}

export function StructureWorkspace() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [tree, setTree] = useState<OrganizationTree | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    getSession().then(async (currentSession) => {
      const organization = await getOrganizationTree();
      if (!active) return;
      setSession(currentSession);
      setTree(organization);
      setState('ready');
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
      setTree(await getOrganizationTree());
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
          {state === 'ready' && tree && <OrganizationView tree={tree} onRefresh={() => void refresh()} refreshing={refreshing} />}
          {state === 'error' && <section className="load-error"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><h1>Не удалось открыть структуру</h1><p>Проверьте соединение и повторите попытку.</p><button type="button" className="primary-button" onClick={retryLoad}>Повторить загрузку</button></section>}
        </main>
      </div>
    </div>
  );
}
