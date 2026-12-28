import { useRemovalNotice } from "./toast";
import { projectApiPath } from "../project-context";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { ArrowLeft, FilePlus2, LoaderCircle, RefreshCw, Save, Search, Trash2 } from "lucide-react";
import { z } from "zod";
import { memoryCreateSchema, type MemoryCreate, type MemoryEntry, type MemorySummary } from "../../shared/memory";
import type { Role } from "../../shared/contracts";
import { api } from "../api";
import { defineMessages, useI18n } from "../i18n";
import { Button, ConfirmDialog, Select, restoreDialogFocus } from "./ui";
import "./memory.css";

export const memoryMessages = defineMessages({
  title: "记忆库", new: "新建记忆", roleNote: "你可以维护所有角色的记忆。预算内，本组偏好全文和其他条目标题会自动发给所选模型。项目记忆仅用于本项目，全局记忆跨项目共享。",
  search: "搜索标题或正文", allTypes: "全部类型", allScopes: "全部范围", type: "类型", scope: "范围", name: "标题", body: "正文",
  save: "保存", delete: "删除", back: "返回列表", select: "选择一条记忆或新建", discard: "放弃未保存的修改？",
  cancel: "取消", confirmDelete: "删除“{title}”？此操作不可撤销。", failure: "操作失败，请重试或检查条目是否已被修改。",
  saveRejected: "未能保存“{title}”。请检查输入或条目是否已变更。", deleteRejected: "未能删除“{title}”。请检查条目是否已变更。",
  saveUnconfirmed: "无法确认“{title}”是否已保存。刷新列表并核对条目及筛选条件后，再决定是否保存。",
  deleteUnconfirmed: "无法确认“{title}”是否已删除。刷新列表并核对条目及筛选条件后，再决定是否删除。",
  refreshList: "刷新记忆列表", refreshingList: "正在刷新记忆列表…", unconfirmed: "结果未确认",
  loading: "正在加载…", reading: "正在读取记忆条目…", readFailure: "无法读取记忆条目。", listFailure: "无法读取记忆列表。", retry: "重试",
  empty: "此角色还没有记忆", noMatches: "没有匹配的记忆", saving: "正在保存…", deleting: "正在删除…",
  used: "已用记忆", none: "尚无读取快照", open: "打开当前条目", deleted: "原条目已删除", readAt: "读取于", unsaved: "未保存", saved: "已保存",
}, {
  title: "Memory library", new: "New memory", roleNote: "You can edit every role. Within budget, the selected model receives that role’s preferences in full and other titles automatically. Project entries stay in this project. Global entries apply across projects.",
  search: "Search title or content", allTypes: "All types", allScopes: "All scopes", type: "Type", scope: "Scope", name: "Title", body: "Content",
  save: "Save", delete: "Delete", back: "Back to list", select: "Select or create a memory", discard: "Discard unsaved changes?",
  cancel: "Cancel", confirmDelete: "Delete “{title}”? This cannot be undone.", failure: "Operation failed. Retry or check whether the entry has changed.",
  saveRejected: "Could not save “{title}”. Check your input or whether the entry has changed.", deleteRejected: "Could not delete “{title}”. Check whether the entry has changed.",
  saveUnconfirmed: "Could not confirm that “{title}” was saved. Refresh the list and check the entries and filters before deciding whether to save again.",
  deleteUnconfirmed: "Could not confirm that “{title}” was deleted. Refresh the list and check the entries and filters before deciding whether to delete again.",
  refreshList: "Refresh memory list", refreshingList: "Refreshing memory list…", unconfirmed: "Result unconfirmed",
  loading: "Loading…", reading: "Loading memory entry…", readFailure: "Could not read memory entry.", listFailure: "Could not read memories.", retry: "Retry",
  empty: "This role has no memories yet", noMatches: "No matching memories", saving: "Saving…", deleting: "Deleting…",
  used: "Used memories", none: "No read snapshots yet", open: "Open current entry", deleted: "Original entry deleted", readAt: "Read at", unsaved: "Unsaved", saved: "Saved",
});
const types = ["fact", "preference", "decision", "procedure"] as const;
const scopes = ["project", "global"] as const;
const roles: Role[] = ["main", "taskLead", "worker"];
const label = (s: string) => ({ main: "Main", taskLead: "TaskLead", worker: "Worker" } as Record<string, string>)[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
const memoryReceipt = memoryCreateSchema.extend({ id: z.string().min(1), version: z.number().int().positive(), createdAt: z.string(), updatedAt: z.string() });
class MemoryWriteRejected extends Error {}
async function write(path: string, method: "POST" | "PUT" | "DELETE", body: unknown) {
  const response = await fetch(projectApiPath(path), { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  // A timeout or server error does not prove the mutation was never applied.
  if (response.status >= 400 && response.status < 500 && response.status !== 408) throw new MemoryWriteRejected();
  const expected = { POST: 201, PUT: 200, DELETE: 204 }[method];
  if (response.status !== expected) throw new Error("Unconfirmed memory write");
  return response;
}
function Editor({ value, onChange, name, disabled }: { value: string; onChange: (value: string) => void; name: string; disabled: boolean }) {
  const editable = useRef(new Compartment()); const viewRef = useRef<EditorView | null>(null);
  const host = useRef<HTMLDivElement>(null); const change = useRef(onChange); change.current = onChange;
  useEffect(() => { if (!host.current) return; const view = new EditorView({ parent: host.current, state: EditorState.create({ doc: value, extensions: [editable.current.of(EditorView.editable.of(!disabled)), lineNumbers(), keymap.of(defaultKeymap), EditorView.lineWrapping, EditorView.contentAttributes.of({ "aria-label": name }), EditorView.updateListener.of(u => { if (u.docChanged) change.current(u.state.doc.toString()); })] }) }); viewRef.current = view; return () => { viewRef.current = null; view.destroy(); }; }, []);
  useEffect(() => { viewRef.current?.dispatch({ effects: editable.current.reconfigure(EditorView.editable.of(!disabled)) }); }, [disabled]);
  return <div ref={host} className="memory-code" />;
}

function MemoryTool({ label, children, slotClass = "", ...props }: React.ComponentProps<typeof Button> & { label: string; children: ReactNode; slotClass?: string }) {
  return <span className={`memory-tool-slot ${slotClass}`}>
    <Button type="button" data-hover-tip aria-label={label} {...props}>{children}</Button>
    <span className="memory-tip" aria-hidden="true">{label}</span>
  </span>;
}

type ReadTarget = { id: string; title?: string };

export function MemoryLibrary({ target, clearTarget }: { target: string | null; clearTarget: () => void }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [role, setRole] = useState<Role>("main");
  const [q, setQ] = useState("");
  const [scope, setScope] = useState("");
  const [type, setType] = useState("");
  const [original, setOriginal] = useState<MemoryEntry | null>(null);
  const [draft, setDraft] = useState<MemoryCreate | null>(null);
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<(ReadTarget & { status: "loading" | "failed" | "retrying" }) | null>(null);
  const [writeIssue, setWriteIssue] = useState<{ message: "saveRejected" | "deleteRejected" | "saveUnconfirmed" | "deleteUnconfirmed"; title: string; needsRefresh?: boolean } | null>(null);
  const [busy, setBusy] = useState<"saving" | "deleting" | null>(null);
  const removedNotice = useRemovalNotice();
  const [deleteTarget, setDeleteTarget] = useState<MemoryEntry | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const loading = useRef<{ id: string; controller: AbortController } | null>(null), writing = useRef(false);
  const retryListFocused = useRef(false);
  const results = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null), titleInput = useRef<HTMLInputElement>(null), deleteTool = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<{ area: "list" | "editor"; options?: Array<HTMLElement | null>; from?: HTMLElement } | null>(null);
  const dirty = !!draft && (original ? draft.title !== original.title || draft.content !== original.content || draft.type !== original.type : true);
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); loading.current?.controller.abort(); };
  }, []);
  useLayoutEffect(() => {
    const plan = focusAfter.current;
    if (!plan) return;
    focusAfter.current = null;
    if (document.activeElement === plan.from) plan.from?.blur();
    [...(plan.options ?? []), plan.area === "list" ? search.current : titleInput.current].some(restoreDialogFocus);
  });
  const params = new URLSearchParams({ role, q });
  if (scope) params.set("scope", scope);
  if (type) params.set("type", type);
  const list = useQuery({
    queryKey: ["memory", role, q, scope, type],
    queryFn: ({ signal }) => api<MemorySummary[]>(`/api/memory?${params}`, undefined, { signal }),
    retry: false,
  });
  const guard = () => !writing.current && (!dirty || window.confirm(t(memoryMessages, "discard")));
  const cancelRead = () => {
    loading.current?.controller.abort();
    loading.current = null;
    setRead(null);
  };
  const setEntry = (entry: MemoryEntry) => {
    setOriginal(entry);
    setDraft({ role: entry.role, scope: entry.scope, type: entry.type, title: entry.title, content: entry.content });
    setRole(entry.role);
    setReading(true);
    setWriteIssue(null);
  };
  const open = async (next: ReadTarget, source?: HTMLElement) => {
    if (loading.current?.id === next.id) return;
    loading.current?.controller.abort();
    const controller = new AbortController();
    const request = { id: next.id, controller };
    loading.current = request;
    setRead({ id: next.id, title: next.title, status: read?.id === next.id && read.status === "failed" ? "retrying" : "loading" });
    try {
      const entry = await api<MemoryEntry>(`/api/memory/${next.id}`, undefined, { signal: controller.signal });
      if (loading.current !== request || controller.signal.aborted) return;
      if (document.activeElement === source || (!source && document.activeElement === document.body)) {
        focusAfter.current = { area: "editor", from: source };
      }
      setEntry(entry);
      setEditorKey(k => k + 1);
      setRead(null);
    } catch {
      if (loading.current === request && !controller.signal.aborted) setRead({ id: next.id, title: next.title, status: "failed" });
    } finally {
      if (loading.current === request) loading.current = null;
    }
  };
  useEffect(() => {
    if (!target) return;
    if (guard()) void open({ id: target });
    clearTarget();
  }, [target]);
  const edit = (change: Partial<MemoryCreate>) => {
    if (writing.current) return;
    cancelRead();
    setDraft(current => current && { ...current, ...change });
  };
  const begin = () => {
    if (!guard()) return;
    cancelRead();
    setOriginal(null);
    setDraft({ role, scope: "project", type: "fact", title: "", content: "" });
    setReading(true);
    setEditorKey(k => k + 1);
    setWriteIssue(null);
  };
  const showList = () => {
    if (writing.current) return;
    cancelRead();
    focusAfter.current = { area: "list", options: [results.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? null] };
    setReading(false);
  };
  const resume = (source: HTMLButtonElement) => {
    if (writing.current) return;
    cancelRead();
    focusAfter.current = { area: "editor", from: source };
    setReading(true);
  };
  const save = async (source: HTMLButtonElement) => {
    if (!draft?.title.trim() || !dirty || writing.current || writeIssue?.needsRefresh) return;
    cancelRead();
    writing.current = true;
    setBusy("saving"); setWriteIssue(null);
    try {
      const response = original
        ? await write(`/api/memory/${original.id}`, "PUT", { title: draft.title, content: draft.content, type: draft.type, expectedVersion: original.version })
        : await write("/api/memory", "POST", draft);
      const entry = memoryReceipt.parse(await response.json());
      if (document.activeElement === source) {
        focusAfter.current = { area: reading ? "editor" : "list", options: reading ? undefined : [deleteTool.current], from: source };
      }
      setEntry(entry);
      void client.invalidateQueries({ queryKey: ["memory"] });
    } catch (error) {
      const rejected = error instanceof MemoryWriteRejected;
      setWriteIssue({ message: rejected ? "saveRejected" : "saveUnconfirmed", title: draft.title.trim(), needsRefresh: !rejected });
    } finally { writing.current = false; setBusy(null); }
  };
  const requestDelete = () => {
    if (!original || writing.current || writeIssue?.needsRefresh) return;
    // A pending selection must never retarget an open deletion dialog.
    cancelRead();
    setDeleteTarget(original);
  };
  const remove = async (source: HTMLButtonElement) => {
    if (!deleteTarget || original !== deleteTarget || writing.current || writeIssue?.needsRefresh) return;
    cancelRead();
    writing.current = true;
    setBusy("deleting"); setWriteIssue(null);
    try {
      await write(`/api/memory/${deleteTarget.id}`, "DELETE", { expectedVersion: deleteTarget.version });
      // Prevent an earlier list response from restoring the deleted entry.
      await client.cancelQueries({ queryKey: ["memory"] });
      removedNotice(original.title);
      if (document.activeElement === source || source.closest("dialog")?.contains(document.activeElement)) {
        const rows = Array.from(results.current?.querySelectorAll<HTMLButtonElement>("[data-memory-entry]") ?? []);
        const index = rows.findIndex(row => row.dataset.memoryEntry === original.id);
        // Closing the native dialog can return focus to its opener before the list takes focus.
        focusAfter.current = {
          area: "list",
          options: index < 0 ? undefined : [rows[index + 1] ?? null, rows[index - 1] ?? null],
          from: deleteTool.current ?? source,
        };
      }
      // Keep a confirmed removal reflected even if the following list refresh fails.
      client.setQueriesData<MemorySummary[]>({ queryKey: ["memory"] }, entries => entries?.filter(entry => entry.id !== original.id));
      setOriginal(null); setDraft(null); setReading(false);
      void client.invalidateQueries({ queryKey: ["memory"] });
    } catch (error) {
      const rejected = error instanceof MemoryWriteRejected;
      setWriteIssue({ message: rejected ? "deleteRejected" : "deleteUnconfirmed", title: original.title, needsRefresh: !rejected });
    } finally { writing.current = false; setBusy(null); setDeleteTarget(null); }
  };
  const checkList = async () => {
    if (!writeIssue || list.isFetching || writing.current) return;
    cancelRead();
    setReading(false);
    // Refresh only the list; leave both the original and the draft intact.
    const refreshed = await list.refetch({ cancelRefetch: false });
    if (refreshed.isSuccess) setWriteIssue(current => current === writeIssue ? { ...current, needsRefresh: false } : current);
  };
  useLayoutEffect(() => {
    if (list.error || !retryListFocused.current) return;
    retryListFocused.current = false;
    restoreDialogFocus(search.current);
  }, [list.error]);
  const note = <p className="memory-note">{t(memoryMessages, "roleNote")}</p>;
  const retry = t(memoryMessages, "retry");
  const writeUnconfirmed = writeIssue?.message === "saveUnconfirmed" || writeIssue?.message === "deleteUnconfirmed";
  const draftStatus = writeUnconfirmed ? "unconfirmed" : dirty ? "unsaved" : "saved";
  return <section className="memory-library" data-mode={reading ? "editor" : "list"} aria-label={t(memoryMessages, "title")}>
    <header className="memory-head">
      <div className="memory-heading">
        {reading && <MemoryTool slotClass="memory-back" label={t(memoryMessages, "back")} disabled={!!busy} onClick={showList}><ArrowLeft size={16} aria-hidden="true" /></MemoryTool>}
        <h1>{t(memoryMessages, "title")}</h1>
      </div>
      <div className="memory-actions">
        <MemoryTool label={t(memoryMessages, "new")} disabled={!!busy} onClick={begin}><FilePlus2 size={16} aria-hidden="true" /></MemoryTool>
        <span className="memory-divider" />
        <MemoryTool className="memory-save" label={t(memoryMessages, busy === "saving" ? "saving" : "save")} disabled={(!draft || !dirty || !draft.title.trim()) && !busy}
          aria-disabled={!!busy || !!writeIssue?.needsRefresh} onClick={event => void save(event.currentTarget)}>
          {busy === "saving" ? <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
        </MemoryTool>
        <MemoryTool ref={deleteTool} label={t(memoryMessages, busy === "deleting" ? "deleting" : "delete")} disabled={!original}
          aria-disabled={!!busy || !!writeIssue?.needsRefresh} onClick={requestDelete}>
          {busy === "deleting" ? <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />}
        </MemoryTool>
      </div>
      {read && read.status !== "failed" && <span className={read.title || read.status === "retrying" ? "sr-only" : "memory-read-progress"} role="status">{t(memoryMessages, "reading")}</span>}
    </header>
    {deleteTarget && deleteTarget === original && <ConfirmDialog kind="memory" title={t(memoryMessages, "delete")}
      cancel={t(memoryMessages, "cancel")} action={t(memoryMessages, "delete")} busy={busy === "deleting"}
      pendingText={t(memoryMessages, "deleting")} onCancel={() => setDeleteTarget(null)} onConfirm={button => void remove(button)}>
      {t(memoryMessages, "confirmDelete", { title: deleteTarget.title })}
    </ConfirmDialog>}
    {read && read.status !== "loading" && <div className="memory-feedback"><span role="alert">{t(memoryMessages, "readFailure")}{read.title && ` ${read.title}`}</span>
      <MemoryTool label={retry} aria-disabled={read.status === "retrying"} onClick={event => {
        if (!loading.current && guard()) void open(read, event.currentTarget);
      }}><RefreshCw size={16} className={read.status === "retrying" ? "motion-safe:animate-spin" : undefined} aria-hidden="true" /></MemoryTool>
    </div>}
    {writeIssue && <div className="memory-feedback memory-write-feedback"><span role="alert">{t(memoryMessages, writeIssue.message, { title: writeIssue.title })}</span>
      {writeUnconfirmed && <MemoryTool label={t(memoryMessages, list.isFetching ? "refreshingList" : "refreshList")} aria-disabled={list.isFetching}
        onClick={() => void checkList()}><RefreshCw size={16} className={list.isFetching ? "motion-safe:animate-spin" : undefined} aria-hidden="true" /></MemoryTool>}
    </div>}
    {busy && <span className="sr-only" role="status">{t(memoryMessages, busy)}</span>}
    <div className="memory-deck">
      <section className="memory-list">
        <div className="memory-tabs" role="tablist">{roles.map(r => <button key={r} type="button" disabled={!!busy} role="tab" aria-selected={role === r} onClick={() => {
          if (r === role || !guard()) return;
          cancelRead(); setRole(r); setDraft(null); setOriginal(null); setReading(false); setWriteIssue(null);
        }}>{label(r)}</button>)}</div>
        {note}
        <div className="memory-filters">
          <div className="search-field memory-search"><Search size={14} aria-hidden="true" /><input ref={search} type="search" aria-label={t(memoryMessages, "search")} placeholder={t(memoryMessages, "search")} value={q} onChange={e => setQ(e.target.value)} /></div>
          <Select aria-label={t(memoryMessages, "type")} value={type} onChange={e => setType(e.target.value)}><option value="">{t(memoryMessages, "allTypes")}</option>{types.map(v => <option key={v} value={v}>{label(v)}</option>)}</Select>
          <Select aria-label={t(memoryMessages, "scope")} value={scope} onChange={e => setScope(e.target.value)}><option value="">{t(memoryMessages, "allScopes")}</option>{scopes.map(v => <option key={v} value={v}>{label(v)}</option>)}</Select>
        </div>
        {list.error && <div className="memory-feedback"><span role="alert">{t(memoryMessages, "listFailure")}</span>
          {!writeUnconfirmed && <MemoryTool label={retry} aria-disabled={list.isFetching} onFocus={() => { retryListFocused.current = true; }} onBlur={() => { retryListFocused.current = false; }}
            onClick={() => { if (!list.isFetching) void list.refetch({ cancelRefetch: false }); }}><RefreshCw size={16} className={list.isFetching ? "motion-safe:animate-spin" : undefined} aria-hidden="true" /></MemoryTool>}
        </div>}
        <div className="memory-results" ref={results}>
          {draft && (!original || writeUnconfirmed || (list.data && !list.data.some(e => e.id === original.id))) && <button type="button" disabled={!!busy} aria-pressed="true" onClick={event => resume(event.currentTarget)}><strong>{draft.title.trim() || t(memoryMessages, "new")}</strong><small>{t(memoryMessages, draftStatus)}</small></button>}
          {list.isPending && <span role="status">{t(memoryMessages, "loading")}</span>}
          {list.data && (list.data.length ? list.data.map(e => <button type="button" key={e.id} data-memory-entry={e.id} disabled={!!busy} aria-pressed={!writeUnconfirmed && original?.id === e.id}
            aria-busy={read?.id === e.id && read.status !== "failed"} onClick={event => {
              if (!writeUnconfirmed && e.id === original?.id) { resume(event.currentTarget); return; }
              if (guard()) void open(e, event.currentTarget);
            }}>
            <strong>{e.title}</strong><small>{label(e.type)} · {label(e.scope)}</small>
            {read?.id === e.id && read.status !== "failed" && <LoaderCircle size={14} className="memory-row-progress motion-safe:animate-spin" aria-hidden="true" />}
          </button>) : !list.error && <p>{t(memoryMessages, q.trim() || scope || type ? "noMatches" : "empty")}</p>)}
        </div>
      </section>
      <section className="memory-editor">{draft ? <>
        <div className="memory-editor-head"><span role="status">{t(memoryMessages, draftStatus)}</span></div>
        {note}
        <div className="memory-form">
          <label>{t(memoryMessages, "name")}<input ref={titleInput} disabled={!!busy} value={draft.title} maxLength={500} onChange={e => edit({ title: e.target.value })} /></label>
          <div className="memory-fields">
            <label>{t(memoryMessages, "type")}<Select disabled={!!busy} value={draft.type} onChange={e => edit({ type: e.target.value as MemoryCreate["type"] })}>{types.map(v => <option key={v} value={v}>{label(v)}</option>)}</Select></label>
            <label>{t(memoryMessages, "scope")}{original ? <span className="memory-fixed">{label(draft.scope)}</span> : <Select disabled={!!busy} value={draft.scope} onChange={e => edit({ scope: e.target.value as MemoryCreate["scope"] })}>{scopes.map(v => <option key={v} value={v}>{label(v)}</option>)}</Select>}</label>
          </div>
          <label>{t(memoryMessages, "body")}</label>
          <Editor key={editorKey} disabled={!!busy} value={draft.content} name={t(memoryMessages, "body")} onChange={content => edit({ content })} />
        </div>
      </> : <div className="memory-placeholder">{t(memoryMessages, "select")}</div>}</section>
    </div>
  </section>;
}
