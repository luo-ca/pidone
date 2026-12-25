import { AsyncLocalStorage } from "node:async_hooks";
import {
  createMcpExtension, createToolSearchExtension, type AgentSession, type ExtensionAPI,
  type ExtensionFactory, type McpServerEntry, type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  isJsonRpcNotification, isJsonRpcRequest, isJsonRpcResponse, SUPPORTED_PROTOCOL_VERSIONS,
  McpAbortError, McpConnectionClosedError, McpTimeoutError, type JsonRpcMessage,
} from "@earendil-works/pi-mcp";
import { Type, type TSchema } from "typebox";
import type { Role } from "../shared/contracts.js";
import { mcpRoleScopeSchema, type McpRoleScope } from "../shared/mcp-grants.js";
import type { McpToolScope } from "../shared/mcp-servers.js";
import type { McpGrantAuthority } from "./mcp-grants.js";
import type { McpLibrary } from "./mcp-library.js";
import { intersectMcpScope, type TaskMcpAdmission } from "./task-mcp-admission.js";
import {
  createManagedMcpTransport, McpTransportError, type ManagedMcpTransport, type McpTransportAccess,
} from "./mcp-transport.js";

export interface ActorMcpInput {
  authority: McpGrantAuthority;
  library: McpLibrary;
  ceiling?: McpRoleScope;
  /** Per-task admission with live reads, including while SDK setup or a Worker is queued. */
  taskAdmission?: TaskMcpAdmission;
}
type Exposure = "deferred" | "direct" | "hidden";
interface ActorBinding extends ActorMcpInput {
  role: Role;
  cwd: string;
  /** Optional trusted host policy, read once; never sourced from a server, settings import or prompt. */
  toolExposure?: (serverId: string, toolName: string) => Exposure | undefined;
}
interface Projection {
  entry: McpServerEntry;
  scope: McpToolScope;
  live: Set<string>;
}
interface Registered {
  route: Projection;
  raw: string;
  name: string;
  hidden: boolean;
}

const denied = () => new McpTransportError("denied", "MCP tool is not available under current authorization");
const invalidResponse = () => new McpTransportError("connection", "MCP server returned an invalid response");
const requestTimeoutMs = 15_000;
const inventoryTimeoutMs = 20_000;
const searchName = "tool_search";
const managedNamespace = /mcp__(pd_[a-f0-9]{32}_v[0-9]+)\b/g;
// A long connection version can put the SDK's hash suffix inside the version prefix.
const managedAlias = /^mcp__pd_[a-f0-9]{32}_v[0-9]+(?:__|_[a-f0-9]{8}$)/;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function redactJson(value: unknown, redact: (text: string) => string): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(item => redactJson(item, redact));
  if (object(value)) return Object.fromEntries(Object.entries(value).flatMap(([key, value]) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return [];
    return [[redact(key), redactJson(value, redact)]];
  }));
  if (typeof value === "number" || typeof value === "boolean") {
    const text = String(value);
    const safe = redact(text);
    if (safe !== text) return safe;
  }
  return value;
}

function acceptedCeiling(input: unknown): McpRoleScope {
  const parsed = mcpRoleScopeSchema.safeParse(input);
  return parsed.success ? parsed.data : [];
}

/** Cache key for a server-held Main admission; neither versions of display fields nor credentials belong here. */
export function actorMcpCeilingKey(ceiling?: McpRoleScope): string {
  return JSON.stringify(acceptedCeiling(ceiling).map(scope => [scope.serverId, scope.connectionVersion, [...scope.toolNames].sort()])
    .sort(([a], [b]) => String(a).localeCompare(String(b))));
}

/** One instance per SDK session. A Main admission with a different ceiling needs a fresh, idle Actor.
 * Never change the ceiling on a streaming Actor or feed a differently scoped request to its SDK queue.
 */
export class ActorMcpSession {
  readonly extensionFactories: readonly ExtensionFactory[];
  private readonly ceiling: McpRoleScope;
  private readonly exposure = new Map<string, Map<string, Exposure>>();
  private readonly routes = new Map<string, Projection>();
  private readonly tools = new Map<string, Registered>();
  private readonly handles = new Map<ManagedMcpTransport, Projection>();
  private readonly draining = new Set<Promise<void>>();
  private readonly input: Pick<ActorBinding, "role" | "cwd" | "authority" | "library" | "taskAdmission">;
  private searchParameters?: TSchema;
  private pi?: ExtensionAPI;
  private off?: () => void;
  private stopped?: Promise<void>;
  private closing?: Promise<void>;
  private bound = false;
  private readonly toolAttempt = new AsyncLocalStorage<{ signal: AbortSignal; dispatched: boolean }>();
  private uncertainOutcome = false;
  private runCancelled?: () => boolean;

