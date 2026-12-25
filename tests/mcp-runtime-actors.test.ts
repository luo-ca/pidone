import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { McpTestService } from "../src/server/mcp-test.js";
import { resolveExecutionTeam } from "../src/server/execution-presets.js";
import { Runtime } from "../src/server/runtime.js";
import { newId, now, Store } from "../src/server/store.js";
import type { Role, Task } from "../src/shared/contracts.js";
import type { McpServerView } from "../src/shared/mcp-servers.js";
import type { ExecutionMcpSelection } from "../src/shared/execution-presets.js";
import { exec, gitProject, reviewedProposalFixture, taskFixture, tempDir, testConfig, writeFixturePlan } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

const script = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const readTool = "fixture_read", writeTool = "fixture_write";
const alias = (server: McpServerView, name: string) => `mcp__pd_${server.id.slice(4)}_v${server.connectionVersion}__${name}`;
const call = (name: string, args: object, id: string) => anthropicToolResponse(name, args, "tool_use", `toolu_${id}`);
const search = (id: string) => call("tool_search", { query: "Read the native fixture ledger count and working directory" }, id);
const done = anthropicTextResponse("Fixture completed");
const cleanups: (() => unknown | Promise<unknown>)[] = [];
const until = (check: () => unknown | Promise<unknown>) => vi.waitFor(check, { timeout: 8_000, interval: 20 });
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  cleanups.push(() => resolve());
  return { promise, resolve };
}

afterEach(async () => {
  const results: unknown[] = [];
  while (cleanups.length) {
    try { await cleanups.pop()!(); } catch (error) { results.push(error); }
  }
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (results.length) throw new AggregateError(results, "Runtime MCP fixture cleanup failed");
});

type Part = { type: string; text?: string; tool_use_id?: string; is_error?: boolean };
type ModelRequest = { tools?: { name: string }[]; messages: { role: string; content: Part[] }[] };
type LedgerEntry = { event: string; name?: string; cwd?: string; pid?: number; known?: boolean };
const disconnected = 'event: error\ndata: {"type":"error","error":{"type":"api_error","message":"connection lost"}}\n\n';
const unavailable = Symbol("HTTP 503");
type Endpoint = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["endpoint"]>>;
const tools = (body: ModelRequest) => body.tools?.map(tool => tool.name) ?? [];
const last = (body: ModelRequest) => body.messages.at(-1)?.content ?? [];
const receipt = (body: ModelRequest, id: string) => last(body).find(part => part.tool_use_id === `toolu_${id}`);
const received = (body: ModelRequest, id: string) => !!receipt(body, id);
const prompt = (body: ModelRequest) => last(body).find(p => p.type === "text")?.text ?? "";
const eventOf = (body: ModelRequest) => prompt(body).startsWith('{"event":') ? JSON.parse(prompt(body)) : undefined;

async function fixture(respond: (body: ModelRequest) => string | typeof unavailable | Promise<string | typeof unavailable>) {
  const root = await tempDir();
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const pi = join(root, "pi");
  await mkdir(pi);
  vi.stubEnv("PI_CODING_AGENT_DIR", pi);
  const tests = new McpTestService(root);
  const { library } = tests;
  cleanups.push(async () => { await tests.stop(); library.close(); });
  const requests: ModelRequest[] = [];
  const model = createServer(async (incoming, response) => {
    try {
      let raw = "";
      for await (const chunk of incoming) raw += chunk;
      const body = JSON.parse(raw) as ModelRequest;
      requests.push(body);
      const events = await respond(body);
      if (response.destroyed) return;
      if (events === unavailable) response.writeHead(503).end();
      else response.writeHead(200, { "content-type": "text/event-stream" }).end(events);
    } catch { if (!response.destroyed) response.writeHead(500).end(); }
  }).listen(0, "127.0.0.1");
  await once(model, "listening");
  cleanups.push(async () => {
    model.closeAllConnections();
    await new Promise<void>((resolve, reject) => model.close(error => error ? reject(error) : resolve()));
  });
  const address = model.address();
  if (!address || typeof address === "string") throw new Error("Missing model port");
  const project = async (cwd: string) => {
    const data = await tempDir();
    cleanups.push(() => rm(data, { recursive: true, force: true }));
    const config = { ...testConfig(cwd, data, 0), piDir: pi, mcpTests: tests };
    const db = join(data, "workbench.sqlite");
    const open = () => {
      const store = new Store(db);
      const runtime = new Runtime(config, store);
      let closing: Promise<void> | undefined;
      const close = () => closing ??= runtime.close().finally(() => store.close());
      cleanups.push(close);
      const main = store.sessions().find(session => session.target === "main")!.id;
      return { store, runtime, main, close, cwd,
        idle: (sessionId = main) => until(() => expect(runtime.snapshot().busySessionIds).not.toContain(sessionId)),
        grant: (role: Role, server: McpServerView, toolNames: string[]) => runtime.mcpGrants!.update({ roles: [{
          role, expectedVersion: runtime.mcpGrants!.snapshot(role).version,
          changes: [toolNames.length ? { action: "set", serverId: server.id, expectedServerVersion: server.version,
            connectionVersion: server.connectionVersion, inventoryVersion: server.inventory!.version, toolNames }
            : { action: "remove", serverId: server.id }],
        }] }),
      };
    };
    const p = open();
    p.store.renameSession(p.main, "Controlled Main");
    p.runtime.factory.modelSettingsStore.save({ protocol: "anthropic", modelId: "fixture", apiKey: "fixture-model-key",
      baseUrl: `http://127.0.0.1:${address.port}`, expectedRevision: 0 });
    return { ...p, reopen: open };
  };
  async function endpoint(mode: "stdio" | "http", cwd: string, startup = "ok", name = mode as string) {
    const path = join(root, `${name}.jsonl`);
    let entry: McpServerView;
    if (mode === "stdio") {
      await mkdir(join(cwd, "mcp-cwd"), { recursive: true });
      entry = library.create({ name, command: process.execPath, args: [script, mode, path], cwd: "mcp-cwd",
        ...(startup !== "ok" && { env: { MCP_FIXTURE_STARTUP: startup } }) });
    } else {
      const child = spawn(process.execPath, [script, mode, path], { cwd, stdio: ["ignore", "pipe", "inherit"] });
      const exited = once(child, "close");
      cleanups.push(async () => { if (child.exitCode === null && child.signalCode === null) child.kill(); await exited; });
      const lines = createInterface({ input: child.stdout });
      try {
        const [url] = await once(lines, "line", { signal: AbortSignal.timeout(5_000) });
        entry = library.create({ name, url });
      } finally { lines.close(); }
    }
    const ledger = async (): Promise<LedgerEntry[]> => {
      const body = await readFile(path, "utf8").catch(error => {
        if (error.code === "ENOENT") return "";
        throw error;
      });
      return body.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    };
    if (startup === "ok") {
      const owner = { kind: "project", projectId: "fixture-project", binding: { cwd, signal: new AbortController().signal } } as const;
      const preview = tests.prepare(entry.id, entry.version, owner);
      expect(await tests.confirm(entry.id, preview.testId, entry.version, owner)).toMatchObject({ result: { status: "success" } });
    } else {
      // Reviewed fixture whose next handshake stalls (equivalent to a server
      // failing after its last successful test).
      library.finishTest(entry.id, entry.version, { status: "success", tools: [{ name: readTool }] });
    }
    entry = library.detail(entry.id);
    const baseline = (await ledger()).length;
    const wire = async () => (await ledger()).slice(baseline);
    return { entry, wire, read: alias(entry, readTool), write: alias(entry, writeTool),
      calls: async () => (await wire()).filter(e => e.event === "tools/call").map(e => e.name),
      closes: async () => (await wire()).filter(e => mode === "stdio" ? e.event === "exit" : e.event === "http-delete" && e.known).length };
  }
  return { root, requests, project, endpoint };
}

