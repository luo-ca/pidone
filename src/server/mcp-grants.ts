import { chmodSync, closeSync, lstatSync, openSync, realpathSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import { roleSchema, type Role } from "../shared/contracts.js";
import { executionRoles, type ExecutionMcpReview, type ExecutionMcpSelection, type ExecutionRole,
  type TaskMcpIssue, type TaskMcpIssueCode, type TaskMcpTeamState, type TaskMcpTeamView } from "../shared/execution-presets.js";
import {
  mcpProjectGrantUpdateSchema, mcpRoleScopeSchema, type McpGrantCandidate, type McpProjectGrantUpdate,
  type McpProjectGrantView, type McpRoleGrantSnapshot, type McpRoleScope, type McpStoredGrantView,
} from "../shared/mcp-grants.js";
import { mcpVersionSchema, type McpToolScope } from "../shared/mcp-servers.js";
import type { McpLibrary, McpLibraryChange } from "./mcp-library.js";
import { AppError } from "./store.js";
import { intersectMcpScope } from "./task-mcp-admission.js";

export class TaskMcpSelectionError extends AppError {
  constructor(readonly issues: TaskMcpIssue[]) {
    const first = issues[0];
    super(409, "MCP_SCOPE_UNAVAILABLE", first
      ? `${first.role} · ${first.serverId}：MCP 选择已失效或超出授权范围，请重新核对工具`
      : "MCP 选择已失效或超出授权范围，请重新核对工具");
  }
}

const unavailable = () => new AppError(503, "MCP_GRANTS_UNAVAILABLE", "无法读取或保存项目 MCP 授权，请检查受管项目数据目录");
const invalid = () => new AppError(400, "MCP_GRANTS_INVALID_INPUT", "项目 MCP 授权请求格式无效");
const versionConflict = () => new AppError(409, "MCP_GRANT_VERSION_CONFLICT", "项目角色的 MCP 授权已变化，请重新读取并核对");
const catalogConflict = () => new AppError(409, "MCP_SCOPE_UNAVAILABLE", "MCP 服务器或工具清单已变化，请重新核对可用工具");
const scopeConflict = (role: Role) => new AppError(409, "MCP_SCOPE_UNAVAILABLE", `${role} 的 MCP 工具已失效或超出已核对的授权范围`);
const storedRoleSchema = z.strictObject({ version: mcpVersionSchema, scopes: mcpRoleScopeSchema });
type Roles = Record<Role, McpRoleGrantSnapshot>;
type Catalog = Map<string, { candidate: McpGrantCandidate; safeTarget: boolean }>;

export type McpGrantInvalidation = { source: "project"; roles: readonly Role[] } | { source: "library" } & McpLibraryChange;
type ProjectListener = (roles: readonly Role[]) => void;
const projectSubscribers = new Map<string, Set<ProjectListener>>();

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid();
  return parsed.data;
}
function defaultRole(): McpRoleGrantSnapshot { return { version: 1, scopes: [] }; }
function defaults(): Roles { return { main: defaultRole(), taskLead: defaultRole(), worker: defaultRole() }; }
function reviewedInventory(server: McpGrantCandidate | undefined, version: number) {
  const inventory = server?.inventory;
  return server?.connectionVersion === version && inventory?.connectionVersion === version ? inventory : null;
}
function storedView(scope: McpToolScope, server: McpGrantCandidate | undefined): McpStoredGrantView {
  const inventory = reviewedInventory(server, scope.connectionVersion);
  const names = new Set(inventory?.tools.map(tool => tool.name));
  const toolNames = scope.toolNames.filter(name => names.has(name));
  const status = !server ? "deleted" : server.connectionVersion !== scope.connectionVersion ? "target-changed" :
    !server.enabled ? "disabled" : toolNames.length ? "available" : "inventory-unavailable";
  return { ...scope, toolNames, unavailableToolCount: scope.toolNames.length - toolNames.length, status };
}

