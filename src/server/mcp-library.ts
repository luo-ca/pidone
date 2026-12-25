import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import {
  mcpCreateSchema, mcpEditSchema, mcpGrantSchema, mcpImportJsonSchema, mcpImportSchema, mcpNamespaceKey,
  mcpServerIdSchema, mcpServerRevisionSchema, mcpSetEnabledSchema, mcpTestFailureSchema, mcpToolScopeSchema,
  mcpVariableNames, parseMcpImportJson,
  type McpCredentialField, type McpLastTest, type McpPublicTarget, type McpServerView, type McpTestPreview,
  type McpTestResult, type McpToolInventory, type McpToolScope, type McpToolSummary,
} from "../shared/mcp-servers.js";
import { credentialFilter, diagnosticKeyForms } from "./model-credentials.js";
import { AppError } from "./store.js";

export type McpConnectionConfig =
  | (Extract<McpPublicTarget, { type: "stdio" }> & { env: Record<string, string> })
  | (Extract<McpPublicTarget, { type: "http" }> & { headers: Record<string, string> });

/** Server-only, detached snapshot. Never serialize into routes, logs, sessions or task snapshots. */
export interface McpConnectionRecord {
  id: string;
  version: number;
  connectionVersion: number;
  config: McpConnectionConfig;
}
interface StoredServer extends McpConnectionRecord {
  name: string;
  enabled: boolean;
  lastTest: McpLastTest | null;
  inventory: McpToolInventory | null;
}
export interface McpLibraryChange {
  serverId: string;
  reason: "create" | "edit" | "availability" | "delete" | "test";
}
const subscribers = new Map<string, Set<(event: McpLibraryChange) => void>>();
const unavailable = () => new AppError(503, "MCP_LIBRARY_UNAVAILABLE", "无法读取或保存 MCP 配置，请检查受管目录及权限");
const invalid = (message = "MCP 配置格式无效，请检查传输、字段及取值") => new AppError(400, "MCP_INVALID_INPUT", message);
const conflict = () => new AppError(409, "MCP_VERSION_CONFLICT", "MCP 配置已变化，请重新读取并核对");
const noScope = () => new AppError(409, "MCP_SCOPE_UNAVAILABLE", "MCP 服务器或工具清单已变化，请重新核对可用工具");
const unsafeTarget = () => new AppError(400, "MCP_UNSAFE_TARGET", "请勿在服务器名称、连接目标、参数、目录或字段名中填写凭据");
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  // Zod issues can contain arbitrary dictionary keys, unknown fields and values.
  if (!result.success) throw invalid();
  return result.data;
}
const toolName = mcpToolScopeSchema.shape.toolNames.element;
const testCompletion = z.discriminatedUnion("status", [
  z.object({ status: z.literal("success"), tools: z.array(z.object({ name: z.string(), description: z.string().optional() })).max(1000) }).strict(),
  z.object({ status: z.literal("failed"), reason: mcpTestFailureSchema }).strict(),
  z.object({ status: z.literal("cancelled") }).strict(),
]);
const credentialValues = (config: McpConnectionConfig) => config.type === "stdio" ? config.env : config.headers;
const targetOf = (config: McpConnectionConfig): McpPublicTarget => config.type === "stdio"
  ? { type: "stdio", command: config.command, args: [...config.args], ...(config.cwd === undefined ? {} : { cwd: config.cwd }) }
  : { type: "http", url: config.url };
const rawConnection = (record: StoredServer): McpConnectionRecord => ({
  id: record.id, version: record.version, connectionVersion: record.connectionVersion, config: record.config,
});
function connectionTarget(input: z.output<typeof mcpCreateSchema> | z.output<typeof mcpEditSchema>): McpPublicTarget {
  if ("url" in input) return { type: "http", url: input.url };
  return { type: "stdio", command: input.command, args: input.args ?? [], ...(input.cwd === undefined ? {} : { cwd: input.cwd }) };
}
function configWith(target: McpPublicTarget, values: Record<string, string>): McpConnectionConfig {
  const sorted = Object.entries(values).map(([key, value]) => [target.type === "http" ? key.toLowerCase() : key, value] as const)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return target.type === "stdio" ? { ...target, env: Object.fromEntries(sorted) } : { ...target, headers: Object.fromEntries(sorted) };
}

