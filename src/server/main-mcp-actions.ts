import { z } from "zod";
import {
  mainMcpActionDecisionSchema, proposeMainMcpActionSchema, proposeMainMcpToolParameters,
  type MainMcpActionCard, type MainMcpStep, type MainMcpStepResult,
} from "../shared/main-mcp-actions.js";
import type { Role } from "../shared/contracts.js";
import {
  mcpNamespaceKey, mcpVariableNames, type McpCredentialField, type McpPublicTarget,
  type McpServerView, type McpTestPreviewTarget,
} from "../shared/mcp-servers.js";
import { MainMcpActionStore, mainMcpDecisionUnavailable } from "./main-mcp-action-store.js";
import type { MainSkillRequest } from "./main-skill-action-store.js";
import type { McpGrantAuthority } from "./mcp-grants.js";
import type { McpTestOwner, McpTestProjectBinding, McpTestService } from "./mcp-test.js";
import { resolveMcpStdioCommand, resolveMcpStdioCwd } from "./mcp-transport.js";
import { samePath } from "./project-registry.js";
import { AppError, newId } from "./store.js";
import { tool } from "./agents.js";

type Proposal = z.output<typeof proposeMainMcpActionSchema>;
type Candidate = Extract<Proposal, { operation: "add" }>["config"];
type Permit = { sessionId: string; request: MainSkillRequest; candidate?: Candidate; expires: number; disconnect?: AbortSignal };
type Active = { card: MainMcpActionCard; controller: AbortController; work: Promise<MainMcpActionCard>; removed?: boolean };
type Owner = Extract<McpTestOwner, { kind: "main" }>;
const lifetime = 30 * 60_000;
const proposalEnvelope = z.strictObject({ proposal: proposeMainMcpActionSchema });
const notRun = Object.freeze({ status: "not-run" } as const);
const success = Object.freeze({ status: "success" } as const);
const cancelled = Object.freeze({ status: "cancelled" } as const);
const invalid = () => new AppError(400, "MAIN_MCP_INVALID_INPUT", "请提供明确的 MCP 操作和目标；凭据请在设置填写或使用环境变量引用");
const missingRequest = () => new AppError(409, "MAIN_MCP_REQUEST_REQUIRED", "MCP 操作须关联原会话的真实用户请求");
const stale = () => new AppError(409, "MAIN_MCP_TARGET_CHANGED", "MCP 目标、清单或角色分配已变化，请重新核对");
const unsafe = () => new AppError(400, "MCP_UNSAFE_TARGET", "无法安全展示 MCP 目标，请在设置中核对");
const badDirectory = () => new AppError(400, "MCP_TEST_CONFIGURATION", "MCP 工作目录或可执行文件不可用，请在设置中核对");

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw invalid(); // Do not echo Zod issues with model-supplied names or values.
  return result.data;
}
function failed(error: unknown): MainMcpStepResult {
  if (error instanceof AppError) {
    switch (error.code) {
      case "MCP_NAME_CONFLICT": return { status: "failed", reason: "conflict" };
      case "MCP_UNSAFE_TARGET": case "MCP_TEST_CONFIGURATION": case "MCP_INVALID_INPUT":
        return { status: "failed", reason: "configuration" };
      case "MCP_VERSION_CONFLICT": case "MCP_TEST_TARGET_CHANGED": case "MCP_SERVER_DISABLED": case "MCP_SERVER_NOT_FOUND":
      case "MCP_GRANT_VERSION_CONFLICT": case "MCP_SCOPE_UNAVAILABLE": case "MAIN_MCP_TARGET_CHANGED": case "MAIN_MCP_REQUEST_REQUIRED":
        return { status: "failed", reason: "stale" };
      case "MCP_TEST_BUSY": case "MCP_TEST_UNAVAILABLE":
        return { status: "failed", reason: "unavailable" };
    }
  }
  return { status: "unknown" }; // Never claim no write after an unclassified/interrupted outcome.
}
function sameRequest(left: MainSkillRequest, right: MainSkillRequest | undefined) {
  return right?.requestId === left.requestId && right.sdkEntryId === left.sdkEntryId && right.sdkSessionFile === left.sdkSessionFile;
}
function currentInventory(server: McpServerView) {
  const { inventory } = server;
  return server.enabled && server.target && server.lastTest?.status === "success" && inventory?.connectionVersion === server.connectionVersion
    ? { version: inventory.version, toolNames: inventory.tools.map(tool => tool.name) } : null;
}
function credentialFields(fields: Record<string, string>, http: boolean): McpCredentialField[] {
  return Object.entries(fields).map(([key, value]) => ({ key: http ? key.toLowerCase() : key, variables: mcpVariableNames(value) }))
    .sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}
