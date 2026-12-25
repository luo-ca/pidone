import type { ServerResponse } from "node:http";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { AgentFactory, ActorInput } from "../src/server/agents.js";
import { roleConfig } from "../src/server/config.js";
import { taskFixture } from "./helpers.js";

// Only mounted in tests/e2e-server.ts. All roles use the real SDK against a
// loopback Chat Completions fixture. Keep the transcript and model history in
// production storage, never stub monitor, export or browser responses.
export function recoveryFixture(factory: AgentFactory, models: ModelRuntime, baseUrl: string) {
  const { store, config } = factory;
  const provider = "e2e-recovery";
  models.registerProvider(provider, {
    api: "openai-completions", baseUrl: baseUrl + "/recovery/v1", apiKey: "PRIVATE_RECOVERY_KEY",
    models: [{ id: "fixture", name: "Recovery fixture", reasoning: false, input: ["text"],
      contextWindow: 256000, maxTokens: 16384, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
  });
  const mains = new Set<string>();
  async function create(input: ActorInput, stop = false) {
    // Ignore any connection a different browser test saved in the fixture project.
    const actor = await factory.createActor({ ...input, preparedModel: {
      modelRuntime: models, model: models.getModel(provider, "fixture")!, defaults: {},
      profile: await roleConfig(config, input.role),
    } });
    actor.sdk.settingsManager.applyOverrides({ retry: { enabled: true, maxRetries: 1, baseDelayMs: stop ? 60000 : 10 },
      compaction: { enabled: true, keepRecentTokens: 40 } });
    return actor;
  }

  const disconnected = `data: ${JSON.stringify({ error: { code: "stream_error", type: "error",
    message: "stream disconnected before completion: stream closed before response.completed" } })}\n\n`;
  const answer = (content: string, prompt_tokens = 1, finish_reason = "stop") => `data: ${JSON.stringify({
    id: "chat", object: "chat.completion.chunk", model: "fixture",
    choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason }],
    usage: { prompt_tokens, completion_tokens: 1, total_tokens: prompt_tokens + 1 },
  })}\n\ndata: [DONE]\n\n`;
  const scripts = new Map<string, { responses: (string | 400)[]; calls: number; segments: string[]; question?: string }>();
  function respond(messages: string, reply: ServerResponse) {
    const key = messages.match(/recovery:[TS]-[\da-f]+:(?:lead|worker|failure|resume|blocked)/)?.[0];
    const script = key && scripts.get(key);
    // Interactive Main always disconnects. The browser stops it during the
    // SDK's extended backoff, before a second request can start.
    if (script && key.endsWith(":lead") && script.calls >= 2) {
      script.segments.push(messages.includes("PRIVATE_RECOVERY_PROMPT") ? "prefix" : "history");
    } else if (script && script.question) {
      const inputs = messages.split(script.question).length - 1;
      const summary = messages.includes("<conversation>");
      script.segments.push(summary && !inputs ? "history" : !summary && inputs === 1 ? "generation"
        : !script.calls && !inputs ? "setup" : "unexpected");
    }
    const body = script ? script.responses[script.calls++] : disconnected;
    if (body === 400) return reply.writeHead(400).end("PRIVATE_RECOVERY_DIAGNOSTIC");
    if (!body) return reply.writeHead(400).end("Unexpected fixture request");
    return reply.writeHead(200, { "content-type": "text/event-stream" }).end(body);
  }

  async function seed() {
    const main = store.createSession("受控恢复 · Main");
    mains.add(main.id);
    // Each case owns a fresh SDK transcript. Never restore the high usage or
    // a failed turn when the browser later submits the interactive stop test.
    async function budgetReply(scenario: "resume" | "blocked", question: string) {
      const actor = await create({ role: "main", name: "Main", taskId: null, sessionId: main.id,
        cwd: config.project, tools: [], persistConversation: false });
      const { sdk } = actor;
      const key = `recovery:${main.id}:${scenario}`;
      const responses: (string | 400)[] = scenario === "resume"
        ? [answer("", 213520), answer("PRIVATE_RECOVERY_PARTIAL", 1, "length"), answer("受控续接完成。")]
        : [answer("", 254000), 400];
      const script = { responses, question, calls: 0, segments: [] as string[] };
      scripts.set(key, script);
      const triggers: string[] = [];
      sdk.subscribe(event => { if (event.type === "compaction_start") triggers.push(event.reason); });
      try {
        // Empty setup response: the SDK gets real Chat usage but there is no
        // public reply. The edit invalidates the projection's usage estimate,
        // leaving the final request check to detect the soft or hard limit.
        sdk.settingsManager.applyOverrides({ compaction: { enabled: false, keepRecentTokens: 1 } });
        await sdk.prompt(`${key} PRIVATE_RECOVERY_HISTORY`);
        const hidden = sdk.sessionManager.appendMessage({ role: "user", content: "omit", timestamp: Date.now() });
        sdk.sessionManager.appendContextEdit(hidden, null);
        sdk.refreshContext();
        sdk.settingsManager.applyOverrides({ compaction: { enabled: true } });
        const user = store.message(main.id, "user", question);
        await actor.run(question, "followUp", [], { userMessageId: user.id, started() {} });
      } catch (error) {
        if (scenario !== "blocked" || actor.record.status !== "failed") throw error;
      } finally {
        scripts.delete(key);
        actor.dispose();
      }
      return { id: actor.record.id, calls: script.calls, segments: script.segments, triggers, status: actor.record.status };
    }
    const resume = await budgetReply("resume", "受控示例：摘要超限后还有生成空间");
    const blocked = await budgetReply("blocked", "受控示例：上下文空间不足");
    const task = store.insertTask(taskFixture(store, { title: "受控恢复 · Task", status: "running",
      phase: "受控回环", originMainSessionId: main.id }));
    const session = store.createSession(task.title, task.id);
    async function run(scenario: "lead" | "worker" | "failure", responses: string[]) {
      const worker = scenario === "worker";
      const actor = await create({ role: worker ? "worker" : "taskLead", implementationWorker: worker,
        name: worker ? "Recovery Worker" : "TaskLead", taskId: task.id, sessionId: session.id,
        cwd: config.project, tools: [], publicAssignment: scenario });
      const key = `recovery:${task.id}:${scenario}`;
      const script = { responses, calls: 0, segments: [] as string[] };
      scripts.set(key, script);
      try {
        if (scenario === "lead") {
          store.message(session.id, "user", "记录前一轮。", { taskId: task.id });
          await actor.run(`${key} ${"earlier context ".repeat(100)}`);
        }
        if (!worker) store.message(session.id, "user", scenario === "lead" ? "核对自动摘要" : "核对重试耗尽", { taskId: task.id });
        await actor.run(`${key} PRIVATE_RECOVERY_PROMPT ${"current input ".repeat(100)}`);
      } catch (error) {
        if (scenario !== "failure" || actor.record.status !== "failed") throw error;
      } finally {
        scripts.delete(key);
        actor.dispose();
      }
      return { id: actor.record.id, calls: script.calls, segments: script.segments, status: actor.record.status };
    }
    // The final assistant entry must itself exceed the retained tail for
    // the SDK to split this turn into a history and a prefix request.
    const rows = `受控回环已完成核对。记录编号：${Array.from({ length: 32 }, (_, i) => `ID-${100 + i}`).join("、")}。`;
    const lead = await run("lead", [answer("已读取历史。"), answer(rows, 205000),
      answer("PRIVATE_RECOVERY_HISTORY"), disconnected, answer("PRIVATE_RECOVERY_PREFIX")]);
    const worker = await run("worker", [disconnected, answer("Worker recovered.")]);
    const failure = await run("failure", [disconnected, disconnected]);
    if (failure.status !== "failed") throw new Error("Expected the controlled retry to fail");
    store.patchTask(task.id, { status: "failed", phase: "执行需要处理" });
    return { main: main.id, task: task.id, session: session.id, resume, blocked, lead, worker, failure };
  }
  return { seed, respond, mains, create };
}
