import { BookOpen, ChevronRight, RotateCcw, Trash2, Wrench, X } from "lucide-react";
import type { ComponentType } from "react";
import { executionRoles, type ExecutionMcpReview, type ExecutionMcpSelection, type ExecutionRole, type TaskMcpIssue, type TaskMcpTeamView } from "../../shared/execution-presets";
import type { McpProjectGrantView, McpRoleScope } from "../../shared/mcp-grants";
import type { McpToolScope } from "../../shared/mcp-servers";
import { ApiError } from "../api";
import { useI18n } from "../i18n";
import { executionPresetMessages as execution } from "../i18n/execution-presets.messages";
import { mcpRoleMessages as m } from "../i18n/mcp-role.messages";
import { teamMatrixMessages as matrix } from "../i18n/team-matrix.messages";

const roleNames = { taskLead: "TaskLead", worker: "Worker" } as const;
export type TeamMcp = ExecutionMcpSelection;
export const mcpToolCount = (scope: McpRoleScope) => scope.reduce((count, server) => count + server.toolNames.length, 0);
export const isMcpTeamConflict = (error: unknown) => error instanceof ApiError && error.code === "MCP_SCOPE_UNAVAILABLE";
export const mcpScopeKey = (scope: Pick<McpToolScope, "serverId" | "connectionVersion">) => `${scope.serverId}:${scope.connectionVersion}`;
export const mcpIssueKey = (issue: TaskMcpIssue) => `${issue.role}:${mcpScopeKey(issue)}`;
const namesIn = (scopes: McpRoleScope, key: string) => scopes.find(scope => mcpScopeKey(scope) === key)?.toolNames ?? [];
export const unavailableMcp = (draft: TeamMcp, limit: TeamMcp) => executionRoles.some(role => draft[role].some(scope =>
  scope.toolNames.some(name => !namesIn(limit[role], mcpScopeKey(scope)).includes(name))));
export const sameMcp = (first: TeamMcp, second: TeamMcp) => !unavailableMcp(first, second) && !unavailableMcp(second, first);

/** On explicit reload, retain only local changes over the new baseline; do not replace untouched roles or tools. */
export function rebaseMcp(base: TeamMcp, draft: TeamMcp, latest: TeamMcp): TeamMcp {
  function role(role: ExecutionRole) {
    const result = new Map(latest[role].map(scope => [scope.serverId, scope]));
    const local = new Map(draft[role].map(scope => [scope.serverId, scope]));
    const before = new Map(base[role].map(scope => [scope.serverId, scope]));
    for (const id of new Set([...local.keys(), ...before.keys()])) {
      const old = before.get(id), selected = local.get(id), current = result.get(id);
      if (!selected) {
        if (old && current?.connectionVersion === old.connectionVersion) {
          const toolNames = current.toolNames.filter(name => !old.toolNames.includes(name));
          if (toolNames.length) result.set(id, { ...current, toolNames });
          else result.delete(id);
        }
        continue;
      }
      const prior = old?.connectionVersion === selected.connectionVersion ? old.toolNames : [];
      const added = selected.toolNames.filter(name => !prior.includes(name));
      const removed = prior.filter(name => !selected.toolNames.includes(name));
      if (!added.length && !removed.length) continue;
      if (current && current.connectionVersion !== selected.connectionVersion && !added.length) continue;
      const currentNames = current?.connectionVersion === selected.connectionVersion ? current.toolNames : [];
      const toolNames = [...new Set([...currentNames.filter(name => !removed.includes(name)), ...added])];
      if (toolNames.length) result.set(id, { ...selected, toolNames });
      else result.delete(id);
    }
    return [...result.values()];
  }
  return { taskLead: role("taskLead"), worker: role("worker") };
}