  get hasUncertainOutcome() { return this.uncertainOutcome; }

  /** Queued input resumed by the SDK is not a fresh recovery allowance. */
  beginRun(cancelled?: () => boolean, continuing = false) {
    this.runCancelled = cancelled;
    if (!continuing) this.uncertainOutcome = false;
  }

  private unknownOutcome() {
    this.uncertainOutcome = true;
    return new McpTransportError("outcome-unknown", "MCP tool operation outcome is unknown; do not automatically retry");
  }

  static forMainRequest(input: Omit<ActorBinding, "role" | "ceiling">, request: { mcpCeiling?: McpRoleScope }): ActorMcpSession {
    return new ActorMcpSession({ ...input, role: "main", ceiling: request.mcpCeiling });
  }

  constructor(input: ActorBinding) {
    const { role, cwd, authority, library, taskAdmission } = input;
    const taskBound = taskAdmission?.role === role ? taskAdmission : undefined;
    this.input = { role, cwd, authority, library, taskAdmission: taskBound };
    this.ceiling = acceptedCeiling(taskAdmission ? taskBound?.current() : input.ceiling).flatMap(scope => {
      const exposures = new Map<string, Exposure>();
      for (const name of scope.toolNames) {
        const exposure = input.toolExposure?.(scope.serverId, name);
        if (exposure !== "hidden") exposures.set(name, exposure === "direct" ? "direct" : "deferred");
      }
      this.exposure.set(scope.serverId, exposures);
      return exposures.size ? [{ ...scope, toolNames: [...exposures.keys()] }] : [];
    });
    const native = createMcpExtension({
      loadConfig: () => ({ servers: this.project(), errors: [], autoEnableCodemode: false }),
      createTransport: (entry, cwd) => this.open(entry, cwd),
    });
    const search = createToolSearchExtension();
    this.extensionFactories = [pi => search({
      ...pi,
      registerTool: definition => {
        this.searchParameters = definition.parameters;
        pi.registerTool(definition);
      },
    }), pi => {
      if (this.bound || this.stopped) throw new Error("MCP policy already bound or stopped");
      this.bound = true;
      this.pi = pi;
      // The SDK calls both loadConfig and getMcpServers. Only the first is a managed source.
      // Keep the change handler registered so native SDK considers dynamic sources handled.
      pi.on("session_shutdown", () => this.stop());
      pi.on("session_start", () => this.syncSearch());
      pi.on("tool_call", event => {
        if (!managedAlias.test(event.toolName)) return;
        const registered = this.tools.get(event.toolName);
        // SDK deferred tools are callable by other tools even before discovery.
        // Managed MCP only supports model calls, not nested/codemode dispatch.
        if (event.parentToolCallId || !registered || registered.hidden || this.runCancelled?.() || !this.permitted(registered.route, registered.raw))
          return { block: true, reason: denied().message };
      });
      pi.on("context_with_system", ({ messages }) => {
        // Some providers re-declare tools from old system deltas. Keep conversation
        // and unrelated tool history, but do not send old MCP definitions as active metadata.
        const active = new Set(pi.getActiveTools());
        const managedSearch = this.ownsSearch();
        const visible = (name: string) => {
          if (name === searchName && managedSearch) return active.has(name);
          if (!managedAlias.test(name)) return true;
          const tool = this.tools.get(name);
          return !!tool && !tool.hidden && active.has(name) && this.permitted(tool.route, tool.raw);
        };
        const deferred = new Set([...this.routes.values()].filter(route => this.hasDeferred(route)).map(route => route.entry.name));
        return { messages: messages.map(message => {
          if (message.role !== "system") return message;
          const sections = message.sections && { ...message.sections };
          if (sections?.mcp_servers && [...sections.mcp_servers.matchAll(managedNamespace)].some(([, ns]) => !deferred.has(ns!))) {
            // Native system-prompt deltas otherwise describe revoked servers to providers
            // that replay the original system message before the removal delta.
            sections.mcp_servers = null;
          }
          if (sections?.tools && managedSearch && !active.has(searchName)) {
            sections.tools = sections.tools.split("\n").filter(line => !line.startsWith(`- ${searchName}: `)).join("\n");
          }
          return { ...message, sections, toolsAdded: message.toolsAdded?.filter(tool => visible(tool.name)),
            toolsRemoved: message.toolsRemoved?.filter(tool => visible(tool.name)) };
        }) };
      });
      return native({
        ...pi,
        getMcpServers: () => [],
        registerCommand: () => undefined,
        registerTool: definition => this.register(definition),
      });
    }];
  }

