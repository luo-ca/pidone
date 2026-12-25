import React, { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, FileJson, Pencil, Play, PlugZap, Plus, Power, RotateCcw, Trash2, Wrench, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type { McpCreate, McpEdit, McpLastTest, McpServerView } from "../../shared/mcp-servers";
import { ApiError, mcpServersKey, mcpSettingsApi, useMcpServers, type McpSettingsTestPreview } from "../api";
import { useI18n } from "../i18n";
import { mcpSettingsMessages as m } from "../i18n/mcp-settings.messages";
import { DialogCloseButton, DialogHeader, Select } from "./ui";
import { McpCredentialFields, McpIconButton, McpSplit, McpTarget, McpToolList, mcpTestStatus } from "./mcp-split";

type Label = keyof typeof m.en;
type McpApi = ReturnType<typeof mcpSettingsApi>;
type Operation = { kind: "add" | "import" } | { kind: "edit" | "test" | "disable" | "delete"; server: McpServerView };
const statuses = ["all", "passed", "zero", "failed", "cancelled", "untested", "off"] as const;
type Filter = typeof statuses[number];
const errorKeys: Record<string, Label> = {
  MCP_INVALID_INPUT: "badInput", MCP_VERSION_CONFLICT: "conflict", MCP_SERVER_NOT_FOUND: "conflict",
  MCP_NAME_CONFLICT: "nameConflict", MCP_UNSAFE_TARGET: "unsafe", MCP_CREDENTIAL_DISPOSITION: "disposition",
  MCP_LIBRARY_UNAVAILABLE: "unavailable", MCP_SERVER_DISABLED: "disabledError", MCP_TEST_UNAVAILABLE: "testUnavailable",
  MCP_TEST_TARGET_CHANGED: "targetChanged", MCP_TEST_CONFIGURATION: "testConfiguration", MCP_TEST_BUSY: "testBusy",
  PROJECT_NOT_FOUND: "projectUnavailable", PROJECT_NOT_RUNNING: "projectUnavailable", PROJECT_BINDING_CHANGED: "projectUnavailable", PROJECT_REMOVED: "projectUnavailable",
};
// Never display request inputs or raw diagnostics, including parser and network exceptions.
const errorKey = (error: unknown, fallback: Label = "requestFailure") => error instanceof ApiError ? (errorKeys[error.code ?? ""] ?? fallback) : fallback;
const success = (status: McpLastTest) => status.status === "success" ? (status.toolCount ? "testSuccess" : "testZero") : status.status === "cancelled" ? "testCancelled" : null;

export function McpSettings({ project, visible }: { project: boolean; visible: boolean }) {
  const { t } = useI18n();
  const api = useMemo(() => mcpSettingsApi(project), [project]);
  const library = useMcpServers(project, visible), cache = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all"), [selected, setSelected] = useState<string>(), [reading, setReading] = useState(false);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [message, setMessage] = useState<{ label: Label; count?: number; error?: boolean } | null>(null);
  const [enabling, setEnabling] = useState(false);
  const enablingGuard = useRef(false);
  const section = useRef<HTMLDivElement>(null), add = useRef<HTMLButtonElement>(null), opener = useRef<HTMLElement | null>(null);
  const refresh = () => { void cache.invalidateQueries({ queryKey: mcpServersKey }); };
  const open = (action: Operation, anchor: HTMLElement) => { opener.current = anchor; setMessage(null); setOperation(action); };
  const finish = (label: Label, count?: number) => { setOperation(null); setMessage({ label, count }); refresh(); };
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    const trigger = opener.current;
    opener.current = null;
    const current = section.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    const back = section.current?.querySelector<HTMLButtonElement>('[data-mcp-back]');
    const target = [trigger, current, back, add.current].find(el => el?.isConnected && el.getClientRects().length && !el.matches(":disabled"));
    target?.focus({ preventScroll: true });
  };
  const enable = async (server: McpServerView) => {
    if (enablingGuard.current) return;
    enablingGuard.current = true; setEnabling(true);
    try { await api.setEnabled(server.id, server.version, true); setMessage({ label: "enabled" }); }
    catch (error) { setMessage({ label: errorKey(error), error: true }); }
    finally { enablingGuard.current = false; setEnabling(false); refresh(); }
  };
  return <div ref={section} className="mcp-settings">
    <div className="mcp-heading"><h3>MCP</h3>{library.data && <small>{t(m, "serverCount", { count: library.data.length })}</small>}</div>
    <p className="mcp-caption">{t(m, "scope")}</p>
    {message && <p role={message.error ? "alert" : "status"} className="mcp-feedback" data-tone={message.error ? "error" : "success"}>{t(m, message.label, message.count === undefined ? undefined : { count: message.count })}</p>}
    {library.isError && <div className="mcp-feedback mcp-reload" data-tone="error" role="alert"><p>{t(m, errorKey(library.error))}</p><McpIconButton label={t(m, "reload")} disabled={library.isFetching} onClick={() => { void library.refetch(); }}><RotateCcw size={16} aria-hidden="true" /></McpIconButton></div>}
    {!library.data && !library.isError && <p className="mcp-caption" role="status">{t(m, "loading")}</p>}
    {library.data && <McpSplit servers={library.data} selectedId={selected} reading={reading} onInspect={id => { setSelected(id); setReading(true); }} onBack={() => setReading(false)}
      filter={{ matches: server => filter === "all" || filter === (server.enabled ? mcpTestStatus(server.lastTest) : "off"), reset: () => setFilter("all"),
        control: <Select className="mcp-filter" aria-label={t(m, "filter")} value={filter} onChange={event => { setFilter(event.target.value as Filter); setReading(false); }}>{statuses.map(status => <option key={status} value={status}>{t(m, status)}</option>)}</Select> }}
      actions={<><McpIconButton label={t(m, "import")} onClick={e => open({ kind: "import" }, e.currentTarget)}><FileJson size={16} aria-hidden="true" /></McpIconButton>
        <McpIconButton ref={add} variant="primary" label={t(m, "add")} onClick={e => open({ kind: "add" }, e.currentTarget)}><Plus size={17} aria-hidden="true" /></McpIconButton></>}
      detail={server => <ServerDetail server={server} enabling={enabling} onAction={(kind, anchor) => open({ kind, server }, anchor)} onEnable={() => { void enable(server); }} />} />}
    {(operation?.kind === "add" || operation?.kind === "import" || operation?.kind === "edit") && <Editor key={operation.kind} api={api} mode={operation.kind} server={operation.kind === "edit" ? operation.server : undefined} onClose={() => setOperation(null)} onCloseAutoFocus={onCloseAutoFocus} onSaved={rows => {
      if (rows[0]) setSelected(rows[0].id);
      if (operation.kind !== "edit") setReading(false);
      finish(operation.kind === "import" ? "imported" : "saved", rows.length);
    }} onError={refresh} />}
    {(operation?.kind === "delete" || operation?.kind === "disable") && <ImpactDialog api={api} kind={operation.kind} server={operation.server} onClose={() => setOperation(null)} onCloseAutoFocus={onCloseAutoFocus} onSaved={() => {
      if (operation.kind === "delete") setReading(false);
      finish(operation.kind === "delete" ? "deleted" : "disabled");
    }} onError={refresh} />}
    {operation?.kind === "test" && <TestDialog api={api} server={operation.server} refresh={refresh} onClose={() => setOperation(null)} onCloseAutoFocus={onCloseAutoFocus}
      onEdit={() => setOperation({ kind: "edit", server: cache.getQueryData<McpServerView[]>(mcpServersKey)?.find(row => row.id === operation.server.id) ?? operation.server })} />}
  </div>;
}