function samePreview(left: Pick<MainMcpActionCard, "target" | "credentialFields">, right: typeof left) {
  return JSON.stringify([left.target, left.credentialFields]) === JSON.stringify([right.target, right.credentialFields]);
}

export interface MainMcpActionsOptions {
  projectId: string;
  store: MainMcpActionStore;
  tests: McpTestService;
  grants: McpGrantAuthority;
  binding: McpTestProjectBinding;
  /** Trusted Main integration: verify the exact SDK user entry in this session/branch, not a model claim or latest message.
   * This must work after the proposing model turn ends and must not create or resume a model session. */
  validateRequest: (sessionId: string, request: Readonly<MainSkillRequest>) => boolean;
  notify?: (sessionId: string) => void;
}

/** One instance per admitted project Runtime, with its own authority and request anchors.
 * Only status and propose belong in Main tools. list/decide are user-facing operations behind project/session/Host/Origin checks. */
export class MainMcpActions {
  private readonly permits = new Map<string, Permit>();
  private readonly active = new Map<string, Active>();
  private closed = false;

  constructor(private readonly options: MainMcpActionsOptions) {
    options.store.recover(options.projectId);
  }
  private get library() { return this.options.tests.library; }
  private get store() { return this.options.store; }

  tools(sessionId: string, origin: (signal?: AbortSignal) => MainSkillRequest | undefined) {
    const proposal = tool("propose_mcp_action", "在原 Main 请求中提出 MCP 添加、独立测试或本项目授权操作卡。现有服务器用 MCP 状态查询返回的 ID 和版本；用户决定前不执行。",
      z.unknown(), (args, signal) => {
        this.propose(sessionId, parse(proposalEnvelope, args).proposal, () => origin(signal), signal);
        return { awaitingDecision: true };
      }, proposeMainMcpToolParameters);
    // Pi's generic schema errors echo raw tool arguments. Validate before
    // Pi's schema check, returning only our bounded error for malformed input.
    proposal.prepareArguments = args => { parse(proposalEnvelope, args); return args; };
    const statusInput = z.strictObject({});
    const status = tool("mcp_status", "查询全局 MCP 服务器的脱敏状态及本项目三角色的分配。不连接、不测试、不返回未授权工具清单。",
      statusInput, () => this.status(sessionId));
    status.prepareArguments = args => parse(statusInput, args);
    return [status, proposal];
  }

  status(sessionId: string) {
    this.requireOpen();
    this.store.requireMain(sessionId);
    return this.options.grants.status();
  }

  /** The origin closure is provided by the running Main SDK turn, never by tool arguments.
   * The returned card is for the workbench only. Agent tool results need only `{ awaitingDecision: true }`. */
  propose(sessionId: string, input: unknown, origin: () => MainSkillRequest | undefined, signal?: AbortSignal): MainMcpActionCard {
    this.requireOpen(signal);
    const source = origin();
    if (!source) throw missingRequest();
    const request = { ...source };
    this.requireRequest(sessionId, request);
    const plan = parse(proposeMainMcpActionSchema, input);
    const proposed = this.prepare(plan);
    this.requireOpen(signal);
    if (!sameRequest(request, origin())) throw missingRequest();
    this.requireRequest(sessionId, request);
    const at = Date.now();
    this.prune(at);
    const card = this.store.create({ ...proposed, id: newId("MC"), projectId: this.options.projectId, sessionId,
      requestId: request.requestId, revision: 1, status: "pending", createdAt: new Date(at).toISOString(), expiresAt: new Date(at + lifetime).toISOString() });
    this.permits.set(card.id, { sessionId, request, expires: at + lifetime, ...(plan.operation === "add" && { candidate: plan.config }) });
    this.changed(sessionId);
    return this.visible(card);
  }