async function trackFixtureCwd(cwd: string) {
  await mkdir(join(cwd, "mcp-cwd"), { recursive: true });
  await writeFile(join(cwd, "mcp-cwd", ".keep"), "Fixture working directory\n");
  await exec("git", ["add", "mcp-cwd/.keep"], { cwd });
  await exec("git", ["-c", "user.name=PiDone Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", "commit", "-m", "Add fixture cwd"], { cwd });
}

function verifyDiscovery(req: ModelRequest, allowed: string, denied: string) {
  expect(tools(req)).toEqual(expect.arrayContaining(["read", "tool_search"]));
  expect(tools(req)).not.toContain(allowed);
  expect(tools(req)).not.toContain(denied);
}

it("does not expand admitted Main or its queued supplement, then replaces the Actor and blocks live revocation", async () => {
  const first = gate(), expand = gate(), revokeReceipt = gate();
  let stdio: Endpoint;
  const harness = await fixture(async body => {
    if (prompt(body) === "active-main") { await first.promise; return anthropicTextResponse("Initial turn complete"); }
    if (body.messages.at(-1)?.content.some(p => p.text === "queued-main")) return search("queued_search");
    if (received(body, "queued_search")) return call(stdio.read, {}, "queued_read");
    if (received(body, "queued_read")) return call(stdio.write, {}, "queued_deny");
    if (prompt(body) === "fresh-main") return search("fresh_search");
    if (received(body, "fresh_search")) return call(stdio.write, {}, "fresh_write");
    if (received(body, "fresh_write")) { await expand.promise; return call(stdio.read, {}, "revoked_read"); }
    if (received(body, "revoked_read")) await revokeReceipt.promise;
    if (prompt(body) === "after-regrant") return search("regrant_search");
    if (received(body, "regrant_search")) return call(stdio.read, {}, "regrant_read");
    return done;
  });
  const cwd = join(harness.root, "project");
  await mkdir(cwd);
  const p = await harness.project(cwd);
  // Gate cleanup must run before Runtime close even if an assertion fails.
  cleanups.push(() => { first.resolve(); expand.resolve(); revokeReceipt.resolve(); });
  stdio = await harness.endpoint("stdio", cwd);
  p.grant("main", stdio.entry, [readTool]);
  await p.runtime.send(p.main, "active-main");
  await until(() => expect(harness.requests.some(body => prompt(body) === "active-main")).toBe(true));
  const firstActor = p.runtime.mainLayer.agents.get(p.main)!.actor!;
  p.grant("main", stdio.entry, [readTool, writeTool]);
  await p.runtime.send(p.main, "queued-main");
  await until(() => expect(firstActor.sdk.pendingMessageCount).toBe(1));
  first.resolve();
  await p.idle();
  verifyDiscovery(harness.requests[0]!, stdio.read, stdio.write);
  expect(harness.requests.some(body => received(body, "queued_deny"))).toBe(true);
  expect(harness.requests.every(body => !tools(body).includes(stdio.write))).toBe(true);
  expect(await stdio.calls()).toEqual([readTool]);
  expect((await stdio.wire()).find(e => e.event === "start")?.cwd).toBe(join(cwd, "mcp-cwd"));

  await p.runtime.send(p.main, "fresh-main");
  await until(() => expect(harness.requests.some(body => received(body, "fresh_write"))).toBe(true));
  expect(p.runtime.mainLayer.agents.get(p.main)!.actor).not.toBe(firstActor);
  expect(await stdio.closes()).toBe(1); // Closed before the replacement's call.
  expect(await stdio.calls()).toEqual([readTool, writeTool]);
  p.grant("main", stdio.entry, [writeTool]);
  expand.resolve();
  await until(() => expect(harness.requests.some(body => received(body, "revoked_read"))).toBe(true));
  expect(await stdio.calls()).toEqual([readTool, writeTool]);
  // Restore the exact same ceiling while the actor is still pinned. The next
  // idle request uses a fresh Actor, not the invalidated tool registry.
  p.grant("main", stdio.entry, [readTool, writeTool]);
  revokeReceipt.resolve();
  await p.idle();
  await p.runtime.send(p.main, "after-regrant");
  await p.idle();
  expect(await stdio.calls()).toEqual([readTool, writeTool, readTool]);
  p.store.createSession("Keep another Main");
  await p.runtime.deleteMainSession(p.main);
  expect(await stdio.closes()).toBe(3);
});

it.each(["stdio", "http"] as const)("retries only the model after a confirmed %s write and rechecks authority before the next tool", async mode => {
  let endpoint: Endpoint;
  let p: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["project"]>>;
  let requestsAfterWrite = 0;
  const h = await fixture(body => {
    if (prompt(body) === "recover-after-write") return search("search_write");
    if (received(body, "search_write")) return call(endpoint.write, {}, "issued_write");
    if (received(body, "issued_write")) {
      if (++requestsAfterWrite > 1) return call(endpoint.write, {}, "revoked_write");
      p.grant("main", endpoint.entry, []);
      return disconnected;
    }
    return done;
  });
  p = await h.project(h.root);
  endpoint = await h.endpoint(mode, h.root);
  p.grant("main", endpoint.entry, [writeTool]);
  await p.runtime.send(p.main, "recover-after-write");
  await p.idle();
  expect(requestsAfterWrite).toBe(2);
  const continuations = h.requests.filter(body => received(body, "issued_write"));
  expect(receipt(continuations[0]!, "issued_write")).not.toMatchObject({ is_error: true });
  expect(receipt(continuations[1]!, "issued_write")).toEqual(receipt(continuations[0]!, "issued_write"));
  expect(tools(continuations[1]!)).not.toContain(endpoint.write);
  expect(h.requests.some(body => receipt(body, "revoked_write")?.is_error)).toBe(true);
  expect(await endpoint.calls()).toEqual([writeTool]);
  expect((await endpoint.wire()).filter(row => row.event === "ledger-write")).toHaveLength(1);
  await p.close();
  expect(await endpoint.closes()).toBe(1);
});

