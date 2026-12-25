import { expect, it, vi, type TestContext } from "vitest";
import { createServer, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as realDelay } from "node:timers/promises";
import { compactionThreshold } from "../src/shared/model-settings.js";
import { isRetryableAssistantError, normalizeContext } from "@earendil-works/pi-ai";
import { requestBudget } from "../src/server/context-budget.js";
import { createAgentSession, ModelRuntime, shouldCompact, type AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import { AgentFactory, tool } from "../src/server/agents.js";
import { z } from "zod";
import { loadSettings } from "../src/server/config.js";
import { Store } from "../src/server/store.js";
import { Runtime } from "../src/server/runtime.js";
import { MemoryService, renderMemory } from "../src/server/memory.js";
import { invoke } from "./fakes.js";
import { exec, tempDir, testConfig, taskFixture, writeFixturePlan } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";
import { testModelConnection } from "../src/server/model-test.js";

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const interrupted = "stream disconnected before completion: stream closed before response.completed";
const proxyError = (message = interrupted, code = "stream_error") =>
  `data: ${JSON.stringify({ error: { message, type: "error", code } })}\n\n`;
const chatChunk = (delta: object, finish_reason: string | null, prompt_tokens = 1) =>
  `data: ${JSON.stringify({ id: "chat", object: "chat.completion.chunk", model: "fixture",
    choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason }],
    ...(finish_reason && { usage: { prompt_tokens, completion_tokens: 1, total_tokens: prompt_tokens + 1 } }),
  })}\n\n`;
const chatCall = (id: string, args: string, done: boolean) => chatChunk({
  tool_calls: [{ id, index: 0, type: "function", function: { name: "count_once", arguments: args } }],
}, done ? "tool_calls" : null) + (done ? "data: [DONE]\n\n" : "");
function response(api: string, text = "OK", delta: string | null = text) {
  if (api === "anthropic-messages") return anthropicTextResponse();
  if (api === "openai-completions") return chatChunk({ content: text }, "stop") + "data: [DONE]\n\n";
  const item = { id: "msg", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
  return event("response.output_item.added", { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } }) +
    (delta === null ? "" : event("response.output_text.delta", {
      type: "response.output_text.delta", output_index: 0, content_index: 0, delta,
    })) +
    event("response.output_item.done", { type: "response.output_item.done", output_index: 0, item }) +
    event("response.completed", { type: "response.completed", response: { id: "resp", status: "completed", model: "fixture", output: [item], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } });
}

it.each([
  ["anthropic-messages", "main"],
  ["openai-completions", "taskLead"],
  ["openai-responses", "worker"],
] as const)("continues real %s SDK requests for %s beyond default retries", async (api, role) => {
  const bodies: string[] = [], paths: string[] = [], states: string[] = [], times: number[] = [];
  const server = createServer(async (req, res) => {
    let body = ""; for await (const chunk of req) body += chunk;
    bodies.push(body); paths.push(req.url!); times.push(Date.now());
    if (bodies.length <= 4) { res.writeHead(503, bodies.length === 1 ? { "retry-after": "2" } : {}); res.end("unavailable"); return; }
    res.writeHead(200, { "content-type": "text/event-stream" }); res.end(response(api));
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No address");
  const root = await tempDir(), config = testConfig(root, root, 4310), store = new Store(":memory:");
  await loadSettings(config);
  const models = await ModelRuntime.create({ refreshOnCreate: false });
  models.registerProvider("fixture", { api, baseUrl: `http://127.0.0.1:${address.port}/v1`, apiKey: "offline", models: [{ id: "fixture", name: "fixture", reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  const factory = new AgentFactory(config, store, createAgentSession, { models, provider: "fixture", model: "fixture" });
  const task = role === "main" ? undefined : store.insertTask(taskFixture(store));
  const session = task ? store.createSession("Task", task.id) : store.createSession("Main");
  let actor: Awaited<ReturnType<typeof factory.createActor>> | undefined;
  try {
    actor = await factory.createActor({ role, taskId: task?.id ?? null, sessionId: session.id, name: role, cwd: config.project, tools: [], onModelAvailability: state => states.push(state) });
    const run = actor.run("say OK");
    await expect.poll(() => states, { timeout: 5000 }).toEqual(["waiting"]);
    expect(actor.record.status).toBe("running");
    expect(await run).toBe("OK");
    expect(states, JSON.stringify({ states, bodies, paths })).toEqual(["waiting", "recovered"]);
    expect(bodies).toHaveLength(5);
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(1900);
    expect(new Set(bodies).size).toBe(1);
    expect(new Set(paths).size).toBe(1);
    expect(paths[0]).toMatch(api === "anthropic-messages" ? /messages(?:\?|$)/ : api === "openai-completions" ? /chat\/completions$/ : /responses$/);
    if (task) {
      const activity = store.modelActivity.read(task.id).get(actor.record.id)!;
      expect(activity.attempts).toMatchObject([{ requests: 5, outcome: "stop", purpose: role === "taskLead" ? "foreground" : "unknown" }]);
      expect(activity.phases).toHaveLength(4);
      expect(activity.phases.every(p => p.kind === "http_503" && p.parentId === activity.attempts[0]?.id && p.outcome === "completed")).toBe(true);
      expect(activity.phases[0]?.elapsedMs).toBeGreaterThanOrEqual(1900);
    } else {
      expect(store.modelActivity.read("main").size).toBe(0);
    }
  } finally {
    actor?.dispose(); factory.modelSettingsStore.close(); store.close();
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 30_000);

it.each(["waiting", "inflight", "non503"] as const)("handles real SDK %s without continuing after cancellation or non-503", async (mode) => {
  let calls = 0;
  const states: string[] = [];
  const server = createServer(async (req, res) => {
    calls++; for await (const _chunk of req) { /* consume */ }
    if (mode === "waiting") { res.writeHead(503, { "retry-after": "60" }); res.end(); }
    else if (mode === "non503") { res.writeHead(400); res.end("503 in error text"); }
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw Error("No address");
  const root = await tempDir(), config = testConfig(root, root, 4310), store = new Store(":memory:");
  await loadSettings(config);
  const models = await ModelRuntime.create({ refreshOnCreate: false });
  models.registerProvider("fixture", { api: "anthropic-messages", baseUrl: `http://127.0.0.1:${address.port}/v1`, apiKey: "offline", models: [{ id: "fixture", name: "fixture", reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  const factory = new AgentFactory(config, store, createAgentSession, { models, provider: "fixture", model: "fixture" });
  const session = store.createSession("Main");
  let actor: Awaited<ReturnType<typeof factory.createActor>> | undefined;
  try {
    actor = await factory.createActor({ role: "main", taskId: null, sessionId: session.id, name: "main", cwd: config.project, tools: [], onModelAvailability: state => states.push(state) });
    const run = actor.run("say OK");
    if (mode === "non503") {
      await run.catch(() => {});
      expect(states).toEqual([]);
      // The SDK's existing finite auto-retry may match the error text; our
      // transport must not enter the persistent HTTP-503 loop.
      expect(calls).toBeGreaterThanOrEqual(1);
      expect(calls).toBeLessThanOrEqual(4);
    } else {
      await expect.poll(() => mode === "waiting" ? states.length : calls, { timeout: 5000 }).toBe(1);
      await actor.abort();
      await run.catch(() => {});
      await new Promise(resolve => setTimeout(resolve, 150));
      expect(calls).toBe(1);
      expect(states).toEqual(mode === "waiting" ? ["waiting"] : []);
    }
  } finally {
    actor?.dispose(); factory.modelSettingsStore.close(); store.close();
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 25_000);

it("retries only the request after a completed tool, retaining one user message", async () => {
  const bodies: any[] = [], states: string[] = [];
  let executions = 0;
  const server = createServer(async (req, res) => {
    let body = ""; for await (const chunk of req) body += chunk;
    bodies.push(JSON.parse(body));
    if (bodies.length === 1) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end([
        event("message_start", { type: "message_start", message: { id: "tool-message", type: "message", role: "assistant", model: "fixture", content: [], usage: { input_tokens: 1, output_tokens: 0 } } }),
        event("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "call-1", name: "count_once", input: {} } }),
        event("content_block_stop", { type: "content_block_stop", index: 0 }),
        event("message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } }),
        event("message_stop", { type: "message_stop" }),
      ].join(""));
    } else if (bodies.length <= 3) { res.writeHead(503); res.end("unavailable"); }
    else { res.writeHead(200, { "content-type": "text/event-stream" }); res.end(anthropicTextResponse()); }
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw Error("No address");
  const root = await tempDir(), config = testConfig(root, root, 4310), store = new Store(":memory:");
  await loadSettings(config);
  const models = await ModelRuntime.create({ refreshOnCreate: false });
  models.registerProvider("fixture", { api: "anthropic-messages", baseUrl: `http://127.0.0.1:${address.port}/v1`, apiKey: "offline", models: [{ id: "fixture", name: "fixture", reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  const factory = new AgentFactory(config, store, createAgentSession, { models, provider: "fixture", model: "fixture" });
  const session = store.createSession("Main");
  let actor: Awaited<ReturnType<typeof factory.createActor>> | undefined;
  try {
    actor = await factory.createActor({ role: "main", taskId: null, sessionId: session.id, name: "main", cwd: config.project, tools: [tool("count_once", "Count executions", z.object({}), () => { executions++; return "done"; })], onModelAvailability: state => states.push(state) });
    expect(await actor.run("Use count_once then say OK")).toBe("OK");
    expect(executions).toBe(1);
    expect(states).toEqual(["waiting", "recovered"]);
    expect(bodies).toHaveLength(4);
    expect(bodies[1]).toEqual(bodies[2]); expect(bodies[2]).toEqual(bodies[3]);
    const messages = bodies[3].messages;
    expect(messages.filter((message: any) => message.role === "user" && JSON.stringify(message.content).includes("Use count_once then say OK"))).toHaveLength(1);
    expect(JSON.stringify(messages)).toContain("tool_result");
    expect(actor.sdk.sessionManager.getBranch().filter(entry => entry.type === "message" && entry.message.role === "user")).toHaveLength(1);
  } finally {
    actor?.dispose(); factory.modelSettingsStore.close(); store.close();
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 25_000);

it("tests a 503 connection once without the actor retry transport", async () => {
  let calls = 0;
  const server = createServer(async (req, res) => { calls++; for await (const _chunk of req) {} res.writeHead(503); res.end("unavailable"); });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw Error("No address");
  try {
    await expect(testModelConnection({ id: "test", protocol: "anthropic", baseUrl: `http://127.0.0.1:${address.port}`, modelId: "fixture", apiKey: "offline" }, { timeoutMs: 3000 })).rejects.toMatchObject({ code: "MODEL_TEST_FAILED" });
    expect(calls).toBe(1);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

async function eventually(predicate: () => boolean) {
  for (let i = 0; i < 1000; i++) {
    if (predicate()) return;
    await realDelay(5);
  }
  expect(predicate()).toBe(true);
}

it("protects the original connection on a stream failure after a key change", async () => {
  const root = await tempDir(), config = testConfig(root, root, 4310), store = new Store(":memory:");
  const runtime = new Runtime(config, store);
  const original = "managed-stream-fixture";
  const replacement = "replacement-stream-fixture";
  const server = createServer(request => request.resume());
  const received = once(server, "request");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No address");
  const settings = runtime.factory.modelSettingsStore;
  const input = { protocol: "anthropic" as const, baseUrl: `http://127.0.0.1:${address.port}`, modelId: "test" };
  try {
    const saved = settings.save({ ...input, apiKey: original, expectedRevision: 0 });
    const id = store.sessions()[0]!.id;
    await runtime.send(id, "hello");
    const [, response] = await received;
    settings.save({ ...input, id: saved.defaultModelId!, apiKey: replacement, expectedRevision: saved.revision });
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(event("error", { type: "error", error: { type: "invalid_request_error", message: "rejected " + original } }));
    await expect.poll(() => store.messages(id).find(message => message.role === "system")?.content).toContain("rejected [REDACTED]");
    expect(JSON.stringify([store.messages(id), store.eventList()])).not.toContain(original);
  } finally {
    await runtime.close();
    store.close();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

async function streamFixture(test: TestContext, api: "anthropic-messages" | "openai-responses" | "openai-completions" = "anthropic-messages",
  limits?: { contextWindow: number; maxTokens: number }, capture?: (listener: (event: AgentSessionEvent) => void) => void) {
  const requests: { body: { max_tokens: number; max_completion_tokens?: number; messages: { role: string; content: unknown }[] }; response: ServerResponse }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ body: JSON.parse(body), response: res });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No address");
  const root = await tempDir();
  const config = testConfig(root, root, 4310);
  const store = new Store(":memory:");
  const models = await ModelRuntime.create({ refreshOnCreate: false });
  models.registerProvider("fixture", {
    api, baseUrl: `http://127.0.0.1:${address.port}/v1`, apiKey: "private-test-key",
    models: [{ id: "fixture", name: "fixture", reasoning: !limits, input: ["text"], contextWindow: 32000, maxTokens: 1000, ...limits,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
  });
  const factory = new AgentFactory(config, store, capture ? async options => {
    const result = await createAgentSession(options);
    const subscribe = result.session.subscribe.bind(result.session);
    vi.spyOn(result.session, "subscribe").mockImplementation(listener => { capture(listener); return subscribe(listener); });
    return result;
  } : createAgentSession, { models, provider: "fixture", model: "fixture" });
  const task = store.insertTask(taskFixture(store));
  const session = store.createSession("Task", task.id);
  const actors: Awaited<ReturnType<typeof factory.createActor>>[] = [];
  let edits = 0;
  const makeActor = async (role: "worker" | "taskLead" | "main", goalUpdate = false, editDelayMs = 0) => {
    const actor = await factory.createActor({ role, goalUpdate, implementationWorker: role === "worker",
      taskId: role === "main" ? null : task.id, sessionId: role === "main" ? store.createSession("Main").id : session.id,
      name: role, cwd: config.project,
      tools: [tool("count_once", "Count executions", z.object({ arg: z.string().optional() }), async () => {
        edits++;
        if (editDelayMs) await new Promise(resolve => setTimeout(resolve, editDelayMs));
        return "edited";
      })] });
    actor.sdk.settingsManager.applyOverrides({ retry: { enabled: true, maxRetries: 1, baseDelayMs: 10 },
      compaction: { enabled: false, keepRecentTokens: 40 } });
    actors.push(actor);
    return {
      run: (background = true, text = "private fixture prompt") => {
        const result = actor.run(text, "followUp", undefined, { started() {}, background });
        void result.catch(() => {});
        return result;
      },
      actor,
      activity: () => store.modelActivity.read(task.id).get(actor.record.id)!,
    };
  };
  test.onTestFinished(async () => {
    vi.useRealTimers();
    server.closeAllConnections();
    await Promise.allSettled(actors.map(actor => actor.abort()));
    for (const actor of actors) actor.dispose();
    await factory.modelTransport.close();
    factory.modelSettingsStore.close();
    store.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  return {
    makeActor, requests, get edits() { return edits; },
    async request(index: number) {
      await eventually(() => requests.length > index);
      return requests[index]!.response;
    },
    usage: () => store.monitorSnapshots(task.id),
    toolStarts: () => store.eventList(task.id).filter(row => row.data.toolName === "count_once" && row.data.phase === "start"),
    store, task, config, factory, baseUrl: `http://127.0.0.1:${address.port}/v1`,
  };
}

const reply = (response: ServerResponse, text = anthropicTextResponse()) =>
  response.writeHead(200, { "content-type": "text/event-stream" }).end(text);

for (const role of ["main", "taskLead", "worker"] as const) {
  it.for(["openai-completions", "openai-responses"] as const)(
    `recovers a pre-terminal %s error in ${role} without replaying the edit`, async (api, test) => {
      const f = await streamFixture(test, api);
      const { actor, activity, run } = await f.makeActor(role);
      const id = actor.sdk.sessionManager.getSessionId();
      const result = run(api === "openai-completions");
      const chat = api === "openai-completions";
      reply(await f.request(0), chat ? chatCall("complete", "{}", true) : responsesCall("count_once", "{}"));
      const lost = await f.request(1);
      expect(f.edits).toBe(1);
      lost.writeHead(200, { "content-type": "text/event-stream" });
      lost.write(chat ? chatChunk({ content: "already public" }, null) + chatCall("unfinished", '{"arg":"private', false)
        : event("response.created", { type: "response.created", response: { id: "lost" } }));
      await realDelay(30);
      expect(f.requests).toHaveLength(2);
      lost.end(chat ? proxyError() : event("error", { type: "error", code: "stream_error", message: interrupted }));
      await eventually(() => f.requests.length > 2 || actor.record.status !== "running");
      expect(f.requests).toHaveLength(3);
      expect(lost.writableFinished).toBe(true);
      expect(f.requests[2]!.body).toEqual(f.requests[1]!.body);
      reply(f.requests[2]!.response, response(api));
      await expect(result).resolves.toBe("OK");
      expect(actor.sdk.sessionManager.getSessionId()).toBe(id);
      const entries = actor.sdk.sessionManager.getEntries();
      expect(entries.filter(e => e.type === "message" && e.message.role === "user")).toHaveLength(1);
      expect(entries.filter(e => e.type === "message" && e.message.role === "toolResult")).toHaveLength(1);
      const errors = entries.flatMap(e => e.type === "message" && e.message.role === "assistant" &&
        e.message.stopReason === "error" ? [e.message] : []);
      expect(errors).toHaveLength(1);
      expect(isRetryableAssistantError(errors[0]!)).toBe(true);
      expect(errors[0]!.content).toEqual(chat ? [{ type: "text", text: "already public" }] : []);
      expect(JSON.stringify(errors)).not.toMatch(/unfinished|stream disconnected before completion/);
      expect(f.edits).toBe(1);
      const messages = f.store.messages(actor.record.sessionId);
      if (chat && role !== "worker") expect(messages.some(m => m.content === "already public")).toBe(true);
      const events = role === "worker" ? f.store.eventList(f.task.id).flatMap(e => e.data.compaction ?? [])
        : messages.at(-1)!.replyActivity!.events.map(e => e.kind);
      expect(events.filter(k => k === "stream_disconnect" || k === "model_retry")).toEqual(["stream_disconnect", "model_retry"]);
      if (role === "main") expect(activity()).toBeUndefined();
      else {
        const { attempts } = activity();
        expect(attempts).toMatchObject([{ outcome: "tool_use" }, { outcome: "disconnect", requests: 1 },
          { outcome: "stop", requests: 1, retryOf: attempts[1]!.id }]);
        expect(JSON.stringify(activity())).not.toMatch(/private|stream disconnected|count_once/);
      }
    });

  it.for(["history", "prefix"] as const)(`retries only the interrupted automatic %s in ${role}`, async (segment, test) => {
    const api = "openai-completions";
    const f = await streamFixture(test, api, { contextWindow: 256000, maxTokens: 16384 });
    const { actor, activity, run } = await f.makeActor(role);
    const first = run(false, "history ".repeat(100));
    reply(await f.request(0), response(api));
    await first;
    actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
    const next = run(false, "current ".repeat(100));
    const answer = "public answer ".repeat(50);
    reply(await f.request(1), chatChunk({ content: answer }, "stop", 205000) + "data: [DONE]\n\n");
    const failed = segment === "history" ? 2 : 3;
    if (failed === 3) reply(await f.request(2), response(api, "private history"));
    reply(await f.request(failed), proxyError("stream error: " + interrupted));
    await eventually(() => f.requests.length > failed + 1 || actor.record.status !== "running");
    expect(f.requests).toHaveLength(failed + 2);
    expect(f.requests[failed + 1]!.body).toEqual(f.requests[failed]!.body);
    if (failed === 2) reply(await f.request(3), response(api, "private history"));
    reply(await f.request(4), response(api, "private prefix"));
    await expect(next).resolves.toBe(answer);
    expect(f.requests).toHaveLength(5);
    const budgets = f.requests.slice(2).map(({ body }) => body.max_tokens ?? body.max_completion_tokens);
    expect(budgets).toEqual(failed === 2 ? [13107, 13107, 8192] : [13107, 8192, 8192]);
    for (const request of f.requests.slice(2)) {
      const prompt = JSON.stringify(request.body.messages);
      expect(prompt.split("Write a compact handoff")).toHaveLength(2);
      expect(prompt).toContain("authorization limits");
      expect(prompt).toContain("verification commands");
    }
    expect(f.requests.slice(0, 2).every(({ body }) => !JSON.stringify(body).includes("Write a compact handoff"))).toBe(true);
    const history = JSON.stringify(f.requests[2]!.body.messages);
    const prefix = JSON.stringify(f.requests[4]!.body.messages);
    expect(history).toContain("[User]: " + "history ".repeat(100));
    expect(history).not.toContain("current ".repeat(100));
    expect(prefix).toContain("[User]: " + "current ".repeat(100));
    expect(prefix).not.toContain("history ".repeat(100));
    expect(prefix).not.toContain(answer);
    expect(prefix).toContain("Do not infer or recreate later messages");
    expect(actor.sdk.settingsManager.getCompactionKeepRecentTokens(actor.sdk.model)).toBe(40);
    const checkpoints = actor.sdk.sessionManager.getEntries().filter(e => e.type === "compaction");
    expect(checkpoints).toMatchObject([{ summary: expect.stringMatching(/private history[\s\S]*private prefix/),
      usage: { input: 2, output: 2 } }]);
    const messages = f.store.messages(actor.record.sessionId);
    const events = role === "worker" ? f.store.eventList(f.task.id).flatMap(e => e.data.compaction ?? [])
      : messages.at(-1)!.replyActivity!.events.map(e => e.kind);
    expect(events.filter(e => e !== "started" && e !== "text" && e !== "completed"))
      .toEqual(["compaction_start", "stream_disconnect", "model_retry", "compaction_done"]);
    expect(JSON.stringify([messages, f.store.eventList(f.task.id), activity()])).not.toMatch(/private history|private prefix|stream disconnected/);
    if (role !== "main") {
      const { attempts, phases } = activity();
      expect(attempts).toHaveLength(5);
      expect(attempts.slice(2).map(a => a.purpose)).toEqual(["compaction", "compaction", "compaction"]);
      expect(attempts[failed]).toMatchObject({ outcome: "disconnect", requests: 1 });
      expect(attempts[failed + 1]).toMatchObject({ outcome: "stop", requests: 1, retryOf: attempts[failed]!.id });
      expect(phases).toMatchObject([{ kind: "compaction", outcome: "completed" },
        { kind: "sdk_retry", parentId: attempts[failed]!.id, outcome: "completed" }]);
      expect(f.usage()[0]?.compactions).toBe(1);
    }
  });
}

it("recovers a split proxy error on managed Main and rejects a repaired retry tool", async test => {
  const f = await streamFixture(test, "openai-completions");
  f.factory.modelSettingsStore.save({ protocol: "openai", modelId: "fixture", apiKey: "private-key",
    baseUrl: f.baseUrl, expectedRevision: 0 });
  const { run, actor } = await f.makeActor("main");
  const result = run(false);
  const first = await f.request(0);
  const frame = proxyError();
  first.writeHead(200, { "content-type": "text/event-stream" });
  first.write(frame.slice(0, 45));
  first.end(frame.slice(45));
  reply(await f.request(1), chatCall("repaired", '{"arg":"unfinished', true));
  await eventually(() => f.requests.length > 2 || actor.record.status !== "running");
  expect(f.requests).toHaveLength(2);
  await expect(result).rejects.toThrow("invalid tool arguments");
  expect(f.edits).toBe(0);
});

it.for(["EOF", "generic", "quoted", "auth", "quota", "overflow", "HTTP 401", "after finish", "key"] as const)(
  "does not classify an unrelated proxy error as a disconnect (%s)", async (mode, test) => {
    const f = await streamFixture(test, "openai-completions");
    if (mode === "key") f.factory.modelSettingsStore.save({ protocol: "openai", modelId: "fixture",
      apiKey: interrupted, baseUrl: f.baseUrl, expectedRevision: 0 });
    const { run, actor, activity } = await f.makeActor("taskLead");
    const result = run(false);
    const first = await f.request(0);
    if (mode === "HTTP 401") first.writeHead(401, { "content-type": "application/json" })
      .end(JSON.stringify({ error: { message: interrupted, code: "invalid_api_key" } }));
    else reply(first, {
      EOF: proxyError("EOF"), generic: proxyError("stream error"), quoted: proxyError("invalid prompt: " + interrupted),
      auth: proxyError(interrupted, "authentication_error"), quota: proxyError(interrupted, "insufficient_quota"),
      overflow: proxyError("Your input exceeds the context window. " + interrupted, "context_length_exceeded"),
      "after finish": chatChunk({ content: "published" }, "stop") + proxyError(), key: proxyError(),
    }[mode]);
    await eventually(() => f.requests.length > 1 || actor.record.status !== "running");
    expect(f.requests).toHaveLength(1);
    await expect(result).rejects.toMatchObject({ code: "MODEL_FAILED" });
    expect(activity()).toMatchObject({ phases: [], attempts: [{ outcome: "error", requests: 1 }] });
    if (mode === "key") expect(JSON.stringify(actor.sdk.sessionManager.getEntries())).not.toContain(interrupted);
  });

it("never starts a disconnect retry with an unconfirmed tool side effect", async test => {
  let emit!: (event: AgentSessionEvent) => void;
  const f = await streamFixture(test, "openai-completions", undefined, listener => { emit = listener; });
  const { actor, activity, run } = await f.makeActor("taskLead");
  const result = run();
  const first = await f.request(0);
  emit({ type: "tool_execution_start", toolName: "count_once", toolCallId: "pending", args: {} });
  reply(first, proxyError());
  await eventually(() => f.requests.length > 1 || actor.record.status !== "running");
  expect(f.requests).toHaveLength(1);
  await expect(result).rejects.toThrow("pending tools");
  expect(activity()).toMatchObject({ phases: [], attempts: [{ outcome: "disconnect" }] });
});

it.for(["main", "taskLead", "worker"] as const)("exhausts only the SDK disconnect budget in %s even with queued input", async (role, test) => {
  const f = await streamFixture(test, "openai-completions");
  const { actor, run, activity } = await f.makeActor(role);
  const result = run(false);
  reply(await f.request(0), proxyError());
  const retry = await f.request(1);
  await actor.sdk.followUp("queued during last retry");
  reply(retry, proxyError());
  await eventually(() => f.requests.length > 2 || actor.record.status !== "running");
  expect(f.requests).toHaveLength(2);
  await expect(result).rejects.toMatchObject({ code: "MODEL_FAILED" });
  if (role !== "main") expect(activity().attempts.map(a => a.outcome)).toEqual(["disconnect", "disconnect"]);
  const fresh = run(false);
  reply(await f.request(2), response("openai-completions"));
  await expect(fresh).resolves.toBe("OK");
});

it.for(["turn", "automatic summary"] as const)("stops during the %s disconnect backoff without announcing a retry", async (mode, test) => {
  const f = await streamFixture(test, "openai-completions");
  const { actor, run, activity } = await f.makeActor("worker");
  const summary = mode === "automatic summary";
  actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: summary }, retry: { baseDelayMs: 60000 } });
  const result = run(true, "history ".repeat(200));
  if (summary) reply(await f.request(0), chatChunk({ content: "answer ".repeat(90) }, "stop", 26000) + "data: [DONE]\n\n");
  reply(await f.request(summary ? 1 : 0), proxyError());
  await eventually(() => activity().phases.some(p => p.kind === "sdk_retry"));
  await actor.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(f.requests).toHaveLength(summary ? 2 : 1);
  expect(activity().phases.find(p => p.kind === "sdk_retry")).toMatchObject({ outcome: "cancelled" });
  const events = f.store.eventList(f.task.id).flatMap(e => e.data.compaction ?? []);
  expect(events).toEqual(summary ? ["compaction_start", "stream_disconnect"] : ["stream_disconnect"]);
  expect(actor.sdk.sessionManager.getEntries().filter(e => e.type === "compaction")).toHaveLength(0);
});

it("isolates a terminal background HTTP 500 while the real Worker SDK finishes its request", async test => {
  const { config, store, task, factory, request, requests } = await streamFixture(test);
  const create = factory.createActor.bind(factory);
  vi.spyOn(factory, "createActor").mockImplementation(async input => {
    const actor = await create(input);
    actor.sdk.settingsManager.applyOverrides({ retry: { enabled: false } });
    return actor;
  });
  const runtime = new Runtime(config, store, factory);
  test.onTestFinished(() => runtime.close());
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  vi.spyOn(runtime.engineering, "taskTip").mockResolvedValue("current");
  store.patchTask(task.id, { status: "paused", worktree: config.project, changeRoot: join(config.project, "plan") });
  await runtime.resume(task.id);
  const scope = runtime.scope(task.id);
  const workItems = ["build","later"].map(id => ({
    id, name:id, objective:"deliver " + id, assignment:id, thinkingLevel:"low", ownedPaths:[id],
    dependencies:id === "later" ? ["build"] : [], acceptanceCriteria:["verify"], expectedArtifacts:[id],
  }));
  reply(await request(0), anthropicToolResponse("delegate_worker", {workItems}));
  await request(2);
  const worker = requests.find(r => JSON.stringify(r.body.messages).includes("worker_assignment"))!;
  const lead = requests.slice(1).find(r => r !== worker)!;
  lead.response.writeHead(500, {"content-type":"application/json"}).end(JSON.stringify({
    type:"error", error:{type:"api_error",message:"upstream failed"},
  }));
  await eventually(() => scope.workerJobs.closing || store.task(task.id).status === "failed");
  expect(store.task(task.id).status).toBe("running");
  reply(worker.response, anthropicTextResponse(JSON.stringify({status:"completed",summary:"result"})));
  await scope.job;
  expect(store.task(task.id).status).toBe("failed");
  expect(store.workItemOutcomes(task.id,1)).toMatchObject([
    {id:"build",status:"completed",result:"result"}, {id:"later",status:"cancelled"},
  ]);
});

it("persists SDK activity and explicitly evidenced cache rate without provider content", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  const run = worker.run();
  const response = await fixture.request(0);
  expect(fixture.store.workerActivity(worker.actor.record.id)?.current?.kind).toBe("model_wait");
  reply(response, anthropicTextResponse("public answer").replace('"input_tokens":1',
    '"input_tokens":1,"cache_read_input_tokens":2,"cache_creation_input_tokens":1'));
  await expect(run).resolves.toBe("public answer");
  const snapshot = fixture.store.monitorSnapshot(worker.actor.record.id);
  expect(snapshot?.cacheHitRate).toBe(50);
  expect(fixture.store.workerActivity(worker.actor.record.id)).toMatchObject({ current: null, lastActivityAt: expect.any(String) });
  expect(JSON.stringify(snapshot)).not.toContain("private fixture prompt");
});

it.for([
  ["anthropic-messages", "array"],
  ["openai-completions", "array"],
  ["openai-responses", "array"],
  ["openai-responses", "string"],
] as const)("sends a frozen %s extension payload with %s input without internal markers", async ([api, shape], test) => {
  const f = await streamFixture(test, api);
  const memory = new MemoryService(join(f.config.dataDir, "memory.sqlite"), f.config.globalMemoryFile);
  f.factory.memory = memory;
  test.onTestFinished(() => memory.close());
  const entry = memory.create({
    role: "worker", scope: "project", type: "preference", title: "Style", content: "PREFERENCE_ON_WIRE",
  });
  const extensions = join(f.config.piDir, "extensions");
  await mkdir(extensions, { recursive: true });
  await writeFile(join(extensions, "readonly.ts"), `
    function freeze(value) {
      if (value && typeof value === "object") {
        for (const child of Object.values(value)) freeze(child);
        Object.freeze(value);
      }
      return value;
    }
    export default function(pi) {
      pi.on("before_provider_request", ({payload}) => {
        const next = structuredClone(payload);
        if ("${shape}" === "string") {
          next.input = next.input.filter(m => m.role === "user")
            .flatMap(m => typeof m.content === "string" ? m.content : m.content.map(p => p.text)).join("\\n");
        }
        return freeze(next);
      });
    }`);
  const worker = await f.makeActor("worker");
  const prompt = "Keep my original text.";
  const result = worker.run(true, prompt);
  reply(await f.request(0), response(api));
  expect(await result).toBe("OK");
  expect(f.requests).toHaveLength(1);
  const body = f.requests[0]!.body;
  const wire = JSON.stringify(body);
  expect(wire).not.toContain("pidone-memory:");
  expect(wire).toContain(prompt);
  expect(wire.match(/PREFERENCE_ON_WIRE/g)).toHaveLength(1);
  if (shape === "string") expect(body).toMatchObject({ input: renderMemory(memory.selectForRequest("worker")) + "\n" + prompt });
  expect(f.store.memoryHistory.query({ taskId: f.task.id }, memory).records)
    .toMatchObject([{ source: "automatic", entry }]);
});

const contentDelta = (delta: unknown) => event("content_block_delta", { type: "content_block_delta", index: 0, delta });
function begin(response: ServerResponse, block: unknown, input = 0) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(event("message_start", { type: "message_start", message: {
    id: "stream-fixture", type: "message", role: "assistant", model: "fixture", content: [], usage: { input_tokens: input, output_tokens: 0 },
  } }));
  response.write(event("content_block_start", { type: "content_block_start", index: 0, content_block: block }));
}
function end(response: ServerResponse, stop = "end_turn") {
  response.write(event("content_block_stop", { type: "content_block_stop", index: 0 }));
  response.write(event("message_delta", { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } }));
  response.end(event("message_stop", { type: "message_stop" }));
}
const brokenArguments = { type: "input_json_delta", partial_json: '{"arg":"private partial JSON' };
const toolBlock = { type: "tool_use", id: "partial", name: "count_once", input: {} };
const fakeClock = () => vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout"] });
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

it("records a zero-usage disconnect and its confirmed SDK retry without recording payloads", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  const result = worker.run();
  const first = await fixture.request(0);
  begin(first, toolBlock);
  first.write(contentDelta(brokenArguments));
  await eventually(() => worker.activity().attempts[0]?.firstProgressKind === "tool_start");
  first.destroy(new Error("private upstream error"));
  reply(await fixture.request(1));
  expect(await result).toBe("OK");
  const activity = worker.activity();
  expect(activity.attempts).toMatchObject([
    { purpose: "delegation", outcome: "disconnect", lastProgressKind: "tool_arguments", requests: 1, retryOf: null },
    { outcome: "stop", retryOf: activity.attempts[0]!.id },
  ]);
  expect(activity.phases).toMatchObject([{ kind: "sdk_retry", outcome: "completed", parentId: activity.attempts[0]!.id }]);
  expect(fixture.usage()[0]).toMatchObject({ input: 1, output: 1, sources: 1 });
  expect(JSON.stringify(activity)).not.toMatch(/private|count_once|fixture prompt/);
  expect(fixture.toolStarts()).toHaveLength(0);
});

it("ends a 611-second silent stream at 90 seconds and recovers after a completed edit", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  fakeClock();
  const run = worker.run();
  reply(await fixture.request(0), anthropicToolResponse("count_once", {}));
  const stalled = await fixture.request(1);
  expect(fixture.edits).toBe(1);
  begin(stalled, toolBlock);
  stalled.write(contentDelta(brokenArguments));
  await eventually(() => worker.activity().attempts[1]?.firstProgressKind === "tool_start");
  setTimeout(() => stalled.destroy(), 611_000);
  await advance(89_000);
  stalled.write(": keepalive\n\n" + contentDelta({ type: "input_json_delta", partial_json: "" }));
  expect(worker.activity().attempts[1]?.state).toBe("active");
  await advance(1000);
  await eventually(() => worker.activity().attempts[1]?.outcome === "stalled");
  await eventually(() => stalled.destroyed);
  await eventually(() => worker.activity().phases.some(phase => phase.kind === "sdk_retry" && phase.state === "active"));
  await advance(20);
  reply(await fixture.request(2));
  expect(await run).toBe("OK");
  const { attempts } = worker.activity();
  expect(attempts[1]).toMatchObject({ outcome: "stalled", elapsedMs: 90_000, lastProgressKind: "tool_arguments" });
  expect(attempts[2]?.retryOf).toBe(attempts[1]?.id);
  expect(fixture.edits).toBe(1);
  expect(fixture.toolStarts()).toHaveLength(1);
  const messages = fixture.requests[2]!.body.messages;
  expect(messages.filter(message => JSON.stringify(message).includes("private fixture prompt"))).toHaveLength(1);
  expect(JSON.stringify(messages)).toContain("tool_result");
  expect(JSON.stringify(messages)).not.toContain("private partial JSON");
});

it.for(["worker", "taskLead"] as const)("rejects repaired tool JSON after a real %s disconnect before dispatch", async (role, test) => {
  const fixture = await streamFixture(test);
  const actor = await fixture.makeActor(role);
  const run = actor.run();
  reply(await fixture.request(0), anthropicToolResponse("count_once", {}));
  const lost = await fixture.request(1);
  begin(lost, toolBlock);
  lost.write(contentDelta(brokenArguments));
  lost.end();
  const retry = await fixture.request(2);
  begin(retry, { ...toolBlock, id: "retry" });
  retry.write(contentDelta({ type: "input_json_delta", partial_json: '{"arg":' }));
  retry.write(contentDelta({ type: "input_json_delta", partial_json: '"private unrecoverable' }));
  end(retry, "tool_use");
  // If the SDK executes its salvaged call it will ask for the next response.
  await eventually(() => fixture.requests.length > 3 || actor.actor.record.status !== "running");
  if (fixture.requests[3]) reply(fixture.requests[3].response);
  await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED" });
  expect(fixture.edits).toBe(1);
  expect(fixture.toolStarts()).toHaveLength(1);
  expect(fixture.requests).toHaveLength(3);
  const { attempts } = actor.activity();
  expect(attempts).toMatchObject([
    { outcome: "tool_use" }, { outcome: "disconnect" }, { outcome: "invalid_arguments", retryOf: attempts[1]!.id },
  ]);
  expect(JSON.stringify(actor.actor.sdk.messages)).not.toContain("private unrecoverable");
});

function responsesCall(name: string, raw: string, delta?: string, completed = raw) {
  const item = { type: "function_call", id: "fc_1", call_id: "call_1", name, arguments: raw, status: "completed" };
  const emit = (type: string, data: object) => event(type, { type, output_index: 0, ...data });
  return emit("response.output_item.added", { item: { ...item, status: "in_progress", arguments: "" } }) +
    (delta === undefined ? "" : emit("response.function_call_arguments.delta", { delta }) +
      emit("response.function_call_arguments.done", { arguments: raw })) +
    emit("response.output_item.done", { item }) +
    emit("response.completed", { response: { id: "response", status: "completed", model: "fixture",
      output: [{ ...item, arguments: completed }], usage: { input_tokens: 1, output_tokens: 1 } } });
}

it.for(["final only", "overwritten", "different output"] as const)(
  "checks final Responses arguments after a disconnect (%s)", async (mode, test) => {
    const f = await streamFixture(test, "openai-responses");
    const worker = await f.makeActor("worker");
    const run = worker.run();
    reply(await f.request(0), responsesCall("count_once", "{}"));
    const lost = await f.request(1);
    expect(f.edits).toBe(1);
    reply(lost, event("response.created", { type: "response.created", response: { id: "lost" } }));
    const broken = '{"arg":"truncated';
    const valid = '{"arg":"complete"}';
    reply(await f.request(2), mode === "different output"
      ? responsesCall("count_once", valid, valid, '{"arg":"changed"}')
      : responsesCall("count_once", broken, mode === "overwritten" ? valid : undefined));
    await eventually(() => f.requests.length > 3 || worker.actor.record.status !== "running");
    if (f.requests[3]) reply(f.requests[3].response, response("openai-responses"));
    expect(f.edits).toBe(1);
    expect(f.toolStarts()).toHaveLength(1);
    await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED" });
    const { attempts } = worker.activity();
    expect(attempts).toMatchObject([
      { outcome: "tool_use" }, { outcome: "disconnect" }, { outcome: "invalid_arguments", retryOf: attempts[1]!.id },
    ]);
    expect(JSON.stringify(worker.activity())).not.toContain("truncated");
  },
);

it("matches interleaved Responses tools by identity and keeps the SDK provider callback", async test => {
  const f = await streamFixture(test, "openai-responses");
  const lead = await f.makeActor("taskLead");
  const seen: unknown[] = [];
  lead.actor.sdk.agent.onProviderStreamEvent = data => { seen.push(data); };
  const run = lead.run();
  const first = { type: "function_call", name: "count_once", id: "fc_a", call_id: "call_a", arguments: '{"arg":"A"}' };
  const second = { ...first, id: "fc_b", call_id: "call_b", arguments: '{"arg":"B"}' };
  const emit = (type: string, output_index: number, data: object) => event(type, { type, output_index, ...data });
  reply(await f.request(0),
    emit("response.output_item.added", 3, { item: { ...first, arguments: "" } }) +
    emit("response.output_item.added", 5, { item: { ...second, arguments: "" } }) +
    emit("response.function_call_arguments.delta", 3, { delta: '{"arg":' }) +
    emit("response.function_call_arguments.done", 5, { arguments: second.arguments }) +
    emit("response.output_item.done", 5, { item: second }) +
    emit("response.output_item.done", 3, { item: first }) +
    event("response.completed", { type: "response.completed", response: {
      id: "interleaved", status: "completed", output: [first, second],
    } }));
  reply(await f.request(1), response("openai-responses"));
  expect(await run).toBe("OK");
  expect(f.edits).toBe(2);
  expect(seen).toContainEqual(expect.objectContaining({ type: "response.output_item.done", item: first }));
  expect(seen).toContainEqual(expect.objectContaining({ type: "response.output_item.done", item: second }));
});

async function dependentWorkers(test: TestContext) {
  const fixture = await streamFixture(test, "openai-responses");
  const { store, task, config, factory } = fixture;
  store.patchTask(task.id, { status: "running", worktree: config.project });
  const runtime = new Runtime(config, store, factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  const session = store.createSession(task.title, task.id);
  const lead = { name: "lead", role: "taskLead" as const, taskId: task.id, cwd: config.project,
    sessionId: session.id, tools: runtime["leadTools"](session.id, task.id) };
  const workItems = ["first", "next"].map(id => ({ id, name: id, objective: `完成${id}目标`, assignment: id, thinkingLevel: "off",
    dependencies: id === "next" ? ["first"] : [], ownedPaths: [id], acceptanceCriteria: ["verify"], expectedArtifacts: [id] }));
  test.onTestFinished(() => runtime.close());
  await invoke(lead, "delegate_worker", { workItems });
  return { ...fixture, jobs: runtime.scope(task.id).workerJobs };
}

it("executes a native write once and settles an interrupted report only on a complete retry", async test => {
  const f = await dependentWorkers(test);
  const name = "submit_work_item_result";
  const report = (summary: string) => responsesCall(name, JSON.stringify({ status: "completed", summary }));
  reply(await f.request(0), responsesCall("write", JSON.stringify({ path: "first", content: "saved" })));
  const interruptedReport = report("not accepted");
  reply(await f.request(1), interruptedReport.slice(0, interruptedReport.indexOf("event: response.completed")) +
    event("error", { type: "error", message: interrupted, code: "stream_error" }));
  const retry = await f.request(2);
  expect(f.store.workItemOutcomes(f.task.id, 1).map(r => r.status)).toEqual(["claimed", "queued"]);
  expect(f.requests[2]!.body).toEqual(f.requests[1]!.body);
  reply(retry, report("verified"));
  reply(await f.request(3), report("downstream"));
  await f.jobs.drain();
  expect(f.store.workItemOutcomes(f.task.id, 1).map(r => r.result)).toEqual(["verified", "downstream"]);
  const events = f.store.taskExportEvents(f.task.id);
  expect(events.filter(e => e.data.toolName === "write" && e.data.phase === "start")).toHaveLength(1);
  expect(events.filter(e => e.data.workItemId === "first" && e.data.workItemStatus === "completed")).toHaveLength(1);
  expect(f.requests).toHaveLength(4);
}, 15000);

it.for(["correct", "text"] as const)("rejects a repaired Responses report before releasing a dependent (%s)", async (mode, test) => {
  const { store, task, request, requests, jobs } = await dependentWorkers(test);
  const name = "submit_work_item_result";
  const report = JSON.stringify({ status: "completed", summary: "repaired" });
  reply(await request(0), responsesCall(name, report.slice(0, -2), mode === "text" ? report : undefined));
  const second = await request(1);
  expect(store.workItemOutcomes(task.id, 1).map(item => item.status)).toEqual(["claimed", "queued"]);
  expect(store.eventList(task.id).some(e => e.kind === "error" && e.data.toolName === name)).toBe(true);
  if (mode === "correct") {
    reply(second, responsesCall(name, JSON.stringify({ status: "completed", summary: "verified" })));
    reply(await request(2), responsesCall(name, JSON.stringify({ status: "completed", summary: "downstream" })));
  } else {
    reply(second, response("openai-responses", report));
  }
  await jobs.drain();
  const outcomes = store.workItemOutcomes(task.id, 1);
  expect(outcomes.map(r => r.status)).toEqual(mode === "correct" ? ["completed", "completed"] : ["failed", "blocked"]);
  expect(outcomes[0]?.result).toBe(mode === "correct" ? "verified" : null);
  const settled = store.taskExportEvents(task.id).filter(e => e.data.workItemId === "first" && e.data.workItemStatus === "completed");
  expect(settled).toHaveLength(mode === "correct" ? 1 : 0);
  expect(requests).toHaveLength(mode === "correct" ? 3 : 2);
});

const repeatedFinal = "abcd".repeat(8192);
const variedFinal = Array.from({ length: 5400 }, (_, i) => "data" + i + "x").join("");

it.for(["absent", "replaced"] as const)("rejects repeated final Responses text with %s deltas", async (mode, test) => {
  const delta = mode === "absent" ? null : "already public";
  const f = await streamFixture(test, "openai-responses");
  const lead = await f.makeActor("taskLead");
  const run = lead.run();
  reply(await f.request(0), response("openai-responses", repeatedFinal, delta));
  await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED", message: "Model stream repeated output" });
  expect(lead.activity().attempts).toMatchObject([{ outcome: "repeated" }]);
  const published = f.store.messages(lead.actor.record.sessionId).filter(m => m.role === "assistant");
  expect(published.map(m => m.content).join("")).toBe(delta ?? "");
  expect(JSON.stringify(f.store.taskExportEvents(f.task.id))).not.toContain("abcdabcd");
});

it.for(["write", "overwrite", "terminal", "report"] as const)(
  "blocks a repeated final Responses call and its dependent (%s)", async (mode, test) => {
    const f = await dependentWorkers(test);
    const tool = mode === "report" ? "submit_work_item_result" : "write";
    const args = mode === "report" ? { status: "completed", summary: repeatedFinal }
      : { path: "first", content: repeatedFinal };
    const original = JSON.stringify({ path: "first", content: "original" });
    const raw = JSON.stringify(args);
    reply(await f.request(0), mode === "terminal"
      ? responsesCall(tool, original, original, raw)
      : responsesCall(tool, raw, mode === "overwrite" ? original : undefined));
    await eventually(() => !f.jobs.size || f.requests.length > 1);
    expect(existsSync(join(f.config.project, "first"))).toBe(false);
    expect(f.requests).toHaveLength(1);
    expect(f.store.workItemOutcomes(f.task.id, 1)).toMatchObject([
      { status: "failed", result: null }, { status: "blocked", workerId: null },
    ]);
    const [activity] = f.store.modelActivity.read(f.task.id).values();
    expect(activity?.attempts).toMatchObject([{ outcome: "repeated" }]);
    expect(f.store.taskExportEvents(f.task.id).some(e => e.data.toolName === tool)).toBe(false);
  },
);

it.for(["text", "arguments"] as const)("interrupts repeated final Responses %s without waiting for response.completed", async (kind, test) => {
  const f = await streamFixture(test, "openai-responses");
  const worker = await f.makeActor("worker");
  const run = worker.run();
  const upstream = await f.request(0);
  const sse = kind === "text" ? response("openai-responses", repeatedFinal, null)
    : responsesCall("count_once", JSON.stringify({ arg: repeatedFinal }));
  upstream.writeHead(200, { "content-type": "text/event-stream" });
  upstream.write(sse.slice(0, sse.indexOf("event: response.completed")));
  await eventually(() => upstream.destroyed);
  await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED" });
  expect(worker.activity().attempts).toMatchObject([{ outcome: "repeated" }]);
  expect(f.edits).toBe(0);
});

it("does not join a repeated prefix with a replacement or another Responses text block", async test => {
  const f = await streamFixture(test, "openai-responses");
  const worker = await f.makeActor("worker");
  const run = worker.run();
  const prefix = repeatedFinal.slice(0, 20_000);
  const blocks = [prefix, prefix + "suffix"].map((text, index) => ({
    id: "msg-" + index, type: "message", role: "assistant", status: "completed",
    content: [{ type: "output_text", text, annotations: [] }],
  }));
  const sse = blocks.map((item, output_index) => {
    const emit = (type: string, data: object) => event(type, { type, output_index, ...data });
    return emit("response.output_item.added", { item: { ...item, content: [] } }) +
      emit("response.output_text.delta", { content_index: 0, delta: prefix }) +
      emit("response.output_item.done", { item });
  }).join("");
  reply(await f.request(0), sse + event("response.completed", { type: "response.completed",
    response: { id: "response", status: "completed", model: "fixture", output: blocks } }));
  await run;
  expect(worker.activity().attempts).toMatchObject([{ outcome: "stop" }]);
});

it("accepts varied final Responses content and keeps the foreground outside repetition detection", async test => {
  const f = await streamFixture(test, "openai-responses");
  const lead = await f.makeActor("taskLead");
  const run = lead.run();
  reply(await f.request(0), responsesCall("count_once", JSON.stringify({ arg: variedFinal })));
  reply(await f.request(1), response("openai-responses", variedFinal, null));
  await expect(run).resolves.toBe(variedFinal);
  expect(f.edits).toBe(1);
  const foreground = lead.run(false);
  reply(await f.request(2), response("openai-responses", repeatedFinal, null));
  await expect(foreground).resolves.toBe(repeatedFinal);
});

it.for(["natural error", "normal end"] as const)("keeps a progressing stream through its %s", async (mode, test) => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  fakeClock();
  const run = lead.run();
  const streaming = await fixture.request(0);
  await advance(95_000);
  expect(lead.activity().attempts[0]?.responseHeadersAt).toBeNull();
  begin(streaming, { type: "thinking", thinking: "" });
  streaming.write(contentDelta({ type: "thinking_delta", thinking: "private reasoning" }));
  await eventually(() => lead.activity().attempts[0]?.firstProgressKind === "reasoning");
  const start = Date.now();
  const count = mode === "natural error" ? 20 : 5;
  for (let i = 0; i < count; i++) {
    await advance(30_000);
    streaming.write(contentDelta({ type: "thinking_delta", thinking: `more private reasoning ${i}` }));
    await eventually(() => Date.parse(lead.activity().attempts[0]?.lastProgressAt ?? "") === Date.now());
  }
  if (mode === "natural error") {
    await advance(11_000);
    streaming.destroy();
    await eventually(() => lead.activity().attempts[0]?.outcome === "disconnect");
    await eventually(() => lead.activity().phases.some(phase => phase.kind === "sdk_retry" && phase.state === "active"));
    await advance(20);
    reply(await fixture.request(1));
  } else {
    end(streaming);
  }
  await run;
  const activity = lead.activity();
  const attempt = activity.attempts[0]!;
  expect(attempt.outcome).toBe(mode === "natural error" ? "disconnect" : "stop");
  expect(Date.parse(attempt.endedAt!) - start).toBe(mode === "natural error" ? 611_000 : 150_000);
  expect(JSON.stringify(activity)).not.toContain("private");
});

it("resets at 89 seconds, while a parallel Worker can finish and cancellation wins on the new deadline", async test => {
  const fixture = await streamFixture(test);
  const stalled = await fixture.makeActor("worker");
  const other = await fixture.makeActor("worker");
  fakeClock();
  const run = stalled.run();
  const first = await fixture.request(0);
  begin(first, { type: "text", text: "" });
  first.write(contentDelta({ type: "text_delta", text: "still working" }));
  await eventually(() => stalled.activity().attempts[0]?.firstProgressKind === "text");
  await advance(89_000);
  first.write(contentDelta({ type: "text_delta", text: " renewed" }));
  await eventually(() => Date.parse(stalled.activity().attempts[0]?.lastProgressAt ?? "") === Date.now());
  const otherRun = other.run();
  reply(await fixture.request(1));
  await expect(otherRun).resolves.toBe("OK");
  // Install cancellation at the new deadline, ahead of the watchdog's rearm.
  setTimeout(() => { void stalled.actor.abort(); }, 90_000);
  await advance(89_999);
  expect(stalled.activity().attempts[0]?.state).toBe("active");
  await advance(1);
  await expect(run).rejects.toMatchObject({ name: "AbortError" });
  expect(stalled.activity().attempts[0]?.outcome).toBe("cancelled");
  expect(stalled.actor.record.status).toBe("paused");
  expect(fixture.requests).toHaveLength(2);
});

it("keeps a TaskLead foreground call and independent compaction outside the stall clock", async test => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  fakeClock();
  const background = lead.run(true, "prepare compaction material " + "distinct context ".repeat(500));
  reply(await fixture.request(0));
  await background;
  const foreground = lead.run(false, "recent turn " + "retained context ".repeat(50));
  const current = await fixture.request(1);
  begin(current, { type: "text", text: "" });
  current.write(contentDelta({ type: "text_delta", text: "foreground" }));
  await eventually(() => lead.activity().attempts[1]?.firstProgressKind === "text");
  await advance(95_000);
  end(current);
  expect(await foreground).toBe("foreground");

  const compact = lead.actor.sdk.compact();
  void compact.catch(() => {});
  const summarizing = await fixture.request(2);
  begin(summarizing, { type: "text", text: "" });
  summarizing.write(contentDelta({ type: "text_delta", text: "private compaction content" }));
  await eventually(() => lead.activity().attempts[2]?.firstProgressKind === "text");
  await advance(95_000);
  end(summarizing);
  await compact;
  const activity = lead.activity();
  expect(activity.attempts.map(a => a.purpose)).toEqual(["background", "foreground", "compaction"]);
  expect(activity.phases).toMatchObject([{ kind: "compaction", outcome: "completed", id: activity.attempts[2]?.parentId }]);
  expect(fixture.usage()[0]?.compactions).toBe(1);
  expect(JSON.stringify(activity)).not.toContain("private compaction content");
  await expect(lead.actor.sdk.compact()).rejects.toThrow();
  expect(lead.activity().phases.at(-1)?.outcome).toBe("failed");
  expect(fixture.usage()[0]?.compactions).toBe(1);
});

it.for(["text", "tool_arguments"] as const)("stops exact repetition in %s without publishing its discarded suffix", async (kind, test) => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  const run = worker.run();
  const first = await fixture.request(0);
  begin(first, kind === "text" ? { type: "text", text: "" } : toolBlock);
  if (kind === "text") await worker.actor.sdk.followUp("queued after this attempt");
  if (kind === "tool_arguments") first.write(contentDelta({ type: "input_json_delta", partial_json: '{"arg":"' }));
  const delta = (text: string) => kind === "text" ? { type: "text_delta", text } : { type: "input_json_delta", partial_json: text };
  const bytes = Buffer.from(contentDelta(delta("🙂".repeat(4096))));
  const split = bytes.indexOf(Buffer.from("🙂")) + 2;
  first.write(bytes.subarray(0, split));
  first.write(bytes.subarray(split));
  first.write(contentDelta(delta("🙂".repeat(4096) + "discarded suffix" + (kind === "text" ? "" : '"}'))));
  end(first, kind === "text" ? "end_turn" : "tool_use");

  await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED", message: "Model stream repeated output" });
  expect(worker.actor.record.status).toBe("failed");
  expect(worker.actor.record.result).toBeNull();
  expect(worker.activity().attempts).toMatchObject([{ outcome: "repeated", retryOf: null }]);
  expect(fixture.edits).toBe(0);
  expect(fixture.toolStarts()).toHaveLength(0);
  expect(JSON.stringify(fixture.store.eventList(fixture.task.id))).not.toContain("discarded suffix");
  expect(JSON.stringify(worker.actor.sdk.messages)).not.toContain("discarded suffix");
  expect(fixture.requests).toHaveLength(1);
  expect(fixture.usage()[0]?.sources ?? 0).toBeLessThanOrEqual(1);
});

it("runs a long varied edit and keeps time spent inside the tool outside model generation", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker", false, 150_000);
  fakeClock();
  const run = worker.run();
  const first = await fixture.request(0);
  begin(first, toolBlock);
  const serialized = JSON.stringify({ arg: Array.from({ length: 5000 }, (_, i) => `row ${i}: distinct data\n`).join("") });
  for (let i = 0; i < serialized.length; i += 4000)
    first.write(contentDelta({ type: "input_json_delta", partial_json: serialized.slice(i, i + 4000) }));
  end(first, "tool_use");
  await eventually(() => fixture.edits === 1);
  expect(fixture.store.workerActivity(worker.actor.record.id)?.current?.kind).toBe("tool");
  await advance(120_000);
  expect(fixture.requests).toHaveLength(1);
  expect(worker.activity().attempts).toMatchObject([{ outcome: "tool_use" }]);
  await advance(30_000);
  reply(await fixture.request(1));
  await expect(run).resolves.toBe("OK");
  expect(fixture.edits).toBe(1);
});

it.for(["exhausted", "cancelled"] as const)("preserves a failed execution when stream recovery is %s", async (mode, test) => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  fakeClock();
  const run = worker.run();
  const first = await fixture.request(0);
  begin(first, toolBlock);
  first.write(contentDelta(brokenArguments));
  await eventually(() => worker.activity().attempts[0]?.firstProgressKind === "tool_start");
  await advance(90_000);
  await eventually(() => worker.activity().phases.some(phase => phase.kind === "sdk_retry" && phase.state === "active"));
  if (mode === "cancelled") {
    await worker.actor.abort();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.activity().phases.at(-1)?.outcome).toBe("cancelled");
    await advance(180_000);
  } else {
    await advance(20);
    const second = await fixture.request(1);
    begin(second, toolBlock);
    second.write(contentDelta(brokenArguments));
    await eventually(() => worker.activity().attempts[1]?.firstProgressKind === "tool_start");
    await worker.actor.sdk.followUp("queued while the final retry is generating");
    await advance(90_000);
    await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED", message: "Model stream stalled and recovery was exhausted" });
    expect(worker.actor.record.status).toBe("failed");
    expect(worker.activity().attempts.map(attempt => attempt.outcome)).toEqual(["stalled", "stalled"]);
  }
  expect(fixture.edits).toBe(0);
  expect(worker.actor.record.result).toBeNull();
  expect(fixture.requests).toHaveLength(mode === "cancelled" ? 1 : 2);
});

it("does not arm during a confirmed HTTP 503 wait or a goal update", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  const lead = await fixture.makeActor("taskLead", true);
  fakeClock();
  const waiting = worker.run();
  (await fixture.request(0)).writeHead(503, { "retry-after": "600" }).end("wait");
  await eventually(() => worker.activity().phases[0]?.kind === "http_503");
  const update = lead.run();
  const current = await fixture.request(1);
  begin(current, { type: "text", text: "" });
  current.write(contentDelta({ type: "text_delta", text: "goal update" }));
  await eventually(() => lead.activity().attempts[0]?.firstProgressKind === "text");
  await advance(120_000);
  await worker.actor.abort();
  await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  expect(worker.activity().phases).toMatchObject([{ kind: "http_503", state: "ended", outcome: "cancelled", elapsedMs: 120_000 }]);
  expect(worker.activity().attempts).toMatchObject([{ outcome: "cancelled", responseHeadersAt: null }]);
  expect(fixture.requests).toHaveLength(2);
  end(current);
  await expect(update).resolves.toBe("goal update");
  expect(lead.activity().attempts).toMatchObject([{ purpose: "goal_update", outcome: "stop" }]);
});

it("switches from a scheduled TaskLead request when queued foreground input is actually consumed", async test => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  fakeClock();
  const background = lead.run();
  const first = await fixture.request(0);
  await expect(lead.run(false, "queued foreground")).resolves.toBe("");
  expect(lead.activity().attempts).toMatchObject([{ purpose: "background", state: "active" }]);
  reply(first);
  const second = await fixture.request(1);
  begin(second, { type: "text", text: "" });
  second.write(contentDelta({ type: "text_delta", text: "foreground reply" }));
  await eventually(() => lead.activity().attempts[1]?.firstProgressKind === "text");
  await advance(95_000);
  end(second);
  await expect(background).resolves.toBe("foreground reply");
  expect(lead.activity().attempts).toMatchObject([
    { purpose: "background", outcome: "stop" },
    { purpose: "foreground", outcome: "stop" },
  ]);
});

it("uses inclusive context thresholds and preserves ordinary and split summary budgets", async test => {
  const fixture = await streamFixture(test, "anthropic-messages", { contextWindow: 1_000_000, maxTokens: 32768 });
  const lead = await fixture.makeActor("taskLead");
  const sdk = lead.actor.sdk;
  sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const settings = sdk.settingsManager.getCompactionSettings(sdk.model);
  expect(shouldCompact(799999, 1_000_000, settings)).toBe(false);
  expect(shouldCompact(800000, 1_000_000, settings)).toBe(true);
  expect(compactionThreshold(256000, 90)).toBe(230400);
  expect(compactionThreshold(99999, 85)).toBe(85000);
  const first = lead.run(true, "History ".repeat(200));
  reply(await fixture.request(0));
  await first;
  const second = lead.run(true, "Current ".repeat(100));
  reply(await fixture.request(1), anthropicTextResponse("answer ".repeat(40)));
  await second;
  const summary = sdk.compact();
  reply(await fixture.request(2), anthropicTextResponse("history summary"));
  reply(await fixture.request(3), anthropicTextResponse("prefix summary"));
  await summary;
  expect(fixture.requests.slice(2).map(req => req.body.max_tokens)).toEqual([13107, 8192]);
  expect(JSON.stringify(fixture.requests.map(r => r.body))).not.toContain("Write a compact handoff");
});

it("checks the final request budget at the exact trigger and after a context edit", async test => {
  const fixture = await streamFixture(test, "anthropic-messages", { contextWindow: 256000, maxTokens: 16384 });
  const { actor } = await fixture.makeActor("taskLead");
  const sdk = actor.sdk, model = sdk.model!;
  sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const settings = sdk.settingsManager.getCompactionSettings(model);
  expect(shouldCompact(204799, 256000, settings)).toBe(false);
  expect(shouldCompact(204800, 256000, settings)).toBe(true);
  const input = (tokens: number) => normalizeContext({ messages: [{ role: "user" as const, timestamp: 1, content: "x".repeat(tokens * 4) }] });
  expect(requestBudget(model, input(204799), 80).reached).toBe(false);
  expect(requestBudget(model, input(204800), 80).reached).toBe(true);
  const small = { ...model, contextWindow: 128000 };
  expect(requestBudget(small, input(72382), 80)).toEqual({ exhausted: false, reached: false });
  expect(requestBudget(small, input(126027), 80)).toEqual({ exhausted: true, reached: true });
  expect(requestBudget(model, input(126027), 80)).toEqual({ exhausted: false, reached: false });
});

it.for(["success", "error", "cancel", "disabled"] as const)("gates exhausted context before transport and handles %s", async (mode, test) => {
  const fixture = await streamFixture(test, "anthropic-messages", { contextWindow: 128000, maxTokens: 16384 });
  const lead = await fixture.makeActor("taskLead"), sdk = lead.actor.sdk;
  const first = lead.run(false, "Completed turn ".repeat(200));
  reply(await fixture.request(0), anthropicTextResponse("saved").replace('"input_tokens":1', '"input_tokens":126025'));
  await first;
  // A later context edit invalidates projected usage without removing the provider's high estimate.
  const hidden = sdk.sessionManager.appendMessage({ role: "user", content: "omit me", timestamp: Date.now() });
  sdk.sessionManager.appendContextEdit(hidden, null);
  sdk.settingsManager.applyOverrides({ compaction: { enabled: mode !== "disabled" } });
  const next = lead.run(false, "follow-up ".repeat(25));
  if (mode === "disabled") {
    await expect(next).rejects.toThrow("已关闭");
    expect(fixture.requests).toHaveLength(1);
    return;
  }
  const summary = await fixture.request(1);
  expect(fixture.requests[1]!.body.max_tokens).toBe(13107);
  if (mode === "cancel") {
    await lead.actor.abort();
    await expect(next).rejects.toMatchObject({ name: "AbortError" });
    expect(lead.actor.record.status).toBe("paused");
  } else if (mode === "error") {
    summary.writeHead(400); summary.end("private-test-key");
    await expect(next).rejects.toThrow("压缩");
    expect(lead.actor.record.status).toBe("failed");
    expect(JSON.stringify(fixture.store.eventList(fixture.task.id))).not.toContain("private-test-key");
  } else {
    reply(summary, anthropicTextResponse("private compressed context"));
    reply(await fixture.request(2), anthropicTextResponse("resume"));
    await expect(next).resolves.toBe("resume");
    expect(fixture.requests[2]!.body.max_tokens).toBe(16384);
    expect(JSON.stringify(fixture.requests[2]!.body.messages).split("follow-up ".repeat(25))).toHaveLength(2);
    expect(JSON.stringify(fixture.requests[1]!.body.messages)).not.toContain("follow-up ");
    expect(JSON.stringify(fixture.store.eventList(fixture.task.id))).not.toContain("private compressed context");
  }
  expect(fixture.requests).toHaveLength(mode === "success" ? 3 : 2);
  expect(lead.activity().attempts.map(a => a.purpose)).toEqual(mode === "success" ?
    ["foreground", "compaction", "foreground"] : ["foreground", "compaction"]);
});

it("stops before sending an oversized first context without any history", async test => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  lead.actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  await expect(lead.run(false, "x".repeat(140000))).rejects.toThrow("上下文空间不足");
  expect(fixture.requests).toHaveLength(0);
  expect(lead.actor.record.status).toBe("failed");
});

it("does not loop when a compressed budget still cannot fit the pending user input", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  const first = worker.run(true, "history ".repeat(100));
  reply(await fixture.request(0));
  await first;
  worker.actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const next = worker.run(true, "x".repeat(150000));
  reply(await fixture.request(1), anthropicTextResponse("summary"));
  await expect(next).rejects.toThrow("压缩后上下文空间仍不足");
  expect(fixture.requests).toHaveLength(2);
  expect(worker.activity().attempts.map(a => a.purpose)).toEqual(["delegation", "compaction"]);
  expect(fixture.store.eventList(fixture.task.id).flatMap(row => row.data.compaction ?? []))
    .toEqual(["compaction_start", "compaction_done", "context_exhausted"]);
  expect(fixture.usage()[0]?.compactions).toBe(1);
});

it("bounds context recovery after editing and never executes a truncated tool call", async test => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  lead.actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const result = lead.run(true, "do the edit ".repeat(100));
  reply(await fixture.request(0), anthropicToolResponse("count_once", {}));
  const partial = await fixture.request(1);
  begin(partial, toolBlock, 31000);
  partial.write(contentDelta(brokenArguments));
  end(partial, "max_tokens");
  const summary = await fixture.request(2);
  expect(lead.activity().attempts[2]?.purpose).toBe("compaction");
  reply(summary, anthropicTextResponse("one edit complete"));
  reply(await fixture.request(3), anthropicTextResponse("done"));
  await expect(result).resolves.toBe("done");
  expect(fixture.edits).toBe(1);
  expect(fixture.requests).toHaveLength(4);
  expect(lead.activity().phases.filter(p => p.kind === "compaction")).toHaveLength(1);
});

it("cancels a worker's context recovery during 503 backoff without publishing a summary", async test => {
  const fixture = await streamFixture(test);
  const worker = await fixture.makeActor("worker");
  const first = worker.run(true, "history ".repeat(200));
  reply(await fixture.request(0));
  await first;
  worker.actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const next = worker.run(true, "x".repeat(150000));
  (await fixture.request(1)).writeHead(503, { "retry-after": "60" }).end("private-test-key");
  await eventually(() => worker.activity().phases.some(phase => phase.kind === "http_503"));
  await worker.actor.abort();
  await expect(next).rejects.toMatchObject({ name: "AbortError" });
  expect(fixture.requests).toHaveLength(2);
  expect(worker.activity().phases.find(phase => phase.kind === "compaction")?.outcome).toBe("cancelled");
  expect(fixture.usage()[0]?.compactions).toBe(0);
  const events = fixture.store.eventList(fixture.task.id);
  expect(events.flatMap(row => row.data.compaction ?? [])).toEqual(["compaction_start"]);
  expect(JSON.stringify(events)).not.toContain("private-test-key");
});

it("distinguishes a threshold summary hitting its limit from an exhausted window", async test => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  const first = lead.run(false, "completed request ".repeat(100));
  reply(await fixture.request(0), anthropicTextResponse("saved").replace('"input_tokens":1', '"input_tokens":25590'));
  await first;
  lead.actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const next = lead.run(false, "trigger the threshold ".repeat(12));
  reply(await fixture.request(1), anthropicTextResponse("private unfinished summary").replace("end_turn", "max_tokens"));
  await eventually(() => fixture.requests.length > 2 || lead.actor.record.status !== "running");
  expect(fixture.requests).toHaveLength(3);
  reply(await fixture.request(2));
  await expect(next).resolves.toBe("OK");
  const messages = fixture.store.messages(lead.actor.record.sessionId);
  expect(messages.at(-1)?.replyActivity?.events.map(e => e.kind)).toEqual(["started", "compaction_start", "compaction_limit", "generation_resumed", "text", "completed"]);
  expect(JSON.stringify(messages)).not.toContain("private unfinished summary");
  expect(lead.activity().attempts.map(a => [a.purpose, a.outcome, a.requests])).toEqual([
    ["foreground", "stop", 1], ["compaction", "length", 1], ["foreground", "stop", 1],
  ]);
});

const largeWindow = { contextWindow: 256000, maxTokens: 16384 };
const capped = () => anthropicTextResponse("PRIVATE_PARTIAL_CHECKPOINT", "max_tokens");
const highUsage = (tokens: number, text = "saved") => anthropicTextResponse(text, "end_turn", { input: tokens - 1, output: 1 });

async function thresholdCase(test: TestContext, role: "main" | "taskLead" | "worker", natural = false) {
  let emit!: (event: AgentSessionEvent) => void;
  const f = await streamFixture(test, "anthropic-messages", largeWindow, listener => { emit = listener; });
  const client = await f.makeActor(role);
  const sdk = client.actor.sdk;
  const seed = client.run(false, "history ".repeat(100));
  reply(await f.request(0), natural ? anthropicTextResponse() : highUsage(213521));
  await seed;
  const manager = sdk.sessionManager;
  if (natural) {
    const prior = client.run(false, "retained ".repeat(100));
    reply(await f.request(1), highUsage(204800));
    await prior;
  } else {
    const hidden = manager.appendMessage({ role: "user", content: "omit", timestamp: Date.now() });
    manager.appendContextEdit(hidden, null);
  }
  sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const before = f.requests.length;
  const events = () => role === "worker" ? f.store.eventList(f.task.id).flatMap(e => e.data.compaction ?? []) :
    f.store.messages(client.actor.record.sessionId).at(-1)?.replyActivity?.events.map(e => e.kind) ?? [];
  return { ...client, f, sdk, manager, before, events, emit };
}

for (const role of ["main", "taskLead", "worker"] as const) {
  it.for(["preflight", "local"] as const)(`allows one %s continuation after a capped summary in ${role}`, async (path, test) => {
    const natural = path === "preflight";
    const { f, actor, sdk, manager, before, events, activity } = await thresholdCase(test, role, natural);
    const id = manager.getSessionId(), level = sdk.thinkingLevel;
    const resume = vi.spyOn(sdk.agent, "continue");
    const text = JSON.stringify({ event: natural ? "answer" : "task_start", note: "accepted once", revision: 1, evidence: "path ".repeat(30) });
    const message = f.store.message(actor.record.sessionId, "user", text);
    const started = vi.fn();
    const result = actor.run(text, "followUp", [], { started, background: true, userMessageId: message.id });
    void result.catch(() => {});
    reply(await f.request(before), capped());
    await eventually(() => f.requests.length > before + 1 || (actor.record.status !== "running" && started.mock.calls.length > 0));
    expect(f.requests).toHaveLength(before + 2);
    const [summary, turn] = f.requests.slice(before).map(r => r.body);
    expect(summary!.max_tokens).toBe(13107);
    expect(JSON.stringify(summary!.messages)).not.toContain("accepted once");
    expect(JSON.stringify(turn!.messages).split("accepted once")).toHaveLength(2);
    expect(turn!.max_tokens).toBe(16384);
    reply(await f.request(before + 1), anthropicTextResponse("continued"));
    await expect(result).resolves.toBe("continued");
    expect(resume).toHaveBeenCalledTimes(natural ? 0 : 1);
    expect(started).toHaveBeenCalledTimes(1);
    expect(manager.getSessionId()).toBe(id);
    expect(sdk.thinkingLevel).toBe(level);
    expect(f.requests).toHaveLength(before + 2);
    expect(manager.getEntries().filter(e => e.type === "compaction")).toHaveLength(0);
    expect(manager.getEntries().filter(e => e.type === "message" && e.message.role === "user" && JSON.stringify(e.message).includes("accepted once"))).toHaveLength(1);
    expect(events().filter(kind => kind !== "started" && kind !== "completed" && kind !== "text"))
      .toEqual(["compaction_start", "compaction_limit", "generation_resumed"]);
    if (role !== "main") {
      expect(activity().attempts.slice(before)).toMatchObject([{ outcome: "length", purpose: "compaction", requests: 1 },
        { outcome: "stop", requests: 1, retryOf: null }]);
      expect(f.usage()[0]?.compactions).toBe(0);
    } else {
      expect(activity()).toBeUndefined();
      expect(f.store.messages(actor.record.sessionId).at(-1)?.anchorUserMessageId).toBe(message.id);
    }
    expect(JSON.stringify([f.store.messages(actor.record.sessionId), f.store.eventList(), activity()])).not.toContain("PRIVATE_PARTIAL_CHECKPOINT");
  });
}

it("keeps compact automatic history and update material, SDK file tracking and usage across checkpoints", async test => {
  const f = await streamFixture(test, "anthropic-messages", largeWindow);
  const { actor, run } = await f.makeActor("taskLead");
  const { sdk } = actor;
  const checkpoints = () => sdk.sessionManager.getEntries().filter(e => e.type === "compaction");
  const settings = sdk.settingsManager.getCompactionSettings(sdk.model);
  await writeFile(join(f.config.project, "source.txt"), "existing evidence");
  const first = run(false, "verify ".repeat(80));
  reply(await f.request(0), anthropicToolResponse("read", { path: "source.txt" }, "tool_use", "read_1"));
  reply(await f.request(1), anthropicTextResponse("read confirmed"));
  await first;
  sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const verbatim = "PRESERVE all existing information from the previous summary";
  const second = run(false, "record ".repeat(80) + verbatim);
  reply(await f.request(2), anthropicToolResponse("write", { path: "proof.txt", content: "verified" }, "tool_use", "write_1"));
  reply(await f.request(3), highUsage(204800));
  const initial = await f.request(4);
  const initialText = JSON.stringify(f.requests[4]!.body.messages);
  expect(initialText).toContain("existing evidence");
  expect(initialText).toContain("verify ".repeat(80));
  expect(initialText).not.toContain("record ".repeat(80));
  reply(initial, anthropicTextResponse("checkpoint A", "end_turn", { input: 31, output: 7 }));
  await second;
  expect(checkpoints()).toMatchObject([{ details: { readFiles: ["source.txt"], modifiedFiles: [] }, usage: { input: 31, output: 7 } }]);
  expect(existsSync(join(f.config.project, "proof.txt"))).toBe(true);
  const third = run(false, "check result ".repeat(80));
  reply(await f.request(5), highUsage(204800, "finished"));
  const update = await f.request(6);
  const updateText = JSON.stringify(f.requests[6]!.body.messages);
  expect(updateText).toContain(JSON.stringify(checkpoints()[0]!.summary).slice(1, -1));
  expect(updateText).not.toContain("check result ".repeat(80));
  expect(updateText).toContain("Merge only still-relevant facts");
  expect(updateText).toContain("record ".repeat(80) + verbatim);
  expect(updateText.split(verbatim)).toHaveLength(2);
  expect(updateText).not.toMatch(/Include previously done items|preserve all previous/);
  reply(update, anthropicTextResponse("checkpoint B", "end_turn", { input: 13, output: 3 }));
  await expect(third).resolves.toBe("finished");
  expect(checkpoints()).toHaveLength(2);
  expect(checkpoints()[1]).toMatchObject({ details: { readFiles: ["source.txt"], modifiedFiles: ["proof.txt"] }, usage: { input: 13, output: 3 } });
  expect(f.requests.map(({ body }) => body.max_tokens)).toEqual([16384, 16384, 16384, 16384, 13107, 16384, 13107]);
  expect(f.requests.map(({ body }) => JSON.stringify(body).split("Write a compact handoff").length - 1)).toEqual([0, 0, 0, 0, 1, 0, 1]);
  expect(sdk.settingsManager.getCompactionSettings(sdk.model)).toEqual({ ...settings, enabled: true });
  expect(f.usage()[0]).toMatchObject({ compactions: 2, sources: 7, input: 3 + 204799 * 2 + 31 + 13, output: 5 + 7 + 3 });
});

it.for(["limit", "cancel"] as const)("does not commit partial history after a prefix %s and only remembers confirmed limits", async (failure, test) => {
  const f = await streamFixture(test, "anthropic-messages", largeWindow);
  const { actor, run, activity } = await f.makeActor("taskLead");
  const { sdk } = actor;
  const first = run(false, "history ".repeat(100));
  reply(await f.request(0));
  await first;
  sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const answer = "earlier answer ".repeat(30);
  const second = run(false, "split turn ".repeat(100));
  reply(await f.request(1), highUsage(204800, answer));
  reply(await f.request(2), anthropicTextResponse("partial history"));
  const prefix = await f.request(3);
  expect(f.requests[3]!.body.max_tokens).toBe(8192);
  if (failure === "limit") reply(prefix, capped());
  else sdk.abortCompaction();
  await expect(second).resolves.toBe(answer);
  expect(f.requests).toHaveLength(4);
  expect(sdk.sessionManager.getEntries().filter(e => e.type === "compaction")).toHaveLength(0);
  expect(f.usage()[0]).toMatchObject({ sources: 2, input: 204800, output: 2, compactions: 0 });
  const third = run(false, "new question");
  const cancelled = failure === "cancel";
  if (cancelled) {
    reply(await f.request(4), anthropicTextResponse("full history"));
    reply(await f.request(5), anthropicTextResponse("full prefix"));
  }
  const next = cancelled ? 6 : 4;
  const ordinary = await f.request(next);
  expect(f.requests[next]!.body.max_tokens).toBe(16384);
  expect(JSON.stringify(f.requests[next]!.body.messages)).not.toMatch(/partial history|PRIVATE_PARTIAL_CHECKPOINT/);
  reply(ordinary, anthropicTextResponse("new answer"));
  await expect(third).resolves.toBe("new answer");
  expect(activity().attempts.map(a => a.requests)).toEqual(Array(next + 1).fill(1));
  expect(f.usage()[0]).toMatchObject({ sources: cancelled ? 4 : 3, compactions: cancelled ? 1 : 0 });
});

it("deduplicates capped history across identical new inputs and consecutive real tool results until the cut changes", async test => {
  const { f, run, actor, sdk, manager, before, activity, events } = await thresholdCase(test, "taskLead", true);
  // Keep both new inputs and tool batches inside the retained turn.
  sdk.settingsManager.applyOverrides({ compaction: { keepRecentTokens: 150 } });
  const first = run(false, "same request");
  reply(await f.request(before), capped());
  reply(await f.request(before + 1), highUsage(204800, "first answer"));
  await expect(first).resolves.toBe("first answer");
  expect(f.requests).toHaveLength(before + 2);
  const second = run(false, "same request");
  for (let n = 0; n <= 2; n++) {
    const index = before + 2 + n;
    const request = await f.request(index);
    const { max_tokens, messages } = f.requests[index]!.body;
    if (n === 2) {
      // The second tool consumes more of the window. Pi must clamp this
      // ordinary request against its own result, not reuse the first budget.
      expect(max_tokens).toBeGreaterThan(1);
      expect(max_tokens).toBeLessThan(256000 - 245000);
    } else expect(max_tokens).toBe(16384);
    const body = JSON.stringify(messages);
    expect(body.split("same request")).toHaveLength(3);
    expect(body.split('"type":"tool_result"')).toHaveLength(n + 1);
    for (let i = 0; i < n; i++) expect(body.split(`"tool_use_id":"real_${i}"`)).toHaveLength(2);
    expect(f.edits).toBe(n);
    reply(request, n === 2 ? anthropicTextResponse("second answer") :
      anthropicToolResponse("count_once", { arg: String(n) }, "tool_use", `real_${n}`)
        .replace('"input_tokens":1', `"input_tokens":${n === 0 ? 204799 : 244999}`));
  }
  await expect(second).resolves.toBe("second answer");
  expect(manager.getEntries().filter(e => e.type === "compaction")).toHaveLength(0);
  expect(f.toolStarts()).toHaveLength(2);
  expect(f.requests).toHaveLength(before + 5);
  expect(activity().attempts.slice(before).map(a => [a.outcome, a.requests]))
    .toEqual([["length", 1], ["stop", 1], ["tool_use", 1], ["tool_use", 1], ["stop", 1]]);
  expect(f.usage()[0]).toMatchObject({ sources: before + 4, compactions: 0 });
  expect(events().filter(e => e === "compaction_start")).toHaveLength(3);
  expect(events().filter(e => e === "compaction_limit")).toHaveLength(3);
  expect(events().filter(e => e === "generation_resumed")).toHaveLength(3);
  const third = run(false, "moved cut ".repeat(100));
  reply(await f.request(before + 5), highUsage(204800, "complete"));
  const retry = await f.request(before + 6);
  expect(JSON.stringify(f.requests[before + 6]!.body.messages)).toContain("second answer");
  reply(retry, anthropicTextResponse("changed history"));
  await expect(third).resolves.toBe("complete");
  expect(actor.record.status).not.toBe("failed");
  expect(f.usage()[0]).toMatchObject({ sources: before + 6, compactions: 1 });
});

it("matches a preflight cap at the local overflow cut without another summary or duplicate input", async test => {
  const { f, run, sdk, manager, before, events, activity } = await thresholdCase(test, "taskLead", true);
  sdk.settingsManager.applyOverrides({ compaction: { keepRecentTokens: 150 } });
  const text = "same-input-7d65";
  const first = run(false, text);
  reply(await f.request(before), capped());
  reply(await f.request(before + 1), highUsage(204800, "saved"));
  await expect(first).resolves.toBe("saved");
  // Invalidate projected usage only: Pi now skips preflight, whereas the
  // outgoing transcript still crosses the same threshold with the same cut.
  const hidden = manager.appendMessage({ role: "user", content: "omit", timestamp: Date.now() });
  manager.appendContextEdit(hidden, null);
  const resume = vi.spyOn(sdk.agent, "continue");
  const second = run(false, text);
  const request = await f.request(before + 2);
  expect(f.requests[before + 2]!.body.max_tokens).toBe(16384);
  expect(JSON.stringify(f.requests[before + 2]!.body.messages).split(text)).toHaveLength(3);
  reply(request, anthropicTextResponse("continued"));
  await expect(second).resolves.toBe("continued");
  expect(resume).toHaveBeenCalledTimes(1);
  expect(f.requests).toHaveLength(before + 3);
  expect(activity().attempts.slice(before).map(a => a.outcome)).toEqual(["length", "stop", "stop"]);
  expect(events()).toEqual(["started", "compaction_start", "compaction_limit", "generation_resumed", "text", "completed"]);
});

it("rechecks the hard budget on a capped hit after consecutive tool results instead of sending a placeholder", async test => {
  const { f, run, actor, sdk, before, events, activity } = await thresholdCase(test, "taskLead", true);
  sdk.settingsManager.applyOverrides({ compaction: { keepRecentTokens: 150 } });
  const result = run(false, "two edits");
  reply(await f.request(before), capped());
  for (const [n, input] of [204799, 251902].entries()) {
    const request = await f.request(before + n + 1);
    expect(f.edits).toBe(n);
    reply(request, anthropicToolResponse("count_once", { arg: String(n) }, "tool_use", `budget_${n}`)
      .replace('"input_tokens":1', `"input_tokens":${input}`));
  }
  await eventually(() => actor.record.status !== "running" || f.requests.length > before + 3);
  expect(f.requests).toHaveLength(before + 3);
  await expect(result).rejects.toThrow("上下文空间不足");
  expect(f.edits).toBe(2);
  expect(activity().attempts.slice(before).map(a => a.outcome)).toEqual(["length", "tool_use", "tool_use"]);
  expect(events().filter(e => e === "compaction_limit")).toHaveLength(3);
  expect(events().filter(e => e === "generation_resumed")).toHaveLength(2);
  expect(events()).toContain("context_exhausted");
});

it.for(["unknown", "auth", "exhausted", "missing", "veto", "stop", "revoked", "pending tool", "no room"] as const)(
  "does not force a soft-threshold continuation after %s", async (reason, test) => {
    const { f, sdk, actor, before, events, manager, emit: notify } = await thresholdCase(test, "taskLead");
    const resume = vi.spyOn(sdk.agent, "continue");
    const emit = sdk.extensionRunner.emitBoundary.bind(sdk.extensionRunner);
    let stop: Promise<void> | undefined, revoked = false;
    sdk.extensionRunner.emitBoundary = async (event, context) => {
      if (event.type === "agent_before_settle") {
        if (reason === "stop") stop = actor.abort();
        if (reason === "revoked") revoked = true;
        if (reason === "missing") {
          const user = manager.getBranch().findLast(e => e.type === "message" && e.message.role === "user")!;
          manager.appendContextEdit(user.id, null);
        }
        if (reason === "veto") return emit(event, async entries => ({ ...await context(entries), canContinue: false }));
      }
      return emit(event, context);
    };
    const run = actor.run("current ".repeat(20), "steer", [], { started() {}, cancelled: () => revoked });
    void run.catch(() => {});
    const summary = await f.request(before);
    if (reason === "unknown" || reason === "auth") {
      summary.writeHead(reason === "auth" ? 401 : 400).end("generation hit the token cap and the summary is incomplete");
    } else if (reason === "exhausted") {
      reply(summary, anthropicTextResponse("partial").split("event: message_delta")[0] + event("error", { type: "error", error: { type: "api_error", message: "connection lost" } }));
      reply(await f.request(before + 1), event("error", { type: "error", error: { type: "api_error", message: "connection lost" } }));
    } else {
      if (reason === "pending tool") notify({ type: "tool_execution_start", toolName: "count_once", toolCallId: "unresolved", args: {} });
      if (reason === "no room") {
        const transform = sdk.agent.transformContext!;
        sdk.agent.transformContext = async (messages, signal) => [...await transform(messages, signal),
          { role: "user", content: "x".repeat(200000), timestamp: Date.now() }];
      }
      reply(summary, capped());
    }
    await eventually(() => actor.record.status !== "running" || f.requests.length > before + (reason === "exhausted" ? 2 : 1));
    expect(f.requests).toHaveLength(before + (reason === "exhausted" ? 2 : 1));
    await stop;
    await expect(run).rejects.toThrow();
    expect(resume).toHaveBeenCalledTimes(reason === "no room" ? 1 : 0);
    expect(events()).not.toContain("generation_resumed");
    expect(events().includes("context_exhausted")).toBe(reason === "no room");
    if (reason === "unknown" || reason === "auth" || reason === "exhausted") expect(events()).toContain("compaction_failed");
    expect(manager.getEntries().filter(e => e.type === "compaction")).toHaveLength(0);
  });

function truncatedTool(response: ServerResponse, input = 1000) {
  begin(response, toolBlock, input);
  response.write(contentDelta(brokenArguments));
  end(response, "max_tokens");
}

for (const role of ["main", "taskLead", "worker"] as const) {
  it.for(["disabled", "below threshold", "above threshold"] as const)(
    `limits repeated tool truncation in ${role} with compaction %s`, async (mode, test) => {
      const fixture = await streamFixture(test);
      const client = await fixture.makeActor(role);
      const { actor } = client;
      actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: mode !== "disabled" } });
      const run = client.run(false, "one instruction ".repeat(100));
      const high = mode === "above threshold";
      truncatedTool(await fixture.request(0), high ? 31000 : 1000);
      if (high) reply(await fixture.request(1), anthropicTextResponse("compressed"));
      const attempt = high ? 2 : 1;
      truncatedTool(await fixture.request(attempt));
      // If the core loop or the outer SDK tries again, fail promptly rather than hang.
      await eventually(() => actor.record.status !== "running" || fixture.requests.length > attempt + 1);
      expect(fixture.requests).toHaveLength(attempt + 1);
      await expect(run).rejects.toMatchObject({ code: "MODEL_FAILED", message: expect.stringContaining("连续") });
      expect(actor.record.status).toBe("failed");
      expect(fixture.edits).toBe(0);
      expect(actor.sdk.sessionManager.getEntries().filter(e => e.type === "compaction")).toHaveLength(high ? 1 : 0);
      if (role !== "worker") expect(fixture.store.messages(actor.record.sessionId).at(-1)?.replyActivity?.status).toBe("failed");
      const next = client.run(false, "new request");
      reply(await fixture.request(attempt + 1), anthropicTextResponse("fresh"));
      await expect(next).resolves.toBe("fresh");
    });
}

it("restores the truncation allowance only after a real tool executes", async test => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  const result = lead.run();
  truncatedTool(await fixture.request(0));
  reply(await fixture.request(1), anthropicToolResponse("count_once", {}));
  truncatedTool(await fixture.request(2));
  reply(await fixture.request(3), anthropicTextResponse("done"));
  await expect(result).resolves.toBe("done");
  expect(fixture.edits).toBe(1);
  expect(fixture.requests).toHaveLength(4);
});

it.for(["complete", "stop"] as const)("owns TaskLead preflight compaction before generation and can %s", async (mode, test) => {
  const fixture = await streamFixture(test);
  const lead = await fixture.makeActor("taskLead");
  const { actor } = lead;
  const sessionId = actor.record.sessionId;
  const history = () => fixture.store.messages(sessionId).flatMap(row => row.replyActivity ?? []);
  const first = lead.run(false, "earlier history ".repeat(100));
  reply(await fixture.request(0));
  await first;
  const prior = lead.run(false, "recent question ".repeat(100));
  reply(await fixture.request(1), anthropicTextResponse("prior").replace('"input_tokens":1', '"input_tokens":28000'));
  await prior;
  // Rechecking the prior usage before prompt admission triggers native compaction.
  actor.sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
  const result = lead.run(false, "after policy change");
  const summary = await fixture.request(2);
  const active = fixture.store.currentReplyActivities().find(item => item.sessionId === sessionId);
  expect(active?.events.map(e => e.kind)).toEqual(["started", "compaction_start"]);
  expect(lead.activity().attempts.at(-1)?.purpose).toBe("compaction");
  if (mode === "stop") {
    await actor.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(history().at(-1)).toMatchObject({ id: active!.id, status: "paused" });
    expect(history().at(-1)?.events.map(e => e.kind)).toEqual(["started", "compaction_start", "paused"]);
    expect(fixture.requests).toHaveLength(3);
    const resumed = lead.run(false, "next question");
    reply(await fixture.request(3), anthropicTextResponse("short summary"));
    reply(await fixture.request(4), anthropicTextResponse("finished"));
    await expect(resumed).resolves.toBe("finished");
    expect(history().map(r => r.status)).toEqual(["completed", "completed", "paused", "completed"]);
  } else {
    reply(summary, anthropicTextResponse("short summary"));
    reply(await fixture.request(3), anthropicTextResponse("finished"));
    await expect(result).resolves.toBe("finished");
    expect(history()).toHaveLength(3);
    expect(history().at(-1)).toMatchObject({ id: active!.id, status: "completed" });
    expect(history().at(-1)?.events.map(e => e.kind)).toEqual(["started", "compaction_start", "compaction_done", "text", "completed"]);
  }
});

it("returns one combined result to the scheduled SDK after verifying the isolated candidate", async test => {
  const { config, store, task: unusedTask, factory, request, requests } = await streamFixture(test);
  store.patchTask(unusedTask.id, { status: "paused" });
  const task = store.insertTask(taskFixture(store, { status: "paused", implementationStarted: true, verification: "non_application" }));
  const runtime = new Runtime(config, store, factory);
  test.onTestFinished(() => runtime.close());
  const git = (args: string[]) => exec("git", args, { cwd: config.project });
  await git(["init", "--initial-branch=main"]);
  await exec("openspec", ["init", "--tools", "none", "--no-animation"], { cwd: config.project });
  await writeFile(join(config.project, ".gitignore"), ".pidone/\n");
  await git(["add", ".gitignore", "openspec"]);
  await git(["-c", "user.name=PiDone Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", "commit", "-m", "Initialize fixture"]);
  const initial = (await git(["rev-parse", "HEAD"])).stdout.trim();
  const ready = await runtime.engineering.prepare(task, new AbortController().signal);
  await writeFixturePlan(ready.changeRoot!);
  await writeFile(join(ready.changeRoot!, ".openspec.yaml"), "schema: spec-driven\n");
  const spec = join(ready.changeRoot!, "specs", "artifact");
  await mkdir(spec, { recursive: true });
  await writeFile(join(spec, "spec.md"), "## ADDED Requirements\n\n### Requirement: Verified artifact\nThe artifact SHALL be usable.\n\n#### Scenario: Open the artifact\n- **WHEN** the user opens it\n- **THEN** its content is available\n");
  await writeFile(join(ready.changeRoot!, "tasks.md"), "# Tasks\n\n- [x] Verify the artifact\n");
  await writeFile(join(ready.worktree!, "verified.txt"), "Tested by the delivery command\n");
  const prepare = vi.spyOn(runtime.engineering, "prepareDelivery");
  const apply = vi.spyOn(runtime.engineering, "applyPreparedDelivery");

  await runtime.resume(task.id);
  const args = {
    goalRevision: 1, candidateCheck: { name: "Candidate test", command: "test -s verified.txt" },
    message: "fix: verify artifact", mergedCheck: { name: "Integrated test", command: "test -s verified.txt" },
  };
  reply(await request(0), anthropicToolResponse("run_delivery", { ...args, preview: { command: "serve" },
    browser: { name: "Invalid", steps: [{ action: "text", selector: "button" }] } }));
  const correction = await request(1);
  expect(prepare).not.toHaveBeenCalled();
  expect(store.checks(task.id)).toEqual([]);
  reply(correction, anthropicToolResponse("run_delivery", args));
  await request(2);
  const record = store.currentDelivery(task.id);
  const result = JSON.stringify(requests[2]!.body.messages.at(-1));
  expect(record?.version, result).toBeNull();
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
  expect((await git(["rev-parse", "HEAD"])).stdout.trim()).toBe(initial);
  expect(store.checks(task.id)).toMatchObject([
    { phase: "source", codeSha: record?.prepared.integration.verifiedSha, exitCode: 0 },
    { phase: "candidate", codeSha: record?.prepared.integration.candidate.mergeSha, exitCode: 0 },
  ]);
  expect(result).toContain("submit_delivery");
  expect(store.task(task.id).status).toBe("running");
  await runtime.pause(task.id, "End test");
});