  list(sessionId: string) {
    return this.store.list(this.options.projectId, sessionId).map(card => this.visible(card));
  }

  /** Optional signal is for premature HTTP disconnect only, not normal response completion. */
  async decide(sessionId: string, id: string, input: unknown, signal?: AbortSignal): Promise<MainMcpActionCard> {
    this.requireOpen();
    const decision = parse(mainMcpActionDecisionSchema, input);
    let card = this.store.get(this.options.projectId, sessionId, id);
    if (card.requestId !== decision.requestId || card.revision !== decision.expectedRevision || card.action !== decision.action)
      throw mainMcpDecisionUnavailable();
    const active = this.active.get(id);
    if (card.status === "applying" && active && decision.decision === "cancel" && card.steps.test?.status === "running") {
      active.card = this.store.move(card, { status: "cancelling" });
      active.controller.abort();
      this.changed(sessionId);
      return active.work;
    }
    const permit = this.permitted(id);
    if (card.status !== "pending" || !permit) throw mainMcpDecisionUnavailable();
    if (signal?.aborted) {
      this.expire(card);
      throw mainMcpDecisionUnavailable();
    }
    try { this.requireRequest(sessionId, permit.request); }
    catch (error) { this.expire(card); throw error; }
    if (decision.decision === "cancel") {
      card = this.store.move(card, { status: "cancelled", steps: { ...card.steps, [this.firstStep(card)]: cancelled } });
      this.permits.delete(id);
      this.changed(sessionId);
      return this.visible(card);
    }
    const selections = "selections" in decision ? decision.selections : undefined;
    if (selections?.some(choice => !card.roles.some(role => role.role === choice.role) ||
        !choice.toolNames.every(name => card.inventory?.toolNames.includes(name)))) throw invalid();
    // CAS first, before notifying observers or invoking library/authority methods.
    card = this.store.move(card, { status: "applying" });
    this.permits.delete(id);
    const controller = new AbortController();
    const stop = AbortSignal.any([controller.signal, this.options.binding.signal,
      ...(permit.disconnect ? [permit.disconnect] : []), ...(signal ? [signal] : [])]);
    const work = Promise.resolve().then(() => this.apply(entry, permit, stop, selections, signal)).finally(() => {
      if (this.active.get(id) === entry) this.active.delete(id);
    });
    const entry: Active = { card, controller, work };
    this.active.set(id, entry);
    this.changed(sessionId);
    return work;
  }

  /** Stop invalidates current cards and aborts in-flight tests; no work is resumed automatically. */
  stop(sessionId: string, removed = false) {
    const active = [...this.active.values()].filter(operation => operation.card.sessionId === sessionId);
    for (const operation of active) {
      if (removed) operation.removed = true;
      operation.controller.abort();
    }
    if (removed) {
      // The successful deletion already removed durable cards by foreign-key cascade.
      for (const [id, permit] of this.permits) if (permit.sessionId === sessionId) this.permits.delete(id);
    } else {
      for (const card of this.store.list(this.options.projectId, sessionId))
        if (card.status === "pending" && this.permits.has(card.id)) this.expire(card);
    }
    return Promise.allSettled(active.map(entry => entry.work));
  }
  /** Close before disposing of the project's Store or grants. Does not close the shared testing service. */
  async close() {
    this.closed = true;
    this.permits.clear();
    for (const entry of this.active.values()) entry.controller.abort();
    await Promise.allSettled([...this.active.values()].map(entry => entry.work));
  }