it.each([
  ["stdio", "disconnect", "model disconnect", disconnected],
  ["http", "session-expired", "model 503", unavailable],
  ["http", "disconnect", "truncated model call", anthropicToolResponse("read", {}, "max_tokens", "toolu_truncated")],
] as const)("does not recover after an uncertain %s write (%s) and %s", async (mode, behavior, _failure, reply) => {
  let endpoint: Endpoint;
  let requestsAfterWrite = 0;
  const h = await fixture(body => {
    if (prompt(body) === "uncertain-write") return search("search_uncertain");
    if (received(body, "search_uncertain")) return call(endpoint.write, { behavior }, "uncertain");
    if (received(body, "uncertain")) return ++requestsAfterWrite === 1 ? reply : call(endpoint.write, {}, "duplicate");
    if (prompt(body) === "new-read") return search("new_search");
    if (received(body, "new_search")) return call(endpoint.read, {}, "fresh_read");
    return done;
  });
  const p = await h.project(h.root);
  endpoint = await h.endpoint(mode, h.root);
  p.grant("main", endpoint.entry, [readTool, writeTool]);
  await p.runtime.send(p.main, "uncertain-write");
  await p.idle();
  expect(requestsAfterWrite).toBe(1);
  expect(receipt(h.requests.find(body => received(body, "uncertain"))!, "uncertain")).toMatchObject({ is_error: true });
  expect(JSON.stringify(h.requests)).toContain("MCP tool operation outcome is unknown");
  expect(p.store.messages(p.main).some(row => row.role === "system" && row.content.includes("Model recovery stopped"))).toBe(true);
  expect(await endpoint.calls()).toEqual([writeTool]);

  await p.runtime.send(p.main, "new-read");
  await p.idle();
  expect(await endpoint.calls()).toEqual([writeTool, readTool]);
  expect(receipt(h.requests.at(-1)!, "fresh_read")).toBeDefined();
  expect(receipt(h.requests.at(-1)!, "fresh_read")).not.toMatchObject({ is_error: true });
  expect((await endpoint.wire()).filter(row => row.event === "ledger-write")).toHaveLength(1);
  await p.close();
  expect(await endpoint.closes()).toBe(mode === "stdio" ? 2 : 1);
});

it("reports an uncertain write in a normal tool continuation without another write", async () => {
  let endpoint: Endpoint;
  const reported = "The write may have run; verify the ledger before repeating it.";
  const h = await fixture(body => {
    if (prompt(body) === "report-uncertain-write") return search("search_for_report");
    if (received(body, "search_for_report")) return call(endpoint.write, { behavior: "disconnect" }, "write_to_report");
    if (received(body, "write_to_report")) return anthropicTextResponse(reported);
    return done;
  });
  const p = await h.project(h.root);
  endpoint = await h.endpoint("stdio", h.root);
  p.grant("main", endpoint.entry, [writeTool]);
  await p.runtime.send(p.main, "report-uncertain-write");
  await p.idle();
  const continuations = h.requests.filter(body => received(body, "write_to_report"));
  expect(continuations).toHaveLength(1);
  expect(receipt(continuations[0]!, "write_to_report")).toMatchObject({ is_error: true });
  expect(p.store.messages(p.main).some(row => row.role === "assistant" && row.content === reported)).toBe(true);
  expect(await endpoint.calls()).toEqual([writeTool]);
  await p.close();
  expect(await endpoint.closes()).toBe(1);
});

it("allows model recovery and a first authorized write after a call was denied before dispatch", async () => {
  let endpoint: Endpoint;
  let requestsAfterDenial = 0;
  const h = await fixture(body => {
    if (prompt(body) === "recover-before-write") return call(endpoint.read, {}, "unauthorized_read");
    if (received(body, "unauthorized_read")) return ++requestsAfterDenial === 1 ? disconnected : search("search_allowed_write");
    if (received(body, "search_allowed_write")) return call(endpoint.write, {}, "first_write");
    return done;
  });
  const p = await h.project(h.root);
  endpoint = await h.endpoint("http", h.root);
  p.grant("main", endpoint.entry, [writeTool]);
  await p.runtime.send(p.main, "recover-before-write");
  await p.idle();
  expect(requestsAfterDenial).toBe(2);
  expect(receipt(h.requests.find(body => received(body, "unauthorized_read"))!, "unauthorized_read")).toMatchObject({ is_error: true });
  expect(receipt(h.requests.at(-1)!, "first_write")).toBeDefined();
  expect(receipt(h.requests.at(-1)!, "first_write")).not.toMatchObject({ is_error: true });
  expect(await endpoint.calls()).toEqual([writeTool]);
  await p.close();
  expect(await endpoint.closes()).toBe(1);
});

it("pins Main permission before asynchronous admission, even if grants change before the first model request", async () => {
  let endpoint: Endpoint;
  const h = await fixture(body => prompt(body) === "waiting-admission" ? call(endpoint.read, {}, "admission_denied") : done);
  const p = await h.project(h.root);
  endpoint = await h.endpoint("stdio", h.root);
  const entered = gate(), release = gate();
  const snapshot = p.runtime.factory.resources.snapshot.bind(p.runtime.factory.resources);
  vi.spyOn(p.runtime.factory.resources, "snapshot").mockImplementationOnce(async (...args) => {
    entered.resolve();
    await release.promise;
    return snapshot(...args);
  });
  const send = p.runtime.send(p.main, "waiting-admission");
  await entered.promise;
  p.grant("main", endpoint.entry, [readTool]);
  release.resolve();
  await send;
  await p.idle();
  expect(h.requests.some(body => received(body, "admission_denied"))).toBe(true);
  expect(h.requests.some(body => tools(body).includes("tool_search"))).toBe(false);
  expect(await endpoint.wire()).toEqual([]);
});

