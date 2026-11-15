'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowRightFromBracket, faBars, faDiagramProject, faUsers, faXmark } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession } from '@ttl-hr/contracts';
import { Brand } from './brand';
import { ApiError, getSession, logout } from '@/lib/api';
import { hrRu } from '@/i18n/ru';

function Links({ onNavigate }: { onNavigate?: () => void }) {
  return <nav className="workspace-nav" aria-label="Основная навигация">
    <div className="nav-group-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
    <Link className="nav-link" href="/structure" onClick={onNavigate}><FontAwesomeIcon icon={faDiagramProject} aria-hidden="true" /> Структура компании</Link>
    <Link className="nav-link nav-link-active" aria-current="page" href="/employees" onClick={onNavigate}><FontAwesomeIcon icon={faUsers} aria-hidden="true" /> {hrRu.employees}</Link>
  </nav>;
}

function Account({ session, onLogout, busy }: { session: AuthSession; onLogout: () => void; busy: boolean }) {
  return <div className="sidebar-bottom">
    <div className="sidebar-account"><span className="account-avatar">{session.user.displayName.slice(0, 1).toLocaleUpperCase('ru')}</span><span className="account-copy"><strong>{session.user.displayName}</strong><small>{session.user.email}</small></span></div>
    <button className="logout-button" type="button" onClick={onLogout} disabled={busy}><FontAwesomeIcon icon={faArrowRightFromBracket} aria-hidden="true" /> {busy ? 'Выходим…' : 'Выйти'}</button>
  </div>;
}

export function EmployeeShell({ children }: { children: (session: AuthSession) => ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    getSession().then((value) => { if (active) setSession(value); }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof Error ? cause.message : 'Не удалось проверить доступ.');
    });
    return () => { active = false; };
  }, [router, retry]);

  async function signOut() {
    if (!session || loggingOut) return;
    setLoggingOut(true);
    try { await logout(session.csrfToken); router.replace('/login'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось выйти.'); setLoggingOut(false); }
  }

  if (!session) return <main id="main-content" className="loading-screen" aria-live="polite"><Brand />{error ? <div className="session-error" role="alert"><h1>Не удалось проверить доступ</h1><p>{error}</p><button className="primary-button" type="button" onClick={() => { setError(null); setRetry((n) => n + 1); }}>Повторить</button></div> : <p>Проверяем доступ…</p>}</main>;
  return <div className="workspace-shell">
    <aside className="workspace-sidebar" aria-label="Боковая панель"><div className="sidebar-brand"><Brand /></div><Links /><Account session={session} onLogout={signOut} busy={loggingOut} /></aside>
    <div className="workspace-main-column">
      <header className="workspace-topbar"><div className="topbar-left">
        <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}><Dialog.Trigger asChild><button className="icon-button menu-trigger" type="button" aria-label="Открыть меню"><FontAwesomeIcon icon={faBars} aria-hidden="true" /></button></Dialog.Trigger><Dialog.Portal><Dialog.Overlay className="drawer-overlay" /><Dialog.Content className="drawer-panel" aria-describedby={undefined}><div className="drawer-header"><Brand /><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть меню"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div><Dialog.Title className="sr-only">Навигация TTL HR</Dialog.Title><Links onNavigate={() => setMenuOpen(false)} /><Account session={session} onLogout={signOut} busy={loggingOut} /></Dialog.Content></Dialog.Portal></Dialog.Root>
        <span className="topbar-location"><FontAwesomeIcon icon={faUsers} aria-hidden="true" /> {hrRu.employees}</span>
      </div><div className="topbar-right"><span className="topbar-company">TTL HR</span><span className="topbar-avatar" aria-label={session.user.displayName}>{session.user.displayName.slice(0, 1).toLocaleUpperCase('ru')}</span></div></header>
      <main id="main-content" className="workspace-content">{error && <div className="workspace-alert" role="alert">{error}</div>}{children(session)}</main>
    </div>
  </div>;
}
