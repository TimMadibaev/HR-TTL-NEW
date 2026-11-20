'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCircleCheck, faLock, faRotateRight, faShieldHalved } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, OrganizationNode } from '@ttl-hr/contracts';
import { getOrganizationTree } from '@/lib/api';
import { getEmployees } from '@/lib/employees';
import {
  deleteAccessPolicy,deleteActionPermission,getAccessPolicies,getAccessUsers,getActionPermissions,getEffectiveAccess,
  getManagerMappings,putAccessPolicy,putActionPermission,putManagerMapping,type AccessCategory,type AccessPolicy,
  type AccessUser,type ActionCapability,type ActionPermission,type ManagerMapping,
} from '@/lib/workflow';
import { EmployeeShell } from './employee-shell';
import { ReauthBox } from './reauth-box';
import { DocumentScanAlerts } from './document-scan-alerts';

const categories: Array<{ id: AccessCategory; label: string; description: string }> = [
  { id: 'work', label: 'Рабочие сведения', description: 'Должность, ставка, статус и назначения' },
  { id: 'personal', label: 'Личные сведения', description: 'Например, дата рождения' },
  { id: 'sensitive', label: 'Особо защищённые сведения', description: 'ИНН и паспортные данные' },
];
const roleLabels: Record<string, string> = { platform_admin: 'Администратор', hr_admin: 'Руководитель HR', hr_specialist: 'Кадровик', department_manager: 'Руководитель подразделения', general_director: 'Генеральный директор' };
const editableRoles = ['hr_admin', 'hr_specialist', 'department_manager', 'general_director'];
const actionCapabilities:Array<{id:ActionCapability;label:string;description:string}>=[
  {id:'employee_export.create',label:'Создавать экспорт',description:'Запускать новое задание после повторного подтверждения пароля'},
  {id:'employee_export.list_own',label:'Просматривать свои задания',description:'Видеть список экспортов, созданных этим пользователем'},
  {id:'employee_export.list_all',label:'Просматривать все задания',description:'Видеть задания экспорта всех пользователей'},
  {id:'employee_export.download_own',label:'Скачивать свои файлы',description:'Скачивать готовые экспорты, созданные этим пользователем'},
  {id:'employee_export.download_all',label:'Скачивать все файлы',description:'Скачивать готовые экспорты других пользователей'},
];

function nodes(items: OrganizationNode[]): Array<{ id: string; name: string }> {
  return items.flatMap((item) => [{ id: item.id, name: item.name }, ...nodes(item.children)]);
}
async function loadSettings() {
  const [users, policies, actionPermissions, managers, tree, employeePage] = await Promise.all([
    getAccessUsers(),getAccessPolicies(),getActionPermissions(),getManagerMappings(),getOrganizationTree(),getEmployees(100,0),
  ]);
  return { users,policies,actionPermissions,managers,organization:nodes(tree.roots),
    employees:employeePage.items.map((item)=>({id:item.id,fullName:item.fullName})) };
}

