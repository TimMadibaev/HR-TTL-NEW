'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCircleCheck, faRotateRight, faShieldHalved } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, OrganizationNode } from '@ttl-hr/contracts';
import { getOrganizationTree } from '@/lib/api';
import { getEmployees } from '@/lib/employees';
import { getAdminApprovalPolicy, setAdminApprovalPolicy } from '@/lib/admin-approval-policy';
import {
  deleteAccessPolicy,deleteActionPermission,getAccessPolicies,getAccessUsers,getActionPermissions,getEffectiveAccess,
  getManagerMappings,putAccessPolicy,putActionPermission,type AccessCategory,type AccessPolicy,
  type AccessUser,type ActionCapability,type ActionPermission,type ManagerMapping,
} from '@/lib/workflow';
import { EmployeeShell } from './employee-shell';
import { DocumentScanAlerts } from './document-scan-alerts';

const categories: Array<{ id: AccessCategory; label: string; description: string }> = [
  { id: 'work', label: 'Рабочие сведения', description: 'Должность, ставка, статус и назначения' },
  { id: 'personal', label: 'Личные сведения', description: 'Например, дата рождения' },
  { id: 'sensitive', label: 'Особо защищённые сведения', description: 'ИНН и паспортные данные' },
];
const roleLabels: Record<string, string> = { platform_admin: 'Администратор', hr_admin: 'Руководитель HR', hr_specialist: 'Кадровик', department_manager: 'Руководитель подразделения', general_director: 'Генеральный директор' };
const editableRoles = ['hr_admin', 'hr_specialist', 'department_manager', 'general_director'];
const actionCapabilities:Array<{id:ActionCapability;label:string;description:string}>=[
  {id:'employee_export.create',label:'Создавать экспорт',description:'Запускать новое задание в рамках разрешённых прав'},
  {id:'employee_export.list_own',label:'Просматривать свои задания',description:'Видеть список экспортов, созданных этим пользователем'},
  {id:'employee_export.list_all',label:'Просматривать все задания',description:'Видеть задания экспорта всех пользователей'},
  {id:'employee_export.download_own',label:'Скачивать свои файлы',description:'Скачивать готовые экспорты, созданные этим пользователем'},
  {id:'employee_export.download_all',label:'Скачивать все файлы',description:'Скачивать готовые экспорты других пользователей'},
  {id:'employee_profile.update',label:'Редактировать карточки',description:'Изменять сведения в доступных категориях карточки сотрудника'},
  {id:'employee_documents.manage',label:'Управлять документами и фото',description:'Загружать, заменять и архивировать файлы сотрудника'},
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

function AdminApprovalPolicySetting({ session }: { session: AuthSession }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getAdminApprovalPolicy()
      .then((value) => { if (active) setEnabled(value); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить настройку согласования.'); });
    return () => { active = false; };
  }, []);

  async function changePolicy(next: boolean) {
    setBusy(true); setError(null); setNotice(null);
    try {
      setEnabled(await setAdminApprovalPolicy(next, session.csrfToken));
      setNotice(next ? 'Администратор может применять изменения без решения директора.' : 'Для изменений администратора снова требуется решение директора.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось изменить настройку.');
    } finally { setBusy(false); }
  }

  return <section className="employee-info-panel admin-approval-policy" aria-labelledby="admin-approval-policy-title">
    <div><h2 id="admin-approval-policy-title">Изменения администратора без согласования</h2>
      <p className="detail-muted" id="admin-approval-policy-description">Когда включено, администратор применяет изменения без решения генерального директора. Для остальных пользователей маршрут согласования сохраняется. Действия записываются в журнал.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="approval-success" role="status">{notice}</p>}
    </div>
    <label className="admin-approval-policy-control"><input type="checkbox" checked={enabled ?? false} disabled={enabled === null || busy}
      aria-describedby="admin-approval-policy-description" onChange={(event) => void changePolicy(event.target.checked)} />
      <span>{enabled === null ? (error ? 'Недоступно' : 'Загружаем…') : busy ? 'Сохраняем…' : enabled ? 'Включено' : 'Выключено'}</span></label>
  </section>;
}

