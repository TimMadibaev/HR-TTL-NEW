'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faCircleCheck, faPlus, faTrashCan } from '@fortawesome/free-solid-svg-icons';
import type { AuthSession } from '@ttl-hr/contracts';
import { ApiError, getOrganizationTree } from '@/lib/api';
import { createHireDraft, peakFte, type HireDraftInput } from '@/lib/employees';
import { hrRu } from '@/i18n/ru';
import { EmployeeShell } from './employee-shell';
import { organizationDepartments,organizationPositionOptions,type OrganizationPositionOption } from '@/lib/hr-reference-data';

type Appointment = { id: number; kind: 'primary' | 'secondary'; departmentId:string; positionId: string; fte: string; effectiveFrom: string; effectiveTo: string };

function DraftForm({ session }: { session: AuthSession }) {
  const [options, setOptions] = useState<OrganizationPositionOption[]>([]);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [rows, setRows] = useState<Appointment[]>([{ id: 1, kind: 'primary', departmentId:'', positionId: '', fte: '1', effectiveFrom: '', effectiveTo: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameWarning, setNameWarning] = useState<HireDraftInput | null>(null);
  const [saved, setSaved] = useState<{ draftId: string; employeeId: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [passportError, setPassportError] = useState<string | null>(null);
  const [appointmentError, setAppointmentError] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    getOrganizationTree().then((tree) => { if (active) setOptions(organizationPositionOptions(tree.roots)); }).catch(() => { if (active) setOptionsError('Не удалось загрузить отделы и должности. Обновите страницу.'); });
    return () => { active = false; };
  }, []);
  const total = useMemo(() => peakFte(rows.map((row) => ({ ...row, fte: Number(row.fte) || 0 }))), [rows]);
  const fteValid = rows.every((row) => Number(row.fte) > 0 && Number(row.fte) <= 1) && total <= 2 && total > 0;
  const departments=useMemo(()=>organizationDepartments(options),[options]);
  function changeRow(id: number, patch: Partial<Appointment>) { setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row)); setNameWarning(null); setAppointmentError(null); setDirty(true); }
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    if (!dirty || saved) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const beforeNavigate = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!link || new URL(link.href).origin !== window.location.origin || new URL(link.href).pathname === window.location.pathname) return;
      if (!window.confirm('Несохранённые данные будут потеряны. Покинуть форму?')) { event.preventDefault(); event.stopImmediatePropagation(); }
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('click', beforeNavigate, true);
    return () => { window.removeEventListener('beforeunload', beforeUnload); document.removeEventListener('click', beforeNavigate, true); };
  }, [dirty, saved]);
  async function save(input: HireDraftInput) {
    setBusy(true); setError(null);
    try { const result = await createHireDraft(input, session.csrfToken); setSaved(result); setDirty(false); setNameWarning(null); }
    catch (cause) {
      const api = cause as ApiError & { code?: string };
      if (api.status === 409 && api.code === 'NAME_BIRTH_MATCH') { setNameWarning(input); setReviewConfirmed(false); setError('Найдена карточка с таким ФИО и датой рождения. Проверьте реестр сотрудников и документы, затем подтвердите, что это другой человек.'); }
      else if (api.status === 409 && api.code === 'IDENTITY_DUPLICATE') { setError('ИНН или паспорт уже есть в другой карточке. Проверьте существующего сотрудника.'); }
      else setError(cause instanceof Error ? cause.message : 'Не удалось сохранить проект.');
    } finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !fteValid || optionsError) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    setPassportError(null); setAppointmentError(null);
    if (Boolean(text('passportSeries')) !== Boolean(text('passportNumber'))) {
      setPassportError('Укажите серию и номер паспорта вместе.');
      event.currentTarget.querySelector<HTMLInputElement>(`input[name="${text('passportSeries') ? 'passportNumber' : 'passportSeries'}"]`)?.focus();
      return;
    }
    const invalidPeriod = rows.find((row) => row.effectiveTo && row.effectiveTo < row.effectiveFrom);
    if (invalidPeriod) {
      setAppointmentError(invalidPeriod.id);
      event.currentTarget.querySelector<HTMLInputElement>(`input[data-appointment-to="${invalidPeriod.id}"]`)?.focus();
      return;
    }
    const input: HireDraftInput = { type: 'hire', employee: {
      lastName: text('lastName'), firstName: text('firstName'), middleName: text('middleName') || undefined,
      birthDate: text('birthDate'), inn: text('inn') || undefined,
      passportSeries: text('passportSeries') || undefined, passportNumber: text('passportNumber') || undefined,
    }, assignments: rows.map((row) => ({ kind: row.kind, positionId: row.positionId, fte: Number(row.fte), effectiveFrom: row.effectiveFrom, effectiveTo: row.effectiveTo || undefined })), basis: text('basis') };
    void save(input);
  }
  if (saved) return <div className="draft-saved" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /><h1>Проект приёма сохранён</h1><p>Карточка создана со статусом «Оформляется». Назначения пока не действуют. Отправка проекта на согласование будет доступна на следующем этапе.</p><Link className="primary-button" href={`/employees/${encodeURIComponent(saved.employeeId)}`}>Открыть карточку</Link><Link className="employee-back" href="/employees">К реестру</Link></div>;
  return <>
    <Link className="employee-back" href="/employees"><FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> К реестру</Link>
    <div className="content-heading"><div><div className="section-eyebrow">КАДРОВОЕ ИЗМЕНЕНИЕ</div><h1>{hrRu.draftLabel}</h1><p>{hrRu.draftHint}</p></div></div>
    <form className="hire-form" onSubmit={submit} onInput={(event) => { if ((event.target as HTMLElement).closest('.duplicate-review')) return; setDirty(true); setNameWarning(null); setReviewConfirmed(false); setPassportError(null); }}><section className="employee-info-panel" aria-labelledby="identity-heading"><h2 id="identity-heading">Личные сведения</h2><div className="hire-fields">
      <label>Фамилия <input name="lastName" required maxLength={100} autoComplete="family-name" /></label><label>Имя <input name="firstName" required maxLength={100} autoComplete="given-name" /></label><label>Отчество <input name="middleName" maxLength={100} /></label><label>Дата рождения <input name="birthDate" type="date" required /></label><label>ИНН <input name="inn" inputMode="numeric" maxLength={20} /></label><label>Серия паспорта <input name="passportSeries" maxLength={20} /></label><label>Номер паспорта <input name="passportNumber" maxLength={30} /></label>
    </div>{passportError && <p className="form-error" role="alert">{passportError}</p>}</section>
    <section className="employee-info-panel" aria-labelledby="appointments-heading"><div className="hire-section-heading"><h2 id="appointments-heading">Назначения</h2><span>Максимум одновременно: <strong className={fteValid ? '' : 'fte-over'}>{total.toLocaleString('ru-RU')} / 2,0</strong></span></div><p className="detail-muted">Одна основная должность и дополнительные совмещения. Все даты относятся к планируемым назначениям.</p>
      {rows.map((row, index) => <fieldset className="appointment-row" key={row.id}><legend>{row.kind === 'primary' ? hrRu.primary : `${hrRu.secondary} ${index}`}</legend><div className="appointment-fields"><label>Отдел <select required value={row.departmentId} onChange={(event) => changeRow(row.id, { departmentId:event.target.value,positionId:'' })}><option value="">Выберите отдел</option>{departments.map((department)=><option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Должность <select required disabled={!row.departmentId} value={row.positionId} onChange={(event) => changeRow(row.id, { positionId: event.target.value })}><option value="">{row.departmentId?'Выберите должность':'Сначала выберите отдел'}</option>{options.filter((position)=>position.departmentId===row.departmentId).map((position) => <option key={position.id} value={position.id}>{position.name}</option>)}</select></label><label>{hrRu.fte} <input required type="number" min="0.01" max="1" step="0.01" value={row.fte} onChange={(event) => changeRow(row.id, { fte: event.target.value })} /></label><label>С даты <input required type="date" value={row.effectiveFrom} onChange={(event) => changeRow(row.id, { effectiveFrom: event.target.value })} /></label><label>По дату <input type="date" data-appointment-to={row.id} value={row.effectiveTo} onChange={(event) => changeRow(row.id, { effectiveTo: event.target.value })} /></label></div>{appointmentError === row.id && <p className="form-error" role="alert">Дата окончания должна быть не раньше даты начала.</p>}{row.kind === 'secondary' && <button className="secondary-button remove-appointment" type="button" onClick={() => { setRows((current) => current.filter((item) => item.id !== row.id)); setDirty(true); setNameWarning(null); }}><FontAwesomeIcon icon={faTrashCan} aria-hidden="true" /> Удалить совмещение</button>}</fieldset>)}
      <button className="secondary-button" type="button" onClick={() => { setRows((current) => [...current, { id: Date.now(), kind: 'secondary', departmentId:'', positionId: '', fte: '0.5', effectiveFrom: '', effectiveTo: '' }]); setDirty(true); setNameWarning(null); }}><FontAwesomeIcon icon={faPlus} aria-hidden="true" /> Добавить совмещение</button>
      {!fteValid && <p className="form-error" role="alert">{hrRu.fteLimit}</p>}{optionsError && <p className="form-error" role="alert">{optionsError}</p>}
    </section><section className="employee-info-panel" aria-labelledby="basis-heading"><h2 id="basis-heading">Основание</h2><label className="basis-label">Укажите основание для кадрового изменения<textarea name="basis" required minLength={3} maxLength={1000} rows={4} /></label><p className="detail-muted">Не указывайте здесь паспорт, ИНН и медицинские сведения.</p></section>
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}{nameWarning && <div className="duplicate-review"><label><input type="checkbox" checked={reviewConfirmed} onChange={(event) => setReviewConfirmed(event.target.checked)} /> Я проверил(а) реестр и документы: это другой человек</label><button className="secondary-button" type="button" disabled={busy || !reviewConfirmed} onClick={() => void save({ ...nameWarning, confirmNameBirthMatch: true })}>Подтвердить создание проекта</button></div>}
    <div className="hire-actions"><Link className="secondary-button" href="/employees">Отмена</Link><button className="primary-button" type="submit" disabled={busy || !fteValid || !options.length}>{busy ? hrRu.saving : hrRu.saveDraft}</button></div>
    </form>
  </>;
}
export function HireDraftForm() { return <EmployeeShell>{(session) => ['platform_admin', 'hr_specialist', 'hr_admin'].includes(session.user.role) ? <DraftForm session={session} /> : <div className="employee-empty" role="alert"><h1>Нет права на подготовку приёма</h1><p>Проект приёма создаёт кадровик. Вы можете просматривать доступные вам карточки.</p><Link className="secondary-button" href="/employees">К реестру</Link></div>}</EmployeeShell>; }
