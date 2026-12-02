"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@animate-ui/react/primitives/radix-ui/dialog";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowRight,
  faBriefcase,
  faCircleExclamation,
  faCirclePlus,
  faClipboardCheck,
  faRotate,
  faUserCheck,
  faUserPlus,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import type {
  AuthSession,
  OrganizationNode,
  StaffingChangeRequest,
  StaffingSummary,
} from "@ttl-hr/contracts";
import { EmployeeShell } from "./employee-shell";
import { getOrganizationTree } from "@/lib/api";
import {
  createStaffingChangeRequest,
  decideStaffingChangeRequest,
  getStaffing,
  getStaffingChangeRequests,
} from "@/lib/staffing";
import { reauthenticate } from "@/lib/workflow";

function positions(
  nodes: OrganizationNode[],
): Array<{ id: string; name: string }> {
  return nodes.flatMap((node) => [
    ...(node.kind === "position" ? [{ id: node.id, name: node.name }] : []),
    ...positions(node.children),
  ]);
}

function departmentPath(
  positionId: string,
  nodes: OrganizationNode[],
  parents: string[] = [],
): string | null {
  for (const node of nodes) {
    if (node.kind === "position" && node.id === positionId) {
      return parents.length ? parents.join(" / ") : "Руководство";
    }
    const nextParents = node.kind === "unit" ? [...parents, node.name] : parents;
    const nested = departmentPath(positionId, node.children, nextParents);
    if (nested) return nested;
  }
  return null;
}
const number = (value: number) =>
  value.toLocaleString("ru-RU", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });
const date = (value: string) => value.split("-").reverse().join(".");
const actionLabel = {
  create: "Новая единица",
  update: "Изменение",
  close: "Закрытие",
} as const;
const statusLabel = {
  pending_approval: "Ждёт директора",
  approved: "Утверждено",
  applied: "Применено",
  rejected: "Отклонено",
  conflicted: "Требует проверки",
} as const;

function ChangeLine({
  request,
  slots,
}: {
  request: StaffingChangeRequest;
  slots: StaffingSummary["items"];
}) {
  const current = slots.find((slot) => slot.id === request.targetSlotId);
  return (
    <div className="staffing-change-line">
      {request.action === "create" ? (
        <strong>
          {request.positionName} · {number(request.plannedFte)} ставки
        </strong>
      ) : (
        <>
          <span>
            {current
              ? `${current.positionName} · ${number(current.plannedFte)}`
              : "Текущая единица"}
          </span>
          <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
          <strong>
            {request.action === "close"
              ? "Закрыть"
              : `${request.positionName} · ${number(request.plannedFte)}`}
          </strong>
        </>
      )}
    </div>
  );
}

