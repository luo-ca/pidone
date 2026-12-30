import { useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, LoaderCircle, RotateCcw, SlidersHorizontal, Trash2, Undo2, Unplug } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import type { Role } from "../../shared/contracts";
import type { McpGrantCandidate, McpProjectGrantUpdate, McpProjectGrantView } from "../../shared/mcp-grants";
import { ApiError, mcpGrantsKey, updateMcpGrants, type useMcpGrants } from "../api";
import { useI18n } from "../i18n";
import { mcpRoleMessages as m } from "../i18n/mcp-role.messages";
import { mcpSettingsMessages as split } from "../i18n/mcp-settings.messages";
import { dismissMcpDetailOnEscape, McpCheck, McpIconButton, McpSplit, mcpTestStatus, McpToolList } from "./mcp-split";
import { Button, DialogCloseButton, DialogHeader, isComposingKey, restoreDialogFocus } from "./ui";
import { useToast } from "./toast";

const roleNames = { main: "Main", taskLead: "TaskLead", worker: "Worker" } as const;
type Query = ReturnType<typeof useMcpGrants>;
type Change = McpProjectGrantUpdate["roles"][number]["changes"][number];
type Edit = { name: string; connectionVersion: number; toolNames: string[] };
const sameNames = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(name => b.includes(name));
const grantsById = (view: McpProjectGrantView, role: Role) => new Map(view.roles[role].assignments.map(grant => [grant.serverId, grant]));
const serversById = (view: McpProjectGrantView) => new Map(view.servers.map(server => [server.id, server]));

export function McpRoleSetting({ role, catalog, restoreFocus }: {
  role: Role; catalog: Query;
  restoreFocus(event: Event, opener: HTMLButtonElement, fallback: HTMLButtonElement | null): void;
}) {
  const { t, locale } = useI18n();
  const [picker, setPicker] = useState<{ anchor: HTMLButtonElement; serverId?: string }>();
  const trigger = useRef<HTMLButtonElement>(null);
  const grants = catalog.data?.roles[role].assignments ?? [];
  const servers = catalog.data && serversById(catalog.data);
  const choose = t(m, "choose", { role: roleNames[role] });
  return <div className="mcp-role-setting">
    <div className="ar-group-heading">
      {grants.length ? <strong>{t(m, grants.length === 1 ? "oneServer" : "serverCount", { count: grants.length.toLocaleString(locale) })}</strong>
        : !catalog.isError && <span role={catalog.data ? undefined : "status"}>{t(m, catalog.data ? "noAssignment" : "loading")}</span>}
      {catalog.isError && !grants.length && <span role="alert">{t(m, "readFailed")}</span>}
      <McpIconButton ref={trigger} label={choose} data-tooltip={undefined} data-action-hint={choose} aria-haspopup="dialog" onClick={e => setPicker({ anchor: e.currentTarget })}>
        <SlidersHorizontal size={16} aria-hidden="true" />
      </McpIconButton>
    </div>
    {catalog.isError && grants.length > 0 && <p role="alert">{t(m, "readFailed")}</p>}
    {!!grants.length && <ul className="mcp-role-services" role="list">
      {grants.map(grant => {
        const server = servers?.get(grant.serverId);
        const label = server?.name ?? grant.serverId;
        const counts = grant.status === "available" && server?.inventory
          ? t(m, "counts", { selected: grant.toolNames.length, total: server.inventory.tools.length }) : t(m, "unavailable");
        const staleTools = grant.status === "available" && grant.unavailableToolCount > 0
          ? t(m, "unavailableCount", { count: grant.unavailableToolCount }) : undefined;
        return <li key={grant.serverId}>
          <Button className="ar-overview-item" data-action-hint={staleTools ? `${label} · ${staleTools}` : label} aria-description={staleTools}
            aria-haspopup="dialog" onClick={e => setPicker({ anchor: e.currentTarget, serverId: grant.serverId })}>
            <span className="ar-overview-name">{label}</span><small>{counts}</small>
          </Button>
        </li>;
      })}
    </ul>}
    {picker && <RolePicker role={role} catalog={catalog} initialServerId={picker.serverId} onClose={() => setPicker(undefined)}
      onCloseAutoFocus={event => restoreFocus(event, picker.anchor, trigger.current)} />}
  </div>;
}