it("uses confirmed role ceilings in production TaskLead and Worker paths and isolates a second project and a legacy task", async () => {
  let stdio: Endpoint, http: Endpoint;
  let goalChangeName: string;
  const harness = await fixture(body => {
    const fact = eventOf(body);
    if (fact?.event === "task_start") {
      if (fact.scope.task.title !== "Native fixture") return call(stdio.read, {}, "legacy_deny");
      return search("lead_search");
    }
    if (fact?.event === "goal_update") return search("goal_search");
    if (received(body, "goal_search")) return call(stdio.read, {}, "goal_read");
    if (received(body, "goal_read")) return call(http.read, {}, "goal_deny");
    if (received(body, "goal_deny")) return call("write", {
      path: `openspec/changes/${goalChangeName}/proposal.md`, content: "# Proposal\n\nExercise the revised ledger goal.\n",
    }, "goal_write");
    if (received(body, "goal_write")) return call("complete_plan_update", { summary: "Revised isolated plan" }, "goal_complete");
    if (received(body, "lead_search")) return call(stdio.read, {}, "lead_read");
    if (received(body, "lead_read")) return call(http.read, {}, "lead_deny");
    if (prompt(body) === "delegate-ledger") return call("delegate_worker", {
      name: "Ledger Worker", objective: "Check the isolated receipt", assignment: "Read the fixture ledger", thinkingLevel: "low",
    }, "delegate");
    if (fact?.event === "worker_assignment") return search("worker_search");
    if (received(body, "worker_search")) return call(http.read, {}, "worker_read");
    if (received(body, "worker_read")) return call(stdio.read, {}, "worker_role_deny");
    if (received(body, "worker_role_deny")) return call(http.write, {}, "worker_deny");
    if (prompt(body) === "foreign-main") return call(stdio.read, {}, "foreign_deny");
    return done;
  });
  const cwd = await gitProject();
  cleanups.push(() => rm(cwd, { recursive: true, force: true }));
  await trackFixtureCwd(cwd);
  const p = await harness.project(cwd);
  stdio = await harness.endpoint("stdio", cwd);
  http = await harness.endpoint("http", cwd);
  p.grant("taskLead", stdio.entry, [readTool]);
  p.grant("worker", http.entry, [readTool, writeTool]);
  const goal = { title: "Native fixture", goal: "Review a small test ledger", criteria: ["Read the fixture tool"], verification: "non_application" as const };
  const card = await reviewedProposalFixture(p.runtime, p.main, goal);
  const reviewed = p.store.session(p.main).pendingProposal!.mcpReview!;
  // Warm the model settings/runtime before concurrent role resolution.
  await p.runtime.factory.resolveModel("main");
  const team = await resolveExecutionTeam(p.runtime.factory);
  const task = await p.runtime.confirm(p.main, card.proposalId, "confirm", undefined, {
    ...team, mcp: {
      taskLead: reviewed.taskLead.scopes,
      worker: reviewed.worker.scopes.map(limit => ({ ...limit, toolNames: [readTool] })),
    },
  }) as Task;
  goalChangeName = task.changeName;
  p.grant("taskLead", http.entry, [readTool]); // Never added to this Task's Lead snapshot.
  p.grant("worker", stdio.entry, [readTool]);
  await until(() => expect(harness.requests.some(body => received(body, "lead_deny"))).toBe(true));
  const lead = p.store.createSession(task.title, task.id).id;
  await p.idle(lead);
  await p.runtime.send(lead, "delegate-ledger");
  await until(() => expect(harness.requests.some(body => received(body, "worker_deny"))).toBe(true));
  await p.runtime.scope(task.id).workerJobs.drain();
  const leadRequest = harness.requests.find(body => eventOf(body)?.event === "task_start" && eventOf(body)?.scope.task.id === task.id)!;
  const workerRequest = harness.requests.find(body => eventOf(body)?.event === "worker_assignment")!;
  verifyDiscovery(leadRequest, stdio.read, http.read);
  verifyDiscovery(workerRequest, http.read, stdio.read);
  expect(await stdio.calls()).toEqual([readTool]);
  expect(await http.calls()).toEqual([readTool]);
  expect((await stdio.wire()).find(e => e.event === "start")?.cwd).toBe(join(task.worktree!, "mcp-cwd"));
  expect((await http.wire()).some(e => e.event === "tools/list")).toBe(true);
  expect(await http.closes()).toBe(1); // WorkerPool only drains after HTTP session DELETE.

  const oldCard = await reviewedProposalFixture(p.runtime, p.main, { ...goal, title: "Legacy task", goal: "Old confirmation without an MCP selection" });
  const old = await p.runtime.confirm(p.main, oldCard.proposalId) as Task;
  await until(() => expect(harness.requests.some(body => received(body, "legacy_deny"))).toBe(true));
  expect(p.store.taskMcpCeiling(old.id, "taskLead")).toEqual([]);
  const foreignCwd = join(harness.root, "foreign-project");
  await mkdir(foreignCwd);
  const q = await harness.project(foreignCwd);
  await q.runtime.send(q.main, "foreign-main");
  await q.idle();
  expect(harness.requests.some(body => received(body, "foreign_deny"))).toBe(true);
  expect((await stdio.wire()).filter(e => e.event === "initialize")).toHaveLength(1);
  expect((await http.wire()).filter(e => e.event === "initialize")).toHaveLength(1);
  p.grant("main", stdio.entry, [readTool]);
  expect(q.runtime.mcpGrants!.snapshot("main").scopes).toEqual([]);
  await p.runtime.pause(task.id);
  expect(await stdio.closes()).toBe(1);
  expect(p.store.task(task.id).status).toBe("paused");
  await p.runtime.pause(old.id);
  await p.close();
  const restarted = p.reopen();
  await restarted.runtime.resume(task.id);
  await until(async () => expect(await stdio.calls()).toEqual([readTool, readTool]));
  expect(await http.calls()).toEqual([readTool]);
  expect(restarted.store.taskMcpCeiling(task.id, "worker")[0]!.toolNames).toEqual([readTool]);
  await restarted.runtime.pause(task.id);
  expect(await stdio.closes()).toBe(2);
  const changed = await restarted.runtime.changeGoal(restarted.main, task.id, 1, { ...goal,
    goal: "Review the revised isolated ledger plan" });
  expect(changed.goalRevision).toBe(2);
  expect(harness.requests.some(body => received(body, "goal_deny"))).toBe(true);
  expect(await http.calls()).toEqual([readTool]);
  await until(async () => expect(await stdio.calls()).toEqual([readTool, readTool, readTool, readTool]));
  await restarted.runtime.pause(task.id);
  expect(await stdio.closes()).toBe(4);
});