function secretForms(records: readonly StoredServer[]) {
  const secrets = new Set<string>();
  const add = (value: string) => {
    for (const form of diagnosticKeyForms(value)) if (form) secrets.add(form);
    // HTTP paths can contain URL-encoded credentials. Also compare decoded targets below.
    try { secrets.add(encodeURIComponent(value)); } catch { /* invalid scalar */ }
  };
  for (const record of records) for (const value of Object.values(credentialValues(record.config))) {
    const refs = mcpVariableNames(value);
    add(value);
    let resolved = value;
    for (const variable of refs) {
      add(`\${${variable}}`);
      const v = Object.hasOwn(process.env, variable) ? process.env[variable] : undefined;
      if (v?.trim()) add(v);
    }
    if (refs.length) resolved = value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string) =>
      (Object.hasOwn(process.env, name) ? process.env[name] : undefined) || match);
    if (resolved !== value) add(resolved);
    const authorization = /^(?:Bearer|Basic)\s+([^\s]+)$/i.exec(resolved.trim());
    if (authorization && !authorization[1]!.includes("${")) add(authorization[1]!);
  }
  return [...secrets].filter(Boolean);
}
type SecretFilter = ReturnType<typeof credentialFilter>;
function containsSecret(filter: SecretFilter, value: string) {
  if (filter.contains(value)) return true;
  try { return filter.contains(decodeURIComponent(value)); } catch { return false; }
}
function safeTarget(filter: SecretFilter, config: McpConnectionConfig) {
  const target = targetOf(config);
  const fields = target.type === "stdio" ? [target.command, ...target.args, target.cwd ?? ""] : [target.url];
  return fields.every(field => !containsSecret(filter, field));
}
function credentialFields(filter: SecretFilter, config: McpConnectionConfig): McpCredentialField[] {
  return Object.entries(credentialValues(config)).flatMap(([key, value]) => containsSecret(filter, key) ? [] : [{
    key, variables: mcpVariableNames(value).filter(name => !containsSecret(filter, name)),
  }]);
}
function isSafe(filter: SecretFilter, { config, name }: StoredServer) {
  return !containsSecret(filter, name) && safeTarget(filter, config) && Object.entries(credentialValues(config)).every(
    ([key, value]) => !containsSecret(filter, key) && mcpVariableNames(value).every(variable => !containsSecret(filter, variable)));
}
function assertSafe(filter: SecretFilter, record: StoredServer) {
  if (!isSafe(filter, record)) throw unsafeTarget();
}
function safeInventory(filter: SecretFilter, inventory: McpToolInventory | null): McpToolInventory | null {
  if (!inventory || inventory.tools.some(tool => containsSecret(filter, tool.name))) return null;
  return { ...inventory, tools: inventory.tools.map(({ name, description }) => ({ name,
    ...(description !== undefined && !containsSecret(filter, description) ? { description } : {}),
  })) };
}
function view(record: StoredServer, filter: SecretFilter): McpServerView {
  return { id: record.id, name: containsSecret(filter, record.name) ? "[REDACTED]" : record.name,
    enabled: record.enabled, version: record.version, connectionVersion: record.connectionVersion,
    type: record.config.type, target: isSafe(filter, record) ? targetOf(record.config) : null,
    credentialFields: credentialFields(filter, record.config), lastTest: record.lastTest, inventory: safeInventory(filter, record.inventory) };
}
function ensureNames(records: readonly StoredServer[]) {
  if (new Set(records.map(record => mcpNamespaceKey(record.name))).size !== records.length)
    throw new AppError(409, "MCP_NAME_CONFLICT", "MCP 服务器名称重复或工具命名空间冲突");
}
function newRecord(input: z.output<typeof mcpCreateSchema>): StoredServer {
  const config = configWith(connectionTarget(input), "command" in input ? input.env ?? {} : input.headers ?? {});
  return { id: `MCP-${randomUUID().replaceAll("-", "")}`, name: input.name, version: 1, connectionVersion: 1,
    enabled: input.enabled ?? true, config, lastTest: null, inventory: null };
}
function forConfirmedTest(records: StoredServer[], serverId: string, expectedVersion: number) {
  const record = records.find(item => item.id === serverId);
  if (!record || record.version !== expectedVersion) throw conflict();
  if (!record.enabled) throw new AppError(409, "MCP_SERVER_DISABLED", "MCP 服务器已停用");
  return record;
}

/** One managed library per application root, shared by settings and all project runtimes. */
export class McpLibrary {
  readonly path: string;
  private db?: Database.Database;
  private readonly unsubscribe = new Set<() => void>();
  constructor(root: string) { this.path = resolve(root, "mcp", "servers.sqlite"); }

