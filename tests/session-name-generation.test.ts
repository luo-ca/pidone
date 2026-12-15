import { it, expect, onTestFinished } from "vitest";
import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import { createAgentSession, ModelRuntime } from "@earendil-works/pi-coding-agent";
import { AgentFactory } from "../src/server/agents.js";
import { Runtime } from "../src/server/runtime.js";
import { Store } from "../src/server/store.js";
import { loadSettings } from "../src/server/config.js";
import { tempDir, testConfig, taskFixture } from "./helpers.js";
import { waitFor } from "./fakes.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

type Request = { body: Record<string, unknown>; response: ServerResponse };
async function fixture(managed = false) {
  const requests: Request[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ body: JSON.parse(body), response });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  const root = await tempDir(), config = testConfig(root, await tempDir(), 4310), store = new Store(":memory:");
  await loadSettings(config);
  const models = await ModelRuntime.create({ refreshOnCreate: false });
  models.registerProvider("naming-fixture", { api: "anthropic-messages", baseUrl: `http://127.0.0.1:${address.port}`,
    apiKey: "offline", models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
      contextWindow: 32000, maxTokens: 1000, cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } }] });
  const factory = new AgentFactory(config, store, createAgentSession, managed ? undefined : { models, provider: "naming-fixture", model: "fixture" });
  const runtime = new Runtime(config, store, factory);
  onTestFinished(async () => {
    server.closeAllConnections();
    await runtime.close();
    store.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  return { requests, runtime, store, config, baseUrl: `http://127.0.0.1:${address.port}`, session: store.sessions()[0]!.id,
    async request(index: number) { await waitFor(() => requests.length > index); return requests[index]!; },
    async idle(id: string) { await waitFor(() => !runtime.snapshot().busySessionIds.includes(id)); } };
}
function reply(request: Request, text: string | string[]) {
  request.response.writeHead(200, { "content-type": "text/event-stream" }).end(anthropicTextResponse(text));
}

it("summarizes the public first turn once in the background, without blocking the next turn or overriding a manual name", async () => {
  const f = await fixture();
  await f.runtime.send(f.session, "请讨论迁移数据库的方案", [{ name: "secret.txt", mimeType: "text/plain", data: Buffer.from("ATTACHMENT_PRIVATE_SENTINEL").toString("base64") }]);
  reply(await f.request(0), ["先考虑备份。", "再验证迁移。"]);
  const naming = await f.request(1);
  const payload = JSON.stringify(naming.body);
  expect(payload).toContain("请讨论迁移数据库的方案");
  expect(payload).toContain("先考虑备份");
  expect(payload).toContain("再验证迁移");
  expect(payload).not.toContain("ATTACHMENT_PRIVATE_SENTINEL");
  expect(naming.body.model).toBe("fixture");
  expect(naming.body.tools ?? []).toEqual([]);
  await f.idle(f.session);
  await f.runtime.send(f.session, "第二轮问题");
  reply(await f.request(2), "第二轮回答");
  await f.idle(f.session);
  f.store.renameSession(f.session, "手动名称");
  reply(naming, "数据库迁移");
  await waitFor(() => !!f.store.raw.prepare("SELECT 1 FROM project_model_usage WHERE taskId IS NULL AND entryId LIKE 'title-%'").get());
  expect(f.store.session(f.session).name).toBe("手动名称");
  expect(f.requests).toHaveLength(3);
  expect(f.store.messages(f.session).some(m => m.content === "数据库迁移")).toBe(false);
});

it("includes all public segments and steering input from the first tool-using run, without private material", async () => {
  const f = await fixture();
  await f.runtime.send(f.session, "首轮讨论数据库迁移");
  // A real native tool executes before the SDK asks the model again.
  const toolStream = anthropicToolResponse("bash", { command: "printf TOOL_PRIVATE_SENTINEL" });
  const privateThinking = [
    'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"thinking","thinking":""}}\n\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"thinking_delta","thinking":"THINKING_PRIVATE_SENTINEL"}}\n\n',
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
  ].join("");
  (await f.request(0)).response.writeHead(200, { "content-type": "text/event-stream" })
    .end(toolStream.replace("event: content_block_start", privateThinking + "event: content_block_start"));
  const second = await f.request(1);
  expect(JSON.stringify(second.body)).toContain("TOOL_PRIVATE_SENTINEL");
  await f.runtime.send(f.session, "补充输入：优先考虑回滚");
  reply(second, "公开片段一：先备份。");
  const third = await f.request(2);
  expect(JSON.stringify(third.body)).toContain("补充输入：优先考虑回滚");
  reply(third, "公开片段二：设计回滚。");
  const naming = await f.request(3);
  const payload = JSON.stringify(naming.body);
  expect(payload).toContain("首轮讨论数据库迁移");
  expect(payload).toContain("补充输入：优先考虑回滚");
  expect(payload).toContain("公开片段一");
  expect(payload).toContain("公开片段二");
  expect(payload).not.toContain("TOOL_PRIVATE_SENTINEL");
  expect(payload).not.toContain("THINKING_PRIVATE_SENTINEL");
  expect(naming.body.model).toBe("fixture");
  expect(naming.body.tools ?? []).toEqual([]);
  reply(naming, "数据库迁移与回滚");
  await waitFor(() => f.store.session(f.session).name === "数据库迁移与回滚");
  expect(f.requests).toHaveLength(4);
});

it.each([[""], ["x".repeat(101)], ["one\ntwo"]])("does not retry an invalid generated name (%s)", async (invalid) => {
  const f = await fixture();
  await f.runtime.send(f.session, "首轮原始名称");
  reply(await f.request(0), "首轮公开回答");
  reply(await f.request(1), invalid);
  await waitFor(() => !!f.store.raw.prepare("SELECT 1 FROM project_model_usage WHERE taskId IS NULL AND entryId LIKE 'title-%'").get());
  expect(f.store.session(f.session).name).toBe("首轮原始名称");
  await f.idle(f.session);
  await f.runtime.send(f.session, "后续问题");
  reply(await f.request(2), "后续回答");
  await f.idle(f.session);
  expect(f.requests).toHaveLength(3);
});

it.each([["failure"], ["no public text"]])("does not name or retry after first-turn %s", async (scenario) => {
  const f = await fixture();
  await f.runtime.send(f.session, "首轮原始名称");
  const first = await f.request(0);
  if (scenario === "failure") first.response.writeHead(400, { "content-type": "application/json" }).end('{"error":{"type":"invalid_request_error","message":"fixture failure"}}');
  else reply(first, "");
  await f.idle(f.session);
  expect(f.store.session(f.session).name).toBe("首轮原始名称");
  expect(f.requests).toHaveLength(1);
  await f.runtime.send(f.session, "后续问题");
  reply(await f.request(1), "后续回答");
  await f.idle(f.session);
  expect(f.requests).toHaveLength(2);
  expect(f.store.session(f.session).name).toBe("首轮原始名称");
});

it("does not generate or truncate a name saved before the first message", async () => {
  const f = await fixture();
  const manual = "手动设置的完整名称".repeat(4);
  f.store.renameSession(f.session, manual);
  await f.runtime.send(f.session, "首条问题");
  reply(await f.request(0), "公开回答");
  await f.idle(f.session);
  expect(f.store.session(f.session).name).toBe(manual);
  expect(f.requests).toHaveLength(1);
});

it("does not retry naming a stopped first turn on the next turn", async () => {
  const f = await fixture();
  await f.runtime.send(f.session, "首轮停止");
  await f.request(0);
  await f.runtime.stopSession(f.session);
  await f.idle(f.session);
  await f.runtime.send(f.session, "继续讨论");
  reply(await f.request(1), "后续回答");
  await f.idle(f.session);
  expect(f.requests).toHaveLength(2);
  expect(f.store.session(f.session).name).toBe("首轮停止");
});

it("does not auto-name a preexisting conversation on a later message", async () => {
  const f = await fixture();
  f.store.message(f.session, "user", "历史问题");
  f.store.message(f.session, "assistant", "历史回答");
  const original = f.store.session(f.session).name;
  await f.runtime.send(f.session, "后续问题");
  reply(await f.request(0), "后续回答");
  await f.idle(f.session);
  expect(f.requests).toHaveLength(1);
  expect(f.store.session(f.session).name).toBe(original);
});


it("pins the independent naming request to the first run's original connection", async () => {
  const f = await fixture(true);
  const other = createServer((_request, response) => response.writeHead(500).end());
  let otherRequests = 0;
  other.on("request", () => { otherRequests++; });
  other.listen(0, "127.0.0.1");
  await once(other, "listening");
  onTestFinished(async () => { other.closeAllConnections(); await new Promise<void>(resolve => other.close(() => resolve())); });
  const address = other.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  const settings = f.runtime.factory.modelSettingsStore;
  const model = { protocol: "anthropic" as const, modelId: "fixture", apiKey: "original-key" };
  const saved = settings.save({ ...model, baseUrl: f.baseUrl, expectedRevision: 0 });
  await f.runtime.send(f.session, "讨论数据库迁移");
  const first = await f.request(0);
  settings.save({ ...model, id: saved.defaultModelId!, baseUrl: `http://127.0.0.1:${address.port}`, apiKey: "replacement-key", expectedRevision: 1 });
  reply(first, "先备份再迁移。");
  const naming = await f.request(1);
  expect(otherRequests).toBe(0);
  expect(JSON.stringify(naming.body)).toContain("先备份再迁移");
  reply(naming, "数据库迁移");
  await waitFor(() => f.store.session(f.session).name === "数据库迁移");
  expect(otherRequests).toBe(0);
});

it("does not name a Task conversation", async () => {
  const f = await fixture();
  // Leave the Task paused so this exercises a first chat turn, not background scheduling.
  const task = f.store.insertTask(taskFixture(f.store, { status: "paused", phase: "已暂停", worktree: await tempDir() }));
  const session = f.store.createSession(task.title, task.id);
  await f.runtime.send(session.id, "Task 首条问题");
  reply(await f.request(0), "Task 公开回答");
  await f.idle(session.id);
  expect(f.store.messages(session.id)).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "assistant", content: "Task 公开回答" }),
  ]));
  expect(f.store.task(task.id).status).toBe("paused");
  expect(f.requests).toHaveLength(1);
  expect(f.store.session(session.id).name).toBe(task.title);
});

