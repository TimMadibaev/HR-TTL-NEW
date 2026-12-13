'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import * as Dialog from '@animate-ui/react/primitives/radix-ui/dialog';
import { Button } from '@animate-ui/react/primitives/buttons/button';
import { ReducedMotionConfig } from '@animate-ui/react/utils/motion';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faArrowUpFromBracket,
  faCircleCheck,
  faCircleExclamation,
  faClock,
  faFileCircleCheck,
  faFileImport,
  faFingerprint,
  faRotateRight,
  faShieldHalved,
  faTriangleExclamation,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import type { AuthSession, CreateLegacyImportRun, LegacyImportDecision, LegacyImportRun } from '@ttl-hr/contracts';
import { ApiError } from '@/lib/api';
import {
  createLegacyImportRun,
  decideLegacyImportRun,
  getLegacyImportRuns,
  parseLegacyImportReport,
} from '@/lib/legacy-import';
import { EmployeeShell } from './employee-shell';
import { ReauthBox } from './reauth-box';

type Filter = 'all' | 'pending_approval' | 'approved' | 'rejected';

const statusLabels: Record<LegacyImportRun['status'], string> = {
  dry_run: 'Предварительная проверка',
  pending_approval: 'Ждёт решения',
  approved: 'Утверждён',
  rejected: 'Отклонён',
  applying: 'Применяется',
  applied: 'Применён',
  failed: 'Ошибка',
  rolled_back: 'Отменён',
};

const dateTime = (value: string) => new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dushanbe',
}).format(new Date(value));

const date = (value: string) => value.split('-').reverse().join('.');

function DecisionForm({
  item,
  csrfToken,
  verified,
  adminDirect,
  onDone,
  onError,
}: {
  item: LegacyImportRun;
  csrfToken: string;
  verified: boolean;
  adminDirect: boolean;
  onDone: (message: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: LegacyImportDecision = decision === 'approve'
      ? { decision, orderNumber: String(data.get('orderNumber')), orderDate: String(data.get('orderDate')) }
      : { decision, reason: String(data.get('reason')) };
    try {
      await decideLegacyImportRun(item.id, input, csrfToken);
      form.reset();
      await onDone(decision === 'approve' ? 'Импорт утверждён и связан с приказом.' : 'Импорт отклонён. Причина сохранена в аудите.');
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : 'Не удалось сохранить решение.');
    } finally {
      setSubmitting(false);
    }
  }

  return <form className="import-decision" onSubmit={(event) => void submit(event)}>
    <div className="import-decision-head">
      <strong>{adminDirect?'Решение администратора':'Решение генерального директора'}</strong>
      <span>{verified ? 'Доступ подтверждён' : 'Сначала подтвердите личность выше'}</span>
    </div>
    <label>Решение
      <select value={decision} onChange={(event) => setDecision(event.target.value as typeof decision)}>
        <option value="approve">Утвердить импорт</option>
        <option value="reject">Отклонить</option>
      </select>
    </label>
    {decision === 'approve' ? <div className="import-order-fields">
      <label>Номер приказа<input name="orderNumber" required minLength={1} maxLength={100} /></label>
      <label>Дата приказа<input name="orderDate" type="date" required /></label>
    </div> : <label>Причина отклонения
      <textarea name="reason" required minLength={3} maxLength={1000} rows={3} placeholder="Что необходимо исправить перед повторной регистрацией" />
    </label>}
    <Button className={decision === 'approve' ? 'primary-button' : 'secondary-button danger-button'} type="submit" disabled={!verified || submitting}>
      {submitting ? 'Сохраняем…' : decision === 'approve' ? 'Утвердить по приказу' : 'Отклонить отчёт'}
    </Button>
  </form>;
}