  private database() {
    if (this.db) return this.db;
    const directory = dirname(this.path);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!lstatSync(directory).isDirectory()) throw unavailable();
    chmodSync(directory, 0o700);
    const file = lstatSync(this.path, { throwIfNoEntry: false });
    if (!file) {
      try { closeSync(openSync(this.path, "wx", 0o600)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    const checked = lstatSync(this.path);
    if (!checked.isFile() || checked.nlink !== 1) throw unavailable();
    chmodSync(this.path, 0o600);
    const db = new Database(this.path, { fileMustExist: true, timeout: 1000 });
    try {
      db.pragma("secure_delete = ON");
      db.exec("CREATE TABLE IF NOT EXISTS mcp_servers (id TEXT PRIMARY KEY, value TEXT NOT NULL)");
      this.db = db;
      return db;
    } catch (error) { db.close(); throw error; }
  }

  close() {
    for (const stop of this.unsubscribe) stop();
    this.db?.close(); this.db = undefined;
  }

  /** Synchronous post-commit invalidation within this service process. Other processes must reread. */
  subscribe(listener: (event: McpLibraryChange) => void) {
    const set = subscribers.get(this.path) ?? new Set();
    subscribers.set(this.path, set);
    const wrapped = (event: McpLibraryChange) => listener(event);
    set.add(wrapped);
    const stop = () => {
      set.delete(wrapped); this.unsubscribe.delete(stop);
      if (subscribers.get(this.path) === set && !set.size) subscribers.delete(this.path);
    };
    this.unsubscribe.add(stop);
    return stop;
  }

  private guard<T>(action: () => T): T {
    try { return action(); }
    catch (error) { if (error instanceof AppError) throw error; throw unavailable(); }
  }

  private rows(db: Database.Database) {
    return (db.prepare("SELECT value FROM mcp_servers ORDER BY rowid").all() as { value: string }[])
      .map(row => JSON.parse(row.value) as StoredServer);
  }

  private read<T>(action: (records: StoredServer[]) => T): T {
    return this.guard(() => action(this.rows(this.database())));
  }

  private mutate<T>(action: (rows: StoredServer[], put: (row: StoredServer) => void, remove: (id: string) => void,
    changes: McpLibraryChange[]) => T): T {
    const changes: McpLibraryChange[] = [];
    const result = this.guard(() => {
      const db = this.database();
      return db.transaction(() => action(this.rows(db), row => {
        db.prepare("INSERT INTO mcp_servers VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value")
          .run(row.id, JSON.stringify(row));
      }, id => { db.prepare("DELETE FROM mcp_servers WHERE id = ?").run(id); }, changes)).immediate();
    });
    for (const event of changes) for (const listener of [...(subscribers.get(this.path) ?? [])]) {
      try { listener({ ...event }); } catch { /* a subscriber cannot uncommit a durable write */ }
    }
    return result;
  }

  list(): McpServerView[] {
    return this.read(records => {
      const filter = credentialFilter(secretForms(records));
      return records.map(record => view(record, filter));
    });
  }

  detail(serverId: string): McpServerView {
    parse(mcpServerIdSchema, serverId);
    return this.read(records => {
      const record = records.find(item => item.id === serverId);
      if (!record) throw new AppError(404, "MCP_SERVER_NOT_FOUND", "MCP 服务器不存在");
      return view(record, credentialFilter(secretForms(records)));
    });
  }

  private insert(rows: StoredServer[]) {
    return this.mutate((records, put, _remove, changes) => {
      const combined = [...records, ...rows];
      ensureNames(combined);
      const filter = credentialFilter(secretForms(combined));
      for (const row of rows) assertSafe(filter, row);
      for (const row of rows) { put(row); changes.push({ serverId: row.id, reason: "create" }); }
      return rows.map(row => view(row, filter));
    });
  }

  create(input: unknown): McpServerView { return this.insert([newRecord(parse(mcpCreateSchema, input))])[0]!; }

  /** Import original JSON text in a validated envelope, preserving duplicate-key detection. */
  importJson(input: unknown): McpServerView[] {
    const { source } = parse(mcpImportJsonSchema, input);
    let decoded: unknown;
    try { decoded = parseMcpImportJson(source); }
    catch { throw invalid("MCP 导入 JSON 无效或包含重复字段"); }
    const { mcpServers } = parse(mcpImportSchema, decoded);
    return this.insert(Object.entries(mcpServers).map(([name, config]) => newRecord({ ...config, name })));
  }

  edit(serverId: string, input: unknown): McpServerView {
    parse(mcpServerIdSchema, serverId);
    const edit = parse(mcpEditSchema, input);
    return this.mutate((records, put, _remove, changes) => {
      const record = records.find(item => item.id === serverId);
      if (!record || record.version !== edit.expectedVersion) throw conflict();
      const target = connectionTarget(edit);
      const disposition = edit.type === "stdio" ? edit.env : edit.headers;
      const oldCredentials = credentialValues(record.config);
      if (disposition.action === "retain" && Object.keys(oldCredentials).length &&
          JSON.stringify(target) !== JSON.stringify(targetOf(record.config)))
        throw new AppError(400, "MCP_CREDENTIAL_DISPOSITION", "连接目标已变化，请明确替换或清除旧凭据");
      const config = configWith(target, disposition.action === "retain" ? oldCredentials : disposition.action === "replace" ? disposition.values : {});
      const changed = JSON.stringify(config) !== JSON.stringify(record.config);
      const next = { ...record, name: edit.name, version: record.version + 1, config,
        connectionVersion: changed ? record.connectionVersion + 1 : record.connectionVersion,
        lastTest: changed ? null : record.lastTest, inventory: changed ? null : record.inventory };
      ensureNames([...records.filter(item => item.id !== serverId), next]);
      const filter = credentialFilter(secretForms([...records, next]));
      assertSafe(filter, next);
      put(next); changes.push({ serverId, reason: "edit" });
      return view(next, filter);
    });
  }

  setEnabled(serverId: string, input: unknown): McpServerView {
    parse(mcpServerIdSchema, serverId);
    const { enabled, expectedVersion } = parse(mcpSetEnabledSchema, input);
    return this.mutate((records, put, _remove, changes) => {
      const record = records.find(item => item.id === serverId);
      if (!record || record.version !== expectedVersion) throw conflict();
      const next = record.enabled === enabled ? record : { ...record, enabled, version: record.version + 1 };
      if (next !== record) { put(next); changes.push({ serverId, reason: "availability" }); }
      return view(next, credentialFilter(secretForms(records)));
    });
  }

  delete(serverId: string, expectedVersion: number): void {
    parse(mcpServerRevisionSchema, { serverId, expectedVersion });
    this.mutate((records, _put, remove, changes) => {
      if (!records.some(record => record.id === serverId && record.version === expectedVersion)) throw conflict();
      remove(serverId); changes.push({ serverId, reason: "delete" });
    });
  }

  /** actualCwd must come from transport preflight in the authenticated context, not the request body. */
  testPreview(serverId: string, expectedVersion: number, actualCwd?: string): McpTestPreview {
    parse(mcpServerRevisionSchema, { serverId, expectedVersion });
    return this.read(records => {
      const record = forConfirmedTest(records, serverId, expectedVersion);
      const filter = credentialFilter(secretForms(records));
      assertSafe(filter, record);
      const target = targetOf(record.config);
      if (target.type === "stdio") {
        if (!actualCwd || !isAbsolute(actualCwd) || /[\u0000-\u001f\u007f]/.test(actualCwd)) throw invalid("MCP 测试需要有效的实际工作目录");
        if (containsSecret(filter, actualCwd)) throw unsafeTarget();
      }
      return { serverId, expectedVersion, connectionVersion: record.connectionVersion, name: record.name,
        target: target.type === "stdio" ? { ...target, actualCwd: actualCwd! } : target,
        credentialFields: credentialFields(filter, record.config), risk: target.type === "stdio" ? "local-program" : "network" };
    });
  }

  /** Call only after authenticated preview/decision checks, again immediately before sending after any await. */
  connectionForTest(serverId: string, expectedVersion: number): McpConnectionRecord {
    parse(mcpServerRevisionSchema, { serverId, expectedVersion });
    return this.read(records => {
      const record = forConfirmedTest(records, serverId, expectedVersion);
      assertSafe(credentialFilter(secretForms(records)), record);
      return rawConnection(record);
    });
  }

  /** Publish only after close; a concurrent config edit, disable, delete or completed test wins. */
  finishTest(serverId: string, expectedVersion: number, completion: unknown): McpTestResult {
    parse(mcpServerRevisionSchema, { serverId, expectedVersion });
    const outcome = parse(testCompletion, completion);
    return this.mutate((records, put, _remove, changes) => {
      const record = forConfirmedTest(records, serverId, expectedVersion);
      const filter = credentialFilter(secretForms(records));
      const finishedAt = new Date().toISOString();
      const version = record.version + 1;
      let inventory = record.inventory;
      let result: McpLastTest;
      if (outcome.status === "success" && !isSafe(filter, record)) {
        result = { status: "failed", reason: "configuration", finishedAt };
      } else if (outcome.status === "success") {
        const keys = new Set<string>();
        const valid = outcome.tools.every(({ name }) => {
          // Bind to exact names; the native SDK assigns aliases for distinct names that sanitize alike.
          if (!toolName.safeParse(name).success || containsSecret(filter, name) || keys.has(name)) return false;
          keys.add(name); return true;
        });
        if (valid) {
          const tools: McpToolSummary[] = outcome.tools.map(({ name, description }) => {
            const clean = description?.slice(0, 2000).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ");
            return { name, ...(clean && !containsSecret(filter, description!) && !containsSecret(filter, clean) ? { description: clean } : {}) };
          });
          inventory = { version, connectionVersion: record.connectionVersion, tools, testedAt: finishedAt };
          result = { status: "success", toolCount: tools.length, finishedAt };
        } else result = { status: "failed", reason: "invalid-tools", finishedAt };
      } else result = { ...outcome, finishedAt };
      put({ ...record, version, inventory, lastTest: result });
      changes.push({ serverId, reason: "test" });
      return { serverId, testedVersion: expectedVersion, result, inventory: safeInventory(filter, inventory) };
    });
  }

  /** Exact user selection for a new grant. Store only the returned stable identity and names. */
  validateGrant(input: unknown): McpToolScope {
    const { inventoryVersion, ...scope } = parse(mcpGrantSchema, input);
    return this.read(records => {
      const record = records.find(item => item.id === scope.serverId && item.enabled && item.connectionVersion === scope.connectionVersion);
      const filter = credentialFilter(secretForms(records));
      const inventory = record ? safeInventory(filter, record.inventory) : null;
      if (!record || !isSafe(filter, record) || record.lastTest?.status !== "success" || !inventory ||
          inventory.version !== inventoryVersion || inventory.connectionVersion !== scope.connectionVersion ||
          !scope.toolNames.every(name => inventory.tools.some(tool => tool.name === name))) throw noScope();
      return scope;
    });
  }

  private matchScope(records: StoredServer[], scope: McpToolScope) {
    const record = records.find(item => item.id === scope.serverId && item.enabled && item.connectionVersion === scope.connectionVersion);
    const filter = credentialFilter(secretForms(records));
    if (!record?.inventory || record.inventory.connectionVersion !== scope.connectionVersion || !isSafe(filter, record)) return null;
    const inventory = safeInventory(filter, record.inventory);
    const toolNames = scope.toolNames.filter(name => inventory?.tools.some(tool => tool.name === name));
    return toolNames.length ? { connection: rawConnection(record), toolNames } : null;
  }

  /** Caller must FIRST intersect actor/task/project permission. Returns only currently verified names. */
  connectionForScope(input: unknown): { connection: McpConnectionRecord; toolNames: string[] } | null {
    const scope = parse(mcpToolScopeSchema, input);
    return this.read(records => this.matchScope(records, scope));
  }

  /** Library side of the final send gate; caller must ALSO recheck authoritative project/actor scope. */
  canCall(serverId: string, connectionVersion: number, tool: string): boolean {
    const scope = mcpToolScopeSchema.safeParse({ serverId, connectionVersion, toolNames: [tool] });
    return scope.success && this.read(records => this.matchScope(records, scope.data) !== null);
  }

  /** Server-only download snapshot of saved credentials and currently available reference values. */
  credentialMatchesForExport(): string[] {
    return this.read(secretForms);
  }

  /** Snapshot for one synchronous response/diagnostic; never retain it on an Actor. */
  redactor(additionalValues: readonly string[] = []): (text: string) => string {
    return this.read(records => credentialFilter([...secretForms(records), ...additionalValues.flatMap(diagnosticKeyForms)]).redact);
  }

  /** Trusted diagnostic boundary only. Supply per-connection resolved values separately if retained by transport. */
  redact(text: string, additionalValues: readonly string[] = []): string {
    return this.redactor(additionalValues)(text);
  }
}