export function AccessSettings({ session, compact = false }: { session: AuthSession; compact?: boolean }) {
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
  const [view, setView] = useState<'data' | 'actions' | 'check'>('data');
  const [subjectType, setSubjectType] = useState<'role' | 'user'>('role');
  const [subjectId, setSubjectId] = useState('hr_specialist');
  const [category, setCategory] = useState<AccessCategory>('work');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  const [scope, setScope] = useState<'company' | 'unit'>('company');
  const [unitId, setUnitId] = useState('');
  const [reason, setReason] = useState('');
  const [actionCapability,setActionCapability]=useState<ActionCapability>('employee_export.create');
  const [actionEffect,setActionEffect]=useState<'allow'|'deny'>('allow');
  const [actionReason,setActionReason]=useState('');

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
    {!compact && <div className="content-heading"><div><div className="section-eyebrow">АДМИНИСТРИРОВАНИЕ</div><h1>Права доступа</h1><p>Настройте, кто видит рабочие, личные и защищённые сведения в карточках сотрудников.</p></div><button className="secondary-button" type="button" onClick={() => void refresh()} disabled={loading}><FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить</button></div>}
    {!compact && <div className="approval-summary"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /><span>Администратор всегда видит все данные. Порядок утверждения кадровых изменений задаётся ниже.</span></div>}
    {!compact && <DocumentScanAlerts />}
    <AdminApprovalPolicySetting session={session} />
    {error && <div className="form-error approval-feedback" role="alert">{error}</div>}{notice && <div className="approval-success approval-feedback" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> {notice}</div>}
    {loading ? <div className="employee-empty" aria-live="polite">Загружаем настройки…</div> : <>
      <div className="access-view-tabs" role="group" aria-label="Настройки доступа"><button type="button" aria-pressed={view==='data'} className={view==='data'?'is-active':''} onClick={()=>setView('data')}>Просмотр данных</button><button type="button" aria-pressed={view==='actions'} className={view==='actions'?'is-active':''} onClick={()=>setView('actions')}>Действия</button><button type="button" aria-pressed={view==='check'} className={view==='check'?'is-active':''} onClick={()=>setView('check')}>Проверка доступа</button></div>
      {view !== 'check' && <section className="employee-info-panel access-subject-panel"><div><h2>Настроить доступ</h2><p className="detail-muted">Выберите роль или конкретного пользователя.</p></div><div className="access-subject-fields"><label>Настройка для<select value={subjectType} onChange={(event) => { const next = event.target.value as 'role' | 'user'; setSubjectType(next); setSubjectId(next === 'role' ? 'hr_specialist' : users.find((item) => item.role !== 'platform_admin')?.id ?? ''); }}><option value="role">Всей роли</option><option value="user">Отдельного пользователя</option></select></label><label>{subjectType === 'role' ? 'Роль' : 'Пользователь'}<select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>{subjectType === 'role' ? editableRoles.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>) : users.filter((user) => user.role !== 'platform_admin').map((user) => <option key={user.id} value={user.id}>{user.displayName} · {roleLabels[user.role] ?? user.role}</option>)}</select></label></div><p className="detail-muted">Индивидуальные правила уточняют права роли; запрет имеет приоритет. Права администратора здесь не меняются.</p></section>}
      {view==='data' && <div className="access-grid" role="tabpanel" aria-label="Просмотр данных"><section className="employee-info-panel"><h2>Уже заданные правила</h2>{visiblePolicies.length ? <ul className="access-policy-list">{visiblePolicies.map((policy) => <li key={policy.id}><span><strong>{categories.find((item) => item.id === policy.category)?.label ?? policy.category}</strong><small>{policy.effect === 'allow' ? 'Разрешено' : 'Запрещено'} · {policy.scope === 'company' ? 'Вся компания' : organization.find((item) => item.id === policy.unitId)?.name ?? 'Ветка структуры'}</small></span><button className="secondary-button" type="button" disabled={busy || locked} onClick={() => void removePolicy(policy)}>Удалить</button></li>)}</ul> : <p className="detail-muted">Явных правил нет. Действует базовый шаблон роли.</p>}</section>
      <section className="employee-info-panel"><h2>Новое правило просмотра</h2><form className="access-form" onSubmit={(event) => void savePolicy(event)}><label>Категория сведений<select value={category} onChange={(event) => setCategory(event.target.value as AccessCategory)}>{categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><p className="detail-muted">{categories.find((item)=>item.id===category)?.description}</p><label>Решение<select value={effect} onChange={(event) => setEffect(event.target.value as 'allow' | 'deny')}><option value="allow">Разрешить просмотр</option><option value="deny">Запретить просмотр</option></select></label><label>Область действия<select value={scope} onChange={(event) => setScope(event.target.value as 'company' | 'unit')}><option value="company">Вся компания</option><option value="unit">Ветка структуры</option></select></label>{scope === 'unit' && <label>Ветка структуры<select required value={unitId} onChange={(event) => setUnitId(event.target.value)}><option value="">Выберите ветку</option>{organization.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}<label>Причина изменения<textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></label><button className="primary-button" type="submit" disabled={busy || locked || !subjectId}>{busy ? 'Сохраняем…' : 'Сохранить правило'}</button></form></section></div>}
      {view==='actions' && <section className="employee-info-panel access-action-panel" role="tabpanel" aria-label="Действия"><div className="access-action-heading"><div><div className="section-eyebrow">ПРАВА НА ДЕЙСТВИЯ</div><h2>Операции с данными</h2><p className="detail-muted">Настройте редактирование карточек, документы и экспорт. Персональное правило имеет приоритет над правилом роли.</p></div></div><div className="access-grid"><div><h3>Явные права для выбранного субъекта</h3>{visibleActionPermissions.length?<ul className="access-policy-list">{visibleActionPermissions.map((permission)=><li key={permission.id}><span><strong>{actionCapabilities.find((item)=>item.id===permission.capability)?.label??permission.capability}</strong><small>{permission.effect==='allow'?'Разрешено':'Запрещено'} · персональное правило</small></span><button className="secondary-button" type="button" disabled={busy||locked} onClick={()=>void removeActionPermission(permission)}>Удалить</button></li>)}</ul>:<p className="detail-muted">Явных прав нет. Действует базовый шаблон роли.</p>}</div><div><h3>Добавить или изменить право</h3><form className="access-form" onSubmit={(event)=>void saveActionPermission(event)}><label>Действие<select value={actionCapability} onChange={(event)=>setActionCapability(event.target.value as ActionCapability)}>{actionCapabilities.map((item)=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label><p className="detail-muted">{actionCapabilities.find((item)=>item.id===actionCapability)?.description}</p><label>Решение<select value={actionEffect} onChange={(event)=>setActionEffect(event.target.value as 'allow'|'deny')}><option value="allow">Разрешить действие</option><option value="deny">Запретить действие</option></select></label><label>Причина изменения<textarea required minLength={3} maxLength={500} rows={3} value={actionReason} onChange={(event)=>setActionReason(event.target.value)}/></label><button className="primary-button" type="submit" disabled={busy||locked||!subjectId||!actionReason.trim()}>{busy?'Сохраняем…':'Сохранить право'}</button></form></div></div></section>}
      {view==='check' && <div role="tabpanel" aria-label="Проверка доступа"><section className="employee-info-panel access-preview-panel"><h2>Проверить итоговый доступ</h2><p className="detail-muted">Выберите пользователя и карточку: система покажет права после применения шаблона роли и всех явных правил.</p>{employees.length === 0 ? <p className="detail-muted">Карточек пока нет.</p> : <form className="access-preview-form" onSubmit={(event) => void preview(event)}><label>Пользователь<select required value={previewUserId} onChange={(event) => { setPreviewUserId(event.target.value); setEffective(null); }}><option value="">Выберите пользователя</option>{users.map((item) => <option key={item.id} value={item.id}>{item.displayName} · {roleLabels[item.role] ?? item.role}</option>)}</select></label><label>Карточка<select required value={previewEmployeeId} onChange={(event) => { setPreviewEmployeeId(event.target.value); setEffective(null); }}><option value="">Выберите сотрудника</option>{employees.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label><button className="secondary-button" type="submit">Показать права</button></form>}{effective && <div className="access-effective" role="status">{categories.map((item) => <span key={item.id}><strong>{item.label}</strong><small className={effective[item.id] ? 'access-allowed' : 'access-denied'}>{effective[item.id] ? 'Доступно' : 'Нет доступа'}</small></span>)}</div>}</section>
      <details className="employee-info-panel access-manager-panel"><summary>Руководители согласования</summary><div><p className="detail-muted">Список формируется автоматически: руководителем ветки считается сотрудник с действующим назначением на штатную единицу с признаком «Руководящая». Изменить маршрут вручную в разделе доступа нельзя.</p></div>{managers.length > 0 ? <ul className="access-policy-list">{managers.map((item) => <li key={`${item.nodeId}:${item.userId}`}><span><strong>{organization.find((node) => node.id === item.nodeId)?.name ?? item.nodeId}</strong><small>{item.displayName}</small></span></li>)}</ul> : <p className="detail-muted">Действующие руководящие назначения пока не найдены. Настройте штатную единицу и назначение в кадровом контуре.</p>}</details></div>}
    </>}
  </>;
}

export function AccessWorkspace() { return <EmployeeShell section="access">{(session) => session.user.role === 'platform_admin' ? <AccessSettings session={session} /> : <div className="employee-empty" role="alert"><h1>Нет доступа к настройкам</h1><p>Этот раздел доступен администратору системы.</p></div>}</EmployeeShell>; }