function RolePicker({ role, catalog, initialServerId, onClose, onCloseAutoFocus }: {
  role: Role; catalog: Query; initialServerId?: string; onClose(): void; onCloseAutoFocus(event: Event): void;
}) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [selectedId, setSelected] = useState(initialServerId);
  const [reading, setReading] = useState(!!initialServerId);
  const close = useRef(false);
  useLayoutEffect(() => {
    // Handle Escape in the picker before the parent settings dismissal listener.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(event.target instanceof Node) || !root.current?.contains(event.target)) return;
      if (isComposingKey(event) || close.current) { event.preventDefault(); return; }
      if (!dismissMcpDetailOnEscape(event, root.current)) { event.preventDefault(); onClose(); }
    };
    window.addEventListener("keydown", dismiss, true);
    return () => window.removeEventListener("keydown", dismiss, true);
  }, [onClose]);
  return <Dialog.Root open onOpenChange={open => { if (!open && !close.current) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="sheet-overlay mcp-modal-overlay" />
      <Dialog.Content ref={root} className="mcp-dialog mcp-role-dialog" onCloseAutoFocus={onCloseAutoFocus}
        onOpenAutoFocus={event => {
          const entry = [...(root.current?.querySelectorAll<HTMLElement>("[data-mcp-back], input[type=search]") ?? [])].find(el => el.getClientRects().length);
          if (entry) { event.preventDefault(); entry.focus({ preventScroll: true }); }
        }}>
        <DialogHeader title={<Dialog.Title>{roleNames[role]} · MCP</Dialog.Title>}>
          <Dialog.Close asChild><DialogCloseButton label={t(split, "cancel")} /></Dialog.Close>
        </DialogHeader>
        <Dialog.Description className="mcp-caption mcp-role-description">{t(m, "hint")} {t(m, "scope")}</Dialog.Description>
        {catalog.data ? <RoleDraft role={role} catalog={catalog} initial={catalog.data} selectedId={selectedId} reading={reading}
          onInspect={id => { setSelected(id); setReading(true); }} onBack={() => setReading(false)} onClose={onClose} writing={close} />
          : <div className="mcp-role-picker">{catalog.isError ? <div role="alert" className="mcp-feedback mcp-reload" data-tone="error">
            {t(m, "readFailed")}<McpIconButton label={t(split, "reload")} disabled={catalog.isFetching} onClick={() => { void catalog.refetch(); }}><RotateCcw size={16} aria-hidden="true" /></McpIconButton>
          </div> : <p role="status" className="mcp-note">{t(m, "loading")}</p>}</div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function RoleDraft({ role, catalog, initial, selectedId, reading, onInspect, onBack, onClose, writing }: {
  role: Role; catalog: Query; initial: McpProjectGrantView; selectedId?: string; reading: boolean;
  onInspect(id: string): void; onBack(): void; onClose(): void; writing: { current: boolean };
}) {
  const { t } = useI18n();
  const cache = useQueryClient(), toast = useToast();
  const [base, setBase] = useState(initial);
  const [edits, setEdits] = useState(new Map<string, Edit>());
  const [failure, setFailure] = useState<"conflict" | "saveFailed" | "readFailed">();
  const [reviewed, setReviewed] = useState(false);
  const [saving, setSaving] = useState(false);
  const pickerBody = useRef<HTMLDivElement>(null);
  const reloading = useRef(false);
  const current = catalog.data ?? base;
  const servers = serversById(current);
  const baselineServers = serversById(base);
  const grants = grantsById(base, role);
  const currentGrants = grantsById(current, role);
  const rows: { id: string; name: string; candidate?: McpGrantCandidate }[] = current.servers.map(server => ({ id: server.id, name: server.name, candidate: server }));
  for (const id of new Set([...grants.keys(), ...currentGrants.keys(), ...edits.keys()])) {
    if (!servers.has(id)) rows.push({ id, name: edits.get(id)?.name ?? baselineServers.get(id)?.name ?? id });
  }
  const version = base.roles[role].version;
  const stale = current.roles[role].version !== version || [...edits.keys()].some(id => baselineServers.get(id)?.version !== servers.get(id)?.version);

  function changeFor(id: string, edit: Edit): Change | "invalid" | undefined {
    const prior = grants.get(id);
    const server = servers.get(id);
    if (!edit.toolNames.length) return prior && { action: "remove", serverId: id };
    if (server?.connectionVersion !== edit.connectionVersion) return "invalid";
    if (prior?.connectionVersion === edit.connectionVersion && edit.toolNames.every(name => prior.toolNames.includes(name))) {
      const removed = prior.toolNames.filter(name => !edit.toolNames.includes(name));
      if (!removed.length && !prior.unavailableToolCount) return;
      // A successful current inventory lets us replace a stale entry exactly.
      // Otherwise the API only permits removal of known names (or the whole grant).
      if (!server?.grantable || !prior.unavailableToolCount)
        return removed.length ? { action: "remove", serverId: id, toolNames: removed } : undefined;
    }
    if (!server?.grantable || !server.inventory || !edit.toolNames.every(name => server.inventory!.tools.some(tool => tool.name === name))) return "invalid";
    return { action: "set", serverId: id, connectionVersion: server.connectionVersion, expectedServerVersion: server.version,
      inventoryVersion: server.inventory.version, toolNames: edit.toolNames };
  }
  const changes = [...edits].map(([id, edit]) => changeFor(id, edit));
  const allowedChanges = changes.filter((change): change is Change => !!change && change !== "invalid");
  const conflict = failure ?? (stale ? "conflict" : undefined);
  const comparison = stale || !!failure || reviewed;
  const draftCount = rows.map(({ id, candidate }) => {
    const chosen = edits.get(id) ?? grants.get(id);
    return chosen && candidate?.enabled && chosen.connectionVersion === candidate.inventory?.connectionVersion
      ? candidate.inventory.tools.filter(tool => chosen.toolNames.includes(tool.name)).length : 0;
  });

  const edit = (id: string, value: Edit | undefined) => {
    if (writing.current) return;
    setEdits(before => {
      const next = new Map(before);
      if (value) next.set(id, value); else next.delete(id);
      return next;
    });
  };
  const reload = async () => {
    if (reloading.current || writing.current) return;
    reloading.current = true;
    try {
      const result = await catalog.refetch({ cancelRefetch: false });
      if (result.isError || !result.data) { setFailure("readFailed"); return; }
      setBase(result.data); setFailure(undefined); setReviewed(true);
      requestAnimationFrame(() => {
        const body = pickerBody.current;
        const dialog = body?.closest('[role="dialog"]');
        [...(body?.querySelectorAll<HTMLElement>("[data-mcp-back], [data-mcp-search]") ?? [])].some(target => {
          if (target.getClientRects().length && dialog === document.activeElement) {
            target.focus({ preventScroll: true });
            return true;
          }
          return restoreDialogFocus(target);
        });
      });
    } finally { reloading.current = false; }
  };
  const save = async () => {
    if (writing.current || reloading.current || conflict || changes.includes("invalid") || !allowedChanges.length) return;
    writing.current = true; setSaving(true);
    try {
      await updateMcpGrants({ roles: [{ role, expectedVersion: version, changes: allowedChanges }] });
      await cache.invalidateQueries({ queryKey: mcpGrantsKey });
      // The parent shows counts, not the exact tools. A whole-server removal is visible there.
      if (allowedChanges.some(change => change.action === "set" || change.toolNames?.length)) toast(t(m, "saved", { role: roleNames[role] }));
      onClose();
    } catch (error) {
      setFailure(error instanceof ApiError && ["MCP_GRANT_VERSION_CONFLICT", "MCP_SCOPE_UNAVAILABLE"].includes(error.code ?? "") ? "conflict" : "saveFailed");
      void cache.invalidateQueries({ queryKey: mcpGrantsKey });
    } finally { writing.current = false; setSaving(false); }
  };

  const items = rows.map(row => ({ ...row, enabled: row.candidate?.enabled ?? false, type: row.candidate?.type,
    lastTest: row.candidate?.lastTest ?? null, inventory: row.candidate?.inventory ?? null }));
  type Item = typeof items[number];
  const summary = ({ id, candidate, inventory, enabled, lastTest }: Item) => {
    if (!candidate) return t(m, "unavailable");
    if (candidate.grantable && inventory) {
      const edit = edits.get(id), grant = grants.get(id);
      const names = edit ? edit.connectionVersion === candidate.connectionVersion ? edit.toolNames : [] : grant?.connectionVersion === candidate.connectionVersion ? grant.toolNames : [];
      return t(split, "selectedCount", { selected: inventory.tools.filter(tool => names.includes(tool.name)).length, count: inventory.tools.length });
    }
    return t(split, enabled ? mcpTestStatus(lastTest) : "off");
  };
  const control = ({ id, name, candidate, inventory }: Item, detail = false) => {
    const prior = grants.get(id);
    const draft = edits.get(id);
    const names = draft ?? prior;
    const sameTarget = !!names && names.connectionVersion === candidate?.connectionVersion;
    const total = inventory?.tools.length ?? 0;
    const selected = sameTarget ? inventory?.tools.filter(tool => names.toolNames.includes(tool.name)).length ?? 0 : 0;
    return <McpCheck label={detail ? t(m, "selectAll") : t(split, "selectServer", { name })} checked={total > 0 && selected === total} mixed={selected > 0 && selected < total}
      disabled={saving || !candidate?.grantable || (draft !== undefined && !sameTarget && !!draft.toolNames.length)} onChange={event => edit(id, {
        name, connectionVersion: candidate!.connectionVersion, toolNames: event.target.checked ? inventory!.tools.map(tool => tool.name) : [],
      })} />;
  };
  return <>
    <div className="mcp-role-picker" ref={pickerBody}>
      {conflict && <div className="mcp-feedback mcp-reload" role="alert" data-tone="warning"><span>{t(m, conflict)}</span>
        <McpIconButton label={t(split, "reload")} aria-disabled={saving || catalog.isFetching} onClick={() => { void reload(); }}><RotateCcw size={16} aria-hidden="true" /></McpIconButton>
      </div>}
      {!conflict && reviewed && <p role="status" className="mcp-feedback">{t(m, "reviewed")}</p>}
      <McpSplit servers={items} selectedId={selectedId} reading={reading} onInspect={onInspect} onBack={onBack} rowControl={control} rowSummary={summary}
        empty={<><Unplug size={22} aria-hidden="true" /><p>{t(m, "empty")}</p></>} detail={row => {
          const { id, name, candidate, inventory } = row;
          const prior = grants.get(id), actual = currentGrants.get(id), draft = edits.get(id);
          const desired = draft ?? prior;
          const sameTarget = !!candidate && candidate.connectionVersion === desired?.connectionVersion;
          const names = sameTarget ? desired?.toolNames ?? [] : [];
          const available = inventory?.tools.map(tool => tool.name) ?? [];
          const missing = draft?.toolNames.filter(tool => !sameTarget || !available.includes(tool)) ?? [];
          const invalid = draft && changeFor(id, draft) === "invalid";
          return <>
            <div className="mcp-role-detail-tools">{control(row, true)}<span>{summary(row)}</span>
              {prior && (prior.status !== "available" || prior.unavailableToolCount > 0 || !candidate?.grantable) && <McpIconButton label={t(m, "remove", { name })}
                disabled={saving || (draft !== undefined && !draft.toolNames.length)} onClick={() => edit(id, { name, connectionVersion: prior.connectionVersion, toolNames: [] })}><Trash2 size={16} aria-hidden="true" /></McpIconButton>}
              {draft && <McpIconButton label={t(m, "discard", { name })} disabled={saving} onClick={() => edit(id, undefined)}><Undo2 size={16} aria-hidden="true" /></McpIconButton>}
            </div>
            {!candidate && <p className="mcp-note">{t(m, "deleted")}</p>}
            {candidate && prior && prior.connectionVersion !== candidate.connectionVersion && <p className="mcp-note">{t(m, "changed")}</p>}
            {candidate && !candidate.enabled && <p className="mcp-note">{t(split, "disabledHelp")}</p>}
            {candidate?.enabled && !candidate.grantable && <p className="mcp-note">{t(m, "notReady")}</p>}
            {!!prior?.unavailableToolCount && <p className="mcp-note">{t(m, "unavailableCount", { count: prior.unavailableToolCount })}</p>}
            {comparison && draft && !sameNames(draft.toolNames, actual?.toolNames ?? []) && <p className="mcp-note">{actual?.toolNames.length ? t(m, "currentTools", { names: actual.toolNames.join(", ") }) : t(m, "noCurrentTools")}</p>}
            {invalid && <p className="mcp-feedback" data-tone="warning">{t(m, "staleEdit")}</p>}
            {missing.length > 0 && <ul className="mcp-tools">{missing.map(tool => <li key={tool}>
              <McpCheck label={t(m, "toolRemove", { name: tool })} checked disabled={saving} onChange={() => draft && edit(id, { ...draft, toolNames: draft.toolNames.filter(value => value !== tool) })} /><span><code>{tool}</code><small>{t(m, "unavailable")}</small></span>
            </li>)}</ul>}
            {inventory && <McpToolList tools={inventory.tools} checked={names} toolDisabled={tool => saving || (!candidate?.grantable && !names.includes(tool)) || (!!draft?.toolNames.length && !sameTarget)}
              onToolChange={(tool, checked) => edit(id, { name, connectionVersion: candidate!.connectionVersion,
                toolNames: checked ? [...names, tool] : (draft?.toolNames ?? names).filter(value => value !== tool) })} />}
          </>;
        }} />
    </div>
    <footer className="mcp-dialog-actions mcp-role-footer">
      <span role="status">{saving ? t(m, "saving") : t(m, "selection", { servers: draftCount.filter(Boolean).length, tools: draftCount.reduce((count, size) => count + size, 0) })}</span>
      <McpIconButton label={t(m, "restore")} disabled={saving || !edits.size} onClick={() => setEdits(new Map())}><RotateCcw size={16} aria-hidden="true" /></McpIconButton>
      <McpIconButton label={t(m, "save")} variant="primary" aria-disabled={saving || !!conflict || changes.includes("invalid") || !allowedChanges.length} aria-busy={saving} onClick={() => { void save(); }}>
        {saving ? <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
      </McpIconButton>
    </footer>
  </>;
}