function TestTime({ time }: { time: string }) {
  const { t, locale } = useI18n();
  return <time dateTime={time}>{t(m, "lastTest", { time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(time)) })}</time>;
}

function ServerDetail({ server, enabling, onEnable, onAction }: {
  server: McpServerView; enabling: boolean; onEnable(): void;
  onAction(kind: "test" | "edit" | "delete" | "disable", anchor: HTMLElement): void;
}) {
  const { t, locale } = useI18n();
  const status = mcpTestStatus(server.lastTest), tools = server.inventory;
  return <>
    <div className="mcp-detail-meta"><span>{t(m, server.type)}</span>{!server.enabled && <span className="mcp-state" data-status="off">{t(m, "off")}</span>}
      <div className="mcp-actions">
        <McpIconButton disabled={!server.enabled || !server.target} label={t(m, "test")} onClick={e => onAction("test", e.currentTarget)}><PlugZap size={16} aria-hidden="true" /></McpIconButton>
        <McpIconButton label={t(m, "edit")} onClick={e => onAction("edit", e.currentTarget)}><Pencil size={16} aria-hidden="true" /></McpIconButton>
        <McpIconButton className="mcp-danger" label={t(m, "remove")} onClick={e => onAction("delete", e.currentTarget)}><Trash2 size={16} aria-hidden="true" /></McpIconButton>
        <McpIconButton role="switch" aria-checked={server.enabled} disabled={enabling} className="mcp-power" label={t(m, server.enabled ? "disable" : "enable", { name: server.name })}
          onClick={e => server.enabled ? onAction("disable", e.currentTarget) : onEnable()}><Power size={16} aria-hidden="true" /></McpIconButton>
      </div>
    </div>
    <McpTarget target={server.target} fields={server.credentialFields} />
    <div className="mcp-test-meta"><span className="mcp-state" data-status={status}>{t(m, status)}</span>{server.lastTest && <TestTime time={server.lastTest.finishedAt} />}</div>
    <p className="mcp-note">{t(m, "testNotOnline")}</p>
    {!server.enabled && <p className="mcp-note">{t(m, "disabledHelp")}</p>}
    {server.lastTest?.status === "failed" && <p className="mcp-feedback" data-tone="error">{t(m, server.lastTest.reason === "close" ? "closeFailure" : server.lastTest.reason)}</p>}
    {tools ? <>
      {server.lastTest?.status !== "success" && <p className="mcp-note">{t(m, "inventoryEarlier", { time: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(tools.testedAt)) })}</p>}
      <h5 className="mcp-tool-heading">{t(m, "toolCount", { count: tools.tools.length })}</h5><McpToolList tools={tools.tools} />
    </> : <p className="mcp-note">{t(m, !server.lastTest && server.enabled && server.target ? "testFirst" : "inventoryUnavailable")}</p>}
  </>;
}