it("excludes explicitly selected Skill body from the naming request", async () => {
  const f = await fixture();
  const skill = await f.runtime.factory.resources.createSkill({ name: "naming-skill", description: "SKILL_PRIVATE_SENTINEL" });
  await f.runtime.factory.resources.setRoleSkill("main", skill.id, true, skill.selectionVersion);
  const content = "$naming-skill 请讨论数据库迁移";
  await f.runtime.send(f.session, content, [], [{ kind: "skill", start: 0, end: "$naming-skill".length, id: skill.id, name: skill.name }]);
  const first = await f.request(0);
  expect(JSON.stringify(first.body)).toContain("SKILL_PRIVATE_SENTINEL");
  reply(first, "先备份数据库。");
  const naming = await f.request(1);
  expect(JSON.stringify(naming.body)).toContain("请讨论数据库迁移");
  expect(JSON.stringify(naming.body)).not.toContain("SKILL_PRIVATE_SENTINEL");
  reply(naming, "数据库迁移");
  await waitFor(() => f.store.session(f.session).name === "数据库迁移");
});


it("does not name a system continuation or re-name the completed conversation", async () => {
  const f = await fixture();
  await f.runtime.send(f.session, "初始问题");
  reply(await f.request(0), "初始回答");
  reply(await f.request(1), "初始主题");
  await waitFor(() => f.store.session(f.session).name === "初始主题");
  await f.idle(f.session);
  // Exercise the same internal delivery used for system-originated follow-ups.
  (f.runtime as unknown as { tellMain(id: string, text: string): void }).tellMain(f.session, "系统续接消息");
  reply(await f.request(2), "续接回答");
  await f.idle(f.session);
  expect(f.requests).toHaveLength(3);
  expect(f.store.session(f.session).name).toBe("初始主题");
});
