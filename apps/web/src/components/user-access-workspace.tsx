'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faRotateRight, faShieldHalved, faUsers } from '@fortawesome/free-solid-svg-icons';
import { EmployeeShell } from './employee-shell';
import { UserManagementContent } from './user-management-workspace';
import { AccessSettings } from './access-workspace';
import type { AuthSession } from '@ttl-hr/contracts';

type AdminTab = 'accounts' | 'access';

function UnifiedAdminContent({ session }: { session: AuthSession }) {
  const pathname = usePathname();
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>(() => {
    if (pathname.startsWith('/access')) return 'access';
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'access') return 'access';
    return 'accounts';
  });
  const [refreshKey, setRefreshKey] = useState(0);

  function selectTab(next: AdminTab) {
    setTab(next);
    router.replace(next === 'access' ? '/users?tab=access' : '/users', { scroll: false });
  }

  return <>
    <div className="content-heading">
      <div>
        <div className="section-eyebrow">АДМИНИСТРИРОВАНИЕ</div>
        <h1>Пользователи и доступ</h1>
        <p>Одна точка управления учётными записями, ролями и детальными правами системы.</p>
      </div>
      <button className="secondary-button" type="button" onClick={() => setRefreshKey((value) => value + 1)}>
        <FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить
      </button>
    </div>
    {tab === 'accounts' && <div className="approval-summary user-access-summary">
      <FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" />
      <span><strong>Как это устроено:</strong> учётная запись определяет, кто может войти в систему, а вкладка «Права доступа» — какие данные и операции ему разрешены.</span>
    </div>}
    <div className="admin-module-tabs" role="tablist" aria-label="Разделы управления пользователями и доступом">
      <button className={tab === 'accounts' ? 'admin-module-tab is-active' : 'admin-module-tab'} type="button" role="tab" aria-selected={tab === 'accounts'} onClick={() => selectTab('accounts')}>
        <FontAwesomeIcon icon={faUsers} aria-hidden="true" /> Учётные записи
      </button>
      <button className={tab === 'access' ? 'admin-module-tab is-active' : 'admin-module-tab'} type="button" role="tab" aria-selected={tab === 'access'} onClick={() => selectTab('access')}>
        <FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /> Права доступа
      </button>
    </div>
    <div key={`${tab}-${refreshKey}`} role="tabpanel" aria-label={tab === 'accounts' ? 'Учётные записи' : 'Права доступа'}>
      {tab === 'accounts' ? <UserManagementContent session={session} compact /> : <AccessSettings session={session} compact />}
    </div>
  </>;
}

export function UserAccessWorkspace() {
  return <EmployeeShell section="users">{(session) => <UnifiedAdminContent session={session} />}</EmployeeShell>;
}