it("isolates distinct MCP ceilings in parallel Tasks and preserves them on later Worker delegation", async () => {
  const start = gate();
  const cases = [
    { key: "alpha", allowed: readTool, added: writeTool, foreign: "beta" },
    { key: "beta", allowed: writeTool, added: readTool, foreign: "alpha" },
  ] as const;
  const endpoints = new Map<string, Endpoint>();
  const harness = await fixture(async body => {
    const fact = eventOf(body);
    for (const { key, allowed, added, foreign } of cases) {
      const own = endpoints.get(key)!, other = endpoints.get(foreign)!;
      if (fact?.event === "task_start" && fact.scope.task.title === key) {
        await start.promise;
        return call("tool_search", { query: allowed }, `${key}_lead_search`);
      }
      for (const stage of ["lead", "first", "later"]) {
        const id = `${key}_${stage}`;
        if (stage !== "lead" && prompt(body) === `dispatch ${id}`) return call("delegate_worker", {
          name: id, objective: "Check the assigned ledger", assignment: id, thinkingLevel: "low",
        }, `delegate_${id}`);
        if (fact?.event === "worker_assignment" && fact.assignment === id)
          return call("tool_search", { query: allowed }, `${id}_search`);
        if (received(body, `${id}_search`)) return call(alias(own.entry, allowed), {}, `${id}_allowed`);
        if (received(body, `${id}_allowed`)) return call(alias(other.entry, added), {}, `${id}_foreign`);
        if (stage === "later" && received(body, `${id}_foreign`)) return call(alias(own.entry, added), {}, `${id}_added`);
      }
    }
    return done;
  });
  const cwd = await gitProject();
  cleanups.push(() => rm(cwd, { recursive: true, force: true }));
  await trackFixtureCwd(cwd);
  const p = await harness.project(cwd);
  cleanups.push(start.resolve); // Unblock pending Lead model responses before Runtime cleanup.
  for (const { key, allowed } of cases) {
    const endpoint = await harness.endpoint("stdio", cwd, "ok", key);
    endpoints.set(key, endpoint);
    for (const role of ["taskLead", "worker"] as const) p.grant(role, endpoint.entry, [allowed]);
  }
  await p.runtime.factory.resolveModel("main");
  const team = await resolveExecutionTeam(p.runtime.factory);
  const tasks = new Map<string, Task>();
  for (const { key, allowed } of cases) {
    const card = await reviewedProposalFixture(p.runtime, p.main, {
      title: key, goal: `Check the ${key} fixture ledger`, criteria: ["Verify the assigned tool"], verification: "non_application",
    });
    const review = p.store.session(p.main).pendingProposal!.mcpReview!;
    const serverId = endpoints.get(key)!.entry.id;
    const select = (role: "taskLead" | "worker") => review[role].scopes.filter(scope => scope.serverId === serverId);
    const task = await p.runtime.confirm(p.main, card.proposalId, "confirm", undefined, {
      ...team, mcp: { taskLead: select("taskLead"), worker: select("worker") },
    }) as Task;
    tasks.set(key, task);
    for (const role of ["taskLead", "worker"] as const)
      expect(p.store.taskMcpCeiling(task.id, role)).toMatchObject([{ serverId, toolNames: [allowed] }]);
  }
  const expectReceipt = (id: string, error: boolean) => until(() => {
    const matches = harness.requests.filter(body => received(body, id));
    expect(matches).toHaveLength(1);
    expect(receipt(matches[0]!, id)).toMatchObject({ type: "tool_result", is_error: error });
  });
  await until(() => {
    for (const task of tasks.values()) {
      expect(harness.requests.some(body => eventOf(body)?.event === "task_start" && eventOf(body)?.scope.task.id === task.id)).toBe(true);
      expect(p.store.task(task.id).status).toBe("running");
    }
  });
  start.resolve();
  const lead = (task: Task) => p.store.createSession(task.title, task.id).id;
  await Promise.all(cases.map(async ({ key }) => {
    await expectReceipt(`${key}_lead_allowed`, false);
    await expectReceipt(`${key}_lead_foreign`, true);
    await p.idle(lead(tasks.get(key)!));
  }));
  for (const stage of ["first", "later"]) {
    await Promise.all(cases.map(async ({ key }) => {
      const task = tasks.get(key)!, assignment = `${key}_${stage}`;
      await p.runtime.send(lead(task), `dispatch ${assignment}`);
      await expectReceipt(`${assignment}_allowed`, false);
      await expectReceipt(`${assignment}_foreign`, true);
      if (stage === "later") await expectReceipt(`${assignment}_added`, true);
      await p.runtime.scope(task.id).workerJobs.drain();
      expect(harness.requests.filter(body => eventOf(body)?.event === "worker_assignment" && eventOf(body)?.assignment === assignment)
        .map(body => eventOf(body).scope.task.id)).toEqual([task.id]);
      expect(p.store.executions(task.id)).toContainEqual(expect.objectContaining({ role: "worker", name: assignment, status: "completed" }));
      await p.idle(lead(task));
    }));
    if (stage === "first") {
      // Widen the live Worker grant before creating the next Workers, not the Task snapshots.
      for (const { key, allowed, added } of cases) {
        const { entry } = endpoints.get(key)!;
        p.grant("worker", entry, [allowed, added]);
        expect(p.runtime.mcpGrants!.snapshot("worker").scopes).toContainEqual(expect.objectContaining({
          serverId: entry.id, toolNames: expect.arrayContaining([allowed, added]),
        }));
      }
    }
  }
  await Promise.all([...tasks.values()].map(task => p.runtime.pause(task.id)));
  for (const { key, allowed } of cases) {
    const endpoint = endpoints.get(key)!, task = tasks.get(key)!;
    for (const stage of ["lead", "first", "later"]) {
      const afterSearch = harness.requests.find(body => received(body, `${key}_${stage}_search`))!;
      expect(tools(afterSearch).filter(name => name.startsWith("mcp__"))).toEqual([alias(endpoint.entry, allowed)]);
    }
    expect(await endpoint.calls()).toEqual([allowed, allowed, allowed]);
    expect(await endpoint.closes()).toBe(3);
    const starts = (await endpoint.wire()).filter(entry => entry.event === "start");
    expect(starts).toHaveLength(3); // One Lead and two Workers, all in this Task's own worktree.
    for (const { cwd, pid } of starts) {
      expect(cwd).toBe(join(task.worktree!, "mcp-cwd"));
      expect(pid).toBeTypeOf("number");
      expect(() => process.kill(pid!, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
    }
  }
});

it("keeps an initializing TaskLead and its bound answer narrow; only the next idle turn gains tools", async () => {
  const modelReady = gate();
  const actorReady = gate();
  let stdio: Endpoint;
  const h = await fixture(body => {
    if (eventOf(body)?.event === "task_start") return call(stdio.read, {}, "initial_denied");
    if (received(body, "initial_denied")) return call("ask_user", { kind: "text", question: "Which ledger?" }, "bound_question");
    if (eventOf(body)?.event === "question_answer") return call(stdio.read, {}, "answer_denied");
    if (prompt(body) === "new-idle-turn") return search("new_lead_search");
    if (received(body, "new_lead_search")) return call(stdio.read, {}, "new_lead_allowed");
    return done;
  });
  const cwd = await gitProject();
  cleanups.push(() => rm(cwd, { recursive: true, force: true }));
  await trackFixtureCwd(cwd);
  const p = await h.project(cwd);
  stdio = await h.endpoint("stdio", cwd, "ok", "lead-admission-stdio");
  p.grant("taskLead", stdio.entry, [readTool]);
  await p.runtime.factory.resolveModel("main");
  const factory = p.runtime.factory;
  const resolve = factory.resolveModel.bind(factory), create = factory.createActor.bind(factory);
  let resolving = false, creating = false;
  // Block the first scheduled Lead only after the task row is committed; do not
  // hold the model validation that occurs during proposal confirmation.
  const confirmation = await reviewedProposalFixture(p.runtime, p.main,
    { title: "Lead admission boundaries", goal: "Read after explicit team application", criteria: ["Observe ledger"], verification: "non_application" });
  vi.spyOn(factory, "resolveModel").mockImplementation(async (...args) => {
    if (!resolving && args[0] === "taskLead" && p.store.listTasks().length) {
      resolving = true;
      await modelReady.promise;
    }
    return resolve(...args);
  });
  vi.spyOn(factory, "createActor").mockImplementationOnce(async input => {
    creating = true;
    await actorReady.promise;
    return create(input);
  });
  const task = await p.runtime.confirm(p.main, confirmation.proposalId) as Task;
  const sid = p.store.createSession(task.title, task.id).id;
  const mcp = { taskLead: [{ serverId: stdio.entry.id, connectionVersion: stdio.entry.connectionVersion, toolNames: [readTool] }], worker: [] };
  try {
    await until(() => expect(resolving).toBe(true));
    expect(p.runtime.applyTaskMcpTeam(task.id, { expectedVersion: null, mcp })).toEqual({ version: 1, mcp });
    modelReady.resolve();
    await until(() => expect(creating).toBe(true));
    p.runtime.applyTaskMcpTeam(task.id, { expectedVersion: 1, mcp: { taskLead: [], worker: [] } });
    p.runtime.applyTaskMcpTeam(task.id, { expectedVersion: 2, mcp });
  } finally { modelReady.resolve(); actorReady.resolve(); }
  await until(() => expect(p.store.session(sid).pendingQuestionId).toBeTruthy());
  await p.idle(sid);
  const questionId = p.store.session(sid).pendingQuestionId!;
  await p.runtime.answer(sid, { questionId, text: "Use the test ledger", optionIds: [] });
  await until(() => expect(h.requests.some(body => received(body, "answer_denied"))).toBe(true));
  await p.idle(sid);
  for (const id of ["initial_denied", "answer_denied"])
    expect(receipt(h.requests.find(body => received(body, id))!, id)).toMatchObject({ is_error: true });
  expect(await stdio.wire()).toEqual([]);
  await p.runtime.send(sid, "new-idle-turn");
  await p.idle(sid);
  const request = h.requests.find(body => received(body, "new_lead_allowed"))!;
  expect(receipt(request, "new_lead_allowed")).toMatchObject({ is_error: false });
  expect(JSON.stringify(receipt(request, "new_lead_allowed"))).toContain(join(task.worktree!, "mcp-cwd"));
  expect(JSON.stringify(request.messages)).toContain("Use the test ledger");
  expect(await stdio.calls()).toEqual([readTool]);
  await p.runtime.pause(task.id);
  expect(await stdio.closes()).toBe(1);
  console.info("TaskLead MCP admission ledger", { initializedBeforeApply: "denied", boundAnswer: "denied", newIdleTurn: await stdio.calls(), closed: await stdio.closes() });
});

it("keeps an admitted dependency queue narrow through task and project revoke/regrant; later Workers call the new HTTP scope", async () => {
  const hold = gate();
  let stdio: Endpoint, http: Endpoint;
  const work = (id: string, dependencies: string[]) => ({ id, name: id, objective: "Check the isolated ledger", assignment: id,
    thinkingLevel: "low", ownedPaths: [`${id}.txt`], dependencies, acceptanceCriteria: ["Record the result"], expectedArtifacts: ["Work item report"] });
  const report = (id: string) => call("submit_work_item_result", { status: "completed", summary: "Checked the isolated ledger" }, `${id}_report`);
  const h = await fixture(async body => {
    const fact = eventOf(body);
    if (prompt(body) === "admit a batch") return call("delegate_worker", { workItems: [work("hold", []), work("queued", ["hold"])] }, "batch");
    if (prompt(body) === "admit later") return call("delegate_worker", { workItems: [work("later", [])] }, "later_delegate");
    if (fact?.event === "worker_assignment") {
      if (fact.assignment === "hold") return search("hold_search");
      if (fact.assignment === "queued") return call(stdio.read, {}, "queued_old_denied");
      if (fact.assignment === "later") return call("tool_search", { query: writeTool }, "later_search");
    }
    if (received(body, "hold_search")) return call(stdio.read, {}, "hold_before");
    if (received(body, "hold_before")) { await hold.promise; return call(stdio.read, {}, "hold_revoked"); }
    if (received(body, "hold_revoked")) return call(http.write, {}, "hold_added_denied");
    if (received(body, "hold_added_denied")) return report("hold");
    if (received(body, "queued_old_denied")) return call(http.write, {}, "queued_added_denied");
    if (received(body, "queued_added_denied")) return report("queued");
    if (received(body, "later_search")) return call(http.write, {}, "later_success");
    if (received(body, "later_success")) return report("later");
    return done;
  });
  const cwd = await gitProject();
  cleanups.push(() => rm(cwd, { recursive: true, force: true }));
  await trackFixtureCwd(cwd);
  const p = await h.project(cwd);
  cleanups.push(hold.resolve);
  stdio = await h.endpoint("stdio", cwd, "ok", "worker-admission-stdio");
  http = await h.endpoint("http", cwd, "ok", "worker-admission-http");
  p.grant("worker", stdio.entry, [readTool]);
  p.grant("worker", http.entry, [writeTool]);
  await p.runtime.factory.resolveModel("main");
  const card = await reviewedProposalFixture(p.runtime, p.main, { title: "Worker admission boundaries",
    goal: "Exercise ordered local fixture calls", criteria: ["Observe allowed and denied calls"], verification: "non_application" });
  const scope = (ep: Endpoint, name: string) => ({ serverId: ep.entry.id, connectionVersion: ep.entry.connectionVersion, toolNames: [name] });
  const mcp: ExecutionMcpSelection = { taskLead: [], worker: [scope(stdio, readTool)] };
  const task = await p.runtime.confirm(p.main, card.proposalId, "confirm", undefined, { ...await resolveExecutionTeam(p.runtime.factory), mcp }) as Task;
  const sid = p.store.createSession(task.title, task.id).id;
  await until(() => expect(h.requests.some(body => eventOf(body)?.event === "task_start")).toBe(true));
  await p.idle(sid);
  await p.runtime.send(sid, "admit a batch");
  const seen = (id: string, is_error: boolean) => until(() => {
    const request = h.requests.find(body => received(body, id));
    expect(request && receipt(request, id), id).toMatchObject({ is_error });
    return request!;
  });
  await seen("hold_before", false);
  expect(h.requests.some(body => eventOf(body)?.assignment === "queued")).toBe(false);
  const combined = { taskLead: [], worker: [scope(stdio, readTool), scope(http, writeTool)] };
  try {
    p.runtime.applyTaskMcpTeam(task.id, { expectedVersion: 1, mcp: { taskLead: [], worker: [scope(http, writeTool)] } });
    await until(async () => expect(await stdio.closes()).toBe(1));
    p.runtime.applyTaskMcpTeam(task.id, { expectedVersion: 2, mcp: combined });
    p.grant("worker", stdio.entry, []);
    p.grant("worker", stdio.entry, [readTool]);
    await p.idle(sid);
    await p.runtime.send(sid, "admit later");
    await seen("later_success", false);
    expect(h.requests.some(body => eventOf(body)?.assignment === "queued")).toBe(false);
  } finally { hold.resolve(); }
  for (const id of ["hold_revoked", "hold_added_denied", "queued_old_denied", "queued_added_denied"]) await seen(id, true);
  await p.runtime.scope(task.id).workerJobs.drain();
  expect(await stdio.calls()).toEqual([readTool]);
  expect(await http.calls()).toEqual([writeTool]);
  expect(await http.closes()).toBe(1);
  expect((await stdio.wire()).find(entry => entry.event === "start")?.cwd).toBe(join(task.worktree!, "mcp-cwd"));
  expect((await http.wire()).some(entry => entry.event === "tools/list")).toBe(true);
  expect(p.store.workItemOutcomes(task.id, task.goalRevision)).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "hold", status: "completed" }), expect.objectContaining({ id: "queued", status: "completed" }),
  ]));
  await p.runtime.pause(task.id);
  console.info("Worker MCP admission ledger", { oldRunning: await stdio.calls(), oldQueued: "both denied", later: await http.calls(),
    stdioClosed: await stdio.closes(), httpSessionDeleted: await http.closes() });
});

