import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isJsonRpcNotification, isJsonRpcRequest, McpClient, McpTimeoutError } from "@earendil-works/pi-mcp";
import type { McpTestFailure, McpTestPreview, McpTestResult, McpToolSummary } from "../shared/mcp-servers.js";
import { McpLibrary } from "./mcp-library.js";
import { createManagedMcpTransport, McpTransportError, resolveMcpStdioCommand, resolveMcpStdioCwd, type ManagedMcpTransport } from "./mcp-transport.js";
import { samePath } from "./project-registry.js";
import { AppError } from "./store.js";

export interface McpTestProjectBinding { cwd: string; signal: AbortSignal }
/** Construct server-side only. Main must independently validate its action, session and original request. */
export type McpTestOwner =
  | { kind: "global" }
  | { kind: "project"; projectId: string; binding: McpTestProjectBinding }
  | { kind: "main"; projectId: string; sessionId: string; requestId: string; binding: McpTestProjectBinding };

export interface McpTestConfirmation extends McpTestPreview {
  testId: string;
  expiresAt: string;
  context: { kind: "global" } | { kind: "project" | "main"; projectId: string };
}
interface Pending {
  owner: McpTestOwner;
  preview: McpTestConfirmation;
  expires: number;
}
interface Active {
  pending: Pending;
  controller: AbortController;
  result: Promise<McpTestResult>;
}
type Completion = { status: "success"; tools: McpToolSummary[] } | { status: "failed"; reason: McpTestFailure } | { status: "cancelled" };
const unavailable = () => new AppError(409, "MCP_TEST_UNAVAILABLE", "测试确认已过期、已使用或不属于当前范围，请重新核对目标");
const changed = () => new AppError(409, "MCP_TEST_TARGET_CHANGED", "MCP 测试的实际执行目标已变化，请重新核对");
const badDirectory = () => new AppError(400, "MCP_TEST_CONFIGURATION", "MCP 测试工作目录或可执行文件不可用");
const busy = () => new AppError(409, "MCP_TEST_BUSY", "已有 MCP 测试进行中，请等待完成或取消");

function sameOwner(left: McpTestOwner, right: McpTestOwner) {
  if (left.kind === "global" || right.kind === "global") return left.kind === right.kind;
  if (left.kind !== right.kind || left.projectId !== right.projectId || left.binding.signal !== right.binding.signal ||
      !samePath(left.binding.cwd, right.binding.cwd)) return false;
  return left.kind === "project" || (right.kind === "main" && left.sessionId === right.sessionId && left.requestId === right.requestId);
}

function safeToolSummaries(tools: Awaited<ReturnType<McpClient["listTools"]>>, transport: ManagedMcpTransport): Completion {
  if (tools.length > 1000) return { status: "failed", reason: "invalid-tools" };
  const safe = (text: string) => {
    if (transport.redactText(text) !== text) return false;
    try { const decoded = decodeURIComponent(text); return transport.redactText(decoded) === decoded; } catch { return true; }
  };
  if (tools.some(tool => !safe(tool.name))) return { status: "failed", reason: "invalid-tools" };
  return { status: "success", tools: tools.map(({ name, description }) => ({ name,
    ...(typeof description === "string" && safe(description) ? { description } : {}),
  })) };
}

/** Owns user decisions and test attempts, never Actor connections. No tests are resumed from disk. */
export class McpTestService {
  readonly library: McpLibrary;
  private readonly pending = new Map<string, Pending>();
  private readonly active = new Map<string, Active>();
  private readonly unsubscribe: () => void;
  private stopped = false;
  private stopping?: Promise<void>;
  constructor(private readonly root: string, private readonly timing = { timeoutMs: 15_000, confirmationMs: 5 * 60_000 }) {
    this.library = new McpLibrary(root);
    this.unsubscribe = this.library.subscribe(change => {
      for (const { pending, controller } of this.active.values()) {
        if (pending.preview.serverId === change.serverId && change.reason !== "test") controller.abort();
      }
    });
  }