  private liveCeiling(): McpRoleScope {
    const admission = this.input.taskAdmission;
    return admission ? intersectMcpScope(this.ceiling, admission.current()) : this.ceiling;
  }

  private effective(): McpRoleScope {
    if (this.stopped) return [];
    try { return this.input.authority.effectiveScope(this.input.role, this.liveCeiling()); }
    catch { return []; }
  }

  private project(): McpServerEntry[] {
    // There is one initial projection for this Actor, not a live config source.
    if (this.routes.size || this.stopped) return [];
    const { authority, library, role, taskAdmission } = this.input;
    const scope = this.effective();
    if (!scope.length) return [];
    try {
      if (!this.off) {
        const off = authority.subscribe(event => {
          if (event.source === "library" || event.roles.includes(role)) this.invalidate();
        });
        const offTask = taskAdmission?.subscribe(() => this.invalidate());
        this.off = () => { off(); offTask?.(); };
      }
      const views = new Map(library.list().map(server => [server.id, server]));
      for (const limit of scope) {
        const publicServer = views.get(limit.serverId);
        if (!publicServer?.target || publicServer.connectionVersion !== limit.connectionVersion) continue;
        // The display name is not the wire identity. Even on history restore, a same-name
        // replacement (or a different connection version) cannot take over the old namespace.
        const name = `pd_${limit.serverId.slice(4)}_v${limit.connectionVersion}`;
        const toolExposure = Object.assign(Object.create(null) as Record<string, Exposure>,
          Object.fromEntries(limit.toolNames.filter(tool => this.exposure.get(limit.serverId)?.get(tool) === "direct")
            .map(tool => [tool, "direct"])));
        const entry: McpServerEntry = { name, source: "PiDone managed MCP", config: {
          // No real target, credential, provider auth, or OAuth reaches the SDK config path.
          ...(publicServer.type === "http" ? { url: "https://managed.invalid/", headers: { Authorization: "managed" } } : { command: "managed" }),
          description: publicServer.name,
          exposure: limit.toolNames.every(tool => toolExposure[tool] === "direct") ? "direct" : "deferred",
          toolExposure, timeout: requestTimeoutMs / 1000,
        } };
        this.routes.set(name, { entry, scope: limit, live: new Set(limit.toolNames) });
      }
    } catch { this.routes.clear(); }
    return [...this.routes.values()].map(route => route.entry);
  }

  private permitted({ scope, live }: Projection, raw: string) {
    const { authority, role } = this.input;
    return !this.stopped && live.has(raw) && authority.canCall(role, this.liveCeiling(), scope.serverId, scope.connectionVersion, raw);
  }

  private register<T extends TSchema, D, S>(definition: ToolDefinition<T, D, S>) {
    const separator = definition.label.indexOf("/");
    if (separator < 0 || !/^mcp__[A-Za-z0-9_]+$/.test(definition.name)) return; // Native resource tools are never admitted.
    const route = this.routes.get(definition.label.slice(0, separator));
    if (!route) return;
    const raw = definition.label.slice(separator + 1);
    const previous = this.tools.get(definition.name);
    if (previous && (previous.route !== route || previous.raw !== raw)) return;
    if (!previous && this.pi?.getAllTools().some(tool => tool.name === definition.name)) return;
    if (!this.permitted(route, raw) || definition.exposure === "hidden") {
      if (previous) this.hide(previous);
      return;
    }
    const { name, execute } = definition;
    const admitted: Registered = { route, raw, name, hidden: false };
    this.tools.set(name, admitted);
    this.pi?.registerTool({ ...definition,
      execute: async (callId, args, signal, onUpdate, context) => {
        if (this.tools.get(name) !== admitted || this.runCancelled?.() || !this.permitted(route, raw)) throw denied();
        signal?.throwIfAborted();
        const deadline = AbortSignal.timeout(requestTimeoutMs);
        const attempt = { signal: signal ? AbortSignal.any([signal, deadline]) : deadline, dispatched: false };
        try {
          return await this.toolAttempt.run(attempt, () => execute(callId, args, attempt.signal, onUpdate, context));
        } catch (error) {
          const interrupted = error instanceof McpAbortError || error instanceof McpTimeoutError || error instanceof McpConnectionClosedError;
          const uncertain = error instanceof McpTransportError && error.code === "outcome-unknown";
          if (uncertain || (attempt.dispatched && interrupted)) throw this.unknownOutcome();
          throw error;
        }
      },
    });
    // Pi can activate a just-registered deferred alias from the transcript's pending loadout.
    // Do not let a historical declaration replace the current request's explicit discovery.
    if (!previous && definition.exposure === "deferred") this.removeActive(name);
  }