it("admits delivery-review Workers independently and uses the real candidate cwd without opening the source delivery", async () => {
  const reviewReady = gate();
  const workerReady = gate();
  let stdio: Endpoint, http: Endpoint;
  const assignment = (name: string) => call("delegate_worker", { name, objective: "Check isolated receipt", assignment: name, thinkingLevel: "low" }, `delegate_${name}`);
  const h = await fixture(async body => {
    const fact = eventOf(body);
    if (fact?.event === "delivery_review_request") return assignment(fact.userRequest === "first review" ? "before" : "after");
    if (fact?.event === "delivery_review_worker" && fact.assignment === "before") return search("review_search");
    if (fact?.event === "delivery_review_worker" && fact.assignment === "after") return call("tool_search", { query: writeTool }, "fresh_review_search");
    if (received(body, "review_search")) return call(stdio.read, {}, "review_read");
    if (received(body, "review_read")) return call(http.write, {}, "review_late_denied");
    if (received(body, "fresh_review_search")) return call(http.write, {}, "fresh_review_call");
    return done;
  });
  const cwd = await gitProject();
  cleanups.push(() => rm(cwd, { recursive: true, force: true }));
  await trackFixtureCwd(cwd);
  const p = await h.project(cwd);
  stdio = await h.endpoint("stdio", cwd, "ok", "review-admission-stdio");
  http = await h.endpoint("http", cwd, "ok", "review-admission-http");
  p.grant("worker", stdio.entry, [readTool]);
  p.grant("worker", http.entry, [writeTool]);
  await p.runtime.factory.resolveModel("main");
  const { runtime, store } = p;
  const task = await runtime.engineering.prepare(store.insertTask(taskFixture(store, { status: "paused", verification: "non_application",
    deliveryPolicy: { evidenceRequired: true, approval: "human" } })), new AbortController().signal);
  await writeFixturePlan(task.changeRoot!);
  await writeFile(join(task.changeRoot!, "tasks.md"), "# Tasks\n\n- [x] Verify ledger fixture\n");
  await writeFile(join(task.worktree!, "inventory.txt"), "Isolated inventory\n");
  store.patchTask(task.id, { status: "running" });
  await runtime.runCheck(task.id, "Source inventory", "test -f inventory.txt");
  const prepared = await runtime.engineering.prepareDelivery(task.id, new AbortController().signal, "test: verify fixture inventory");
  const control = store.deliveryControlRevision(task.id), record = store.savePreparedDelivery(prepared, control);
  const scope = { taskId: task.id, goalRevision: task.goalRevision, phase: "candidate" as const, candidateId: record.candidateId,
    codeSha: prepared.integration.candidate.mergeSha, deliveryRevision: record.revision };
  const candidate = await runtime.engineering.verifyPreparedDelivery(prepared, new AbortController().signal);
  const checked = await runtime.runner.run(task.id, candidate.worktree, "test -f inventory.txt");
  expect(checked.exitCode).toBe(0);
  const check = store.check({ ...scope, id: newId("check"), name: "Candidate inventory", kind: "test", command: "test -f inventory.txt",
    exitCode: checked.exitCode!, output: checked.output, createdAt: now() });
  const evidenceId = newId("evidence");
  store.submitDelivery(task.id, record.revision, control, { summary: "Review inventory", usage: "Read inventory.txt", limitations: [], unverified: [],
    evidence: [{ id: evidenceId, phase: "candidate", kind: "test", title: "Inventory check", description: "Checked in candidate",
      check: { checkRef: check.id, command: check.command, exitCode: check.exitCode!, output: check.output, truncated: false }, createdAt: now() }],
    provenance: { [evidenceId]: { scope, checkRef: check.id } } });
  const originally = store.deliveryVersion(task.id, record.revision), sid = store.createSession(task.title, task.id).id;
  const selection = (ep: Endpoint, name: string) => ({ serverId: ep.entry.id, connectionVersion: ep.entry.connectionVersion, toolNames: [name] });
  const mcp = { taskLead: [], worker: [selection(stdio, readTool)] };
  const factory = runtime.factory;
  const create = factory.createActor.bind(factory);
  let workerCreating = false;
  vi.spyOn(factory, "createActor").mockImplementation(async input => {
    if (input.role === "worker" && input.name === "before") { workerCreating = true; await workerReady.promise; }
    return create(input);
  });
  const resolve = factory.resolveModel.bind(factory);
  let leadResolving = false;
  vi.spyOn(factory, "resolveModel").mockImplementation(async (...args) => {
    if (!leadResolving && args[0] === "taskLead") { leadResolving = true; await reviewReady.promise; }
    return resolve(...args);
  });
  runtime.deliveryRequest(task.id, record.revision, { kind: "message", content: "first review" });
  try {
    await until(() => expect(leadResolving).toBe(true));
    runtime.applyTaskMcpTeam(task.id, { expectedVersion: null, mcp });
    reviewReady.resolve();
    await until(() => expect(workerCreating).toBe(true));
    runtime.applyTaskMcpTeam(task.id, { expectedVersion: 1, mcp: { ...mcp, worker: [...mcp.worker, selection(http, writeTool)] } });
  } finally { reviewReady.resolve(); workerReady.resolve(); }
  await until(() => expect(h.requests.some(body => received(body, "review_late_denied"))).toBe(true));
  await p.idle(sid);
  runtime.deliveryRequest(task.id, record.revision, { kind: "message", content: "fresh review" });
  await until(() => expect(h.requests.some(body => received(body, "fresh_review_call"))).toBe(true));
  await p.idle(sid);
  for (const [id, is_error] of [["review_read", false], ["review_late_denied", true], ["fresh_review_call", false]] as const)
    expect(receipt(h.requests.find(body => received(body, id))!, id)).toMatchObject({ is_error });
  expect(await stdio.calls()).toEqual([readTool]);
  expect(await http.calls()).toEqual([writeTool]);
  const starts = (await stdio.wire()).filter(entry => entry.event === "start");
  expect(starts).toHaveLength(2); // Both review Workers have the selected STDIO capability.
  expect(starts.every(entry => entry.cwd === join(candidate.worktree, "mcp-cwd"))).toBe(true);
  expect(await stdio.closes()).toBe(starts.length);
  expect(await http.closes()).toBe(1);
  expect(store.deliveryVersion(task.id, record.revision)).toEqual(originally);
  expect(store.task(task.id).status).toBe("pending_review");
  console.info("Review Worker MCP ledger", { beforeApply: await stdio.calls(), newToolDuringInitialization: "denied", nextReview: await http.calls(), candidateCwd: true });
}, 30_000);