  private base(owner: McpTestOwner) {
    if (owner.kind !== "global") {
      if (owner.binding.signal.aborted) throw unavailable();
      try {
        if (!samePath(owner.binding.cwd, resolveMcpStdioCwd(owner.binding.cwd))) throw new Error();
      } catch { throw changed(); }
      return owner.binding.cwd;
    }
    // A relative cwd is resolved under a private, non-project test directory.
    const path = join(this.root, "mcp", "test-cwd");
    try {
      const parent = join(this.root, "mcp"); // library access has already prepared this parent
      if (!lstatSync(parent).isDirectory() || !samePath(join(realpathSync.native(this.root), "mcp"), realpathSync.native(parent))) throw new Error();
      mkdirSync(path, { mode: 0o700, recursive: true });
      if (!lstatSync(path).isDirectory() || !samePath(join(realpathSync.native(parent), "test-cwd"), realpathSync.native(path))) throw new Error();
      return realpathSync.native(path);
    } catch { throw badDirectory(); }
  }

  private target(serverId: string, expectedVersion: number, owner: McpTestOwner): {
    preview: McpTestPreview; baseCwd: string; record: ReturnType<McpLibrary["connectionForTest"]>;
  } {
    const record = this.library.connectionForTest(serverId, expectedVersion);
    if (record.config.type === "http") return { preview: this.library.testPreview(serverId, expectedVersion),
      baseCwd: owner.kind === "global" ? this.root : this.base(owner), record };
    const baseCwd = this.base(owner);
    let actualCwd: string, command: string;
    try {
      actualCwd = resolveMcpStdioCwd(baseCwd, record.config.cwd);
      command = resolveMcpStdioCommand(record.config.command, actualCwd);
    } catch { throw badDirectory(); }
    const preview = this.library.testPreview(serverId, expectedVersion, actualCwd);
    // Match the library's check of both encoded and decoded targets before emitting the resolved executable.
    let decoded = command;
    try { decoded = decodeURIComponent(command); } catch { /* literal path */ }
    if (this.library.redact(command) !== command || this.library.redact(decoded) !== decoded)
      throw new AppError(400, "MCP_UNSAFE_TARGET", "实际可执行文件路径包含凭据，不能测试");
    if (preview.target.type !== "stdio") throw changed();
    return { preview: { ...preview, target: { ...preview.target, command } }, baseCwd, record };
  }

  prepare(serverId: string, expectedVersion: number, owner: McpTestOwner): McpTestConfirmation {
    if (this.stopped) throw unavailable();
    const now = Date.now();
    for (const [id, data] of this.pending) {
      if (data.expires <= now || (data.owner.kind !== "global" && data.owner.binding.signal.aborted)) this.pending.delete(id);
    }
    if (this.pending.size >= 256) throw busy();
    const { preview } = this.target(serverId, expectedVersion, owner);
    const testId = randomUUID();
    const expires = now + this.timing.confirmationMs;
    const confirmation: McpTestConfirmation = { ...preview, testId, expiresAt: new Date(expires).toISOString(),
      context: owner.kind === "global" ? { kind: "global" } : { kind: owner.kind, projectId: owner.projectId } };
    // The caller (settings or Main) receives a detached public projection, not the capability record.
    this.pending.set(testId, { owner, preview: confirmation, expires });
    return structuredClone(confirmation);
  }

  private lookup(serverId: string, testId: string, owner: McpTestOwner) {
    const pending = this.pending.get(testId) ?? this.active.get(testId)?.pending;
    if (this.stopped || !pending || pending.preview.serverId !== serverId || !sameOwner(pending.owner, owner)) throw unavailable();
    return pending;
  }