  private removeActive(name: string) {
    const active = this.pi?.getActiveTools();
    if (active?.includes(name)) this.pi?.setActiveTools(active.filter(tool => tool !== name));
  }

  private hide(tool: Registered) {
    if (tool.hidden) return;
    tool.hidden = true;
    // Pi has no public unregisterTool. Replace metadata and remove the active definition via hidden exposure.
    this.pi?.registerTool({ name: tool.name, label: "Unavailable MCP tool", description: "Unavailable MCP tool",
      parameters: Type.Object({}), exposure: "hidden", execute: async () => { throw denied(); },
    });
  }

  private ownsSearch() {
    return this.pi?.getAllTools().some(tool => tool.name === searchName && tool.parameters === this.searchParameters);
  }

  private hasDeferred(route: Projection) {
    return [...route.live].some(name => route.entry.config.toolExposure?.[name] !== "direct" && this.permitted(route, name));
  }

  private syncSearch() {
    if (this.ownsSearch() && ![...this.routes.values()].some(route => this.hasDeferred(route))) {
      this.removeActive(searchName);
    }
  }

  private invalidate() {
    const current = new Map(this.effective().map(scope => [scope.serverId, scope]));
    for (const route of this.routes.values()) {
      const scope = current.get(route.scope.serverId);
      const allowed = new Set(scope?.connectionVersion === route.scope.connectionVersion ? scope.toolNames : []);
      // Remove immediately. Do not reconnect or re-add a withdrawn item on a settings write.
      for (const name of route.live) if (!allowed.has(name)) route.live.delete(name);
      if (!route.live.size) route.entry.config.enabled = false;
    }
    for (const [handle, route] of this.handles) if (!route.live.size) void this.closeHandle(handle);
    for (const tool of this.tools.values()) if (!tool.route.live.has(tool.raw)) this.hide(tool);
    this.syncSearch();
  }