export interface McpRow {
  id: string; key: string; name: string; connectionVersion: number; tools: { name: string; description?: string }[];
}
export type MatrixMcp = {
  limit: TeamMcp; base: TeamMcp; draft: TeamMcp; rows: McpRow[]; onChange(draft: TeamMcp): void;
  proposal?: { loading: boolean; readFailed: boolean; reload(): void };
  hidden?: TaskMcpIssue[]; removeHidden?(key: string): void;
};

function rowsFor(scopes: TeamMcp[], describe: (scope: McpToolScope) => { name: string; tools?: McpRow["tools"] }, hidden: TaskMcpIssue[] = []): McpRow[] {
  const rows = new Map<string, McpRow>();
  for (const scope of [...scopes.flatMap(team => executionRoles.flatMap(role => team[role])), ...hidden.map(issue => ({ ...issue, toolNames: [] }))]) {
    const key = mcpScopeKey(scope);
    const details = describe(scope);
    const row = rows.get(key) ?? { key, id: scope.serverId, connectionVersion: scope.connectionVersion, name: details.name, tools: [] };
    for (const name of scope.toolNames) if (!row.tools.some(tool => tool.name === name)) {
      row.tools.push({ name, description: details.tools?.find(tool => tool.name === name)?.description });
    }
    rows.set(key, row);
  }
  // Put distinct connection versions in separate rows, so a matching name never silently swaps the target.
  const all = [...rows.values()];
  return all.map(row => all.some(peer => peer.id === row.id && peer.key !== row.key)
    ? { ...row, name: `${row.name} · v${row.connectionVersion}` } : row);
}

/** The card is the ceiling. The live catalog only labels or limits reviewed names; it never adds names. */
export function teamMcpReview(review: ExecutionMcpReview, catalog?: McpProjectGrantView) {
  const servers = new Map(catalog?.servers.map(server => [server.id, server]));
  const base = { taskLead: review.taskLead.scopes, worker: review.worker.scopes };
  const allowed = (role: ExecutionRole) => base[role].flatMap(scope => {
    const server = servers.get(scope.serverId);
    const inventory = server?.inventory;
    const grant = catalog?.roles[role].assignments.find(assignment => assignment.serverId === scope.serverId);
    if (!server?.grantable || inventory?.connectionVersion !== scope.connectionVersion || grant?.status !== "available" || grant.connectionVersion !== scope.connectionVersion) return [];
    const names = new Set(inventory.tools.map(tool => tool.name));
    const toolNames = scope.toolNames.filter(name => names.has(name) && grant.toolNames.includes(name));
    return toolNames.length ? [{ ...scope, toolNames }] : [];
  });
  const limit = { taskLead: allowed("taskLead"), worker: allowed("worker") };
  return { base, limit, rows: rowsFor([base], scope => {
    const server = servers.get(scope.serverId);
    return { name: server?.name ?? scope.serverId, tools: server?.inventory?.connectionVersion === scope.connectionVersion ? server?.inventory?.tools : undefined };
  }) };
}

export function taskMcpRows(view: TaskMcpTeamView, draft: TeamMcp, hidden: TaskMcpIssue[]) {
  const servers = new Map(view.servers.map(server => [server.id, server]));
  return rowsFor([view.available, view.mcp, draft], scope => {
    const server = servers.get(scope.serverId);
    return { name: server?.name ?? scope.serverId, tools: server?.connectionVersion === scope.connectionVersion ? server.tools : undefined };
  }, hidden);
}

export type CapabilityView = { selectedOnly: boolean; expanded: Set<string> };
export const newCapabilityView = (): CapabilityView => ({ selectedOnly: false, expanded: new Set() });
export function visibleMcpRows(mcp: MatrixMcp, filter: string, selectedOnly: boolean): McpRow[] {
  return mcp.rows.flatMap(row => {
    const selected = new Set(executionRoles.flatMap(role => namesIn(mcp.draft[role], row.key)));
    const serverMatch = row.name.toLocaleLowerCase().includes(filter) || "mcp".includes(filter);
    const tools = row.tools.filter(tool => (!selectedOnly || selected.has(tool.name)) && (serverMatch ||
      [tool.name, tool.description ?? ""].some(value => value.toLocaleLowerCase().includes(filter))));
    return tools.length || (serverMatch && mcp.hidden?.some(issue => mcpScopeKey(issue) === row.key)) ? [{ ...row, tools }] : [];
  });
}