  async confirm(serverId: string, testId: string, expectedVersion: number, owner: McpTestOwner, signal?: AbortSignal): Promise<McpTestResult> {
    const pending = this.lookup(serverId, testId, owner);
    if (!this.pending.has(testId) || pending.expires <= Date.now() || pending.preview.expectedVersion !== expectedVersion || signal?.aborted)
      throw unavailable();
    this.pending.delete(testId);
    if (this.active.size >= 8 || [...this.active.values()].some(test => test.pending.preview.serverId === serverId)) throw busy();
    const { preview, baseCwd, record } = this.target(serverId, expectedVersion, owner);
    if (JSON.stringify(preview.target) !== JSON.stringify(pending.preview.target) || preview.connectionVersion !== pending.preview.connectionVersion)
      throw changed();
    const controller = new AbortController();
    const signals = [controller.signal, ...(owner.kind === "global" ? [] : [owner.binding.signal]), ...(signal ? [signal] : [])];
    const result = this.run(record, preview, baseCwd, AbortSignal.any(signals));
    this.active.set(testId, { pending, controller, result });
    try { return await result; }
    finally { this.active.delete(testId); }
  }

  /** Returns null if a preview was discarded without executing. A started attempt is drained before returning. */
  async cancel(serverId: string, testId: string, owner: McpTestOwner): Promise<McpTestResult | null> {
    this.lookup(serverId, testId, owner);
    this.pending.delete(testId);
    const test = this.active.get(testId);
    if (!test) return null;
    test.controller.abort();
    return test.result;
  }

  private async run(record: ReturnType<McpLibrary["connectionForTest"]>, preview: McpTestPreview, baseCwd: string,
    cancelled: AbortSignal): Promise<McpTestResult> {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), this.timing.timeoutMs);
    const signal = AbortSignal.any([cancelled, timeout.signal]);
    const { serverId, expectedVersion } = preview;
    const client = new McpClient({ name: "PiDone MCP test", version: "1.0.0", requestTimeoutMs: this.timing.timeoutMs });
    let transport: ManagedMcpTransport | undefined;
    let completion: Completion = { status: "failed", reason: "connection" };
    let closeFailed = false;
    try {
      transport = createManagedMcpTransport(record.config, {
        baseCwd, signal, openGetStream: false,
        ...(preview.target.type === "stdio" && { expectedCwd: preview.target.actualCwd, expectedCommand: preview.target.command }),
        authorize: access => {
          if (signal.aborted || (access.phase === "dispatch" && access.method === "GET")) return false;
          this.library.connectionForTest(serverId, expectedVersion);
          if (access.phase === "start") return true;
          const { message } = access;
          return (isJsonRpcRequest(message) && (message.method === "initialize" || message.method === "tools/list")) ||
            (isJsonRpcNotification(message) && message.method === "notifications/initialized");
        },
      });
      await client.connect(transport);
      signal.throwIfAborted();
      completion = safeToolSummaries(await client.listTools({ signal }), transport);
    } catch (error) {
      if (error instanceof McpTimeoutError) completion = { status: "failed", reason: "timeout" };
      else if (error instanceof McpTransportError && error.code === "configuration") completion = { status: "failed", reason: "configuration" };
      // Native errors may contain server data. No raw errors, instructions or diagnostic notifications escape.
    } finally {
      clearTimeout(timer);
      try { await client.close(); } catch { closeFailed = true; }
      try { await transport?.close(); } catch { closeFailed = true; }
    }
    if (closeFailed) completion = { status: "failed", reason: "close" };
    else if (cancelled.aborted) completion = { status: "cancelled" };
    else if (timeout.signal.aborted) completion = { status: "failed", reason: "timeout" };
    return this.library.finishTest(serverId, expectedVersion, completion);
  }

  drain(binding: AbortSignal): Promise<void> {
    for (const [id, pending] of this.pending) {
      if (pending.owner.kind !== "global" && pending.owner.binding.signal === binding) this.pending.delete(id);
    }
    const owned = [...this.active.values()].filter(({ pending }) => pending.owner.kind !== "global" && pending.owner.binding.signal === binding);
    return Promise.allSettled(owned.map(test => test.result)).then(() => {});
  }

  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.stopped = true;
    this.pending.clear();
    this.unsubscribe();
    for (const test of this.active.values()) test.controller.abort();
    return this.stopping = Promise.allSettled([...this.active.values()].map(test => test.result)).then(() => {});
  }
}