it("keeps a Skill continuation and an answer tied to their original Main intake", async () => {
  let endpoint: Endpoint;
  let skill: string;
  const h = await fixture(body => {
    if (prompt(body) === "ask-before-grant") return call("ask_user", { kind: "text", question: "Which ledger?" }, "ask");
    if (eventOf(body)?.event === "question_answer") return call(endpoint.read, {}, "answer_denied");
    if (prompt(body) === "skill-before-grant") return call("propose_skill_action", { skillId: skill, action: "use_once" }, "skill");
    if (prompt(body).includes("NATIVE_SKILL_MARKER")) return call(endpoint.read, {}, "skill_denied");
    if (prompt(body) === "fresh-inquiry") return search("new_search");
    if (received(body, "new_search")) return call(endpoint.read, {}, "new_read");
    return done;
  });
  const p = await h.project(h.root);
  endpoint = await h.endpoint("stdio", h.root);
  const imported = await p.runtime.factory.resources.importSkill({ files: [{ path: "ledger-method/SKILL.md", data: Buffer.from(
    "---\nname: ledger-method\ndescription: Isolated ledger method.\n---\n\nNATIVE_SKILL_MARKER\n").toString("base64") }] });
  skill = imported.id;
  await p.runtime.send(p.main, "ask-before-grant");
  await p.idle();
  const questionId = p.store.session(p.main).pendingQuestionId!;
  expect(questionId).toBeTruthy();
  p.grant("main", endpoint.entry, [readTool]);
  await p.runtime.answer(p.main, { questionId, text: "Isolated ledger", optionIds: [] });
  await p.idle();
  expect(h.requests.some(body => received(body, "answer_denied"))).toBe(true);
  expect(await endpoint.wire()).toEqual([]);

  p.grant("main", endpoint.entry, []);
  await p.runtime.send(p.main, "skill-before-grant");
  await p.idle();
  const [card] = p.runtime.listMainSkillActions(p.main);
  expect(card?.options).toEqual(expect.arrayContaining([expect.objectContaining({ action: "use_once" })]));
  p.grant("main", endpoint.entry, [readTool]);
  await p.runtime.decideMainSkillAction(p.main, card!.id, { action: "use_once" });
  await p.idle();
  expect(p.runtime.listMainSkillActions(p.main)[0]?.continuation?.status).toBe("completed");
  expect(h.requests.some(body => received(body, "skill_denied"))).toBe(true);
  expect(await endpoint.wire()).toEqual([]);
  await p.runtime.send(p.main, "fresh-inquiry");
  await p.idle();
  expect(await endpoint.calls()).toEqual([readTool]);
  await p.close();
  expect(await endpoint.closes()).toBe(1);
});