function ImportCenter({ session }: { session: AuthSession }) {
  const router = useRouter();
  const [items, setItems] = useState<LegacyImportRun[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [verifiedUntil, setVerifiedUntil] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [report, setReport] = useState<CreateLegacyImportRun | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const canRegister = ['platform_admin', 'hr_admin', 'hr_specialist'].includes(session.user.role);
  const verified = session.user.role==='platform_admin'||Boolean(verifiedUntil && new Date(verifiedUntil) > new Date());

  const load = useCallback(async () => {
    try {
      setItems(await getLegacyImportRuns());
      setError(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        router.replace('/login');
        return;
      }
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить журнал импорта.');
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    getLegacyImportRuns().then((value) => { if (active) { setItems(value); setError(null); } }).catch((cause: unknown) => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { router.replace('/login'); return; }
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить журнал импорта.');
    });
    return () => { active = false; };
  }, [router]);

  const visible = useMemo(() => items?.filter((item) => filter === 'all' || item.status === filter) ?? [], [filter, items]);
  const counts = useMemo(() => ({
    pending: items?.filter((item) => item.status === 'pending_approval').length ?? 0,
    approved: items?.filter((item) => item.status === 'approved').length ?? 0,
    blocked: items?.filter((item) => ['rejected', 'failed', 'rolled_back'].includes(item.status)).length ?? 0,
  }), [items]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setReport(null);
    setFileError(null);
    setFileName(file?.name ?? '');
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setFileError('Файл отчёта не должен превышать 1 МБ.');
      return;
    }
    try {
      setReport(parseLegacyImportReport(JSON.parse(await file.text()) as unknown));
    } catch (cause) {
      setFileError(cause instanceof Error ? cause.message : 'Не удалось прочитать JSON-отчёт.');
    }
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!report || !verified || busy) return;
    setBusy('register');
    setError(null);
    setMessage(null);
    try {
      await createLegacyImportRun(report, session.csrfToken);
      await load();
      setDialogOpen(false);
      setReport(null);
      setFileName('');
      setMessage('Отчёт зарегистрирован и направлен генеральному директору. Персональные данные не загружались.');
    } catch (cause) {
      setFileError(cause instanceof Error ? cause.message : 'Не удалось зарегистрировать отчёт.');
    } finally {
      setBusy(null);
    }
  }

  async function decisionDone(notice: string) {
    setBusy(null);
    setMessage(notice);
    setError(null);
    await load();
  }

  return <>
    <div className="content-heading import-heading">
      <div><div className="section-eyebrow">КОНТРОЛИРУЕМЫЙ ПЕРЕНОС</div><h1>Импорт кадровых данных</h1>
        <p>Регистрация результатов проверки и утверждение переноса из старой системы.</p></div>
      <div className="import-heading-actions">
        <Button className="secondary-button" type="button" onClick={() => void load()}>
          <FontAwesomeIcon icon={faRotateRight} aria-hidden="true" /> Обновить
        </Button>
        {canRegister && <Dialog.Root open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) setFileError(null); }}>
          <Dialog.Trigger asChild>
            <Button className="primary-button" type="button">
              <FontAwesomeIcon icon={faArrowUpFromBracket} aria-hidden="true" /> Зарегистрировать отчёт
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal><ReducedMotionConfig>
            <Dialog.Overlay className="drawer-overlay" />
            <Dialog.Content className="import-dialog" aria-describedby="import-dialog-description">
              <div className="import-dialog-head"><div><span className="panel-overline">БЕЗ ПЕРСОНАЛЬНЫХ ДАННЫХ</span>
                <Dialog.Title>Регистрация отчёта проверки</Dialog.Title></div>
                <Dialog.Close asChild><button className="icon-button" type="button" aria-label="Закрыть окно" title="Закрыть окно"><FontAwesomeIcon icon={faXmark} aria-hidden="true" /></button></Dialog.Close></div>
              <Dialog.Description id="import-dialog-description">Загрузите итоговый JSON, созданный командой предварительной проверки. Исходная выгрузка сотрудников здесь не принимается.</Dialog.Description>
              <form onSubmit={(event) => void register(event)}>
                <label className="import-file-field" htmlFor="legacy-import-report"><span><FontAwesomeIcon icon={faFileImport} aria-hidden="true" /> Файл безопасного отчёта</span>
                  <input id="legacy-import-report" type="file" accept="application/json,.json" required onChange={(event) => void chooseFile(event)} />
                  <small>{fileName || 'JSON до 1 МБ · только сводные количества и SHA-256'}</small>
                </label>
                {fileError && <div className="form-error" role="alert">{fileError}</div>}
                {report && <div className="import-report-preview" aria-live="polite">
                  <div><span>Источник</span><strong>{report.sourceSystem}</strong></div>
                  <div><span>Записей</span><strong>{report.totalRecords.toLocaleString('ru-RU')}</strong></div>
                  <div><span>К переносу</span><strong>{report.applicableRecords.toLocaleString('ru-RU')}</strong></div>
                  <div><span>Предупреждений</span><strong>{report.warnings.toLocaleString('ru-RU')}</strong></div>
                  <p><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" /> Целевая база проверена, блокирующих ошибок нет.</p>
                </div>}
                {!verified && <p className="import-verification-note"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /> Перед регистрацией подтвердите личность на основной странице.</p>}
                <div className="import-dialog-actions"><Dialog.Close asChild><Button className="secondary-button" type="button">Отмена</Button></Dialog.Close>
                  <Button className="primary-button" type="submit" disabled={!report || !verified || busy === 'register'}>{busy === 'register' ? 'Регистрируем…' : 'Направить директору'}</Button></div>
              </form>
            </Dialog.Content>
          </ReducedMotionConfig></Dialog.Portal>
        </Dialog.Root>}
      </div>
    </div>

    <div className="import-security-note" role="note"><FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" /><div>
      <strong>На этом этапе система хранит только сводку и контрольные SHA-256.</strong>
      <p>ФИО, документы и строки исходной выгрузки не передаются. Утверждение ещё не запускает фактический импорт.</p>
    </div></div>
    {error && <div className="workspace-alert" role="alert"><FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" /><span>{error}</span></div>}
    {message && <div className="approval-success import-feedback" role="status">{message}</div>}

    <section className="import-verification" aria-labelledby="import-verification-title">
      <div><h2 id="import-verification-title">Доступ к решениям</h2><p>Регистрация и решение доступны в рамках активной сессии и настроенных прав.</p></div>
      {verified ? <div className="import-verified" role="status"><FontAwesomeIcon icon={faCircleCheck} aria-hidden="true" />
        <span><strong>{session.user.role==='platform_admin'?'Вход администратора подтверждён':'Личность подтверждена'}</strong>{verifiedUntil&&<small>Действует до {dateTime(verifiedUntil)}</small>}</span></div>
        : <ReauthBox csrfToken={session.csrfToken} onVerified={setVerifiedUntil} />}
    </section>

    <section className="import-summary" aria-label="Сводка журнала импорта">
      <article><FontAwesomeIcon icon={faClock} aria-hidden="true" /><span><small>Ждут решения</small><strong>{items ? counts.pending : '—'}</strong></span></article>
      <article><FontAwesomeIcon icon={faFileCircleCheck} aria-hidden="true" /><span><small>Утверждены</small><strong>{items ? counts.approved : '—'}</strong></span></article>
      <article><FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" /><span><small>Отклонены или остановлены</small><strong>{items ? counts.blocked : '—'}</strong></span></article>
    </section>

    <div className="import-toolbar"><div className="approval-tabs" aria-label="Фильтр журнала">
      {([['all', 'Все'], ['pending_approval', 'Ждут решения'], ['approved', 'Утверждены'], ['rejected', 'Отклонены']] as const).map(([value, label]) =>
        <button key={value} type="button" className={filter === value ? 'approval-tab approval-tab-active' : 'approval-tab'} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
    </div><small>Последние 200 регистраций</small></div>

    <section className="import-list-section" aria-labelledby="import-list-title"><div className="import-list-heading"><div>
      <h2 id="import-list-title">Журнал решений</h2><p>Контрольные суммы позволяют доказать, какая именно выгрузка была проверена и утверждена.</p>
    </div></div>
      {!items ? <div className="employee-empty" aria-live="polite">Загружаем журнал…</div>
        : visible.length === 0 ? <div className="employee-empty"><FontAwesomeIcon icon={faFileImport} aria-hidden="true" /><h2>Записей по фильтру нет</h2><p>Выберите другой статус или зарегистрируйте первый безопасный отчёт.</p></div>
          : <ul className="import-list">{visible.map((item) => <li className={item.canDecide ? 'import-card' : 'import-card import-card-full'} key={item.id}>
            <div className="import-card-main"><div className="import-card-title"><span className="import-card-icon"><FontAwesomeIcon icon={faFingerprint} aria-hidden="true" /></span>
              <div><strong>{item.report.sourceSystem}</strong><small>Создал {item.createdByName} · {dateTime(item.createdAt)}</small></div>
              <span className={`import-status import-status-${item.status}`}>{statusLabels[item.status]}</span></div>
              <div className="import-metrics"><span><small>Всего</small><strong>{item.report.totalRecords.toLocaleString('ru-RU')}</strong></span>
                <span><small>К переносу</small><strong>{item.report.applicableRecords.toLocaleString('ru-RU')}</strong></span>
                <span><small>Уже перенесены</small><strong>{item.report.alreadyImportedRecords.toLocaleString('ru-RU')}</strong></span>
                <span><small>Предупреждения</small><strong>{item.report.warnings.toLocaleString('ru-RU')}</strong></span></div>
              <details className="import-hashes"><summary>Контрольные суммы SHA-256</summary><dl>
                <div><dt>Выгрузка</dt><dd><code>{item.report.inputSha256}</code></dd></div>
                <div><dt>Сопоставление</dt><dd><code>{item.report.mappingSha256}</code></dd></div>
                <div><dt>Отчёт</dt><dd><code>{item.report.reportSha256}</code></dd></div>
              </dl></details>
              {item.decidedByName && <p className="import-decision-note"><strong>{item.status === 'rejected' ? 'Отклонил' : 'Утвердил'}: </strong>{item.decidedByName}{item.decidedAt ? ` · ${dateTime(item.decidedAt)}` : ''}
                {item.orderNumber && item.orderDate ? ` · приказ № ${item.orderNumber} от ${date(item.orderDate)}` : ''}{item.rejectionReason ? ` · ${item.rejectionReason}` : ''}</p>}
              {item.status === 'applied' && item.appliedAt && <p className="import-decision-note"><strong>Перенос завершён: </strong>{dateTime(item.appliedAt)}
                {item.restorePointReference ? ` · точка восстановления ${item.restorePointReference}` : ''}</p>}
              {item.status === 'failed' && item.failureReason && <p className="import-failure-note" role="alert"><strong>Применение остановлено: </strong>{item.failureReason}
                {item.failedAt ? ` · ${dateTime(item.failedAt)}` : ''}</p>}
            </div>
            {item.canDecide && <DecisionForm item={item} csrfToken={session.csrfToken} verified={verified} adminDirect={session.user.role==='platform_admin'}
              onError={setError} onDone={decisionDone} />}
          </li>)}</ul>}
    </section>
  </>;
}

export function LegacyImportWorkspace() {
  return <EmployeeShell section="imports">{(session) =>
    ['platform_admin', 'hr_admin', 'hr_specialist', 'general_director'].includes(session.user.role)
      ? <ImportCenter session={session} />
      : <div className="employee-empty" role="alert"><h1>Нет доступа</h1><p>Раздел доступен кадровой службе, генеральному директору и администратору.</p></div>}
  </EmployeeShell>;
}