  private requireOpen(signal?: AbortSignal) {
    if (this.closed || this.options.binding.signal.aborted || signal?.aborted) throw mainMcpDecisionUnavailable();
  }
  private requireRequest(sessionId: string, request: MainSkillRequest) {
    this.store.requireUserRequest(sessionId, request.requestId);
    if (!request.sdkEntryId || !request.sdkSessionFile || !this.options.validateRequest(sessionId, request)) throw missingRequest();
  }
  private changed(sessionId: string) {
    try { this.options.notify?.(sessionId); } catch { /* Notification cannot undo a committed decision. */ }
  }
  private prune(at: number) {
    for (const [id, permit] of this.permits) if (permit.expires <= at || permit.disconnect?.aborted) this.permits.delete(id);
  }
  private permitted(id: string) {
    const permit = this.permits.get(id);
    if (permit && !this.closed && !this.options.binding.signal.aborted && permit.expires > Date.now() && !permit.disconnect?.aborted)
      return permit;
  }
  private expire(card: MainMcpActionCard) {
    this.permits.delete(card.id);
    this.store.move(card, { status: "expired" });
    this.changed(card.sessionId);
  }
  private firstStep(card: MainMcpActionCard): MainMcpStep {
    return card.action === "save-and-test" ? "save" : card.action;
  }

  private credentialValues(fields: readonly McpCredentialField[]) {
    return fields.flatMap(field => field.variables.flatMap(name => {
      const value = Object.hasOwn(process.env, name) ? process.env[name] : undefined;
      if (!value?.trim()) return [];
      let encoded = value;
      try { encoded = encodeURIComponent(value); } catch { /* literal only */ }
      return [value, encoded];
    }));
  }
  private allPublic(texts: string[], values: readonly string[]) {
    // Test the literal and decoded forms in one library read. False positives at a separator fail closed.
    const joined = texts.flatMap(text => {
      try { return [text, decodeURIComponent(text)]; } catch { return [text]; }
    }).join("\0");
    return this.library.redact(joined, values) === joined;
  }
  private publicPreview(name: string, target: McpTestPreviewTarget | McpPublicTarget, fields: McpCredentialField[], values = this.credentialValues(fields)) {
    const publicParts = target.type === "stdio"
      ? [target.command, ...target.args, ...(target.cwd ? [target.cwd] : []), ...("actualCwd" in target ? [target.actualCwd] : [])]
      : [target.url];
    return this.allPublic([name, ...publicParts, ...fields.flatMap(field => [field.key, ...field.variables])], values);
  }
  /** History is read-only and reuses today's credential filter before going to the workbench. */
  private visible(card: MainMcpActionCard): MainMcpActionCard {
    const values = this.credentialValues(card.credentialFields);
    const safe = (texts: string[]) => this.allPublic(texts, values);
    const inventory = card.inventory && safe(card.inventory.toolNames) ? card.inventory : null;
    const showTarget = card.target && this.publicPreview(card.server.name, card.target, card.credentialFields, values);
    return { ...card, status: card.status === "pending" && !this.permitted(card.id) ? "expired" : card.status,
      target: showTarget ? card.target : null, credentialFields: showTarget ? card.credentialFields : [],
      server: { ...card.server, name: safe([card.server.name]) ? card.server.name : "[REDACTED]" }, inventory,
      roles: card.roles.map(({ previousToolNames, ...role }) => ({ ...role, previousToolNames: safe(previousToolNames) ? previousToolNames : [] })),
      ...(card.selections && { selections: card.selections.map(({ role, toolNames }) => ({ role, toolNames: safe(toolNames) ? toolNames : [] })) }) };
  }

