import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LoaderCircle, RotateCcw, Trash2, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, availableMain, useTrash } from "../api";
import { taskDetailKey } from "../task-detail-query";
import { beginTaskRequest, setTaskWriteFailure, useUI } from "../state";
import { localizedStatus } from "../task-status";
import { useI18n, type Locale } from "../i18n";
import { trashMessages as m } from "../i18n/trash-settings.messages";
import { presentError } from "../presentation";
import { Button, isComposingKey, restoreDialogFocus } from "./ui";
import { useToast } from "./toast";
import { IdentityCopy } from "./identity-copy";
import { boardMessages } from "../i18n/board.messages";
import type { Snapshot, Task } from "../../shared/contracts";

const deletedTime = (value: string, locale: Locale) =>
  new Date(value).toLocaleString(locale, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

const trashKey = ["trash"] as const;
type TrashAction = "delete" | "restore" | "purge";
export const taskOutcomeUncertain = (error: unknown) => !(error instanceof ApiError) || error.status >= 500 || error.status === 408;

// Both the task drawer and recycle list update the same confirmed facts. The
// event stream can also invalidate these reads, but only this receipt notifies.
export function useTaskTrashAction() {
  const query = useQueryClient();
  const show = useToast();
  const { t } = useI18n();
  return async (task: Task, action: TrashAction, beforeUpdate?: () => void) => {
    const release = beginTaskRequest(task.id, action);
    if (!release) return;
    const id = task.id;
    setTaskWriteFailure(id);
    const detailKey = taskDetailKey(id);
    const initialSession = useUI.getState().sessionId;
    const initialChat = query.getQueryData<Snapshot>(["snapshot"])?.sessions.find(row => row.id === initialSession);
    const refresh = () => Promise.all([
      query.invalidateQueries({ queryKey: ["snapshot"] }),
      query.invalidateQueries({ queryKey: trashKey }),
      query.invalidateQueries({ queryKey: ["evolution"] }),
      ...(action === "purge" ? [] : [query.invalidateQueries({ queryKey: detailKey })]),
    ]);
    try {
      const endpoint = `/api/tasks/${encodeURIComponent(id)}/${action}`;
      const result = action === "purge"
        ? await api<{ taskId: string; purged: true }>(endpoint, { confirmed: true })
        : await api<Task>(endpoint, {});
      const updated = result && "id" in result ? result : null;
      if (action === "purge" ? !(result && "taskId" in result && result.taskId === id && result.purged) :
        updated?.id !== id || !!updated.deletedAt !== (action === "delete")) throw new Error(t(m, "unexpectedReceipt"));
      beforeUpdate?.();
      void query.cancelQueries({ queryKey: trashKey });
      query.setQueryData<Task[]>(trashKey, rows => {
        if (!rows) return;
        if (action !== "delete") return rows.filter(row => row.id !== id);
        if (!updated) return rows;
        return rows.some(row => row.id === id) ? rows.map(row => row.id === id ? updated : row) : [updated, ...rows];
      });
      if (action !== "restore") {
        const state = useUI.getState();
        const snapshot = query.getQueryData<Snapshot>(["snapshot"]);
        const currentId = state.sessionId;
        const chat = snapshot?.sessions.find(row => row.id === currentId);
        if (chat?.taskId === id || (currentId && !chat && currentId === initialSession && initialChat?.taskId === id)) {
          state.set({ sessionId: availableMain(query, task.originMainSessionId) });
        }
        query.setQueryData<Snapshot>(["snapshot"], current => current && ({ ...current,
          tasks: current.tasks.filter(row => row.id !== id),
          sessions: current.sessions.filter(row => row.taskId !== id),
        }));
        if (action === "purge") {
          void query.cancelQueries({ queryKey: detailKey });
          query.removeQueries({ queryKey: detailKey });
          query.removeQueries({ queryKey: ["task-monitor", id] });
        }
      }
      void refresh();
      show(t(m, action === "delete" ? "movedResult" : action === "restore" ? "restoredResult" : "purgedResult", { title: updated?.title ?? task.title }));
    } catch (cause) {
      setTaskWriteFailure(id, { action, title: task.title, cause });
      // Re-read, never replay an ambiguous write. Keep its lock during reconciliation.
      await Promise.all([refresh(), ...(action === "purge" ? [query.invalidateQueries({ queryKey: detailKey })] : [])]);
    } finally {
      release();
    }
  };
}

export function TrashSettings({ enabled }: { enabled: boolean }) {
  const { t, locale } = useI18n();
  const changeTask = useTaskTrashAction();
  const trash = useTrash(enabled);
  const panel = useRef<HTMLDivElement>(null), heading = useRef<HTMLHeadingElement>(null);
  const focusedRow = useRef<{ id: string; index: number } | null>(null);
  const retryUsed = useRef<HTMLButtonElement | null>(null);
  const confirmFocus = useRef<{ id: string; opening: boolean } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const tasks = trash.data ?? [];
  const requests = useUI(state => state.taskRequests);
  const errors = useUI(state => state.taskWriteFailures);
  const detailId = useUI(state => state.selectedTask);
  const findRow = (id: string) => Array.from(panel.current?.querySelectorAll<HTMLElement>("[data-trash-row]") ?? []).find(row => row.dataset.trashRow === id);
  const confirm = (id: string, opening: boolean) => {
    confirmFocus.current = { id, opening };
    setConfirming(opening ? id : null);
  };
  useLayoutEffect(() => {
    const focus = confirmFocus.current;
    confirmFocus.current = null;
    if (enabled && focus) restoreDialogFocus(findRow(focus.id)?.querySelector<HTMLElement>(focus.opening ? "[data-trash-cancel]" : "[data-trash-delete]"));
  }, [confirming, enabled]);
  // Dialogs restore their own opener. If a row disappears, restore only lost
  // focus, after the sheet releases its trap, using the row's old position.
  useLayoutEffect(() => {
    const owner = focusedRow.current;
    if (!enabled || detailId || !owner || tasks.some(task => task.id === owner.id)) return;
    const frame = requestAnimationFrame(() => {
      const rows = panel.current?.querySelectorAll<HTMLButtonElement>("[data-trash-title]");
      if (focusedRow.current !== owner) return;
      focusedRow.current = null;
      const target = rows?.[Math.min(owner.index, rows.length - 1)] ?? heading.current;
      const dialog = panel.current?.closest('[role="dialog"]');
      // Radix's focus trap can park focus on the dialog after the row unmounts.
      if (document.activeElement === dialog) target?.focus({ preventScroll: true });
      else restoreDialogFocus(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [enabled, detailId, trash.data]);
  useLayoutEffect(() => {
    if (!trash.error && trash.data && retryUsed.current) {
      retryUsed.current = null;
      if (enabled) restoreDialogFocus(heading.current);
    }
    if (confirming && (!enabled || !tasks.some(task => task.id === confirming))) setConfirming(null);
  }, [enabled, trash.error, trash.data, confirming]);
  const write = (task: Task, action: "restore" | "purge") => changeTask(task, action, () => {
    setConfirming(current => current === task.id ? null : current);
    const state = useUI.getState();
    if (state.selectedTask === task.id) state.set({ selectedTask: null });
  });
  const retry = (button: HTMLButtonElement) => {
    if (!trash.data) retryUsed.current = button;
    void trash.refetch({ cancelRefetch: false });
  };
  // Radix handles Escape on the document before a panel's bubbling handler.
  // Consume it only for the active inline confirmation in this settings layer.
  useEffect(() => {
    if (!enabled || detailId || !confirming) return;
    const closeConfirmation = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !panel.current?.closest("[data-state=open]")?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!isComposingKey(event) && !useUI.getState().taskRequests[confirming]) confirm(confirming, false);
    };
    window.addEventListener("keydown", closeConfirmation, true);
    return () => window.removeEventListener("keydown", closeConfirmation, true);
  }, [enabled, detailId, confirming]);
  return (
    <div className="trash-settings" ref={panel} onPointerDownCapture={event => {
      // An outside click within Trash cancels the inline decision, never the
      // write. Keep a second row's independently clicked action intact.
      if (confirming && !(event.target as Element).closest(".trash-row-confirm") && !useUI.getState().taskRequests[confirming]) setConfirming(null);
    }} onFocusCapture={event => {
      const id = (event.target as HTMLElement).closest<HTMLElement>("[data-trash-row]")?.dataset.trashRow;
      focusedRow.current = id ? { id, index: tasks.findIndex(task => task.id === id) } : null;
    }}>
      <div className="trash-settings-heading tool-hint-scope">
        <h3 ref={heading} tabIndex={-1}>
          {t(m, "title")}
        </h3>
        {trash.data && <span data-trash-count>{tasks.length.toLocaleString(locale)}</span>}
        {(trash.error || trash.data || retryUsed.current) && <Button className="trash-retry" type="button"
          aria-label={t(m, "retry")} aria-busy={trash.isFetching} aria-disabled={trash.isFetching}
          onClick={event => { if (!trash.isFetching) retry(event.currentTarget); }}>
          {trash.isFetching ? <LoaderCircle className="task-request-spinner" size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
          <span className="tool-hint" aria-hidden="true">{t(m, trash.isFetching ? "loading" : "retry")}</span>
        </Button>}
      </div>
      <p className="trash-settings-scope">{t(m, "scope")}</p>
      {trash.error && <p className="model-settings-error" role="alert">
        {t(m, "readFailed")}{presentError(locale, trash.error)}
      </p>}
      {Object.entries(errors).map(([id, failure]) => failure && failure.action !== "delete" && !tasks.some(task => task.id === id) &&
        <div className="model-settings-error trash-write-problem tool-hint-scope" key={id}>
          <p role="alert">{failure.title} · {taskOutcomeUncertain(failure.cause) && `${t(m, "unknown")} `}{presentError(locale, failure.cause)}</p>
          <Button type="button" aria-label={t(m, "dismissError")} onClick={() => { heading.current?.focus({ preventScroll: true }); setTaskWriteFailure(id); }}>
            <X size={16} aria-hidden="true" /><span className="tool-hint" aria-hidden="true">{t(m, "dismissError")}</span>
          </Button>
        </div>)}
      {!trash.data ? (!trash.error && !retryUsed.current && <p className="model-settings-loading" role="status">{t(m, "loading")}</p>) : !tasks.length ? (
        <p className="trash-empty">{t(m, "empty")}</p>
      ) : (
        <ul className="trash-list">
          {tasks.map((task) => {
            const pending = requests[task.id], failure = errors[task.id];
            return <li className="trash-row" data-trash-row={task.id} key={task.id}>
              <button
                type="button"
                className="trash-title"
                data-trash-title
                onClick={() => useUI.getState().set({ selectedTask: task.id })}
              >
                <span>{task.title}</span>
                <small>
                  {localizedStatus(task.status, locale)} · {t(m, "deleted")}{" "}
                  {task.deletedAt ? deletedTime(task.deletedAt, locale) : ""}
                </small>
              </button>
              <div className="trash-row-id">
                <code>{task.id}</code>
                <IdentityCopy value={task.id} active={enabled} label={t(m, "copyId", { id: task.id })} hint={t(boardMessages, "copyTaskId")}
                  success={t(boardMessages, "identityCopied")} failure={t(boardMessages, "identityCopyFailed")} />
              </div>
              <div className="trash-row-actions tool-hint-scope">
                {confirming === task.id ? (
                  <div className="trash-row-confirm" role="group" aria-label={t(m, "confirm")}>
                    <p>{t(m, "warning", { title: task.title })}</p>
                    <Button type="button" size="small" data-trash-cancel disabled={!!pending} onClick={() => confirm(task.id, false)}>
                      {t(m, "cancel")}
                    </Button>
                    <Button type="button" variant="primary" size="small" aria-disabled={!!pending} aria-busy={pending === "purge"}
                      onClick={() => void write(task, "purge")}>
                      <span className="trash-confirm-indicator" aria-hidden="true">{pending === "purge" && <LoaderCircle className="task-request-spinner" size={14} />}</span>
                      {t(m, "purge")}
                    </Button>
                  </div>
                ) : (
                  <>
                    <Button type="button" variant="outline" aria-disabled={!!pending} aria-busy={pending === "restore"}
                      aria-label={t(m, "restore")} onClick={() => void write(task, "restore")}>
                      {pending === "restore" ? <LoaderCircle className="task-request-spinner" size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
                      <span className="tool-hint" aria-hidden="true">{t(m, pending === "restore" ? "restoring" : "restore")}</span>
                    </Button>
                    <Button type="button" variant="outline" data-trash-delete aria-disabled={!!pending} aria-busy={pending === "purge"}
                      aria-label={t(m, "delete")} onClick={() => {
                        if (!useUI.getState().taskRequests[task.id]) confirm(task.id, true);
                      }}>
                      {pending === "purge" ? <LoaderCircle className="task-request-spinner" size={16} aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />}
                      <span className="tool-hint" aria-hidden="true">{t(m, pending === "purge" ? "deleting" : "delete")}</span>
                    </Button>
                  </>
                )}
                <span className="sr-only" role="status">{pending === "restore" ? t(m, "restoring") : pending === "purge" ? t(m, "deleting") : ""}</span>
              </div>
              {failure && <p className="trash-row-error" role="alert">
                {taskOutcomeUncertain(failure.cause) && `${t(m, "unknown")} `}{presentError(locale, failure.cause)}
              </p>}
            </li>;
          })}
        </ul>
      )}
    </div>
  );
}
