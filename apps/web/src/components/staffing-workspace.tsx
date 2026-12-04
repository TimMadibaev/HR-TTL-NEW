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
  faPen,
  faRotate,
  faTrashCan,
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
import { createOrganizationChangeRequest, decideOrganizationChangeRequest, getOrganizationTree } from "@/lib/api";
import { getAdminApprovalPolicy } from "@/lib/admin-approval-policy";
import {
  createStaffingChangeRequest,
  decideStaffingChangeRequest,
  getStaffing,
  getStaffingChangeRequests,
} from "@/lib/staffing";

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
  close: "Удаление из расписания",
} as const;
const statusLabel = {
  pending_approval: "Ждёт директора",
  approved: "Утверждено",
  applied: "Применено",
  rejected: "Отклонено",
  conflicted: "Требует проверки",
} as const;
const localDate = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dushanbe" }).format(
    new Date(),
  );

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
  const [positionId, setPositionId] = useState("");
  const [plannedFte, setPlannedFte] = useState("1");
  const [isHead, setIsHead] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [renamePositionId, setRenamePositionId] = useState("");
  const [renamePositionName, setRenamePositionName] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const lastSubmission = useRef<{ fingerprint: string; key: string } | null>(null);
  const canCreate = ["platform_admin", "hr_specialist", "hr_admin"].includes(
    session.user.role,
  );
  const [adminDirect,setAdminDirect]=useState(false);
  useEffect(()=>{if(session.user.role==='platform_admin')void getAdminApprovalPolicy().then(setAdminDirect).catch(()=>setAdminDirect(false));},[session.user.role]);
  const canDecide = session.user.role === "general_director" || adminDirect;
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
  function openProject(nextAction: typeof action, item?: StaffingSummary["items"][number]) {
    setAction(nextAction);
    setTargetSlotId(item?.id ?? "");
    setPositionId(nextAction === "update" ? item?.positionId ?? "" : "");
    setPlannedFte(nextAction === "update" ? String(item?.plannedFte ?? 1) : "1");
    setIsHead(nextAction === "update" ? item?.isHead ?? false : false);
    setError(null);
    setDialogOpen(true);
  }
  function openRename(item: StaffingSummary["items"][number]) {
    setRenamePositionId(item.positionId);
    setRenamePositionName(
      options.find((option) => option.id === item.positionId)?.name ??
        item.positionName,
    );
    setRenameError(null);
    setRenameDialogOpen(true);
  }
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
          action === "close" ? undefined : positionId || String(data.get("positionId")),
        plannedFte:
          action === "close" ? undefined : Number(plannedFte || data.get("plannedFte")),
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
      setPositionId("");
      setPlannedFte("1");
      setIsHead(false);
      setDialogOpen(false);
      setNotice(adminDirect?"Проект сохранён. Утвердите его в списке ниже, указав номер и дату приказа.":"Проект сохранён и направлен генеральному директору.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Не удалось сохранить проект.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (renameBusy || !renamePositionId) return;
    setRenameBusy(true);
    setRenameError(null);
    const data = new FormData(event.currentTarget);
    try {
      const request=await createOrganizationChangeRequest(
        {
          nodeId: renamePositionId,
          action: "rename",
          effectiveDate: String(data.get("effectiveDate")),
          newName: String(data.get("newName")),
          basis: String(data.get("basis")),
          idempotencyKey: `staffing-rename-${crypto.randomUUID()}`,
        },
        session.csrfToken,
      );
      if(adminDirect)await decideOrganizationChangeRequest(request.id,{decision:'approve'},session.csrfToken);
      setRenameDialogOpen(false);
      setNotice(adminDirect?"Должность переименована с указанной даты.":"Проект переименования должности отправлен генеральному директору.");
    } catch (cause) {
      setRenameError(
        cause instanceof Error
          ? cause.message
          : "Не удалось подготовить переименование должности.",
      );
    } finally {
      setRenameBusy(false);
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
            {adminDirect?'Администратор готовит и утверждает изменения по приказу.':'Кадровик готовит проект, генеральный директор принимает окончательное решение.'}
          </p>
        </div>
        <div className="staffing-heading-actions">
          {canCreate && (
            <>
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
                            const nextAction = event.target.value as typeof action;
                            const selected = active.find((item) => item.id === targetSlotId);
                            setAction(nextAction);
                            setTargetSlotId("");
                            setPositionId(nextAction === "update" ? selected?.positionId ?? "" : "");
                            setPlannedFte(nextAction === "update" ? String(selected?.plannedFte ?? 1) : "1");
                            setIsHead(nextAction === "update" ? selected?.isHead ?? false : false);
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
                              const selected = active.find((item) => item.id === event.target.value);
                              setTargetSlotId(event.target.value);
                              setPositionId(selected?.positionId ?? "");
                              setPlannedFte(String(selected?.plannedFte ?? 1));
                              setIsHead(selected?.isHead ?? false);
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
                            <select
                              name="positionId"
                              required
                              value={positionId}
                              onChange={(event) => setPositionId(event.target.value)}
                            >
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
                              value={plannedFte}
                              onChange={(event) => setPlannedFte(event.target.value)}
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
              <Dialog.Root
                open={renameDialogOpen}
                onOpenChange={(open) => {
                  setRenameDialogOpen(open);
                  if (open) setRenameError(null);
                }}
              >
                <Dialog.Portal>
                  <Dialog.Overlay className="drawer-overlay" />
                  <Dialog.Content
                    className="staffing-dialog"
                    aria-describedby="staffing-rename-description"
                  >
                    <div className="staffing-dialog-heading">
                      <div>
                        <span className="panel-overline">ПЕРЕИМЕНОВАНИЕ ДОЛЖНОСТИ</span>
                        <Dialog.Title>Изменить название должности</Dialog.Title>
                      </div>
                      <Dialog.Close asChild>
                        <button className="icon-button" type="button" aria-label="Закрыть" title="Закрыть">
                          <FontAwesomeIcon icon={faXmark} />
                        </button>
                      </Dialog.Close>
                    </div>
                    <Dialog.Description id="staffing-rename-description">
                      Изменение будет отправлено генеральному директору и вступит в силу после утверждения.
                    </Dialog.Description>
                    {renameError && <div className="workspace-alert" role="alert">{renameError}</div>}
                    <form onSubmit={submitRename}>
                      <div className="staffing-form-grid">
                        <label className="staffing-wide">
                          Должность
                          <input value={renamePositionName} readOnly aria-readonly="true" />
                        </label>
                        <label className="staffing-wide">
                          Новое название
                          <input name="newName" defaultValue={renamePositionName} minLength={2} maxLength={200} required />
                        </label>
                        <label>
                          Дата вступления
                          <input name="effectiveDate" type="date" min={localDate()} defaultValue={localDate()} required />
                        </label>
                        <label className="staffing-wide">
                          Основание
                          <textarea name="basis" minLength={3} maxLength={2000} required rows={4} placeholder="Приказ или решение руководства" />
                        </label>
                      </div>
                      <div className="staffing-dialog-actions">
                        <Dialog.Close asChild>
                          <button className="secondary-button" type="button">Отмена</button>
                        </Dialog.Close>
                        <button className="primary-button" type="submit" disabled={renameBusy}>
                          <FontAwesomeIcon icon={faPen} aria-hidden="true" /> {renameBusy ? "Отправляем…" : "Направить директору"}
                        </button>
                      </div>
                    </form>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </>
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
                      {canCreate && <th>Действия</th>}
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
                        {canCreate && (
                          <td>
                            <div className="staffing-row-actions">
                              <button
                                className="staffing-action-button"
                                type="button"
                                onClick={() => openProject("update", item)}
                                aria-label={`Изменить штатную единицу ${item.code}`}
                                title="Изменить штатную единицу"
                              >
                                <FontAwesomeIcon icon={faPen} aria-hidden="true" />
                                <span>Изменить</span>
                              </button>
                              <button
                                className="staffing-action-button staffing-action-danger"
                                type="button"
                                onClick={() => openProject("close", item)}
                                aria-label={`Удалить штатную единицу ${item.code}`}
                                title="Удалить из штатного расписания"
                              >
                                <FontAwesomeIcon icon={faTrashCan} aria-hidden="true" />
                                <span>Удалить</span>
                              </button>
                              <button
                                className="staffing-action-button"
                                type="button"
                                onClick={() => openRename(item)}
                                aria-label={`Переименовать должность ${item.positionName}`}
                                title="Переименовать должность"
                              >
                                <FontAwesomeIcon icon={faPen} aria-hidden="true" />
                                <span>Название</span>
                              </button>
                            </div>
                          </td>
                        )}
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
