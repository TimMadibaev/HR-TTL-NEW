'use client';

import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faChevronDown, faCircleCheck, faKey, faPlus, faRotateRight, faShieldHalved, faUserCheck, faUserLock, faXmark } from '@fortawesome/free-solid-svg-icons';
import { QRCodeSVG } from 'qrcode.react';
import type { AuthSession, CreateManagedUser, ManagedUser, ResetManagedUserPassword, UpdateManagedUser, UserRole } from '@ttl-hr/contracts';
import { getEmployees } from '@/lib/employees';
import { createManagedUser, getManagedUsers, resetManagedUserPassword, updateManagedUser } from '@/lib/user-management';
import { EmployeeShell } from './employee-shell';
import { ReauthBox } from './reauth-box';

const roleLabels: Record<UserRole, string> = {
  platform_admin: 'Администратор', hr_admin: 'Руководитель HR', hr_specialist: 'Кадровик',
  general_director: 'Генеральный директор', department_manager: 'Руководитель подразделения',
};
const roles: UserRole[] = ['hr_admin', 'hr_specialist', 'general_director', 'department_manager', 'platform_admin'];

type EmployeeOption = { id: string; fullName: string };

function MfaSetupCard({ uri, onDismiss }: { uri: string; onDismiss: () => void }) {
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(null);

  async function copyUri() {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(uri);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('failed');
    }
  }

  return <section className="employee-info-panel user-management-setup" aria-labelledby="user-management-setup-title">
    <div className="user-management-setup-heading">
      <h2 id="user-management-setup-title">Настройка 2FA</h2>
      <p>Сканируйте QR-код в приложении-аутентификаторе.</p>
    </div>
    <div className="user-management-setup-qr"><QRCodeSVG value={uri} size={192} level="M" marginSize={4} title="QR-код для настройки 2FA" /></div>
    <details className="user-management-setup-manual">
      <summary>Настроить вручную <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" /></summary>
      <div className="user-management-setup-manual-content">
        <strong>URI для ручной настройки</strong>
        <code>{uri}</code>
        <button className="secondary-button" type="button" onClick={() => void copyUri()}>Скопировать URI</button>
        {copyStatus && <span className="user-management-setup-copy-status" role="status">{copyStatus === 'copied' ? 'URI скопирован.' : 'Не удалось скопировать. Выделите URI вручную.'}</span>}
      </div>
    </details>
    <div className="user-management-setup-footer">
      <p>QR-код и URI показываются только до нажатия «Понятно».</p>
      <button className="secondary-button" type="button" onClick={onDismiss}>Понятно</button>
    </div>
  </section>;
}

function UserForm({ user, employees, onSubmit, busy, onCancel }: {
  user?: ManagedUser; employees: EmployeeOption[]; busy: boolean;
  onSubmit: (input: CreateManagedUser | UpdateManagedUser) => void; onCancel: () => void;
}) {
  return <form className="user-management-form" onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (user) {
      onSubmit({ email: String(data.get('email') ?? '').trim(), displayName: String(data.get('displayName') ?? '').trim(), role: String(data.get('role')) as UserRole,
        employeeId: String(data.get('employeeId') ?? '') || null, active: data.get('active') === 'on', totpEnabled: data.get('totpEnabled') === 'on' });
    } else {
      onSubmit({ email: String(data.get('email') ?? '').trim(), displayName: String(data.get('displayName') ?? '').trim(), role: String(data.get('role')) as UserRole,
        employeeId: String(data.get('employeeId') ?? '') || null, password: String(data.get('password') ?? ''), passwordConfirmation: String(data.get('passwordConfirmation') ?? ''), totpEnabled: data.get('totpEnabled') === 'on' });
    }
  }}>
    <div className="user-management-grid">
      <label>Рабочая почта<input name="email" type="email" defaultValue={user?.email} required maxLength={254} /></label>
      <label>Имя пользователя<input name="displayName" defaultValue={user?.displayName} required maxLength={200} /></label>
      <label>Роль<select name="role" defaultValue={user?.role ?? 'hr_specialist'}>{roles.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></label>
      <label>Карточка сотрудника<select name="employeeId" defaultValue={user?.employeeId ?? ''}><option value="">Не привязывать</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.fullName}</option>)}</select></label>
      {!user && <>
        <label>Пароль<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required /></label>
        <label>Повторите пароль<input name="passwordConfirmation" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required /></label>
      </>}
    </div>
    <div className="user-management-checks">
      {user && <label><input name="active" type="checkbox" defaultChecked={user.active} /> Учётная запись включена</label>}
      <label><input name="totpEnabled" type="checkbox" defaultChecked={user?.totpEnabled ?? true} /> Требовать код 2FA при входе</label>
    </div>
    <p className="detail-muted">Пароль должен содержать минимум 12 символов. При включении 2FA после сохранения появятся QR-код и URI для приложения-аутентификатора.</p>
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : user ? 'Сохранить изменения' : 'Создать пользователя'}</button></div>
  </form>;
}

function PasswordForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (input: ResetManagedUserPassword) => void; onCancel: () => void }) {
  return <form className="user-management-form" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); onSubmit({ password: String(data.get('password') ?? ''), passwordConfirmation: String(data.get('passwordConfirmation') ?? '') }); }}>
    <label>Новый пароль<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required /></label>
    <label>Повторите пароль<input name="passwordConfirmation" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required /></label>
    <p className="detail-muted">После сброса все активные сеансы пользователя будут завершены.</p>
    <div className="staffing-dialog-actions"><button className="secondary-button" type="button" onClick={onCancel}>Отмена</button><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Сохраняем…' : 'Изменить пароль'}</button></div>
  </form>;
}

export function UserManagementContent({ session, compact = false }: { session: AuthSession; compact?: boolean }) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [verifiedUntil, setVerifiedUntil] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [passwordUser, setPasswordUser] = useState<ManagedUser | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [setupUri, setSetupUri] = useState<string | null>(null);
  const verified = Boolean(verifiedUntil);

  async function refresh() {
    setLoading(true); setError(null);
    try { const [nextUsers, employeePage] = await Promise.all([getManagedUsers(), getEmployees(100, 0)]); setUsers(nextUsers); setEmployees(employeePage.items.map((item) => ({ id: item.id, fullName: item.fullName }))); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось загрузить пользователей.'); }
    finally { setLoading(false); }
  }
  // The initial load synchronizes the workspace with the protected API.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void refresh(); }, []);
  const activeCount = useMemo(() => users.filter((user) => user.active).length, [users]);
  const mfaCount = useMemo(() => users.filter((user) => user.active && user.totpEnabled).length, [users]);
  function closeDialogs() { setCreateOpen(false); setEditing(null); setPasswordUser(null); }
  function requireReauth(action: () => void) { if (!verified) { setError('Сначала подтвердите пароль администратора в блоке безопасности.'); return; } action(); }
  async function saveUser(input: CreateManagedUser | UpdateManagedUser, csrfToken: string) {
    setBusy(true); setError(null); setNotice(null);
    try { const result = 'password' in input ? await createManagedUser(input, csrfToken) : await updateManagedUser(editing!.id, input, csrfToken); setUsers(await getManagedUsers()); closeDialogs(); setNotice('Данные пользователя сохранены.'); setSetupUri(result.setupUri ?? null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось сохранить пользователя.'); }
    finally { setBusy(false); }
  }
  async function resetPassword(input: ResetManagedUserPassword, csrfToken: string) {
    setBusy(true); setError(null); setNotice(null);
    try { await resetManagedUserPassword(passwordUser!.id, input, csrfToken); closeDialogs(); setNotice('Пароль изменён, все прежние сеансы пользователя завершены.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось изменить пароль.'); }
    finally { setBusy(false); }
  }
  return <>
    {!compact && <div className="content-heading"><div><div className="section-eyebrow">АДМИНИСТРИРОВАНИЕ</div><h1>Пользователи системы</h1><p>Создавайте учётные записи, назначайте роли и управляйте безопасностью входа.</p></div><button className="secondary-button" type="button" onClick={() => void refresh()} disabled={loading}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>}
    {!compact && <div className="approval-summary"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /><span>Изменения аккаунтов доступны по вашей роли и записываются в журнал. Администратор всегда видит все данные.</span></div>}
    {error && <div className="form-error approval-feedback" role="alert">{error}</div>}{notice && <div className="approval-success approval-feedback" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> {notice}</div>}
    {setupUri && <MfaSetupCard key={setupUri} uri={setupUri} onDismiss={() => setSetupUri(null)} />}
    <section className="employee-info-panel user-management-security"><div><h2>Доступ к операциям</h2><p className="detail-muted">Доступ определяется вашей активной сессией, ролью и настроенными правами. Повторный ввод пароля не требуется.</p></div>{verified ? <p className="security-verified"><FontAwesomeIcon icon={faUserCheck} aria-hidden="true" /> Сессия подтверждена.</p> : <ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil} />}</section>
    <section className="user-management-summary" aria-label="Сводка пользователей"><article><span>Всего записей</span><strong>{users.length}</strong></article><article><span>Активных</span><strong>{activeCount}</strong></article><article><span>С 2FA</span><strong>{mfaCount}</strong></article></section>
    <section className="employee-info-panel user-management-panel"><div className="user-management-heading"><div><h2>Учётные записи</h2><p className="detail-muted">Роль определяет базовые возможности, а детальные ограничения на данные настраиваются в разделе «Права доступа».</p></div><button className="primary-button" type="button" disabled={!verified} onClick={() => requireReauth(() => setCreateOpen(true))}><FontAwesomeIcon icon={faPlus} aria-hidden="true" /> Добавить пользователя</button></div>
      {loading ? <p className="detail-muted">Загружаем пользователей…</p> : users.length === 0 ? <p className="detail-muted">Пользователей пока нет.</p> : <div className="user-management-table-wrap"><table className="user-management-table"><thead><tr><th>Пользователь</th><th>Роль</th><th>Сотрудник</th><th>Статус</th><th>2FA</th><th>Действия</th></tr></thead><tbody>{users.map((user) => <tr key={user.id}><td><strong>{user.displayName}</strong><small>{user.email}</small></td><td>{roleLabels[user.role]}</td><td>{user.employeeName ?? '—'}</td><td><span className={`user-status ${user.active ? 'is-active' : 'is-disabled'}`}>{user.active ? 'Активен' : 'Отключён'}</span></td><td>{user.totpEnabled ? 'Включена' : 'Отключена'}</td><td><div className="user-management-actions"><button className="secondary-button" type="button" disabled={!verified} onClick={() => requireReauth(() => setEditing(user))}>Изменить</button><button className="secondary-button" type="button" disabled={!verified || user.id === session.user.id || !user.active} onClick={() => requireReauth(() => setPasswordUser(user))}><FontAwesomeIcon icon={faKey} aria-hidden="true" /> Пароль</button></div></td></tr>)}</tbody></table></div>}
    </section>
    <Dialog.Root open={createOpen || Boolean(editing)} onOpenChange={(open) => { if (!open) closeDialogs(); }}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="staffing-dialog user-management-dialog" aria-describedby="user-management-dialog-description"><div className="staffing-dialog-heading"><div><Dialog.Title>{editing ? 'Изменить пользователя' : 'Добавить пользователя'}</Dialog.Title><Dialog.Description id="user-management-dialog-description">Доступ к разделу будет определяться ролью и индивидуальными правами.</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div>{editing ? <UserForm user={editing} employees={employees} busy={busy} onSubmit={(input) => void saveUser(input, session.csrfToken)} onCancel={closeDialogs} /> : <UserForm employees={employees} busy={busy} onSubmit={(input) => void saveUser(input, session.csrfToken)} onCancel={closeDialogs} />}</Dialog.Content></Dialog.Portal></Dialog.Root>
    <Dialog.Root open={Boolean(passwordUser)} onOpenChange={(open) => { if (!open) setPasswordUser(null); }}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className="staffing-dialog user-management-dialog" aria-describedby="password-dialog-description"><div className="staffing-dialog-heading"><div><Dialog.Title>Изменить пароль</Dialog.Title><Dialog.Description id="password-dialog-description">Пользователь: {passwordUser?.displayName}</Dialog.Description></div><Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div><PasswordForm busy={busy} onSubmit={(input) => void resetPassword(input, session.csrfToken)} onCancel={closeDialogs} /></Dialog.Content></Dialog.Portal></Dialog.Root>
    {!compact && <p className="user-management-footnote"><FontAwesomeIcon icon={faUserLock} aria-hidden="true" /> Для тонкой настройки доступа к рабочим, личным и защищённым данным используйте вкладку «Права доступа».</p>}
  </>;
}

export function UserManagementWorkspace() {
  return <EmployeeShell section="users">{(session) => <UserManagementContent session={session} />}</EmployeeShell>;
}