/** Bound to one admitted project's managed dataDir and the service-owned library. No I/O on construction. */
export class McpGrantAuthority {
  readonly path: string;
  private db?: Database.Database;
  private closed = false;
  private readonly stops = new Set<() => void>();
  constructor(dataDir: string, private readonly library: McpLibrary) {
    this.path = resolve(dataDir, "mcp-grants.sqlite");
  }

  close(): void {
    this.closed = true;
    for (const stop of this.stops) stop();
    this.db?.close();
    this.db = undefined;
  }

  private guard<T>(run: () => T): T {
    if (this.closed) throw unavailable();
    try { return run(); }
    catch (error) { if (error instanceof AppError) throw error; throw unavailable(); }
  }

  private database(write: boolean): Database.Database | undefined {
    if (this.db) return this.db;
    const dir = dirname(this.path);
    // The project owner must prepare the data directory. Never create a repository or follow a linked project directory.
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (!info && !write) return;
    if (!info?.isDirectory() || relative(dir, realpathSync.native(dir))) throw unavailable();
    const file = lstatSync(this.path, { throwIfNoEntry: false });
    if (!file && !write) return;
    if (!file) {
      try { closeSync(openSync(this.path, "wx", 0o600)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    const checked = lstatSync(this.path);
    if (!checked.isFile() || checked.nlink !== 1) throw unavailable();
    chmodSync(this.path, 0o600);
    const db = new Database(this.path, { fileMustExist: true, timeout: 1000 });
    try {
      db.exec("CREATE TABLE IF NOT EXISTS mcp_role_grants (role TEXT PRIMARY KEY, value TEXT NOT NULL)");
      return (this.db = db);
    } catch (error) { db.close(); throw error; }
  }

  private roles(db = this.database(false)): Roles {
    const roles = defaults();
    if (!db) return roles;
    for (const row of db.prepare("SELECT role, value FROM mcp_role_grants").all() as { role: string; value: string }[]) {
      roles[roleSchema.parse(row.role)] = storedRoleSchema.parse(JSON.parse(row.value));
    }
    return roles;
  }

  private role(role: Role): McpRoleGrantSnapshot {
    const db = this.database(false);
    const row = db?.prepare("SELECT value FROM mcp_role_grants WHERE role = ?").get(role) as { value: string } | undefined;
    return row ? storedRoleSchema.parse(JSON.parse(row.value)) : defaultRole();
  }

  private catalog(): Catalog {
    return new Map(this.library.list().map(({ id, name, enabled, version, connectionVersion, type, lastTest, inventory, target }) =>
      [id, { safeTarget: !!target, candidate: { id, name, enabled, version, connectionVersion, type, lastTest, inventory,
        grantable: enabled && !!target && lastTest?.status === "success" && inventory?.connectionVersion === connectionVersion && !!inventory.tools.length } }]));
  }

  /** Safe settings projection, with removable stale references but no target, credential fields or connection records. */
  view(): McpProjectGrantView {
    return this.guard(() => {
      const roles = this.roles();
      const catalog = this.catalog();
      const view = ({ version, scopes }: McpRoleGrantSnapshot) => ({
        version, assignments: scopes.map(scope => {
          const entry = catalog.get(scope.serverId);
          return storedView(scope, entry && { ...entry.candidate, inventory: entry.safeTarget ? entry.candidate.inventory : null });
        }),
      });
      return { servers: [...catalog.values()].map(({ candidate }) => candidate),
        roles: { main: view(roles.main), taskLead: view(roles.taskLead), worker: view(roles.worker) } };
    });
  }

  /** Main read-only status: do not include inventory tool names/descriptions for ungranted entries. */
  status() {
    const { servers, roles } = this.view();
    return { servers: servers.map(({ inventory, ...entry }) => ({ ...entry, inventoryVersion: inventory?.version ?? null,
      toolCount: inventory?.tools.length ?? null })), roles };
  }

  /** Atomically patch only listed roles and servers. A set requires a current successful, reviewed inventory.
   * Remove only subtracts existing names, including references to disabled, replaced or deleted targets.
   * The service root lock excludes another PiDone writer; no await separates library checks from the project commit.
   */
  update(input: unknown): Record<Role, number> {
    const { roles } = parse(mcpProjectGrantUpdateSchema, input);
    const versions = this.guard(() => {
      const db = this.database(true)!;
      return db.transaction(() => {
        const current = this.roles(db);
        if (roles.some(({ role, expectedVersion }) => current[role].version !== expectedVersion)) throw versionConflict();
        const put = db.prepare("INSERT INTO mcp_role_grants VALUES (?, ?) ON CONFLICT(role) DO UPDATE SET value = excluded.value");
        for (const update of roles) {
          const next = this.apply(current[update.role], update.changes);
          current[update.role] = next;
          put.run(update.role, JSON.stringify(next));
        }
        return { main: current.main.version, taskLead: current.taskLead.version, worker: current.worker.version };
      }).immediate();
    });
    for (const listener of [...(projectSubscribers.get(this.path) ?? [])]) {
      try { listener(roles.map(({ role }) => role)); } catch { /* notification cannot undo a durable commit */ }
    }
    return versions;
  }

  private apply(current: McpRoleGrantSnapshot, changes: McpProjectGrantUpdate["roles"][number]["changes"]): McpRoleGrantSnapshot {
    const scopes = new Map(current.scopes.map(scope => [scope.serverId, scope]));
    for (const change of changes) {
      if (change.action === "remove") {
        const previous = scopes.get(change.serverId);
        if (!previous || change.toolNames?.some(name => !previous.toolNames.includes(name))) throw catalogConflict();
        const removed = new Set(change.toolNames);
        const toolNames = change.toolNames ? previous.toolNames.filter(name => !removed.has(name)) : [];
        if (toolNames.length) scopes.set(change.serverId, { ...previous, toolNames });
        else scopes.delete(change.serverId);
      } else {
        const { action: _action, expectedServerVersion, ...grant } = change;
        try {
          if (this.library.detail(grant.serverId).version !== expectedServerVersion) throw catalogConflict();
        } catch (error) {
          if (error instanceof AppError && error.code === "MCP_SERVER_NOT_FOUND") throw catalogConflict();
          throw error;
        }
        scopes.set(grant.serverId, this.library.validateGrant(grant));
      }
    }
    return parse(storedRoleSchema, { version: current.version + 1, scopes: [...scopes.values()] });
  }

  /** Current effective permissions for Main intake or displaying a fresh proposal; never use these as a Task fallback. */
  snapshot(role: Role): McpRoleGrantSnapshot {
    return this.guard(() => {
      const { version, scopes } = this.role(role);
      return { version, scopes: this.filter(scopes) };
    });
  }

  /** Check a submitted reduction against the server-held proposal snapshot and current grant state.
   * Persist only the returned scopes; the write/draft revision does not belong in task snapshots.
   */
  validateSnapshot(role: Role, input: unknown, reviewed: McpRoleGrantSnapshot): McpRoleScope {
    const requested = parse(mcpRoleScopeSchema, input);
    const current = this.snapshot(role);
    if (reviewed.version !== current.version) throw versionConflict();
    if (!containsScope(reviewed.scopes, requested) || !containsScope(current.scopes, requested)) throw scopeConflict(role);
    return requested;
  }

  /** New proposals contain only choices a user can still make, not the entire previous test inventory. */
  taskReview(): ExecutionMcpReview {
    return this.guard(() => {
      const catalog = this.catalog();
      const roles = this.roles();
      const snapshot = (role: ExecutionRole) => ({ version: roles[role].version,
        scopes: this.filter(roles[role].scopes, catalog).filter(scope => catalog.get(scope.serverId)?.candidate.grantable),
      });
      return { taskLead: snapshot("taskLead"), worker: snapshot("worker") };
    });
  }

  /** Task editing never exposes connection settings or the project's ungranted catalog. */
  taskView(state: TaskMcpTeamState): TaskMcpTeamView {
    return this.guard(() => {
      const catalog = this.catalog();
      const roles = this.roles();
      const redact = this.library.redactor();
      const selection = (role: ExecutionRole) => this.filter(roles[role].scopes, catalog).flatMap(scope => {
        // A transient failed test does not withdraw an existing permission, but cannot authorize a new one.
        if (catalog.get(scope.serverId)?.candidate.grantable) return [scope];
        return intersectMcpScope([scope], state.mcp[role]);
      });
      const available = { taskLead: selection("taskLead"), worker: selection("worker") };
      const visible = new Set([...executionRoles.flatMap(role => [...available[role], ...state.mcp[role]])].map(scope => scope.serverId));
      const tools = new Map<string, Set<string>>();
      for (const role of executionRoles) for (const { serverId, toolNames } of available[role]) {
        const names = tools.get(serverId) ?? new Set();
        for (const name of toolNames) names.add(name);
        tools.set(serverId, names);
      }
      const safe = (role: ExecutionRole) => state.mcp[role].flatMap(scope => {
        const toolNames = scope.toolNames.filter(name => redact(name) === name);
        return toolNames.length ? [{ ...scope, toolNames }] : [];
      });
      const issues = this.taskIssues(state.mcp, state.mcp, catalog, roles, redact);
      return { version: state.version, mcp: { taskLead: safe("taskLead"), worker: safe("worker") }, available, issues,
        servers: [...catalog.values()].flatMap(({ candidate: server }) => {
          if (!visible.has(server.id)) return [];
          const names = tools.get(server.id);
          const { id, name, type, enabled, connectionVersion } = server;
          return [{ id, name, type, enabled, connectionVersion, tools: server.inventory?.tools.filter(tool => names?.has(tool.name)) ?? [] }];
        }),
      };
    });
  }

  /** A proposal selects from the reviewed/current intersection, not a role grant revision. */
  validateTaskSelection(requested: ExecutionMcpSelection, previous: ExecutionMcpSelection, reviewed?: ExecutionMcpReview) {
    if (executionRoles.every(role => !requested[role].length)) return;
    this.guard(() => {
      const roles = this.roles(), redact = this.library.redactor();
      const issues = this.taskIssues(requested, previous, this.catalog(), roles, redact, reviewed);
      if (issues.length) throw new TaskMcpSelectionError(issues);
    });
  }

  private taskIssues(requested: ExecutionMcpSelection, previous: ExecutionMcpSelection, catalog: Catalog, roles: Roles,
    redact: (text: string) => string, reviewed?: ExecutionMcpReview): TaskMcpIssue[] {
    return executionRoles.flatMap(role => requested[role].flatMap(scope => {
      const { serverId, connectionVersion, toolNames } = scope;
      const entry = catalog.get(serverId);
      const server = entry?.candidate;
      const inventory = reviewedInventory(server, connectionVersion);
      const inventoryNames = new Set(inventory?.tools.map(tool => tool.name));
      const project = roles[role].scopes.find(item => item.serverId === serverId && item.connectionVersion === connectionVersion);
      const admitted = reviewed?.[role].scopes.find(item => item.serverId === serverId && item.connectionVersion === connectionVersion);
      const retained = previous[role].find(item => item.serverId === serverId && item.connectionVersion === connectionVersion);
      const projectNames = new Set(project?.toolNames);
      const reviewedNames = new Set(admitted?.toolNames);
      const savedNames = new Set(retained?.toolNames);
      const errors = new Map<TaskMcpIssueCode, string[]>();
      for (const name of toolNames) {
        const code = !server ? "deleted" : server.connectionVersion !== connectionVersion ? "target-changed" :
          !server.enabled ? "disabled" : !entry.safeTarget || !inventory ? "inventory-unavailable" :
          !inventoryNames.has(name) ? "tool-unavailable" :
          !projectNames.has(name) ? "not-authorized" : reviewed && !reviewedNames.has(name) ? "not-reviewed" :
          !server.grantable && !savedNames.has(name) ? "test-required" : undefined;
        if (code) {
          const names = errors.get(code) ?? [];
          names.push(name);
          errors.set(code, names);
        }
      }
      // Unknown input names can be credentials. Only echo trusted names still safe to show.
      if (!errors.size) return [];
      return [...errors].map(([code, names]) => {
        const redactedToolCount = names.filter(name => savedNames.has(name) && redact(name) !== name).length;
        return { role, serverId: redact(serverId), connectionVersion, code,
          toolNames: names.filter(name => (inventoryNames.has(name) || savedNames.has(name) || reviewedNames.has(name)) && redact(name) === name),
          ...(redactedToolCount && { redactedToolCount }) };
      });
    }));
  }

  /** Recompute an actor's permissions at discovery/open. Missing or malformed ceilings grant nothing. */
  effectiveScope(role: Role, ceiling: unknown): McpRoleScope {
    const bound = mcpRoleScopeSchema.safeParse(ceiling);
    if (!bound.success || !bound.data.length) return [];
    return this.guard(() => {
      const scopes = new Map(this.role(role).scopes.map(scope => [scope.serverId, scope]));
      return this.filter(bound.data.flatMap(limit => {
        const grant = scopes.get(limit.serverId);
        if (grant?.connectionVersion !== limit.connectionVersion) return [];
        const names = new Set(grant.toolNames);
        const toolNames = limit.toolNames.filter(name => names.has(name));
        return toolNames.length ? [{ ...limit, toolNames }] : [];
      }));
    });
  }

  private filter(scopes: McpRoleScope, catalog?: Catalog): McpRoleScope {
    if (!scopes.length) return [];
    const targets = catalog ?? this.catalog();
    return scopes.flatMap(scope => {
      const entry = targets.get(scope.serverId);
      const inventory = reviewedInventory(entry?.candidate, scope.connectionVersion);
      if (!entry?.safeTarget || !entry.candidate.enabled || !inventory) return [];
      const names = new Set(inventory.tools.map(tool => tool.name));
      const toolNames = scope.toolNames.filter(name => names.has(name));
      return toolNames.length ? [{ ...scope, toolNames }] : [];
    });
  }

  /** Call at the actual send boundary with the actor's original, immutable ceiling; no await before dispatch. */
  canCall(role: Role, ceiling: McpRoleScope | null | undefined, serverId: string, connectionVersion: number, toolName: string): boolean {
    try {
      if (this.closed || !ceiling?.some(scope => matches(scope, serverId, connectionVersion, toolName))) return false;
      return this.guard(() => this.role(role).scopes.some(scope => matches(scope, serverId, connectionVersion, toolName)) &&
        this.library.canCall(serverId, connectionVersion, toolName));
    } catch { return false; }
  }

  /** Commit-time invalidation only (no grants/config), scoped to this project plus its shared library.
   * Re-read authority on an event; if closing an Actor, unsubscribe and block dispatch before async cleanup.
   */
  subscribe(listener: (event: McpGrantInvalidation) => void): () => void {
    if (this.closed) throw unavailable();
    const offLibrary = this.library.subscribe(event => listener({ source: "library", ...event }));
    const listeners = projectSubscribers.get(this.path) ?? new Set();
    projectSubscribers.set(this.path, listeners);
    const onProject: ProjectListener = roles => listener({ source: "project", roles });
    listeners.add(onProject);
    const stop = () => {
      offLibrary();
      listeners.delete(onProject);
      this.stops.delete(stop);
      if (projectSubscribers.get(this.path) === listeners && !listeners.size) projectSubscribers.delete(this.path);
    };
    this.stops.add(stop);
    return stop;
  }
}

function matches(scope: McpToolScope, id: string, version: number, name: string) {
  return scope.serverId === id && scope.connectionVersion === version && scope.toolNames.includes(name);
}
function containsScope(allowed: McpRoleScope, requested: McpRoleScope) {
  const lookup = new Map(allowed.map(scope => [scope.serverId, scope]));
  return requested.every(scope => {
    const grant = lookup.get(scope.serverId);
    return grant?.connectionVersion === scope.connectionVersion && scope.toolNames.every(name => grant.toolNames.includes(name));
  });
}