function AccessSettings({ session }: { session: AuthSession }) {
  const [users, setUsers] = useState<AccessUser[]>([]);
  const [policies, setPolicies] = useState<AccessPolicy[]>([]);
  const [actionPermissions,setActionPermissions]=useState<ActionPermission[]>([]);
  const [managers, setManagers] = useState<ManagerMapping[]>([]);
  const [organization, setOrganization] = useState<Array<{ id: string; name: string }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; fullName: string }>>([]);
  const [previewUserId, setPreviewUserId] = useState('');
  const [previewEmployeeId, setPreviewEmployeeId] = useState('');
  const [effective, setEffective] = useState<{ work: boolean; personal: boolean; sensitive: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifiedUntil, setVerifiedUntil] = useState<string | null>(null);
  const [subjectType, setSubjectType] = useState<'role' | 'user'>('role');
  const [subjectId, setSubjectId] = useState('hr_specialist');
  const [category, setCategory] = useState<AccessCategory>('work');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  const [scope, setScope] = useState<'company' | 'unit'>('company');
  const [unitId, setUnitId] = useState('');
  const [reason, setReason] = useState('');
  const [managerNodeId, setManagerNodeId] = useState('');
  const [managerUserId, setManagerUserId] = useState('');
  const [managerReason, setManagerReason] = useState('');
  const [actionCapability,setActionCapability]=useState<ActionCapability>('employee_export.create');
  const [actionEffect,setActionEffect]=useState<'allow'|'deny'>('allow');
  const [actionReason,setActionReason]=useState('');
  const verified = Boolean(verifiedUntil);

  useEffect(() => {
    if (!verifiedUntil) return;
    const timer = window.setTimeout(() => setVerifiedUntil(null), Math.max(0, new Date(verifiedUntil).getTime() - Date.now()));
    return () => window.clearTimeout(timer);
  }, [verifiedUntil]);

  async function refresh() {
    setLoading(true); setError(null);
    try {
      const data = await loadSettings();
      setUsers(data.users);setPolicies(data.policies);setActionPermissions(data.actionPermissions);setManagers(data.managers);
      setOrganization(data.organization);setEmployees(data.employees);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось загрузить права.'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    loadSettings().then((data) => { if (!active) return; setUsers(data.users);setPolicies(data.policies);
      setActionPermissions(data.actionPermissions);setManagers(data.managers);setOrganization(data.organization);
      setEmployees(data.employees);setLoading(false); })
      .catch((cause: unknown) => { if (active) { setError(cause instanceof Error ? cause.message : 'Не удалось загрузить права.'); setLoading(false); } });
    return () => { active = false; };
  }, []);
  const subjectUser = users.find((item) => item.id === subjectId);
  const locked = subjectType === 'role' ? subjectId === 'platform_admin' : subjectUser?.role === 'platform_admin';
  const visiblePolicies = useMemo(() => policies.filter((item) => item.subjectType === subjectType && item.subjectId === subjectId), [policies, subjectType, subjectId]);
  const visibleActionPermissions=useMemo(()=>actionPermissions.filter((item)=>item.subjectType===subjectType&&item.subjectId===subjectId),
    [actionPermissions,subjectId,subjectType]);
  const managerUsers = users.filter((item) => item.role === 'department_manager' || item.role === 'general_director');

  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || locked) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await putAccessPolicy({ subjectType, subjectId, category, effect, scope, ...(scope === 'unit' ? { unitId } : {}), reason: reason.trim() }, session.csrfToken);
      setPolicies(await getAccessPolicies()); setEffective(null); setNotice('Правило сохранено и записано в журнал.'); setReason('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось сохранить правило.'); }
    finally { setBusy(false); }
  }
  async function removePolicy(policy: AccessPolicy) {
    if (busy || !reason.trim()) { setError('Укажите причину изменения прав.'); return; }
    setBusy(true); setError(null); setNotice(null);
    try { await deleteAccessPolicy(policy.id, reason.trim(), session.csrfToken); setPolicies(await getAccessPolicies()); setEffective(null); setNotice('Правило удалено, действует наследуемый доступ.'); setReason(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось удалить правило.'); }
    finally { setBusy(false); }
  }
  async function saveManager(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try { await putManagerMapping(managerNodeId, managerUserId, managerReason.trim(), session.csrfToken); setManagers(await getManagerMappings()); setEffective(null); setNotice('Руководитель согласования назначен.'); setManagerReason(''); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось назначить руководителя.'); }
    finally { setBusy(false); }
  }
  async function saveActionPermission(event:FormEvent<HTMLFormElement>){event.preventDefault();if(busy||locked)return;
    setBusy(true);setError(null);setNotice(null);try{await putActionPermission({subjectType,subjectId,capability:actionCapability,
      effect:actionEffect,reason:actionReason.trim()},session.csrfToken);setActionPermissions(await getActionPermissions());
      setNotice('Право на действие сохранено и записано в журнал.');setActionReason('');}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось сохранить право действия.');}finally{setBusy(false);}}
  async function removeActionPermission(permission:ActionPermission){if(busy||!actionReason.trim()){
    setError('Укажите причину изменения прав на действия.');return;}setBusy(true);setError(null);setNotice(null);
    try{await deleteActionPermission(permission.id,actionReason.trim(),session.csrfToken);setActionPermissions(await getActionPermissions());
      setNotice('Явное право удалено, действует базовый шаблон роли.');setActionReason('');}
    catch(cause){setError(cause instanceof Error?cause.message:'Не удалось удалить право действия.');}finally{setBusy(false);}}
  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(null); setEffective(null);
    try { setEffective(await getEffectiveAccess(previewUserId, previewEmployeeId)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Не удалось проверить итоговый доступ.'); }
  }
  return <>
    <div className="content-heading"><div><div className="section-eyebrow">АДМИНИСТРИРОВАНИЕ</div><h1>Права доступа</h1><p>Настройте, кто видит рабочие, личные и защищённые сведения в карточках сотрудников.</p></div><button className="secondary-button" type="button" onClick={() => void refresh()} disabled={loading}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>
    <div className="approval-summary"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /><span>Администратор всегда видит все данные. Право окончательно утверждать кадровые изменения принадлежит только генеральному директору и здесь не меняется.</span></div>
    <DocumentScanAlerts />
    {error && <div className="form-error approval-feedback" role="alert">{error}</div>}{notice && <div className="approval-success approval-feedback" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> {notice}</div>}
    {loading ? <div className="employee-empty" aria-live="polite">Загружаем настройки…</div> : <>
      <section className="employee-info-panel access-subject-panel"><h2>Для кого изменить доступ</h2><div className="access-subject-fields"><label>Тип правила<select value={subjectType} onChange={(event) => { const next = event.target.value as 'role' | 'user'; setSubjectType(next); setSubjectId(next === 'role' ? 'hr_specialist' : users.find((item) => item.role !== 'platform_admin')?.id ?? ''); }}><option value="role">Для роли</option><option value="user">Для человека</option></select></label><label>{subjectType === 'role' ? 'Роль' : 'Пользователь'}<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>{subjectType === 'role' ? editableRoles.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>) : users.map((user) => <option key={user.id} value={user.id}>{user.displayName} · {roleLabels[user.role] ?? user.role}</option>)}</select></label></div><p className="detail-muted">Явный запрет важнее разрешения. Если индивидуального правила нет, действует правило роли. Правила для администратора не изменяются.</p></section>
      <div className="access-grid"><section className="employee-info-panel"><h2>Текущие явные правила</h2>{visiblePolicies.length ? <ul className="access-policy-list">{visiblePolicies.map((policy) => <li key={policy.id}><span><strong>{categories.find((item) => item.id === policy.category)?.label ?? policy.category}</strong><small>{policy.effect === 'allow' ? 'Разрешено' : 'Запрещено'} · {policy.scope === 'company' ? 'Вся компания' : organization.find((item) => item.id === policy.unitId)?.name ?? 'Ветка структуры'}</small></span><button className="secondary-button" type="button" disabled={!verified || busy || locked} onClick={() => void removePolicy(policy)}>Удалить</button></li>)}</ul> : <p className="detail-muted">Явных правил нет. Действует базовый шаблон роли.</p>}<div className="access-categories">{categories.map((item) => <div key={item.id}><strong>{item.label}</strong><small>{item.description}</small></div>)}</div></section>
      <section className="employee-info-panel"><h2>Добавить или изменить правило</h2>{!verified ? <ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil} /> : <form className="access-form" onSubmit={(event) => void savePolicy(event)}><label>Категория сведений<select value={category} onChange={(event) => setCategory(event.target.value as AccessCategory)}>{categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label>Решение<select value={effect} onChange={(event) => setEffect(event.target.value as 'allow' | 'deny')}><option value="allow">Разрешить просмотр</option><option value="deny">Запретить просмотр</option></select></label><label>Область действия<select value={scope} onChange={(event) => setScope(event.target.value as 'company' | 'unit')}><option value="company">Вся компания</option><option value="unit">Ветка структуры</option></select></label>{scope === 'unit' && <label>Ветка структуры<select required value={unitId} onChange={(event) => setUnitId(event.target.value)}><option value="">Выберите ветку</option>{organization.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}<label>Причина изменения<textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label><button className="primary-button" type="submit" disabled={busy || locked || !subjectId}>{busy ? 'Сохраняем…' : 'Сохранить правило'}</button></form>}</section></div>
      <section className="employee-info-panel access-action-panel"><div className="access-action-heading"><div><div className="section-eyebrow">ПРАВА НА ДЕЙСТВИЯ</div><h2>Управление экспортами</h2><p className="detail-muted">Настройте отдельно создание, просмотр и скачивание. Персональное правило имеет приоритет над правилом роли.</p></div><FontAwesomeIcon icon={faLock} aria-hidden="true" /></div><div className="access-grid"><div><h3>Явные права для выбранного субъекта</h3>{visibleActionPermissions.length?<ul className="access-policy-list">{visibleActionPermissions.map((permission)=><li key={permission.id}><span><strong>{actionCapabilities.find((item)=>item.id===permission.capability)?.label??permission.capability}</strong><small>{permission.effect==='allow'?'Разрешено':'Запрещено'} · персональное правило</small></span><button className="secondary-button" type="button" disabled={!verified||busy||locked} onClick={()=>void removeActionPermission(permission)}>Удалить</button></li>)}</ul>:<p className="detail-muted">Явных прав нет. Действует базовый шаблон роли.</p>}<div className="access-categories">{actionCapabilities.map((item)=><div key={item.id}><strong>{item.label}</strong><small>{item.description}</small></div>)}</div></div><div><h3>Добавить или изменить право</h3>{!verified?<ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil}/>:<form className="access-form" onSubmit={(event)=>void saveActionPermission(event)}><label>Действие<select value={actionCapability} onChange={(event)=>setActionCapability(event.target.value as ActionCapability)}>{actionCapabilities.map((item)=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label>Решение<select value={actionEffect} onChange={(event)=>setActionEffect(event.target.value as 'allow'|'deny')}><option value="allow">Разрешить действие</option><option value="deny">Запретить действие</option></select></label><label>Причина изменения<textarea required minLength={3} maxLength={500} rows={3} value={actionReason} onChange={(event)=>setActionReason(event.target.value)}/></label><button className="primary-button" type="submit" disabled={busy||locked||!subjectId||!actionReason.trim()}>{busy?'Сохраняем…':'Сохранить право'}</button></form>}</div></div></section>
      <section className="employee-info-panel access-preview-panel"><h2>Проверить итоговый доступ</h2><p className="detail-muted">Выберите пользователя и карточку: система покажет права после применения шаблона роли и всех явных правил.</p>{employees.length === 0 ? <p className="detail-muted">Карточек пока нет.</p> : <form className="access-preview-form" onSubmit={(event) => void preview(event)}><label>Пользователь<select required value={previewUserId} onChange={(event) => { setPreviewUserId(event.target.value); setEffective(null); }}><option value="">Выберите пользователя</option>{users.map((item) => <option key={item.id} value={item.id}>{item.displayName} · {roleLabels[item.role] ?? item.role}</option>)}</select></label><label>Карточка<select required value={previewEmployeeId} onChange={(event) => { setPreviewEmployeeId(event.target.value); setEffective(null); }}><option value="">Выберите сотрудника</option>{employees.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label><button className="secondary-button" type="submit">Показать права</button></form>}{effective && <div className="access-effective" role="status">{categories.map((item) => <span key={item.id}><strong>{item.label}</strong><small className={effective[item.id] ? 'access-allowed' : 'access-denied'}>{effective[item.id] ? 'Доступно' : 'Нет доступа'}</small></span>)}</div>}</section>
      <section className="employee-info-panel access-manager-panel"><div><h2>Руководители согласования</h2><p className="detail-muted">Для веток структуры назначьте ответственного руководителя. Если он не указан, проект нельзя отправить дальше.</p></div>{managers.length > 0 && <ul className="access-policy-list">{managers.map((item) => <li key={item.nodeId}><span><strong>{organization.find((node) => node.id === item.nodeId)?.name ?? item.nodeId}</strong><small>{item.displayName}</small></span></li>)}</ul>}{verified ? <form className="access-manager-form" onSubmit={(event) => void saveManager(event)}><label>Ветка структуры<select required value={managerNodeId} onChange={(event) => setManagerNodeId(event.target.value)}><option value="">Выберите ветку</option>{organization.filter((item) => item.id !== 'ceo').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Руководитель<select required value={managerUserId} onChange={(event) => setManagerUserId(event.target.value)}><option value="">Выберите пользователя</option>{managerUsers.map((item) => <option key={item.id} value={item.id}>{item.displayName}</option>)}</select></label><label>Причина назначения<textarea required minLength={3} maxLength={500} rows={2} value={managerReason} onChange={(event) => setManagerReason(event.target.value)} /></label><button className="secondary-button" type="submit" disabled={busy || !managerReason.trim()}>Назначить</button></form> : <p className="access-locked"><FontAwesomeIcon icon={faLock} aria-hidden="true" /> Подтвердите личность выше, чтобы изменять маршрут.</p>}</section>
    </>}
  </>;
}

export function AccessWorkspace() { return <EmployeeShell section="access">{(session) => session.user.role === 'platform_admin' ? <AccessSettings session={session} /> : <div className="employee-empty" role="alert"><h1>Нет доступа к настройкам</h1><p>Этот раздел доступен администратору системы.</p></div>}</EmployeeShell>; }
