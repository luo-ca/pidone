import { once } from "node:events";
import { readFileSync, realpathSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, request, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { prepareServiceRoot, ProjectRegistry } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { Runtime } from "../src/server/runtime.js";
import type { MainMcpActionCard } from "../src/shared/main-mcp-actions.js";
import type { McpServerView } from "../src/shared/mcp-servers.js";
import type { Message } from "../src/shared/contracts.js";
import { gitProject, taskFixture, tempDir } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

const script = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const node = realpathSync.native(process.execPath);
const references = { MCP_FIXTURE_SECRET: "${PIDONE_MAIN_MCP_FIXTURE_SECRET}" };
const secret = "fixture-secret-main-mcp-saved-value";
const toolNames = ["fixture_read", "fixture_write", "fixture_echo"];
const cleanups: (() => void | Promise<void>)[] = [];
const until = (check: () => unknown | Promise<unknown>) => vi.waitFor(check, { timeout: 8_000, interval: 20 });
afterEach(async () => {
  const errors: unknown[] = [];
  while (cleanups.length) {
    try { await cleanups.pop()!(); } catch (error) { errors.push(error); }
  }
  vi.unstubAllEnvs();
  if (errors.length) throw new AggregateError(errors, "Main MCP API fixture cleanup failed");
});

type ModelRequest = { tools?: { name: string }[]; messages: unknown[]; system: unknown };
const modelTools = (body: ModelRequest) => body.tools?.map(tool => tool.name) ?? [];
const decision = (card: MainMcpActionCard, answer: "confirm" | "cancel" = "confirm") =>
  ({ requestId: card.requestId, expectedRevision: card.revision, action: card.action, decision: answer });
const selection = (card: MainMcpActionCard, selections: { role: "main" | "taskLead" | "worker"; toolNames: string[] }[]) =>
  ({ ...decision(card), selections });
function events(path: string): { event: string; name?: string; cwd?: string; pid?: number }[] {
  try { return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}

async function fixture() {
  const root = await tempDir();
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const pi = join(root, "pi");
  await mkdir(pi);
  vi.stubEnv("PI_CODING_AGENT_DIR", pi);
  vi.stubEnv("PIDONE_MAIN_MCP_FIXTURE_SECRET", secret);
  const requests: { body: ModelRequest; response: ServerResponse }[] = [];
  const model = createServer(async (incoming, response) => {
    try {
      let raw = "";
      for await (const chunk of incoming) raw += chunk;
      const body = JSON.parse(raw) as ModelRequest;
      if (JSON.stringify(body.system).includes("Name the conversation")) {
        response.writeHead(200, { "content-type": "text/event-stream" }).end(anthropicTextResponse("Controlled conversation"));
        return;
      }
      requests.push({ body, response });
    } catch { if (!response.destroyed) response.writeHead(500).end(); }
  }).listen(0, "127.0.0.1");
  await once(model, "listening");
  cleanups.push(async () => {
    model.closeAllConnections();
    await new Promise<void>((resolve, reject) => model.close(error => error ? reject(error) : resolve()));
  });
  const config = prepareServiceRoot(serviceConfig(4383, join(root, "data"), pi));
  const registry = new ProjectRegistry(config);
  const projects = new ProjectRuntimeManager(config, registry);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  cleanups.push(async () => { await app.close(); });
  await app.listen({ host: "127.0.0.1", port: 0 });
  const port = (app.server.address() as AddressInfo).port;
  const host = `127.0.0.1:${config.port}`;
  const headers = { host, origin: `http://${host}`, "sec-fetch-site": "same-origin" };
  const api = (url: string, payload?: object | string, override: Record<string, string> = headers) => app.inject({ url,
    method: payload === undefined ? "GET" : "POST", headers: { ...override, ...(payload !== undefined && { "content-type": "application/json" }) }, payload });
  let cursor = 0;
  const nextModel = async () => {
    await until(() => expect(requests.length).toBeGreaterThan(cursor));
    const { body, response } = requests[cursor++]!;
    const send = (events: string) => response.writeHead(200, { "content-type": "text/event-stream" }).end(events);
    return { body, call: (name: string, args: unknown) => send(anthropicToolResponse(name, args, "tool_use", `toolu_step${cursor}`)),
      finish: () => send(anthropicTextResponse("Controlled turn ended.")) };
  };
  const project = async () => {
    const cwd = await gitProject();
    // Project close precedes checkout removal, even when an assertion fails.
    cleanups.unshift(() => rm(cwd, { recursive: true, force: true }));
    const { id } = await projects.add(cwd);
    const base = `/api/projects/${id}`;
    let runtime = await projects.start(id);
    const { store } = runtime;
    const first = store.sessions().find(s => s.target === "main")!.id;
    store.renameSession(first, "MCP API Main");
    const another = store.createSession("Other Main").id;
    const path = (sessionId = first) => `${base}/sessions/${sessionId}/mcp-actions`;
    const list = async (sessionId = first) => {
      const result = await api(path(sessionId));
      expect(result.statusCode, result.body).toBe(200);
      expect(result.headers["cache-control"]).toBe("private, no-store");
      return result.json<MainMcpActionCard[]>();
    };
    const decisionPath = (card: MainMcpActionCard, sessionId = first) => `${path(sessionId)}/${card.id}/decision`;
    // Use the real socket for confirms. Fastify inject's simulated response
    // emits `close` without a socket flush, unlike normal HTTP completion.
    const decide = async (card: MainMcpActionCard, body: object = decision(card), sessionId = first) => {
      const payload = JSON.stringify(body);
      return new Promise<{ statusCode: number; body: string; json: <T = Record<string, unknown>>() => T }>((resolve, reject) => {
        const client = request({ hostname: "127.0.0.1", port, path: decisionPath(card, sessionId), method: "POST",
          headers: { ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(payload) } }, response => {
          let body = "";
          response.setEncoding("utf8").on("data", chunk => { body += chunk; });
          response.once("error", reject);
          response.once("end", () => resolve({ statusCode: response.statusCode!, body, json: () => JSON.parse(body) }));
        });
        client.once("error", reject);
        client.end(payload);
      });
    };
    const send = async (content: string, sessionId = first) => {
      const result = await api(`${base}/sessions/${sessionId}/messages`, { content });
      expect(result.statusCode, result.body).toBe(202);
      return result.json<{ message: Message }>().message;
    };
    const stop = () => api(`${base}/stop`, { confirmed: true });
    return { cwd, id, base, first, another, path, list, decisionPath, decide, send, stop, get runtime() { return runtime; },
      restart: async () => { expect((await stop()).json().status).toBe("stopped"); runtime = await projects.start(id); },
      idle: (sessionId = first) => until(() => expect(runtime.snapshot().busySessionIds).not.toContain(sessionId)) };
  };
  function stdio(name: string, env: Record<string, string> = references) {
    const log = join(root, name + ".jsonl");
    return { log, config: { name, command: node, args: [script, "stdio", log], env } };
  }
  function offlineModel(runtime: Runtime) {
    runtime.factory.modelSettingsStore.save({ protocol: "anthropic", modelId: "main-mcp-fixture", apiKey: "fixture-model-key",
      baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}`, expectedRevision: 0 });
  }
  return { api, port, headers, requests, nextModel, project, stdio, offlineModel };
}

type Harness = Awaited<ReturnType<typeof fixture>>;
type Project = Awaited<ReturnType<Harness["project"]>>;
async function propose(f: Harness, p: Project, proposal: object, session = p.first) {
  const request = await p.send("Review the explicitly named MCP operation", session);
  (await f.nextModel()).call("propose_mcp_action", { proposal });
  const waiting = await f.nextModel();
  expect(JSON.stringify(waiting.body.messages)).toContain('awaitingDecision');
  waiting.finish();
  await p.idle(session);
  const card = (await p.list(session)).find(candidate => candidate.requestId === request.id);
  expect(card).toBeDefined();
  return card!;
}
function cardResult(result: Awaited<ReturnType<Project["decide"]>>) {
  expect(result.statusCode, result.body).toBe(200);
  return result.json<MainMcpActionCard>();
}

it("keeps read-only status and proposals on the real Main SDK path, then saves, tests and grants using the same card", async () => {
  const f = await fixture(), p = await f.project();
  f.offlineModel(p.runtime);
  const { config, log } = f.stdio("verified");
  const other = f.stdio("existing", { MCP_FIXTURE_SECRET: secret });
  expect((await f.api("/api/mcp", other.config)).statusCode).toBe(201);
  const request = await p.send("Add and test verified, then review Main and Worker tools");
  const first = await f.nextModel();
  expect(modelTools(first.body)).toEqual(expect.arrayContaining(["read", "search_skills", "propose_skill_action", "mcp_status", "propose_mcp_action"]));
  expect(JSON.stringify(first.body.system)).toContain("在 Main 会话中管理和使用 MCP");
  first.call("mcp_status", {});
  const status = await f.nextModel();
  const statusResult = JSON.stringify(status.body.messages);
  expect(statusResult).toContain("existing");
  expect(statusResult).not.toMatch(new RegExp(`${secret}|fixture_read|credentialFields|actualCwd`));
  status.call("propose_mcp_action", { proposal: { operation: "add", config, test: true, roles: ["main", "worker"] } });
  const waiting = await f.nextModel();
  expect(JSON.stringify(waiting.body.messages)).toContain("awaitingDecision");
  waiting.finish();
  await p.idle();
  expect((await f.api("/api/mcp")).json<McpServerView[]>().map(s => s.name)).toEqual(["existing"]);
  expect(events(log)).toEqual([]);
  expect(events(other.log)).toEqual([]);
  const [card] = await p.list();
  expect(card).toMatchObject({ requestId: request.id, sessionId: p.first, projectId: p.id, status: "pending", action: "save-and-test",
    target: { command: node, actualCwd: p.cwd }, credentialFields: [{ key: "MCP_FIXTURE_SECRET", variables: ["PIDONE_MAIN_MCP_FIXTURE_SECRET"] }] });
  expect(JSON.stringify(card)).not.toMatch(new RegExp(`${secret}|sdkEntryId|sdkSessionFile`));
  const { store } = p.runtime;
  expect(store.eventList().some(event => event.sessionId === p.first && event.data?.mainMcpActions === true)).toBe(true);
  expect(await p.list(p.another)).toEqual([]);
  expect((await p.decide(card!, decision(card!), p.another)).statusCode).toBe(404);
  const q = await f.project();
  expect(await q.list()).toEqual([]);
  expect((await f.api(q.decisionPath(card!), decision(card!))).statusCode).toBe(404);
  expect((await f.api(p.decisionPath(card!), decision(card!), { host: f.headers.host })).statusCode).toBe(403);
  expect((await f.api(p.decisionPath(card!), decision(card!), { ...f.headers, host: "outside.example" })).statusCode).toBe(403);
  expect((await f.api(p.decisionPath(card!), decision(card!), { ...f.headers, "sec-fetch-site": "same-site" })).statusCode).toBe(403);
  expect((await f.api(p.decisionPath(card!), `{"${secret}":`)).body).not.toContain(secret);
  expect((await p.decide(card!, { ...decision(card!), action: "save" })).statusCode).toBe(409);
  expect((await p.decide(card!, { ...decision(card!), requestId: "msg-wrong" })).statusCode).toBe(409);
  expect((await p.decide(card!, { ...decision(card!), role: "worker" })).statusCode).toBe(400);
  expect((await f.api(p.path() + "?replay=true")).statusCode).toBe(400);
  const responses = await Promise.all([p.decide(card!), p.decide(card!)]);
  expect(responses.map(r => r.statusCode).sort()).toEqual([200, 409]);
  const grant = cardResult(responses.find(r => r.statusCode === 200)!);
  expect(grant).toMatchObject({ id: card!.id, requestId: request.id, status: "pending", action: "grant",
    inventory: { toolNames }, steps: { save: { status: "success" }, test: { status: "success" }, grant: { status: "not-run" } } });
  // No global write or role grant before the applicable decision; a successful HTTP response leaves the next step usable.
  expect(p.runtime.mcpGrants!.status().roles.main.assignments).toEqual([]);
  expect(await p.list()).toEqual([grant]);
  expect((await p.decide(card!)).statusCode).toBe(409);
  expect((await p.decide(grant, selection(grant, [{ role: "taskLead", toolNames: [toolNames[0]!] }]))).statusCode).toBe(400);
  expect((await p.decide(grant, selection(grant, [{ role: "main", toolNames: ["not-a-real-tool"] }]))).statusCode).toBe(400);
  const applied = cardResult(await p.decide(grant, selection(grant, [
    { role: "main", toolNames: [toolNames[0]!] }, { role: "worker", toolNames: [toolNames[1]!] },
  ])));
  expect(applied).toMatchObject({ status: "resolved", steps: { grant: { status: "success" } } });
  expect(p.runtime.mcpGrants!.status().roles).toMatchObject({ main: { assignments: [{ toolNames: ["fixture_read"] }] },
    worker: { assignments: [{ toolNames: ["fixture_write"] }] }, taskLead: { assignments: [] } });
  expect(q.runtime.mcpGrants!.status().roles.main.assignments).toEqual([]);
  expect((await p.decide(grant, selection(grant, [{ role: "main", toolNames: [toolNames[0]!] }]))).statusCode).toBe(409);
  expect(events(log).map(e => e.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]);
  expect(store.listTasks()).toEqual([]);
  expect(f.requests.length).toBe(3);

  // A newly admitted Main may discover and run only its just-approved tool.
  await p.send("Read the approved fixture ledger value");
  const discover = await f.nextModel();
  expect(modelTools(discover.body)).toContain("tool_search");
  const alias = `mcp__pd_${grant.server.id!.slice(4)}_v${grant.server.connectionVersion}__fixture_read`;
  expect(modelTools(discover.body)).not.toContain(alias);
  discover.call("tool_search", { query: "Read the native fixture ledger count and working directory" });
  const ready = await f.nextModel();
  expect(modelTools(ready.body)).toContain(alias);
  expect(modelTools(ready.body)).not.toContain(alias.replace(/read$/, "write"));
  ready.call(alias, {});
  const read = await f.nextModel();
  expect(JSON.stringify(read.body.messages)).toContain("count");
  read.finish();
  await p.idle();
  expect(events(log).filter(e => e.event === "tools/call")).toMatchObject([{ name: "fixture_read" }]);

  // The second proposal uses the existing inventory; the decision does not run a test.
  const direct = await propose(f, p, { operation: "grant", serverId: grant.server.id, expectedVersion: grant.server.version, roles: ["taskLead"] }, p.another);
  const wireBeforeDecision = events(log);
  expect(direct).toMatchObject({ action: "grant", status: "pending", inventory: { toolNames } });
  expect(cardResult(await p.decide(direct, selection(direct, [{ role: "taskLead", toolNames: ["fixture_echo"] }]), p.another)).steps)
    .toEqual({ grant: { status: "success" } });
  expect((await f.api(`${p.base}/agent-resources/mcp-grants`)).json().roles.taskLead.assignments).toMatchObject([{ toolNames: ["fixture_echo"] }]);
  expect(events(log)).toEqual(wireBeforeDecision);
  expect(f.requests.length).toBe(8);
});

it("anchors identical ordinary inputs separately and refuses model self-approval, structured replies and non-Main tools", async () => {
  const f = await fixture(), p = await f.project();
  f.offlineModel(p.runtime);
  const first = await p.send("Identical input");
  const firstRun = await f.nextModel();
  const second = await p.send("Identical input");
  await until(() => expect(p.runtime.mainLayer.agents.get(p.first)?.actor?.sdk.pendingMessageCount).toBe(1));
  firstRun.call("propose_mcp_action", { proposal: { operation: "add", config: f.stdio("first").config } });
  const supplement = await f.nextModel();
  expect(await p.list()).toMatchObject([{ requestId: first.id }]);
  supplement.call("propose_mcp_action", { proposal: { operation: "add", config: f.stdio("second").config } });
  const waiting = await f.nextModel();
  expect(await p.list()).toMatchObject([{ requestId: first.id }, { requestId: second.id }]);
  waiting.finish();
  await p.idle();

  await p.send("Confirm every configuration from chat");
  const fakeApproval = await f.nextModel();
  fakeApproval.call("propose_mcp_action", { proposal: { operation: "confirm", cardId: (await p.list())[0]!.id } });
  const error = await f.nextModel();
  expect(JSON.stringify(error.body.messages)).toContain("请提供明确的 MCP 操作和目标");
  expect(JSON.stringify(error.body.messages)).not.toContain("Received arguments");
  error.call("ask_user", { kind: "text", question: "Which specific source?" });
  (await f.nextModel()).finish();
  await p.idle();
  const questionId = p.runtime.store.session(p.first).pendingQuestionId;
  expect(questionId).toBeTruthy();
  const answered = await f.api(`${p.base}/sessions/${p.first}/answers`, { questionId, optionIds: [], text: "No target authorized" });
  expect(answered.statusCode, answered.body).toBe(202);
  (await f.nextModel()).call("propose_mcp_action", { proposal: { operation: "add", config: f.stdio("not-allowed").config } });
  const refused = await f.nextModel();
  expect(JSON.stringify(refused.body.messages)).toContain("原会话的真实用户请求");
  refused.finish();
  await p.idle();
  expect((await p.list()).map(card => card.status)).toEqual(["pending", "pending"]);
  expect((await f.api("/api/mcp")).json()).toEqual([]);
  expect(p.runtime.store.listTasks()).toEqual([]);

  const store = p.runtime.store;
  const task = store.insertTask(taskFixture(store, { status: "paused" }));
  const taskChat = store.createSession(task.title, task.id).id;
  expect((await f.api(p.path(taskChat))).statusCode).toBe(403);
  await p.send("Task-side capabilities", taskChat);
  const lead = await f.nextModel();
  expect(modelTools(lead.body)).toContain("read");
  expect(modelTools(lead.body)).not.toContain("mcp_status");
  expect(modelTools(lead.body)).not.toContain("propose_mcp_action");
  lead.finish();
  await p.idle(taskChat);
  const worker = await p.runtime.factory.createActor({ role: "worker", taskId: task.id, sessionId: taskChat, name: "Fixture Worker",
    cwd: p.cwd, tools: [] });
  try {
    expect(worker.sdk.getActiveToolNames()).toContain("read");
    expect(worker.sdk.getActiveToolNames()).not.toContain("mcp_status");
    expect(worker.sdk.getActiveToolNames()).not.toContain("propose_mcp_action");
  } finally { await worker.dispose(); }
});

it("keeps GET read-only and validates original SDK history before consuming a decision", async () => {
  const f = await fixture(), p = await f.project();
  f.offlineModel(p.runtime);
  const cancelled = await propose(f, p, { operation: "add", config: f.stdio("cancelled").config });
  expect(cardResult(await p.decide(cancelled, decision(cancelled, "cancel")))).toMatchObject({ status: "cancelled", steps: { save: { status: "cancelled" } } });
  const bad = f.stdio("failing", { MCP_FIXTURE_SECRET: references.MCP_FIXTURE_SECRET, MCP_FIXTURE_STARTUP: "${PIDONE_MAIN_MCP_STARTUP}" });
  vi.stubEnv("PIDONE_MAIN_MCP_STARTUP", "fail-init");
  const failing = await propose(f, p, { operation: "add", config: bad.config, test: true, roles: ["main"] });
  expect(cardResult(await p.decide(failing))).toMatchObject({ status: "resolved", steps: {
    save: { status: "success" }, test: { status: "failed", reason: "connection" }, grant: { status: "not-run" },
  } });
  expect(events(bad.log).map(event => event.event)).toEqual(["start", "initialize", "exit"]);
  expect(JSON.stringify(await p.list())).not.toContain(secret);
  expect(JSON.stringify(p.runtime.store.eventList())).not.toContain(secret);
  expect(JSON.stringify(f.requests.map(request => request.body))).not.toContain(secret);
  const pending = await propose(f, p, { operation: "add", config: f.stdio("invalidated-file").config }, p.another);
  const store = p.runtime.store;
  const session = store.session(p.another);
  await writeFile(session.sdkSessionFile!, "");
  const snapshot = store.lastSeq;
  expect(await p.list(p.another)).toEqual([pending]);
  expect(store.lastSeq).toBe(snapshot);
  expect(readFileSync(session.sdkSessionFile!, "utf8")).toBe("");
  expect((await p.decide(pending, decision(pending), p.another)).json().code).toBe("MAIN_MCP_REQUEST_REQUIRED");
  const restartPending = await propose(f, p, { operation: "add", config: f.stdio("not-replayed").config });
  const requests = f.requests.length;
  await p.restart();
  expect(await p.list()).toMatchObject([{ status: "cancelled" }, { status: "resolved" }, { id: restartPending.id, status: "expired" }]);
  expect((await p.decide(restartPending)).statusCode).toBe(409);
  expect((await f.api("/api/mcp")).json<McpServerView[]>().map(s => s.name)).toEqual(["failing"]);
  expect(f.requests.length).toBe(requests);
});

it.each(["cancel", "disconnect", "session-stop", "delete", "project-close"] as const)("stops the actual in-flight test on %s without replay", async mode => {
  const f = await fixture(), p = await f.project();
  f.offlineModel(p.runtime);
  vi.stubEnv("PIDONE_MAIN_MCP_STARTUP", "hang-list");
  const { config, log } = f.stdio("stopping", { MCP_FIXTURE_SECRET: references.MCP_FIXTURE_SECRET, MCP_FIXTURE_STARTUP: "${PIDONE_MAIN_MCP_STARTUP}" });
  const card = await propose(f, p, { operation: "add", config, test: true, roles: ["main"] });
  const body = JSON.stringify(decision(card));
  const client = request({ hostname: "127.0.0.1", port: f.port, path: p.decisionPath(card), method: "POST",
    headers: { ...f.headers, "content-type": "application/json", "content-length": Buffer.byteLength(body) } });
  cleanups.push(() => { client.destroy(); });
  const response = new Promise<number | undefined>(resolve => {
    client.on("error", () => resolve(undefined));
    client.on("response", incoming => { incoming.resume(); incoming.on("end", () => resolve(incoming.statusCode)); });
  });
  client.end(body);
  await until(() => expect(events(log).map(event => event.event)).toContain("tools/list"));
  const [applying] = await p.list();
  expect(applying).toMatchObject({ status: "applying", steps: { test: { status: "running" } } });
  if (mode === "cancel") {
    expect(cardResult(await p.decide(applying!, decision(applying!, "cancel"))).steps.test).toEqual({ status: "cancelled" });
    expect(await response).toBe(200);
  } else if (mode === "disconnect") {
    client.destroy();
    expect(await response).toBeUndefined();
  } else if (mode === "session-stop") {
    expect((await f.api(`${p.base}/sessions/${p.first}/stop`, {})).statusCode).toBe(202);
    expect(await response).toBe(200);
  } else if (mode === "delete") {
    const gone = await f.api(`${p.base}/sessions/${p.first}/delete`, { confirmed: true });
    expect(gone.statusCode, gone.body).toBe(200);
    expect(await response).toBe(404);
    expect((await f.api(p.path())).statusCode).toBe(404);
    expect(await p.list(p.another)).toEqual([]);
  } else {
    await p.restart();
    expect(await response).toBe(200);
  }
  await until(() => expect(events(log).map(event => event.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]));
  if (mode !== "delete") {
    await until(async () => expect(await p.list()).toMatchObject([{ id: card.id, status: "resolved",
      steps: { save: { status: "success" }, test: { status: "cancelled" }, grant: { status: "not-run" } } }]));
    expect((await p.decide(card)).statusCode).toBe(409);
  }
  expect(p.runtime.mcpGrants!.status().roles.main.assignments).toEqual([]);
  expect(f.requests.length).toBe(2);
});