function Workspace({ session }: { session: AuthSession }) {
  const [summary, setSummary] = useState<StaffingSummary | null>(null);
  const [requests, setRequests] = useState<StaffingChangeRequest[]>([]);
  const [options, setOptions] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [organizationRoots, setOrganizationRoots] = useState<OrganizationNode[]>(
    [],
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [action, setAction] = useState<"create" | "update" | "close">("create");
  const [targetSlotId, setTargetSlotId] = useState("");
  const [isHead, setIsHead] = useState(false);
  const lastSubmission = useRef<{ fingerprint: string; key: string } | null>(null);
  const canCreate = ["hr_specialist", "hr_admin"].includes(session.user.role);
  const canDecide = session.user.role === "general_director";
  useEffect(() => {
    let alive = true;
    Promise.all([
      getStaffing(),
      getStaffingChangeRequests(),
      getOrganizationTree(),
    ])
      .then(([staffing, changes, tree]) => {
        if (alive) {
          setSummary(staffing);
          setRequests(changes.items);
          setOptions(positions(tree.roots));
          setOrganizationRoots(tree.roots);
          setError(null);
        }
      })
      .catch((cause: unknown) => {
        if (alive)
          setError(
            cause instanceof Error
              ? cause.message
              : "Не удалось загрузить штатное расписание.",
          );
      });
    return () => {
      alive = false;
    };
  }, [retry]);
  const active = useMemo(
    () =>
      summary?.items.filter(
        (item) => item.status === "active" && item.isCurrent,
      ) ?? [],
    [summary],
  );
  const pending = requests.filter((item) => item.status === "pending_approval");
  async function refresh() {
    const [staffing, changes] = await Promise.all([
      getStaffing(),
      getStaffingChangeRequests(),
    ]);
    setSummary(staffing);
    setRequests(changes.items);
  }
  async function submitProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const request = {
        action,
        targetSlotId:
          action === "create" ? undefined : String(data.get("targetSlotId")),
        code: action === "create" ? String(data.get("code")) : undefined,
        positionId:
          action === "close" ? undefined : String(data.get("positionId")),
        plannedFte:
          action === "close" ? undefined : Number(data.get("plannedFte")),
        isHead: action === "close" ? false : isHead,
        effectiveDate: String(data.get("effectiveDate")),
        notes: String(data.get("notes") || "") || undefined,
        basis: String(data.get("basis")),
      };
      const fingerprint = JSON.stringify(request);
      if (lastSubmission.current?.fingerprint !== fingerprint)
        lastSubmission.current = { fingerprint, key: crypto.randomUUID() };
      await createStaffingChangeRequest(
        { ...request, idempotencyKey: lastSubmission.current.key },
        session.csrfToken,
      );
      await refresh();
      lastSubmission.current = null;
      form.reset();
      setTargetSlotId("");
      setIsHead(false);
      setDialogOpen(false);
      setNotice("Проект сохранён и направлен генеральному директору.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось сохранить проект.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function submitDecision(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    const decision = submitter?.value === "reject" ? "reject" : "approve";
    try {
      await reauthenticate(String(data.get("password")), session.csrfToken);
      await decideStaffingChangeRequest(
        id,
        decision === "approve"
          ? {
              decision,
              orderNumber: String(data.get("orderNumber")),
              orderDate: String(data.get("orderDate")),
            }
          : { decision, reason: String(data.get("reason")) },
        session.csrfToken,
      );
      await refresh();
      setNotice(
        decision === "approve"
          ? "Решение утверждено и зарегистрировано."
          : "Проект отклонён.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Не удалось сохранить решение.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="content-heading">
        <div>
          <span className="section-eyebrow">ШТАТНОЕ ПЛАНИРОВАНИЕ</span>
          <h1>Штатные единицы и вакансии</h1>
          <p>
            Кадровик готовит проект, генеральный директор принимает
            окончательное решение.
          </p>
        </div>
        <div className="staffing-heading-actions">
          {canCreate && (
              <Dialog.Root
                open={dialogOpen}
                onOpenChange={(open) => {
                  setDialogOpen(open);
                  if (open) setError(null);
                }}
              >
              <Dialog.Trigger asChild>
                <button className="primary-button" type="button">
                  <FontAwesomeIcon icon={faCirclePlus} aria-hidden="true" />{" "}
                  Подготовить проект
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="drawer-overlay" />
                <Dialog.Content
                  className="staffing-dialog"
                  aria-describedby="staffing-dialog-description"
                >
                  <div className="staffing-dialog-heading">
                    <div>
                      <span className="panel-overline">ПРОЕКТ ИЗМЕНЕНИЯ</span>
                      <Dialog.Title>Изменить штатное расписание</Dialog.Title>
                    </div>
                    <Dialog.Close asChild>
                      <button
                        className="icon-button"
                        type="button"
                        aria-label="Закрыть"
                        title="Закрыть окно"
                      >
                        <FontAwesomeIcon icon={faXmark} />
                      </button>
                    </Dialog.Close>
                  </div>
                  <Dialog.Description id="staffing-dialog-description">
                    После отправки проект поступит генеральному директору на
                    утверждение.
                  </Dialog.Description>
                  {error && (
                    <div className="workspace-alert" role="alert">
                      {error}
                    </div>
                  )}
                  <form onSubmit={submitProject}>
                    <div className="staffing-form-grid">
                      <label>
                        Вид изменения
                        <select
                          value={action}
                          onChange={(event) => {
                            setAction(event.target.value as typeof action);
                            setTargetSlotId("");
                            setIsHead(false);
                          }}
                        >
                          <option value="create">Новая штатная единица</option>
                          <option value="update">Изменить единицу</option>
                          <option value="close">Закрыть единицу</option>
                        </select>
                      </label>
                      {action !== "create" && (
                        <label>
                          Штатная единица
                          <select
                            name="targetSlotId"
                            required
                            value={targetSlotId}
                            onChange={(event) => {
                              setTargetSlotId(event.target.value);
                              setIsHead(active.find((item) => item.id === event.target.value)?.isHead ?? false);
                            }}
                          >
                            <option value="">Выберите единицу</option>
                            {active.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.code} — {item.positionName} (
                                {number(item.plannedFte)})
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {action === "create" && (
                        <label>
                          Код единицы
                          <input
                            name="code"
                            required
                            minLength={2}
                            maxLength={50}
                          pattern="[A-Za-z0-9._\-]+"
                            placeholder="TTL-HR-001"
                          />
                        </label>
                      )}
                      {action !== "close" && (
                        <>
                          <label>
                            Должность
                            <select name="positionId" required>
                              <option value="">Выберите должность</option>
                              {options.map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            Размер ставки
                            <input
                              name="plannedFte"
                              required
                              type="number"
                              min="0.01"
                              max="1"
                              step="0.01"
                              defaultValue="1"
                            />
                          </label>
                          <label className="staffing-checkbox-label">
                            <input
                              name="isHead"
                              type="checkbox"
                              checked={isHead}
                              onChange={(event) => setIsHead(event.target.checked)}
                            />
                            Руководящая штатная единица
                            <small>Действующий сотрудник на этой единице руководит веткой структуры.</small>
                          </label>
                        </>
                      )}
                      <label>
                        Дата вступления в силу
                        <input name="effectiveDate" required type="date" />
                      </label>
                      <label className="staffing-wide">
                        Основание
                        <textarea
                          name="basis"
                          required
                          minLength={3}
                          maxLength={2000}
                          placeholder="Приказ, решение руководства или иное основание"
                        />
                      </label>
                      <label className="staffing-wide">
                        Примечание{" "}
                        <span className="optional-label">необязательно</span>
                        <textarea name="notes" maxLength={1000} />
                      </label>
                    </div>
                    <div className="staffing-dialog-actions">
                      <Dialog.Close asChild>
                        <button className="secondary-button" type="button">
                          Отмена
                        </button>
                      </Dialog.Close>
                      <button className="primary-button" disabled={busy}>
                        <FontAwesomeIcon
                          icon={faClipboardCheck}
                          aria-hidden="true"
                        />{" "}
                        {busy ? "Отправляем…" : "Направить директору"}
                      </button>
                    </div>
                  </form>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          )}
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setSummary(null);
              setRetry((value) => value + 1);
            }}
          >
            <FontAwesomeIcon icon={faRotate} aria-hidden="true" /> Обновить
          </button>
        </div>
      </div>
      {error && (
        <div className="workspace-alert" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="staffing-success" role="status">
          {notice}
        </div>
      )}
      {!summary ? (
        <div className="employee-empty" aria-live="polite">
          Загружаем штатное расписание…
        </div>
      ) : (
        <>
          <section
            className="staffing-totals"
            aria-label="Итоги штатного расписания"
          >
            <article>
              <FontAwesomeIcon icon={faBriefcase} />
              <span>
                Утверждено ставок
                <strong>{number(summary.totals.plannedFte)}</strong>
              </span>
            </article>
            <article>
              <FontAwesomeIcon icon={faUserCheck} />
              <span>
                Занято ставок
                <strong>{number(summary.totals.occupiedFte)}</strong>
              </span>
            </article>
            <article>
              <FontAwesomeIcon icon={faUserPlus} />
              <span>
                Вакантно ставок
                <strong>{number(summary.totals.vacantFte)}</strong>
              </span>
            </article>
            {summary.totals.overstaffedFte > 0 && (
              <article className="staffing-over">
                <FontAwesomeIcon icon={faCircleExclamation} />
                <span>
                  Сверх плана
                  <strong>{number(summary.totals.overstaffedFte)}</strong>
                </span>
              </article>
            )}
          </section>
          <section
            className="staffing-panel"
            aria-labelledby="staffing-list-title"
          >
            <div className="dashboard-panel-heading">
              <div>
                <span className="panel-overline">АКТУАЛЬНО НА СЕГОДНЯ</span>
                <h2 id="staffing-list-title">Реестр штатных единиц</h2>
              </div>
              <span className="dashboard-panel-count">{active.length}</span>
            </div>
            {active.length ? (
              <div className="staffing-table-wrap">
                <table className="staffing-table">
                  <thead>
                    <tr>
                      <th>Код</th>
                      <th>Отдел / департамент</th>
                      <th>Должность</th>
                      <th>Тип</th>
                      <th>План</th>
                      <th>Занято</th>
                      <th className="staffing-table-vacant-column">Вакантно</th>
                      <th>С даты</th>
                    </tr>
                  </thead>
                  <tbody>
                    {active.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.code}</strong>
                        </td>
                        <td>
                          {departmentPath(item.positionId, organizationRoots) ??
                            "—"}
                        </td>
                        <td>{item.positionName}</td>
                        <td>{item.isHead ? "Руководитель" : "Обычная"}</td>
                        <td>{number(item.plannedFte)}</td>
                        <td>{number(item.occupiedFte)}</td>
                        <td className="staffing-table-vacant-column">
                          <span
                            className={
                              item.vacantFte > 0 ? "staffing-vacant" : ""
                            }
                          >
                            {number(item.vacantFte)}
                          </span>
                        </td>
                        <td>{date(item.effectiveFrom)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="dashboard-empty">
                <FontAwesomeIcon icon={faBriefcase} />
                <strong>Штатные единицы ещё не внесены</strong>
                <p>
                  Кадровик может подготовить первый проект штатного расписания.
                </p>
              </div>
            )}
          </section>
          <section
            className="staffing-panel"
            aria-labelledby="staffing-requests-title"
          >
            <div className="dashboard-panel-heading">
              <div>
                <span className="panel-overline">СОГЛАСОВАНИЕ</span>
                <h2 id="staffing-requests-title">Проекты изменений</h2>
              </div>
              <span className="dashboard-panel-count">{pending.length}</span>
            </div>
            {requests.length ? (
              <div className="staffing-request-list">
                {requests.map((request) => (
                  <article className="staffing-request" key={request.id}>
                    <div className="staffing-request-main">
                      <div className="staffing-request-title">
                        <span
                          className={`staffing-status status-${request.status}`}
                        >
                          {statusLabel[request.status]}
                        </span>
                        <strong>
                          {actionLabel[request.action]} · {request.code}
                        </strong>
                      </div>
                      <ChangeLine request={request} slots={summary.items} />
                      <p>{request.basis}</p>
                      <small>
                        Подготовил: {request.createdByName} · с{" "}
                        {date(request.effectiveDate)}
                      </small>
                      {request.rejectionReason && (
                        <div className="staffing-request-note">
                          Причина: {request.rejectionReason}
                        </div>
                      )}
                      {request.conflictReason && (
                        <div className="staffing-request-note warning">
                          {request.conflictReason}
                        </div>
                      )}
                    </div>
                    {canDecide && request.status === "pending_approval" && (
                      <form
                        className="staffing-decision"
                        onSubmit={(event) => submitDecision(event, request.id)}
                      >
                        <label>
                          Номер приказа
                          <input name="orderNumber" maxLength={100} />
                        </label>
                        <label>
                          Дата приказа
                          <input name="orderDate" type="date" />
                        </label>
                        <label>
                          Причина отклонения
                          <textarea name="reason" maxLength={1000} />
                        </label>
                        <label>
                          Пароль
                          <input
                            name="password"
                            type="password"
                            autoComplete="current-password"
                            required
                          />
                        </label>
                        <div>
                          <button
                            className="secondary-button danger-button"
                            name="decision"
                            value="reject"
                            disabled={busy}
                          >
                            Отклонить
                          </button>
                          <button
                            className="primary-button"
                            name="decision"
                            value="approve"
                            disabled={busy}
                          >
                            Утвердить
                          </button>
                        </div>
                      </form>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <div className="dashboard-empty">
                <FontAwesomeIcon icon={faClipboardCheck} />
                <strong>Проектов пока нет</strong>
                <p>
                  Здесь появится история создания, изменения и закрытия штатных
                  единиц.
                </p>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}

export function StaffingWorkspace() {
  return (
    <EmployeeShell section="staffing">
      {(session) => <Workspace session={session} />}
    </EmployeeShell>
  );
}