it("project close joins an initializing Actor and reaps a hung STDIO handshake", async () => {
  const h = await fixture(() => done);
  const p = await h.project(h.root);
  const release = gate();
  const hanging = await h.endpoint("stdio", h.root, "hang-init");
  p.grant("main", hanging.entry, [readTool]);
  const create = p.runtime.factory.createActor.bind(p.runtime.factory);
  vi.spyOn(p.runtime.factory, "createActor").mockImplementation(async input => {
    const actor = await create(input);
    await release.promise;
    return actor;
  });
  await p.runtime.send(p.main, "close-during-initialization");
  await until(async () => expect(await hanging.wire()).toContainEqual(expect.objectContaining({ event: "initialize" })));
  let closed = false;
  const close = p.close().then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve));
  expect(closed).toBe(false);
  release.resolve();
  await close;
  expect(await hanging.closes()).toBe(1);
  expect(await hanging.calls()).toEqual([]);
  const pid = (await hanging.wire()).find(e => e.event === "start")?.pid;
  expect(pid).toBeTypeOf("number");
  expect(() => process.kill(pid!, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
  expect(h.requests).toHaveLength(0);
});

it("finishes an initializing Lead before pause returns without starting a stale foreground request", async () => {
  const h = await fixture(() => done);
  const cwd = await gitProject();
  cleanups.push(() => rm(cwd, { recursive: true, force: true }));
  const p = await h.project(cwd);
  const hanging = await h.endpoint("stdio", cwd, "hang-init");
  await trackFixtureCwd(cwd);
  p.grant("taskLead", hanging.entry, [readTool]);
  const release = gate();
  const create = p.runtime.factory.createActor.bind(p.runtime.factory);
  vi.spyOn(p.runtime.factory, "createActor").mockImplementation(async input => {
    const actor = await create(input);
    if (input.role === "taskLead") await release.promise;
    return actor;
  });
  await p.runtime.factory.resolveModel("main");
  const goal = { title: "Pause fixture", goal: "Check initialization cleanup", criteria: ["No late dispatch"], verification: "non_application" as const };
  const card = await reviewedProposalFixture(p.runtime, p.main, goal);
  const team = await resolveExecutionTeam(p.runtime.factory);
  const task = await p.runtime.confirm(p.main, card.proposalId, "confirm", undefined, { ...team,
    mcp: { taskLead: p.store.session(p.main).pendingProposal!.mcpReview!.taskLead.scopes, worker: [] },
  }) as Task;
  await until(async () => expect(await hanging.wire()).toContainEqual(expect.objectContaining({ event: "initialize" })));
  const session = p.store.createSession(task.title, task.id);
  await p.runtime.send(session.id, "foreground-during-initialization");
  const pause = p.runtime.pause(task.id);
  expect(p.store.task(task.id).status).toBe("pausing");
  release.resolve();
  await pause;
  expect(p.store.task(task.id).status).toBe("paused");
  expect(h.requests.map(prompt)).not.toContain("foreground-during-initialization");
  expect(h.requests.some(body => eventOf(body)?.event === "task_start")).toBe(false);
  expect(await hanging.closes()).toBe(1);
  expect(await hanging.calls()).toEqual([]);
});
