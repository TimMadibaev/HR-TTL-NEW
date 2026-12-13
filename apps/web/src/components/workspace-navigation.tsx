'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faBell, faBook, faBriefcase, faCakeCandles, faChartLine, faClipboardCheck, faDiagramProject, faFileExport, faFileImport, faIdCard, faKey, faServer, faUsers, faUserShield } from '@fortawesome/free-solid-svg-icons';
import { getUnreadNotificationCount } from '@/lib/notifications';

type NavItem = { href: string; label: string; icon: typeof faBell; roles: readonly string[] | null; aliases?: readonly string[] };

const workspaceItems: readonly NavItem[] = [
  { href: '/dashboard', label: 'Дашборд', icon: faChartLine, roles: null },
  { href: '/structure', label: 'Структура компании', icon: faDiagramProject, roles: null },
  { href: '/staffing', label: 'Штат и вакансии', icon: faBriefcase, roles: null },
  { href: '/employees', label: 'Сотрудники', icon: faUsers, roles: null },
  { href: '/birthdays', label: 'Дни рождения', icon: faCakeCandles, roles: null },
  { href: '/notifications', label: 'Уведомления', icon: faBell, roles: null },
  { href: '/approvals', label: 'Согласования', icon: faClipboardCheck, roles: ['platform_admin', 'hr_admin', 'hr_specialist', 'department_manager', 'general_director'] },
  { href: '/reports', label: 'Отчёты и экспорт', icon: faFileExport, roles: ['platform_admin', 'hr_admin', 'hr_specialist'] },
  { href: '/imports', label: 'Импорт данных', icon: faFileImport, roles: ['platform_admin', 'hr_admin', 'hr_specialist', 'general_director'] },
  { href: '/print-jobs', label: 'Печать удостоверений', icon: faIdCard, roles: ['platform_admin', 'hr_admin', 'hr_specialist'] },
];

const systemItems: readonly NavItem[] = [
  { href: '/dictionaries', label: 'Справочники HR', icon: faBook, roles: ['platform_admin', 'hr_admin'] },
  { href: '/users', label: 'Пользователи и доступ', icon: faUserShield, roles: ['platform_admin'], aliases: ['/access'] },
  { href: '/operations', label: 'Контроль системы', icon: faServer, roles: ['platform_admin'] },
  { href: '/break-glass', label: 'Аварийный доступ', icon: faKey, roles: ['platform_admin', 'general_director'] },
];

export function WorkspaceNavigation({ role, onNavigate }: { role: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const [unread,setUnread]=useState(0);
  const update=useCallback(()=>{void getUnreadNotificationCount().then(setUnread).catch(()=>undefined);},[]);
  useEffect(()=>{update();window.addEventListener('ttl-notifications-changed',update);return()=>window.removeEventListener('ttl-notifications-changed',update);},[pathname,update]);
  function renderItems(items: readonly NavItem[]) {
    return items.filter((item) => item.roles === null || (item.roles as readonly string[]).includes(role)).map((item) => {
      const active = pathname === item.href || pathname.startsWith(`${item.href}/`) || ('aliases' in item && item.aliases?.some((alias) => pathname === alias || pathname.startsWith(`${alias}/`)));
      return <Link key={item.href} href={item.href} className={`nav-link${active ? ' nav-link-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
        <FontAwesomeIcon icon={item.icon} aria-hidden="true" /><span>{item.label}</span>{item.href==='/notifications'&&unread>0&&<span className="nav-notification-badge" aria-label={`${unread} непрочитанных`}>{unread>99?'99+':unread}</span>}
      </Link>;
    });
  }
  const visibleSystemItems = systemItems.filter((item) => item.roles !== null && item.roles.includes(role));
  return <nav className="workspace-nav" aria-label="Основная навигация">
    <div className="nav-group-label">РАБОЧЕЕ ПРОСТРАНСТВО</div>
    {renderItems(workspaceItems)}
    {visibleSystemItems.length > 0 && <>
      <div className="nav-group-label nav-group-label-system">СИСТЕМНОЕ АДМИНИСТРИРОВАНИЕ</div>
      {renderItems(systemItems)}
    </>}
  </nav>;
}