type IconControl = ComponentType<{ icon: typeof X; label: string; onClick(): void; disabled?: boolean; "aria-expanded"?: boolean }>;
export function CapabilityHeading({ kind, counts, actions }: {
  kind: "skills" | "mcp"; counts: { usable: number; invalid: number }[]; actions?: React.ReactNode;
}) {
  const { t } = useI18n();
  const Icon = kind === "skills" ? BookOpen : Wrench;
  return <div className="ep-skill-grid ep-capability-group">
    <div className="ep-group-title"><Icon size={15} aria-hidden="true" /><h3>{kind === "skills" ? "Skills" : t(matrix, "tools")}</h3>{actions}</div>
    {counts.map(({ usable, invalid }, index) => <div className="ep-capability-count" key={executionRoles[index]}>
      <span>{t(matrix, "usable", { count: usable })}</span>{invalid > 0 && <span className="ep-danger">{t(matrix, "invalidCount", { count: invalid })}</span>}
    </div>)}
  </div>;
}

export function TeamMcpSelection({ mcp, rows, view, onView, filtered, disabled, icon: Icon, recoverFocus }: {
  mcp: MatrixMcp; rows: McpRow[]; view: CapabilityView; onView(view: CapabilityView): void; filtered: boolean; disabled?: boolean; icon: IconControl; recoverFocus(origin: HTMLElement): void;
}) {
  const { t } = useI18n();
  const { base, limit, draft, onChange, proposal, hidden = [] } = mcp;
  const update = (role: ExecutionRole, row: McpRow, toolNames: string[]) => onChange({ ...draft,
    [role]: [...draft[role].filter(scope => mcpScopeKey(scope) !== row.key), ...(toolNames.length ? [{ serverId: row.id, connectionVersion: row.connectionVersion, toolNames }] : [])],
  });
  const otherVersionSelected = (role: ExecutionRole, row: McpRow) => draft[role].some(scope => scope.serverId === row.id && mcpScopeKey(scope) !== row.key) ||
    hidden.some(issue => issue.role === role && issue.serverId === row.id && mcpScopeKey(issue) !== row.key);
  const allowed = (role: ExecutionRole, row: McpRow) => otherVersionSelected(role, row) ? [] : namesIn(limit[role], row.key);
  return <section className="ep-mcp" aria-label={t(m, "teamTitle")}>
    <CapabilityHeading kind="mcp" counts={executionRoles.map(role => {
      const total = mcpToolCount(draft[role]);
      const usable = draft[role].reduce((n, scope) => n + scope.toolNames.filter(name => namesIn(limit[role], mcpScopeKey(scope)).includes(name)).length, 0);
      return { usable, invalid: total - usable + hidden.filter(issue => issue.role === role).reduce((n, issue) => n + (issue.redactedToolCount ?? 0), 0) };
    })} actions={proposal && mcp.rows.length > 0 && !filtered && <Icon icon={RotateCcw} label={t(m, "teamRestore")} disabled={disabled || sameMcp(draft, limit) || proposal.loading || proposal.readFailed} onClick={() => onChange(limit)} />} />
    {proposal?.loading && <p className="ep-hint" role="status">{t(m, "loading")}</p>}
    {proposal?.readFailed && <div className="ep-health" role="alert"><span>{t(m, "readFailed")}</span><Icon icon={RotateCcw} label={t(m, "teamReload")} onClick={proposal.reload} disabled={disabled} /></div>}
    {!mcp.rows.length && !filtered && <p className="ep-blank">{proposal ? t(m, "teamEmpty") : t(matrix, "noGrants")}</p>}
    {rows.map(row => {
      const open = filtered || view.expanded.has(row.key);
      const forServer = hidden.filter(issue => mcpScopeKey(issue) === row.key);
      return <div key={row.key}>
        <div className="ep-skill-grid ep-mcp-server">
          <div className="ep-group-title ep-mcp-name">
            {!filtered && <Icon icon={ChevronRight} label={t(matrix, open ? "collapse" : "expand", { name: row.name })} aria-expanded={open} onClick={() => {
              const expanded = new Set(view.expanded);
              if (open) expanded.delete(row.key); else expanded.add(row.key);
              onView({ ...view, expanded });
            }} />}
            <strong>{row.name}</strong>
          </div>
          {executionRoles.map(role => {
            const selected = namesIn(draft[role], row.key), usable = allowed(role, row);
            const count = selected.filter(name => usable.includes(name)).length;
            const blocked = otherVersionSelected(role, row) && namesIn(limit[role], row.key).length > 0;
            const stale = selected.length > count || forServer.some(issue => issue.role === role) || blocked;
            const mixed = count > 0 && count < usable.length;
            return <label className="ep-cell ep-mcp-tally" key={role} data-invalid={stale || undefined}>
              {!filtered && usable.length > 0 && <input type="checkbox" aria-label={t(matrix, "toggleServer", { role: roleNames[role], name: row.name })}
                ref={node => { if (node) node.indeterminate = mixed; }} checked={count === usable.length} disabled={disabled}
                onChange={event => update(role, row, [...selected.filter(name => !usable.includes(name)), ...(event.currentTarget.checked ? usable : [])])} />}
              <small>{usable.length ? t(m, "counts", { selected: count, total: usable.length }) : t(matrix, blocked ? "removeOldFirst" : stale ? "invalid" : "notGranted")}</small>
            </label>;
          })}
        </div>
        {open && <>
          {row.tools.map(tool => <div key={tool.name} className="ep-skill-grid ep-skill-row ep-mcp-tool">
            <div className="ep-skill"><code>{tool.name}</code>{tool.description && <small>{tool.description}</small>}</div>
            {executionRoles.map(role => {
              const selected = namesIn(draft[role], row.key), checked = selected.includes(tool.name);
              const available = allowed(role, row).includes(tool.name);
              const changed = checked !== namesIn(base[role], row.key).includes(tool.name);
              return <label className="ep-cell" key={role} data-changed={changed || undefined} data-invalid={checked && !available || undefined}>
                {available || checked ? <>
                  <input type="checkbox" aria-label={t(m, "teamToggle", { role: roleNames[role], name: tool.name })} checked={checked} disabled={disabled}
                    aria-invalid={!available || undefined} onChange={event => {
                      update(role, row, event.currentTarget.checked ? [...selected, tool.name] : selected.filter(name => name !== tool.name));
                      recoverFocus(event.currentTarget);
                    }} />
                  {!available ? <small>{t(matrix, "invalid")}</small> : changed && <small>{t(execution, checked ? "added" : "removed")}</small>}
                </> : <small aria-label={t(matrix, "mcpUnavailable", { role: roleNames[role], name: tool.name })}>{changed ? t(execution, "removed") : t(matrix, "notGranted")}</small>}
              </label>;
            })}
          </div>)}
          {forServer.map((issue, index) => <div className="ep-skill-grid ep-skill-row" key={`${mcpIssueKey(issue)}:${issue.code}:${index}`}>
            <span className="ep-skill">{t(matrix, "hiddenTool", { count: issue.redactedToolCount ?? 0 })}</span>
            {executionRoles.map(role => <div className="ep-cell" key={role}>{role === issue.role && <Icon icon={Trash2}
              label={t(matrix, "removeHidden", { role: roleNames[role], name: row.name })} disabled={disabled}
              onClick={() => mcp.removeHidden?.(mcpIssueKey(issue))} />}</div>)}
          </div>)}
        </>}
      </div>;
    })}
  </section>;
}
