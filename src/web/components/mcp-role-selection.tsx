import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, RotateCcw, X } from "lucide-react";
import type { ExecutionMcpReview, ExecutionRole, ExecutionTeam } from "../../shared/execution-presets";
import { executionRoles } from "../../shared/execution-presets";
import type { McpProjectGrantView, McpRoleScope } from "../../shared/mcp-grants";
import { ApiError } from "../api";
import { useI18n } from "../i18n";
import { mcpRoleMessages as m } from "../i18n/mcp-role.messages";
import { mcpSettingsMessages as split } from "../i18n/mcp-settings.messages";
import { McpCheck, McpIconButton } from "./mcp-split";

const roleNames = { taskLead: "TaskLead", worker: "Worker" } as const;
const narrow = "(max-width:580px)";
export type TeamMcp = NonNullable<ExecutionTeam["mcp"]>;
export const mcpToolCount = (scope: McpRoleScope) => scope.reduce((count, server) => count + server.toolNames.length, 0);
export const isMcpTeamConflict = (error: unknown) => error instanceof ApiError && ["MCP_SCOPE_UNAVAILABLE", "MCP_GRANT_VERSION_CONFLICT"].includes(error.code ?? "");

/** The card is the ceiling. The live catalog only labels or limits reviewed names; it never adds names. */
export function teamMcpReview(review: ExecutionMcpReview, catalog?: McpProjectGrantView) {
  const servers = new Map(catalog?.servers.map(server => [server.id, server]));
  const changed = (role: ExecutionRole) => catalog !== undefined && catalog.roles[role].version !== review[role].version;
  const allowed = (role: ExecutionRole) => review[role].scopes.flatMap(scope => {
    if (!catalog) return [scope];
    const server = servers.get(scope.serverId);
    const inventory = server?.inventory;
    const grant = catalog.roles[role].assignments.find(assignment => assignment.serverId === scope.serverId);
    if (changed(role) || !server?.enabled || inventory?.connectionVersion !== scope.connectionVersion || grant?.status !== "available" || grant.connectionVersion !== scope.connectionVersion) return [];
    const names = new Set(inventory.tools.map(tool => tool.name));
    const toolNames = scope.toolNames.filter(name => names.has(name) && grant.toolNames.includes(name));
    return toolNames.length ? [{ ...scope, toolNames }] : [];
  });
  const limit = { taskLead: allowed("taskLead"), worker: allowed("worker") };
  const invalid = (draft: TeamMcp) => executionRoles.some(role => draft[role].some(selected => {
    const effective = limit[role].find(scope => scope.serverId === selected.serverId && scope.connectionVersion === selected.connectionVersion);
    return selected.toolNames.some(name => !effective?.toolNames.includes(name));
  }));
  const ids = new Set(executionRoles.flatMap(role => review[role].scopes.map(scope => scope.serverId)));
  return { limit, invalid, changed, rows: [...ids].map(id => {
    const server = servers.get(id);
    const tools = new Set(executionRoles.flatMap(role => review[role].scopes.find(scope => scope.serverId === id)?.toolNames ?? []));
    const descriptions = new Map(server?.inventory?.connectionVersion && executionRoles.some(role => review[role].scopes.some(scope =>
      scope.serverId === id && scope.connectionVersion === server.inventory?.connectionVersion)) ? server.inventory.tools.map(tool => [tool.name, tool.description]) : []);
    return { id, name: server?.name ?? id, tools: [...tools].map(name => ({ name, description: descriptions.get(name) })) };
  }) };
}