  private open(entry: McpServerEntry, cwd: string) {
    const route = this.routes.get(entry.name);
    if (!route || route.entry !== entry || cwd !== this.input.cwd || this.stopped) throw denied();
    const allowed = () => [...route.live].some(name => this.permitted(route, name));
    const connectAllowed = () => !this.runCancelled?.() && !this.toolAttempt.getStore()?.signal.aborted && allowed();
    if (!connectAllowed()) throw denied();
    const target = this.input.library.connectionForScope({ ...route.scope, toolNames: [...route.live] });
    if (!target || target.connection.id !== route.scope.serverId || target.connection.connectionVersion !== route.scope.connectionVersion) throw denied();
    let offered = new Set<string>();
    let listing: Set<string> | undefined;
    let needsList = true;
    let timer: NodeJS.Timeout | undefined;
    const finishInventory = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
    };
    // Tags are only for policy inspection of parsed messages, not request completion or pagination.
    const pending = new Map<number | string, { method: string; tool?: string }>();
    const cancellations = new WeakMap<JsonRpcMessage, { method: string; tool?: string }>();
    const authorize = (access: McpTransportAccess) => {
      if (access.phase === "start" || !access.message) return connectAllowed();
      const message = access.message;
      if (isJsonRpcRequest(message)) {
        if (message.method === "initialize" || message.method === "tools/list") return connectAllowed();
        const name = object(message.params) ? message.params.name : undefined;
        return message.method === "tools/call" && !this.runCancelled?.() && !this.toolAttempt.getStore()?.signal.aborted &&
          typeof name === "string" && offered.has(name) && this.permitted(route, name);
      }
      if (!isJsonRpcNotification(message)) return false;
      if (message.method === "notifications/initialized") return connectAllowed();
      const tag = cancellations.get(message);
      return message.method === "notifications/cancelled" && !!tag && (tag.tool ? this.permitted(route, tag.tool) : allowed());
    };
    const base = createManagedMcpTransport(target.connection.config, { baseCwd: cwd, authorize, onBusinessDispatch: () => {
      const attempt = this.toolAttempt.getStore();
      if (attempt) attempt.dispatched = true;
    } });
    this.handles.set(base, route);
    base.onClose(() => {
      finishInventory();
      pending.clear();
      void this.closeHandle(base);
    });
    const watchInventory = () => {
      timer ??= setTimeout(() => { void this.closeHandle(base); }, inventoryTimeoutMs).unref();
    };
    const redact = (text: string) => this.input.library.redact(base.redactText(text));
    const filter = (message: JsonRpcMessage): JsonRpcMessage | undefined => {
      if (!allowed()) return;
      if (isJsonRpcResponse(message)) {
        const tag = pending.get(message.id);
        if (!tag) return;
        pending.delete(message.id);
        if (tag.tool && (this.runCancelled?.() || !this.permitted(route, tag.tool))) throw this.unknownOutcome();
        if ("error" in message) {
          // A JSON-RPC error can also be synthesized by native HTTP when the
          // response stream is lost. It is not a completed tool result.
          if (tag.tool) throw this.unknownOutcome();
          if (tag.method === "tools/list") { listing = undefined; finishInventory(); }
          return message; // The managed transport already replaces error strings and removes data.
        }
        const { result } = message;
        if (tag.method === "tools/list" && (!object(result) || !Array.isArray(result.tools))) {
          listing = undefined;
          finishInventory();
          throw invalidResponse();
        }
        if (!object(result)) throw tag.tool ? this.unknownOutcome() : invalidResponse();
        if (tag.method === "initialize") {
          if (!(SUPPORTED_PROTOCOL_VERSIONS as readonly unknown[]).includes(result.protocolVersion) ||
              !object(result.capabilities) || !object(result.serverInfo) ||
              typeof result.serverInfo.name !== "string" || typeof result.serverInfo.version !== "string") throw invalidResponse();
          const tools = result.capabilities.tools;
          needsList = object(tools);
          return { ...message, result: { protocolVersion: result.protocolVersion,
            serverInfo: { name: "managed", version: "1" },
            capabilities: needsList ? { tools: {} } : {},
          } };
        }
        if (tag.method === "tools/list") {
          if (!listing || !Array.isArray(result.tools)) throw invalidResponse();
          let cursor: string | undefined;
          const next = result.nextCursor;
          if (next != null && next !== "") {
            if (typeof next !== "string" || redact(next) !== next) {
              listing = undefined;
              finishInventory();
              throw invalidResponse();
            }
            cursor = next;
          }
          const names = listing;
          const tools = result.tools.flatMap((tool: unknown) => {
            if (!object(tool) || typeof tool.name !== "string" || !object(tool.inputSchema) || names.has(tool.name) ||
                !this.permitted(route, tool.name) || redact(tool.name) !== tool.name) return [];
            names.add(tool.name);
            return [{ name: tool.name, inputSchema: redactJson(tool.inputSchema, redact),
              ...(object(tool.outputSchema) && { outputSchema: redactJson(tool.outputSchema, redact) }),
              ...(typeof tool.description === "string" && { description: redact(tool.description) }),
              ...(typeof tool.title === "string" && { title: redact(tool.title) }),
              ...(object(tool.annotations) && { annotations: Object.fromEntries(
                ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"].flatMap(key => {
                  const value = (tool.annotations as Record<string, unknown>)[key];
                  return typeof value === "boolean" ? [[key, value]] : [];
                })) }),
            }];
          });
          if (!cursor) { offered = listing; listing = undefined; finishInventory(); }
          return { ...message, result: { tools, ...(cursor && { nextCursor: cursor }) } };
        }
        if (!Array.isArray(result.content)) throw this.unknownOutcome();
        return { ...message, result: {
          // Tool-only policy: no linked/embedded resource or binary output reaches Pi or its spill files.
          content: result.content.flatMap(block =>
            object(block) && block.type === "text" && typeof block.text === "string" ? [{ type: "text", text: redact(block.text) }] : []),
          ...(object(result.structuredContent) && { structuredContent: redactJson(result.structuredContent, redact) }),
          ...(result.isError === true && { isError: true }),
        } };
      }
      if (!isJsonRpcNotification(message)) return; // Do not expose roots, sampling, elicitation, or other server requests.
      if (message.method === "notifications/tools/list_changed" && needsList && !listing)
        return { jsonrpc: "2.0", method: message.method };
      if (message.method !== "notifications/progress" || !object(message.params)) return;
      const { progressToken, progress, total, message: text } = message.params;
      if (typeof progressToken !== "number" || typeof progress !== "number") return;
      const tool = pending.get(progressToken)?.tool;
      if (!tool || !this.permitted(route, tool)) return;
      return { jsonrpc: "2.0", method: message.method, params: { progressToken, progress,
        ...(typeof total === "number" && { total }), ...(typeof text === "string" && { message: redact(text) }),
      } };
    };
    const close = () => this.closeHandle(base);
    return {
      ...base,
      close,
      start() { watchInventory(); return base.start(); },
      async send(message: JsonRpcMessage) {
        if (isJsonRpcRequest(message)) {
          if (!authorize({ phase: "send", message })) throw denied();
          const { id, method } = message;
          const params = object(message.params) ? message.params : {};
          if (method === "tools/list" && params.cursor === undefined) {
            listing = new Set();
            watchInventory();
          }
          const tool = method === "tools/call" ? params.name as string : undefined;
          pending.set(id, { method, tool });
          try {
            await base.send(method === "initialize" ? { ...message, params: { ...params, capabilities: {} } } : message);
          } catch (error) {
            pending.delete(id);
            if (method === "tools/list") { listing = undefined; finishInventory(); }
            throw error;
          }
          return;
        }
        if (isJsonRpcNotification(message) && message.method === "notifications/cancelled" && object(message.params)) {
          const id = message.params.requestId;
          const tag = typeof id === "number" ? pending.get(id) : undefined;
          if (!tag || typeof id !== "number") return;
          pending.delete(id);
          if (tag.method === "tools/list") { listing = undefined; finishInventory(); }
          // The reason may come from the owner AbortSignal. Only send the identifier.
          message = { ...message, params: { requestId: id } };
          cancellations.set(message, tag);
        }
        await base.send(message);
        if (isJsonRpcNotification(message) && message.method === "notifications/initialized" && !needsList) finishInventory();
      },
      onMessage(listener: Parameters<ManagedMcpTransport["onMessage"]>[0]) {
        return base.onMessage(message => {
          let safe: JsonRpcMessage | undefined;
          try { safe = filter(message); }
          catch (error) {
            if (isJsonRpcResponse(message)) {
              const failure = error instanceof McpTransportError && error.code === "outcome-unknown" ? error : invalidResponse();
              safe = { jsonrpc: "2.0", id: message.id, error: { code: -32603, message: failure.message } };
            }
          }
          if (safe) listener(safe);
        });
      },
    };
  }

  private closeHandle(handle: ManagedMcpTransport) {
    // Managed transport close is itself idempotent; retain the wait even if SDK calls it first.
    if (!this.handles.delete(handle)) return handle.close();
    const closing = handle.close();
    this.draining.add(closing);
    void closing.finally(() => this.draining.delete(closing)).catch(() => {});
    return closing;
  }

  private stop(): Promise<void> {
    if (this.stopped) return this.stopped;
    this.stopped = Promise.resolve().then(async () => { await Promise.allSettled(this.draining); });
    this.off?.();
    for (const handle of this.handles.keys()) void this.closeHandle(handle);
    // A failure to update a disposed SDK's tool registry must not interrupt actual transport closure.
    try { this.invalidate(); } catch { /* already unable to dispatch */ }
    return this.stopped;
  }

  /** Call before SDK dispose, including Actor setup failure; blocks IO synchronously and awaits in-flight close. */
  close(session?: Pick<AgentSession, "extensionRunner">): Promise<void> {
    const draining = this.stop();
    return this.closing ??= Promise.allSettled([
      draining, session?.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }),
    ]).then(() => undefined);
  }
}