  private baseCwd() {
    const { cwd } = this.options.binding;
    try { if (samePath(cwd, resolveMcpStdioCwd(cwd))) return cwd; }
    catch { /* collapse filesystem diagnostics */ }
    throw badDirectory();
  }
  private resolveTarget(target: McpPublicTarget): McpTestPreviewTarget {
    const base = this.baseCwd();
    if (target.type === "http") return target;
    try {
      const actualCwd = resolveMcpStdioCwd(base, target.cwd);
      return { ...target, command: resolveMcpStdioCommand(target.command, actualCwd), actualCwd };
    } catch { throw badDirectory(); }
  }
  private previewCandidate(config: Candidate) {
    const target: McpPublicTarget = "command" in config
      ? { type: "stdio", command: config.command, args: config.args ?? [], ...(config.cwd !== undefined && { cwd: config.cwd }) }
      : { type: "http", url: config.url };
    const http = !("command" in config);
    const templates = ("command" in config ? config.env : config.headers) ?? {};
    const fields = credentialFields(templates, http);
    const values = [...this.credentialValues(fields), ...Object.values(templates), ...Object.values(templates).map(template =>
      template.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (reference, name: string) =>
        (Object.hasOwn(process.env, name) ? process.env[name] : undefined) || reference))];
    if (!this.publicPreview(config.name, target, fields, values)) throw unsafe();
    const resolved = this.resolveTarget(target);
    if (!this.publicPreview(config.name, resolved, fields, values)) throw unsafe();
    return { target: resolved, credentialFields: fields };
  }
  private previewStored(server: McpServerView) {
    if (!server.target) throw unsafe();
    const target = this.resolveTarget(server.target);
    // Reuse the library's preview and safety rules, then replace the configured executable with its real path.
    const preview = this.library.testPreview(server.id, server.version, target.type === "stdio" ? target.actualCwd : undefined);
    if (!this.publicPreview(preview.name, target, preview.credentialFields)) throw unsafe();
    return { target, credentialFields: preview.credentialFields };
  }
  private rolesFor(roles: Role[], serverId?: string): MainMcpActionCard["roles"] {
    if (!roles.length) return [];
    const state = this.options.grants.status().roles;
    return roles.map(role => ({ role, expectedVersion: state[role].version,
      previousToolNames: state[role].assignments.find(assignment => assignment.serverId === serverId)?.toolNames ?? [] }));
  }
  private requireRoles(roles: MainMcpActionCard["roles"]) {
    const actual = this.rolesFor(roles.map(entry => entry.role));
    if (roles.some((role, i) => role.expectedVersion !== actual[i]!.expectedVersion)) throw stale();
  }
  private serverOf(server: McpServerView): MainMcpActionCard["server"] {
    const { id, name, type, enabled, version, connectionVersion } = server;
    return { id, name, type, enabled, version, connectionVersion };
  }
  private prepare(plan: Proposal): Pick<MainMcpActionCard, "server" | "target" | "credentialFields" | "risk" | "action" | "steps" | "lastTest" | "roles" | "inventory"> {
    if (plan.operation === "add") {
      if (this.library.list().some(server => mcpNamespaceKey(server.name) === mcpNamespaceKey(plan.config.name)))
        throw new AppError(409, "MCP_NAME_CONFLICT", "MCP 服务器名称重复或工具命名空间冲突");
      const preview = this.previewCandidate(plan.config);
      const type = preview.target.type;
      return { ...preview, server: { id: null, name: plan.config.name, enabled: plan.config.enabled ?? true, type,
        version: null, connectionVersion: null }, risk: type === "stdio" ? "local-program" : "network",
        action: plan.test ? "save-and-test" : "save", lastTest: null, inventory: null,
        roles: this.rolesFor(plan.roles ?? []), steps: { save: notRun, ...(plan.test && { test: notRun }), ...(plan.roles && { grant: notRun }) } };
    }
    const server = this.library.detail(plan.serverId);
    if (server.version !== plan.expectedVersion || !server.enabled) throw stale();
    if (!server.target) throw unsafe();
    const test = plan.operation === "test";
    const inventory = test ? null : currentInventory(server);
    if (!test && !inventory?.toolNames.length) throw new AppError(409, "MAIN_MCP_INVENTORY_REQUIRED", "请先测试服务器并核对实际工具清单");
    const preview = this.previewStored(server);
    return { ...preview, server: this.serverOf(server), risk: server.type === "stdio" ? "local-program" : "network",
      action: plan.operation, inventory, lastTest: server.lastTest, roles: this.rolesFor(plan.roles ?? [], server.id),
      steps: { ...(test && { test: notRun }), ...(plan.roles && { grant: notRun }) } };
  }

  private move(active: Active, patch: Parameters<MainMcpActionStore["move"]>[1]) {
    if (active.removed) throw new AppError(404, "SESSION_NOT_FOUND", "找不到这个会话");
    active.card = this.store.move(active.card, patch);
    this.changed(active.card.sessionId);
  }
  private step(active: Active, step: MainMcpStep, result: MainMcpStepResult, patch?: Parameters<MainMcpActionStore["move"]>[1]) {
    this.move(active, { ...patch, steps: { ...active.card.steps, [step]: result } });
  }
  private async apply(active: Active, permit: Permit, signal: AbortSignal, selections?: MainMcpActionCard["selections"], disconnect?: AbortSignal) {
    const { sessionId, requestId, projectId, action } = active.card;
    const owner: Owner = { kind: "main", sessionId, requestId, projectId, binding: this.options.binding };
    let step = this.firstStep(active.card);
    const validate = () => { signal.throwIfAborted(); this.requireRequest(sessionId, permit.request); };
    try {
      validate();
      if (step === "save") {
        const candidate = permit.candidate;
        if (!candidate) throw stale();
        this.step(active, "save", { status: "running" });
        validate();
        if (!samePreview(active.card, this.previewCandidate(candidate))) throw stale();
        const saved = this.library.create(candidate);
        delete permit.candidate;
        this.step(active, "save", success, { server: this.serverOf(saved) });
        if (action === "save-and-test") step = "test";
      }
      if (step === "test") {
        validate();
        const { id, version, connectionVersion } = active.card.server;
        if (id === null || version === null || connectionVersion === null) throw stale();
        const prepared = this.options.tests.prepare(id, version, owner);
        const tested = await (async () => {
          try {
            if (prepared.connectionVersion !== connectionVersion || prepared.name !== active.card.server.name || !samePreview(active.card, prepared)) throw stale();
            this.step(active, "test", { status: "running" });
            validate();
            return await this.options.tests.confirm(id, prepared.testId, version, owner, signal);
          } finally {
            // If comparison or cancellation failed before confirm consumed the permit, discard it.
            await this.options.tests.cancel(id, prepared.testId, owner).catch(() => {});
          }
        })();
        const outcome = tested.result;
        const result = outcome.status === "failed" ? { status: "failed", reason: outcome.reason } as const :
          outcome.status === "success" ? success : cancelled;
        // Save the real test result before checking whether a new decision can be offered.
        this.step(active, "test", result, { lastTest: outcome, server: { ...active.card.server, version: version + 1 } });
        if (outcome.status === "success" && active.card.roles.length && active.card.status !== "cancelling") {
          step = "grant";
          validate();
          const server = this.library.detail(id);
          const inventory = currentInventory(server);
          if (server.version !== version + 1 || server.connectionVersion !== connectionVersion || !inventory ||
              inventory.version !== tested.inventory?.version || !samePreview(active.card, this.previewStored(server))) throw stale();
          this.requireRoles(active.card.roles);
          if (inventory.toolNames.length && permit.expires > Date.now()) {
            this.permits.set(active.card.id, { ...permit, disconnect });
            this.move(active, { server: this.serverOf(server), inventory, status: "pending", action: "grant" });
            return this.visible(active.card);
          }
          this.step(active, "grant", { status: "failed", reason: inventory.toolNames.length ? "stale" : "no-tools" });
        }
      } else if (step === "grant") {
        const { server, inventory, roles } = active.card;
        if (!server.id || !inventory || !selections?.length) throw stale();
        this.step(active, "grant", { status: "running" });
        validate();
        const current = this.library.detail(server.id);
        if (current.version !== server.version || current.connectionVersion !== server.connectionVersion ||
            currentInventory(current)?.version !== inventory.version || !samePreview(active.card, this.previewStored(current))) throw stale();
        this.options.grants.update({ roles: selections.map(({ role, toolNames }) => ({ role,
          expectedVersion: roles.find(entry => entry.role === role)!.expectedVersion,
          changes: [{ action: "set", serverId: server.id, expectedServerVersion: server.version,
            connectionVersion: server.connectionVersion, inventoryVersion: inventory.version, toolNames }],
        })) });
        this.step(active, "grant", success, { selections });
      }
    } catch (error) {
      if (active.removed) throw error;
      const result = failed(error);
      this.step(active, step, signal.aborted && (error === signal.reason || active.card.status === "cancelling") ? cancelled : result);
    }
    this.move(active, { status: "resolved" });
    return this.visible(active.card);
  }
}