function McpDialog({ title, description, closeLabel, busy = false, onClose, onCloseAutoFocus, children, initialFocus }: {
  title: string; description: string; closeLabel: string; busy?: boolean; onClose(): void; onCloseAutoFocus(event: Event): void;
  children: React.ReactNode; initialFocus?: React.RefObject<HTMLElement | null>;
}) {
  return <Dialog.Root open onOpenChange={value => { if (!value && !busy) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="model-settings-overlay mcp-modal-overlay" />
    <Dialog.Content className="mcp-dialog" onCloseAutoFocus={onCloseAutoFocus} onOpenAutoFocus={event => {
      if (initialFocus?.current) { event.preventDefault(); initialFocus.current.focus(); }
    }} onInteractOutside={e => e.preventDefault()} onEscapeKeyDown={e => { if (busy) e.preventDefault(); }}>
      <DialogHeader title={<Dialog.Title title={title}>{title}</Dialog.Title>}><DialogCloseButton data-tooltip={closeLabel} label={closeLabel} title="" disabled={busy} onClick={onClose} /></DialogHeader>
      <Dialog.Description className="sr-only">{description}</Dialog.Description>{children}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}

type CloseProps = { onClose(): void; onCloseAutoFocus(event: Event): void };
function Editor({ api, mode, server, onSaved, onError, ...close }: CloseProps & {
  api: McpApi; mode: "add" | "import" | "edit"; server?: McpServerView; onSaved(rows: McpServerView[]): void; onError(): void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(server?.name ?? "");
  const [type, setType] = useState(server?.type ?? "stdio");
  const stdio = server?.target?.type === "stdio" ? server.target : null;
  const [command, setCommand] = useState(stdio?.command ?? ""), [cwd, setCwd] = useState(stdio?.cwd ?? "");
  const [args, setArgs] = useState(stdio?.args.length ? JSON.stringify(stdio.args) : "");
  const [url, setUrl] = useState(server?.target?.type === "http" ? server.target.url : "");
  const [credentialMode, setCredentialMode] = useState<"retain" | "replace" | "clear">("retain");
  const [credentials, setCredentials] = useState(""), [source, setSource] = useState("");
  const [error, setError] = useState<Label | null>(null), [busy, setBusy] = useState(false), guard = useRef(false);
  const nameBox = useRef<HTMLInputElement>(null), jsonBox = useRef<HTMLTextAreaElement>(null);
  const importing = mode === "import";
  const title = server ? t(m, "editTitle", { name: server.name }) : t(m, importing ? "import" : "add");
  const description = t(m, importing ? "importHelp" : "saveHelp");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (guard.current) return;
    setError(null);
    let values: Record<string, string> = {}, argv: string[] = [];
    let target: { type: "stdio"; command: string; cwd?: string; args: string[] } | { type: "http"; url: string };
    if (type === "stdio") {
      try {
        const data: unknown = args.trim() ? JSON.parse(args) : [];
        if (!Array.isArray(data) || data.some(value => typeof value !== "string")) throw new Error();
        argv = data;
      } catch { setError("invalidArgs"); return; }
      target = { type, command, args: argv, ...(cwd.trim() ? { cwd } : {}) };
    } else target = { type, url: url.trim() };
    if (!importing && (!server || credentialMode === "replace")) {
      try {
        const data: unknown = credentials.trim() ? JSON.parse(credentials) : {};
        if (!data || typeof data !== "object" || Array.isArray(data) || Object.values(data).some(value => typeof value !== "string")) throw new Error();
        values = data as Record<string, string>;
      } catch { setError("invalidCredentials"); return; }
    }
    guard.current = true; setBusy(true);
    try {
      if (importing) onSaved(await api.importJson(source));
      else if (server) {
        const credentialEdit = credentialMode === "replace" ? { action: credentialMode, values } : { action: credentialMode };
        const base = { name: name.trim(), expectedVersion: server.version };
        const input: McpEdit = target.type === "stdio" ? { ...base, ...target, env: credentialEdit } : { ...base, ...target, headers: credentialEdit };
        onSaved([await api.edit(server.id, input)]);
      } else {
        const input: McpCreate = target.type === "stdio" ? { ...target, name: name.trim(), env: values } : { ...target, name: name.trim(), headers: values };
        onSaved([await api.create(input)]);
      }
    } catch (error) {
      setError(importing && error instanceof ApiError && error.code === "MCP_INVALID_INPUT" ? "invalidJson" : errorKey(error)); onError();
    } finally { guard.current = false; setBusy(false); }
  };
  return <McpDialog {...close} title={title} description={description} closeLabel={t(m, "close")} busy={busy} initialFocus={importing ? jsonBox : nameBox}>
    <form className="mcp-dialog-form" onSubmit={submit} autoComplete="off">
      <div className="mcp-dialog-content"><p>{description}</p>
        {server && <p className="mcp-feedback" data-tone="warning">{t(m, "editImpact")}</p>}
        {importing ? <label>{t(m, "importSource")}<textarea rows={10} ref={jsonBox} spellCheck={false} required maxLength={512 * 1024} value={source} onChange={e => setSource(e.target.value)} /></label> : <>
          <div className="mcp-form-row"><label>{t(m, "name")}<input ref={nameBox} required maxLength={64} value={name} onChange={e => setName(e.target.value)} /></label>
            <label>{t(m, "transport")}<Select value={type} onChange={e => { const next = e.target.value as typeof type; setType(next); setCredentials(""); setCredentialMode(next === server?.type ? "retain" : "clear"); }}><option value="stdio">{t(m, "stdio")}</option><option value="http">{t(m, "http")}</option></Select></label></div>
          <p className="mcp-note">{t(m, "nameHint")}</p>
          {type === "stdio" ? <><label>{t(m, "command")}<input required value={command} spellCheck={false} onChange={e => setCommand(e.target.value)} /></label>
            <label>{t(m, "args")}<textarea rows={2} spellCheck={false} value={args} onChange={e => setArgs(e.target.value)} /></label>
            <label>{t(m, "cwd")}<input value={cwd} spellCheck={false} onChange={e => setCwd(e.target.value)} /></label></>
            : <label>{t(m, "url")}<input required value={url} inputMode="url" spellCheck={false} onChange={e => setUrl(e.target.value)} /></label>}
          {server && <><McpCredentialFields fields={server.credentialFields} /><label>{t(m, "credentialMode")}<Select value={credentialMode} onChange={e => { setCredentialMode(e.target.value as typeof credentialMode); setCredentials(""); }}>
            <option value="retain" disabled={server.type !== type}>{t(m, "retain")}</option><option value="replace">{t(m, "replace")}</option><option value="clear">{t(m, "clear")}</option>
          </Select></label></>}
          {(!server || credentialMode === "replace") && <label>{t(m, type === "stdio" ? "env" : "headers")}{server && ` — ${t(m, "credentialValues")}`}<textarea rows={3} spellCheck={false} value={credentials} onChange={e => setCredentials(e.target.value)} /></label>}
          <p className="mcp-note">{t(m, "credentialHelp")}</p>
        </>}
      </div>
      {error && <p className="mcp-dialog-error mcp-feedback" role="alert" data-tone="error">{t(m, error)}</p>}
      <footer className="mcp-dialog-actions"><McpIconButton label={t(m, "cancel")} disabled={busy} onClick={close.onClose}><X size={16} aria-hidden="true" /></McpIconButton><McpIconButton type="submit" variant="primary" label={t(m, importing ? "importSave" : "save")} disabled={busy}><Check size={16} aria-hidden="true" /></McpIconButton></footer>
    </form>
  </McpDialog>;
}

function ImpactDialog({ api, kind, server, onSaved, onError, ...close }: CloseProps & {
  api: McpApi; kind: "disable" | "delete"; server: McpServerView; onSaved(): void; onError(): void;
}) {
  const { t } = useI18n(), [busy, setBusy] = useState(false), [error, setError] = useState<Label | null>(null);
  const guard = useRef(false);
  const deleting = kind === "delete", impact = t(m, deleting ? "deleteImpact" : "disableImpact");
  const confirm = async () => {
    if (guard.current) return;
    guard.current = true; setBusy(true); setError(null);
    try {
      if (deleting) await api.delete(server.id, server.version);
      else await api.setEnabled(server.id, server.version, false);
      onSaved();
    } catch (error) { setError(errorKey(error)); onError(); }
    finally { guard.current = false; setBusy(false); }
  };
  return <McpDialog {...close} title={t(m, deleting ? "removeTitle" : "disableTitle", { name: server.name })} description={impact} closeLabel={t(m, "close")} busy={busy}>
    <div className="mcp-dialog-content"><p>{impact}</p></div>
    {error && <p className="mcp-dialog-error mcp-feedback" role="alert" data-tone="error">{t(m, error)}</p>}
    <footer className="mcp-dialog-actions"><McpIconButton label={t(m, "cancel")} disabled={busy} onClick={close.onClose}><X size={16} aria-hidden="true" /></McpIconButton>
      <McpIconButton className="mcp-danger" label={t(m, deleting ? "confirmDelete" : "confirmDisable")} disabled={busy || error === "conflict"} onClick={() => { void confirm(); }}>{deleting ? <Trash2 size={16} aria-hidden="true" /> : <Power size={16} aria-hidden="true" />}</McpIconButton></footer>
  </McpDialog>;
}

type TestPhase = "preparing" | "ready" | "running" | "cancelling" | "done";
function TestDialog({ api, server, refresh, onEdit, ...close }: CloseProps & { api: McpApi; server: McpServerView; refresh(): void; onEdit(): void }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<TestPhase>("preparing");
  const [preview, setPreview] = useState<McpSettingsTestPreview>();
  const [result, setResult] = useState<McpLastTest>(), [error, setError] = useState<Label | null>(null);
  const owner = useRef<AbortController | null>(null), phaseGuard = useRef<TestPhase>("preparing"), settled = useRef<Promise<unknown> | null>(null);
  const primary = useRef<HTMLButtonElement>(null), editing = useRef(false);
  const active = phase === "running" || phase === "cancelling";
  const move = (value: TestPhase) => { phaseGuard.current = value; setPhase(value); };
  useEffect(() => {
    const lifetime = new AbortController();
    owner.current = lifetime;
    // A development Strict Mode probe can clean up before any request is sent.
    queueMicrotask(() => {
      if (lifetime.signal.aborted) return;
      void api.preview(server.id, server.version, lifetime.signal).then(value => {
        if (!lifetime.signal.aborted) { setPreview(value); move("ready"); }
        else void api.cancel(value).catch(() => {});
      }).catch((error: unknown) => {
        if (!lifetime.signal.aborted) { setError(errorKey(error)); move("done"); }
      });
    });
    return () => lifetime.abort();
  }, [api, server.id, server.version]);
  useEffect(() => {
    if (phase === "running" || phase === "done") primary.current?.focus({ preventScroll: true });
  }, [phase]);
  const confirm = () => {
    const lifetime = owner.current;
    if (!preview || !lifetime || phaseGuard.current !== "ready") return;
    move("running");
    settled.current = api.confirm(preview, lifetime.signal).then(value => {
      if (!lifetime.signal.aborted) setResult(value.result);
      return value;
    }).catch((error: unknown) => {
      if (!lifetime.signal.aborted && phaseGuard.current !== "cancelling") setError(errorKey(error, "testUncertain"));
      return null;
    }).finally(() => {
      if (!lifetime.signal.aborted && phaseGuard.current !== "cancelling") { move("done"); refresh(); }
    });
  };
  const cancel = async () => {
    const lifetime = owner.current;
    if (!lifetime || phaseGuard.current === "cancelling") return;
    if (phaseGuard.current === "done" || !preview) { close.onClose(); return; }
    const wasRunning = phaseGuard.current === "running";
    move("cancelling");
    try {
      const value = await api.cancel(preview, lifetime.signal);
      if (!wasRunning) { if (!lifetime.signal.aborted) close.onClose(); return; }
      const confirmed = await settled.current;
      if (!lifetime.signal.aborted) {
        if (value) setResult(value.result);
        else if (!confirmed) setError("testUncertain");
      }
    } catch {
      // Confirmation may already have finished; only read its result, never retry it.
      const confirmed = await settled.current;
      if (!lifetime.signal.aborted && !confirmed) setError(wasRunning ? "testUncertain" : "testUnavailable");
    }
    if (!lifetime.signal.aborted) { move("done"); refresh(); }
  };
  const successLabel = result && success(result);
  const failed = result?.status === "failed";
  return <McpDialog {...close} onClose={() => { void cancel(); }} onCloseAutoFocus={event => {
    // The editor takes focus during this handoff; keep the original trigger for its close.
    if (editing.current) event.preventDefault();
    else close.onCloseAutoFocus(event);
  }} title={t(m, "testTitle", { name: server.name })} description={t(m, "testOnly")} closeLabel={t(m, phase === "done" ? "close" : "closeTest")} busy={phase === "cancelling"}>
    <div className="mcp-dialog-content">
      {preview && <><p className="mcp-feedback" data-tone="warning">{t(m, preview.risk === "local-program" ? "localRisk" : "networkRisk")}</p><McpTarget target={preview.target} fields={preview.credentialFields} /></>}
      <p>{t(m, "testOnly")}</p>
      {(phase === "preparing" || active) && <p className="mcp-feedback" role="status">{t(m, phase === "preparing" ? "preparing" : phase === "running" ? "running" : "cancelling")}</p>}
      {error && <p className="mcp-feedback" data-tone="error" role="alert">{t(m, error)}</p>}
      {failed && <p className="mcp-feedback" data-tone="error" role="alert">{t(m, "failed")}: {t(m, result.reason === "close" ? "closeFailure" : result.reason)}</p>}
      {successLabel && <p className="mcp-feedback" role="status" data-tone={result.status === "success" ? "success" : undefined}>{t(m, successLabel, result.status === "success" ? { count: result.toolCount } : undefined)}</p>}
    </div>
    <footer className="mcp-dialog-actions">
      <McpIconButton ref={active || (phase === "done" && !failed && result?.status !== "success") ? primary : undefined} label={t(m, phase === "done" ? "done" : "cancelTest")} disabled={phase === "cancelling"} onClick={() => { void cancel(); }}>{phase === "done" ? <Check size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}</McpIconButton>
      {phase === "ready" && <McpIconButton variant="primary" label={t(m, "run")} onClick={confirm}><Play size={16} aria-hidden="true" /></McpIconButton>}
      {phase === "done" && result?.status === "success" && <McpIconButton ref={primary} variant="primary" label={t(m, "viewTools")} onClick={close.onClose}><Wrench size={16} aria-hidden="true" /></McpIconButton>}
      {phase === "done" && failed && <McpIconButton ref={primary} label={t(m, "edit")} onClick={() => { editing.current = true; onEdit(); }}><Pencil size={16} aria-hidden="true" /></McpIconButton>}
    </footer>
  </McpDialog>;
}