export function TeamMcpSelection({ review, draft, onChange, inspectedId, onInspect, availability, unavailable, disabled }: {
  review: ExecutionMcpReview; draft: TeamMcp; onChange(draft: TeamMcp): void;
  inspectedId?: string; onInspect(id: string | undefined, origin?: HTMLButtonElement): void;
  availability: ReturnType<typeof teamMcpReview>; unavailable: boolean; disabled: boolean;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const back = useRef<HTMLButtonElement>(null);
  const { rows, limit, invalid, changed } = availability;
  const current = rows.find(row => row.id === inspectedId);
  useLayoutEffect(() => { if (current) back.current?.focus({ preventScroll: true }); }, [current?.id]);

  function update(role: ExecutionRole, id: string, names: string[]) {
    if (disabled) return;
    const scope = review[role].scopes.find(scope => scope.serverId === id);
    if (!scope) return;
    const next = new Set(names);
    const toolNames = scope.toolNames.filter(name => next.has(name));
    const others = draft[role].filter(entry => entry.serverId !== id);
    onChange({ ...draft, [role]: toolNames.length ? [...others, { ...scope, toolNames }] : others });
  }
  const toolRow = (id: string, tool: { name: string; description?: string }) => <div className="ep-skill-grid mcp-team-row mcp-team-tool" key={tool.name}>
    <span><code>{tool.name}</code>{tool.description && <small>{tool.description}</small>}</span>
    {executionRoles.map(role => {
      const current = draft[role].find(scope => scope.serverId === id)?.toolNames ?? [];
      const checked = current.includes(tool.name);
      const available = limit[role].some(scope => scope.serverId === id && scope.toolNames.includes(tool.name));
      const label = { role: roleNames[role], name: tool.name };
      return <div className="mcp-team-cell" key={role} data-stale={checked && !available || undefined}>
        {!checked && !available ? <Unavailable role={role} name={tool.name} /> : <McpCheck label={t(m, "teamToggle", label)} checked={checked} disabled={disabled}
          aria-invalid={!available || undefined} onChange={e => update(role, id, e.target.checked ? [...current, tool.name] : current.filter(name => name !== tool.name))} />}
      </div>;
    })}
  </div>;
  const columns = <div className="ep-skill-grid mcp-team-columns" aria-hidden="true"><span>{t(split, "servers")}</span><span>TaskLead</span><span>Worker</span></div>;
  return <section className={`mcp-team${current ? " mcp-team-inspected" : ""}`} aria-label={t(m, "teamTitle")}>
    <div className="mcp-team-overview" hidden={!!current}>
      <div className="ep-subhead"><h3>{t(m, "teamTitle")}</h3>
        {rows.length > 0 && <McpIconButton label={t(m, "teamRestore")} disabled={disabled} onClick={() => onChange(limit)}><RotateCcw size={16} aria-hidden="true" /></McpIconButton>}
      </div>
      <p className="mcp-caption">{t(m, "teamHint")}</p>
      {unavailable && rows.length > 0 && <p className="mcp-note" role="status">{t(m, "teamCatalogFailed")}</p>}
      {executionRoles.filter(role => changed(role) && draft[role].length > 0).map(role => <div key={role} className="mcp-feedback mcp-reload" role="alert" data-tone="warning">
        <span>{t(m, "teamStaleRole", { role: roleNames[role] })}</span><McpIconButton label={t(m, "teamClear", { role: roleNames[role] })} disabled={disabled} onClick={() => onChange({ ...draft, [role]: [] })}><X size={16} aria-hidden="true" /></McpIconButton>
      </div>)}
      {invalid(draft) && <p className="mcp-caption">{t(m, "teamStaleTool")}</p>}
      {!rows.length && <p className="mcp-note mcp-team-empty">{t(m, "teamEmpty")}</p>}
      {!!rows.length && columns}
      {rows.map(({ id, name, tools }) => {
        const open = expanded.has(id);
        const Chevron = open ? ChevronDown : ChevronRight;
        return <div key={id}>
          <div className="ep-skill-grid mcp-team-row">
            <button type="button" className="mcp-team-server" title={name} aria-expanded={open} onClick={e => {
              if (window.matchMedia(narrow).matches) { onInspect(id, e.currentTarget); return; }
              setExpanded(before => { const next = new Set(before); if (next.has(id)) next.delete(id); else next.add(id); return next; });
            }}><Chevron size={16} aria-hidden="true" /><strong>{name}</strong></button>
            {executionRoles.map(role => {
              const selected = draft[role].find(scope => scope.serverId === id)?.toolNames ?? [];
              const available = limit[role].find(scope => scope.serverId === id)?.toolNames ?? [];
              const stale = selected.some(tool => !available.includes(tool));
              return <div key={role} className="mcp-team-cell" data-stale={stale || undefined}>
                {!available.length && !selected.length ? <Unavailable role={role} name={name} /> : <>
                  <McpCheck label={t(m, "teamToggle", { role: roleNames[role], name })} checked={selected.length >= available.length && selected.length > 0}
                    mixed={selected.length > 0 && selected.length < available.length} aria-invalid={stale || undefined}
                    disabled={disabled} onChange={e => update(role, id, e.target.checked ? available : [])} />
                  <small>{t(m, "counts", { selected: selected.length, total: available.length })}</small>
                </>}
              </div>;
            })}
          </div>
          {open && <div className="mcp-team-inline">{tools.map(tool => toolRow(id, tool))}</div>}
        </div>;
      })}
    </div>
    {current && <div className="mcp-team-detail" key={current.id}>
      <header><McpIconButton ref={back} label={t(split, "back")} onClick={() => onInspect(undefined)}><ArrowLeft size={16} aria-hidden="true" /></McpIconButton><h3>{current.name}</h3></header>
      <div className="mcp-team-detail-scroll">{columns}{current.tools.map(tool => toolRow(current.id, tool))}</div>
    </div>}
  </section>;
}

function Unavailable({ role, name }: { role: ExecutionRole; name: string }) {
  const { t } = useI18n();
  return <><span aria-hidden="true">—</span><span className="sr-only">{t(m, "teamUnavailable", { role: roleNames[role], name })}</span></>;
}
