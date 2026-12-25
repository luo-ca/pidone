import { expect, it, vi } from "vitest";
import { buffer } from "node:stream/consumers";
import { exportTasks } from "../src/server/task-export.js";
import { mkdir, readFile, stat, writeFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { Runtime } from "../src/server/runtime.js";
import { loadSettings } from "../src/server/config.js";
import { ModelActivityCollector } from "../src/server/model-activity.js";
import { Store } from "../src/server/store.js";
import { ModelSettingsStore } from "../src/server/model-settings.js";
import { McpTestService } from "../src/server/mcp-test.js";
import { prepareAttachments, saveAttachmentFiles } from "../src/server/attachments.js";
import { buildFixtureServer as buildServer } from "./project-server.js";
import { attachFixtureRuntime as registerRuntimeRoutes } from "./project-server.js";
import { controlledFactory } from "./fakes.js";
import { tempDir, taskFixture, testConfig, writeFixturePlan, gitProject } from "./helpers.js";
import { compactionLabels, type CompactionActivity, type TaskView, type Message, type TaskMonitorView } from "../src/shared/contracts.js";
import type { WorkerExecutionDetail } from "../src/shared/worker-observability.js";

it("downloads independent task directories with attributed history and offline materials", async () => {
  const project = await tempDir();
  const cfg = testConfig(project, await tempDir(), 4310);
  const store = new Store(join(cfg.dataDir, "export.sqlite"));
  const runtime = new Runtime(cfg, store, controlledFactory(cfg, store, async () => "").factory);
  const app = await buildServer(cfg, store, { logger: false, snapshot: () => runtime.snapshot() });
  registerRuntimeRoutes(app, runtime);
  const headers = { host: "localhost:4310", origin: "http://localhost:4310" };
  const request = (taskIds: string[]) => app.inject({ method: "POST", url: "/api/projects/P-000000000001/tasks/export", headers, payload: { taskIds } });
  try {
    const root = join(project, "plan");
    await mkdir(root);
    await writeFile(join(root, "tasks.md"), "- [ ] verify export");
    await writeFile(join(project, "outside"), "outside-private");
    await symlink(join(project, "outside"), join(root, "external.md"));
    const prototype = { type: "prototype" as const, path: "tasks/T-ab12/attachments/todo-v1/", title: "TODO" };
    const missingPrototype = { type: "prototype" as const, path: "tasks/T-ab12/attachments/missing-v1/", title: "Missing" };
    const html = '<!doctype html><link rel="stylesheet" href="style.css"><img src="assets/check.svg" alt="Done">';
    const style = "img { width: 16px; }";
    const icon = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L1 1"/></svg>';
    const protectedPrototype = { ...prototype, path: "tasks/T-ab12/attachments/private-v1/" };
    const prototypeDir = join(cfg.dataDir, prototype.path);
    await mkdir(join(prototypeDir, "assets"), { recursive: true });
    await writeFile(join(prototypeDir, "index.html"), html);
    await writeFile(join(prototypeDir, "style.css"), style);
    await writeFile(join(prototypeDir, "assets", "check.svg"), icon);
    const task = store.insertTask(taskFixture(store, { id: "T-ab12", status: "running", worktree: project, changeRoot: root,
      prototypes: [prototype, missingPrototype],
      artifacts: { tasks: [join(root, "tasks.md")], specs: [join(root, "external.md")] } }));
    const other = store.insertTask(taskFixture(store));
    expect((await request([other.id])).statusCode).toBe(200);
    await expect(stat(cfg.globalModelSettingsFile)).rejects.toMatchObject({ code: "ENOENT" });

    const settings = new ModelSettingsStore(cfg.globalModelSettingsFile);
    const secret = "fixture-model-export-key", reference = "${_exportFixture2}";
    vi.stubEnv("_exportFixture2", secret);
    const privateDir = join(cfg.dataDir, protectedPrototype.path);
    await mkdir(privateDir);
    await writeFile(join(privateDir, "index.html"), "<p>Private</p>");
    await writeFile(join(privateDir, "style.css"), `/* ${secret} */`);
    store.patchTask(task.id, { prototypes: [prototype, missingPrototype, protectedPrototype] });
    const model = { protocol: "anthropic" as const, baseUrl: "https://example.test", modelId: "fixture" };
    settings.save({ ...model, apiKey: secret.slice(0, -4), expectedRevision: 0 });
    settings.save({ ...model, apiKey: reference, expectedRevision: 1 });
    settings.close();
    const configurationBeforeExport = await readFile(cfg.globalModelSettingsFile);

    const main = store.session(task.originMainSessionId);
    const session = store.createSession("Task", task.id);
    const proposal = { id: "P-ab12", title: "original", goal: "study", criteria: ["works"] };
    store.message(main.id, "assistant", "proposal", { proposal });
    store.message(main.id, "user", "confirmation", { proposal });
    store.message(main.id, "assistant", "other-secret", { taskId: other.id });
    store.message(main.id, "user", "unattributed-secret");
    store.patchSession(session.id, { sdkSessionFile: "private-session-file" });
    const preview = await store.publishPreview(main.id, { title: "example " + secret, variants: [{ id: "a", label: "A", format: "html", content: "<h1>Prototype</h1>" }] });
    const question = store.message(main.id, "assistant", "clarify", { taskId: task.id, question: { kind: "text", previewMessageId: preview.messageId } });
    store.message(main.id, "user", "answer", { replyToQuestionId: question.id });
    const bytes = Buffer.from([1, 2, 255]);
    await mkdir(join(cfg.dataDir, "attachments"));
    for (const id of ["A-aa", "A-bb"]) {
      store.message(session.id, "user", "file", { attachments: [{ id, name: "image.png", mimeType: "image/png", size: 3 }] });
      await writeFile(join(cfg.dataDir, "attachments", id), bytes);
    }
    for (const [id, name, content] of [["A-cc", `${secret}-${reference}.txt`, "safe"], ["A-dd", "private.txt", `${secret} ${reference}`]] as const) {
      store.message(session.id, "user", "file", { attachments: [{ id, name, mimeType: "text/plain", size: content.length }] });
      await writeFile(join(cfg.dataDir, "attachments", id), content);
    }
    const originalName = "notes:2026.txt";
    const prepared = await prepareAttachments([{ name: originalName, mimeType: "text/plain", data: Buffer.from("offline notes").toString("base64") }]);
    await saveAttachmentFiles(cfg.dataDir, prepared);
    const attachmentId = prepared[0]!.id;
    const attachedMessage = store.message(session.id, "user", "offline notes", { taskId: task.id, attachments: prepared });
    const proposalMessage = store.message(main.id, "assistant", "proposal with notes", {
      proposal: { ...proposal, attachmentIds: [attachmentId], attachments: [store.attachment(attachmentId)] },
    });
    store.message(session.id, "assistant", `export check ${secret} ${reference}`);
    store.message(main.id, "assistant", "delivery", { taskId: task.id, type: "completion" });
    for (const id of ["worker-a", "worker-b"]) {
      store.putExecution({ id, role: "worker", sessionId: session.id, taskId: task.id, model: "test",
        thinkingLevel: null, name: id, result: "done", status: "completed", assignment: id,
        createdAt: task.createdAt, updatedAt: task.updatedAt });
    }
    const activity = new ModelActivityCollector(store.modelActivity, { taskId: task.id, executionId: "worker-a" });
    store.event({taskId: task.id, actorId: "worker-a", kind: "agent", summary: "Worker 调度",
      data: { hideFromLog: true, goalRevision: 1, workItemId: "A", scheduling: "started", schedulingSeq: 2 }});
    const attempt = activity.startAttempt("delegation", true);
    attempt.transport("request");
    attempt.transport("response_headers");
    attempt.progress("reasoning");
    attempt.finish("disconnect");
    activity.scheduleRetry(false);
    activity.finishRetry(false); // Cancelled while waiting: no second attempt or recovery event.
    store.event({ taskId: task.id, actorId: "worker-a", role: "worker", kind: "agent",
      summary: compactionLabels.stream_disconnect, data: { compaction: "stream_disconnect" } });
    const reports = join(cfg.dataDir, "reports", task.id);
    await mkdir(reports, { recursive: true });
    for (const id of ["browser-1", "browser-2"]) {
      store.check({ id, taskId: task.id, kind: "browser", name: id, command: "open", codeSha: "test",
        exitCode: 0, goalRevision: 1, createdAt: task.createdAt,
        output: JSON.stringify({ results: ["page ready"], screenshot: join(reports, id + ".png"), url: "http://localhost" }) });
    }
    store.check({ id: "check-private", taskId: task.id, kind: "test", name: "build", command: "build", codeSha: "test",
      exitCode: 0, goalRevision: 1, createdAt: task.createdAt, output: secret });
    await writeFile(join(reports, "browser-1.png"), bytes);
    for (let i = store.taskExportEvents(task.id).length; i < 800; i++) {
      store.event({ taskId: task.id, actorId: store.lastSeq % 2 ? "worker-a" : "worker-b", kind: "tool", summary: "action" });
    }
    const seq = store.lastSeq;
    const taskBeforeExport = store.task(task.id);
    const response = await request([task.id, other.id]);
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("application/zip");
    expect(response.headers["content-disposition"]).toMatch(/^attachment; filename="pidone-tasks-\d{8}T\d{6}Z\.zip"$/);
    const files = unzipSync(response.rawPayload);
    const read = (name: string) => strFromU8(files[task.id + "/" + name]!);
    for (const credential of [secret, reference]) {
      expect(Object.keys(files).join("\n")).not.toContain(credential);
      expect(Object.values(files).every(content => !Buffer.from(content).includes(credential))).toBe(true);
    }
    expect(read("attachments/A-cc/[REDACTED]-[REDACTED].txt")).toBe("safe");
    expect(read("messages.json")).toContain("export check [REDACTED] [REDACTED]");
    expect(await readFile(join(cfg.dataDir, "attachments", "A-dd"), "utf8")).toBe(`${secret} ${reference}`);
    expect(await readFile(cfg.globalModelSettingsFile)).toEqual(configurationBeforeExport);
    expect(configurationBeforeExport.includes(secret)).toBe(false);
    expect(read("monitor.json")).toContain("[REDACTED]");
    expect(read("task.json")).toContain("[REDACTED]");
    expect(read("previews/" + preview.messageId + ".json")).toContain("example [REDACTED]");
    expect(store.visualPreview(main.id, preview.messageId).title).toBe("example " + secret);
    const data: TaskView = JSON.parse(read("task.json"));
    expect(data.events.filter(e => e.data.scheduling)).toMatchObject([
      { actorId: "worker-a", data: { goalRevision: 1, workItemId: "A", scheduling: "started", schedulingSeq: 2 } },
    ]);
    expect(data.events.some(e => e.actorId === "worker-b" && e.data.scheduling)).toBe(false);
    expect(data.prototypes).toEqual([prototype, missingPrototype, protectedPrototype]);
    expect(read("missing-files.txt")).toContain(protectedPrototype.path + ": PROTECTED_MATERIAL");
    expect(files[task.id + "/" + protectedPrototype.path + "index.html"]).toBeUndefined();
    const prototypePath = data.prototypes![0]!.path;
    expect(read(prototypePath + "index.html")).toBe(html);
    expect(read(prototypePath + "style.css")).toBe(style);
    expect(read(prototypePath + "assets/check.svg")).toBe(icon);
    expect(read("missing-files.txt")).toContain(missingPrototype.path + ": PROTOTYPE_UNAVAILABLE");
    expect(data.events.map(e => e.seq)).toEqual(store.taskExportEvents(task.id).map(e => e.seq));
    expect(data.events).toHaveLength(800);
    expect(store.eventList(task.id)).toHaveLength(500);
    expect(data.executions.map(e => e.assignment).sort()).toEqual(["worker-a", "worker-b"]);
    expect(data.events.slice(-2).map(e => e.actorId).sort()).toEqual(["worker-a", "worker-b"]);
    expect(data.executions[0]?.thinkingLevel).toBeNull();
    const msgs: Message[] = JSON.parse(read("messages.json"));
    expect(msgs.map(m => m.content)).toEqual(expect.arrayContaining(["proposal", "confirmation", "clarify", "answer", "delivery"]));
    expect(read("messages.json")).not.toMatch(/other-secret|unattributed-secret|private-session-file/);
    expect(JSON.parse(read("previews/" + preview.messageId + ".json")).variants[0].content).toContain("Prototype");
    expect(data.artifacts.tasks).toEqual(["artifacts/tasks.md"]);
    expect(read("artifacts/tasks.md")).toContain("verify export");
    for (const path of ["attachments/A-aa/image.png", "attachments/A-bb/image.png", "reports/browser-1.png"]) {
      expect(Buffer.from(files[task.id + "/" + path]!)).toEqual(bytes);
    }
    expect(read("missing-files.txt")).toMatch(/external.md/);
    expect(read("missing-files.txt")).toContain("browser-2");
    expect(read("missing-files.txt")).toContain("A-dd: PROTECTED_MATERIAL");
    expect(files[task.id + "/artifacts/external.md"]).toBeUndefined();
    const protectedName = msgs.flatMap(m => m.attachments).find(a => a.id === "A-cc")?.name;
    expect(read("attachments/A-cc/" + protectedName)).toBe("safe");
    const offlineAttachment = msgs.find(m => m.id === attachedMessage.id)?.attachments[0];
    expect(offlineAttachment?.id).toBe(attachmentId);
    expect(read("attachments/" + attachmentId + "/" + offlineAttachment?.name)).toBe("offline notes");
    expect(msgs.find(m => m.id === proposalMessage.id)?.proposal?.attachments?.[0]?.name).toBe(offlineAttachment?.name);
    expect(data.events.find(e => (e.data.message as Message | undefined)?.id === attachedMessage.id)?.data.message)
      .toMatchObject({ attachments: [offlineAttachment] });
    expect(store.attachment(attachmentId).name).toBe(originalName);
    const monitor: TaskMonitorView = JSON.parse(read("monitor.json"));
    expect(monitor.taskId).toBe(task.id);
    const queried = await app.inject({ method: "GET", url: `/api/projects/P-000000000001/tasks/${task.id}/monitor`, headers });
    expect(queried.statusCode).toBe(200);
    const query = queried.json<TaskMonitorView>();
    expect(monitor.usage).toEqual(query.usage);
    expect(monitor.executions.map(row => row.modelActivity)).toEqual(query.executions.map(row => row.modelActivity));
    const worker = monitor.executions.find(row => row.id === "worker-a")!;
    expect(worker.modelActivity).toMatchObject({
      attempts: [{ outcome: "disconnect", lastProgressKind: "reasoning", requests: 1, state: "ended", retryOf: null }],
      phases: [{ kind: "sdk_retry", outcome: "cancelled", parentId: worker.modelActivity!.attempts[0]!.id }],
    });
    expect(worker.usage).toBeNull();
    const detail = await app.inject({ method: "GET", url: `/api/projects/P-000000000001/tasks/${task.id}/monitor/executions/worker-a`, headers });
    expect(detail.statusCode).toBe(200);
    const member = detail.json<WorkerExecutionDetail>();
    expect(member.execution.modelActivity).toEqual(worker.modelActivity);
    const diagnostics = data.events.filter(event => event.data.compaction);
    expect(diagnostics).toMatchObject([{ actorId: worker.id, data: { compaction: "stream_disconnect" } }]);
    expect(member.events.filter(event => event.data.compaction)).toEqual(diagnostics);
    expect(monitor.executions.find(row => row.id === "worker-b")).toMatchObject({
      modelActivity: { collection: "unrecorded", attempts: [], phases: [] }, compactions: null, usage: null,
    });
    const check = data.checks.find(c => c.id === "browser-1")!;
    const report = JSON.parse(check.output);
    expect(report).toEqual({ results: ["page ready"], screenshot: "reports/browser-1.png", url: "http://localhost" });
    expect(Buffer.from(files[task.id + "/" + report.screenshot]!)).toEqual(bytes);
    expect(data.events.find(e => (e.data.check as typeof check | undefined)?.id === check.id)?.data.check).toEqual(check);
    expect(monitor.delivery.checks.find(c => c.id === check.id)).toEqual(check);
    expect(store.checks(task.id).find(c => c.id === check.id)?.output).toContain(reports);
    expect(Object.keys(files).filter(k => k.startsWith(other.id + "/")).sort()).toEqual(
      ["messages.json", "monitor.json", "task.json"].map(k => other.id + "/" + k));
    expect(store.lastSeq).toBe(seq);
    expect(store.task(task.id)).toEqual(taskBeforeExport);
    store.setTaskDeleted(other.id, new Date().toISOString());
    expect((await request([task.id, other.id])).statusCode).toBe(409);
    expect((await request(["T-unknown"])).statusCode).toBe(404);
    expect((await request([])).statusCode).toBe(400);
    await writeFile(cfg.globalModelSettingsFile, "unreadable model settings");
    const unavailable = await request([task.id]);
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json().code).toBe("MODEL_SETTINGS_UNAVAILABLE");
    expect(await readFile(cfg.globalModelSettingsFile, "utf8")).toBe("unreadable model settings");
  } finally {
    vi.unstubAllEnvs();
    await runtime.close();
    await app.close();
    store.close();
  }
});

it("preserves separate capped, resumed, blocked and failed Worker evidence without inventing requests", async () => {
  const cfg = testConfig(await tempDir(), await tempDir(), 4310);
  const store = new Store(":memory:");
  const runtime = new Runtime(cfg, store, controlledFactory(cfg, store, async () => "").factory);
  const app = await buildServer(cfg, store, { logger: false, snapshot: () => runtime.snapshot() });
  registerRuntimeRoutes(app, runtime);
  try {
    // Storage contract only: startAttempt represents a sent request. In
    // particular there is no attempt for an identical skipped segment.
    const task = store.insertTask(taskFixture(store, { status: "failed" }));
    const session = store.createSession("Task", task.id);
    for (const id of ["resumed", "blocked", "other"]) {
      store.putExecution({ id, role: "worker", sessionId: session.id, taskId: task.id, model: "fixture",
        thinkingLevel: null, name: id, result: "", status: id === "resumed" ? "completed" : "failed",
        assignment: id, createdAt: task.createdAt, updatedAt: task.updatedAt });
      const activity = new ModelActivityCollector(store.modelActivity, { taskId: task.id, executionId: id });
      const report = (kind: CompactionActivity) => store.event({ taskId: task.id, actorId: id, role: "worker",
        kind: "agent", summary: compactionLabels[kind], data: { compaction: kind } });
      report("compaction_start");
      activity.startCompaction();
      const summary = activity.startAttempt("compaction", false);
      summary.transport("request");
      summary.finish(id === "other" ? "error" : "length");
      activity.finishCompaction("failed");
      report(id === "other" ? "compaction_failed" : "compaction_limit");
      if (id === "blocked") report("context_exhausted");
      if (id === "resumed") {
        const next = activity.startAttempt("delegation", true);
        next.transport("request");
        report("generation_resumed");
        next.finish("stop");
      }
    }
    const zip = unzipSync(await buffer(exportTasks(runtime, [task.id])));
    const monitor: TaskMonitorView = JSON.parse(strFromU8(zip[`${task.id}/monitor.json`]!));
    const data: TaskView = JSON.parse(strFromU8(zip[`${task.id}/task.json`]!));
    expect(monitor.executions).toHaveLength(3);
    for (const row of monitor.executions) {
      const detail = await app.inject({ method: "GET", url: `/api/projects/P-000000000001/tasks/${task.id}/monitor/executions/${row.id}`,
        headers: { host: "localhost:4310" } });
      expect(detail.statusCode).toBe(200);
      const member = detail.json<WorkerExecutionDetail>();
      expect(row.modelActivity).toEqual(member.execution.modelActivity);
      const diagnostics = data.events.filter(event => event.actorId === row.id && event.data.compaction);
      expect(member.events.filter(event => event.data.compaction)).toEqual(diagnostics);
      const kinds = diagnostics.map(event => event.data.compaction);
      expect(kinds).toEqual(row.id === "other" ? ["compaction_start", "compaction_failed"] :
        ["compaction_start", "compaction_limit", row.id === "resumed" ? "generation_resumed" : "context_exhausted"]);
      const { attempts, phases } = row.modelActivity!;
      expect(phases).toMatchObject([{ kind: "compaction", outcome: "failed" }]);
      expect(attempts.map(a => [a.purpose, a.outcome, a.requests, a.retryOf])).toEqual([
        ["compaction", row.id === "other" ? "error" : "length", 1, null],
        ...(row.id === "resumed" ? [["delegation", "stop", 1, null]] : []),
      ]);
      expect(row.usage).toBeNull();
      expect(row.compactions).toBeNull();
    }
  } finally {
    await runtime.close();
    await app.close();
    store.close();
  }
});

it("exports only the confirmed version of a shared draft and the owning Main task", async () => {
  const cfg = testConfig(await gitProject(), await tempDir(), 4310);
  await loadSettings(cfg);
  const store = new Store(":memory:");
  const runtime = new Runtime(cfg, store, controlledFactory(cfg, store, async () => "").factory);
  vi.spyOn(runtime.engineering, "prepareWorkspace").mockResolvedValue({ workspace: { worktree: cfg.project, baseSha: "base", baseBranch: "main" } });
  vi.spyOn(runtime.engineering, "prepare").mockImplementation(async task => store.patchTask(task.id, { changeRoot: join(cfg.project, "change") }));
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  const main = store.sessions()[0]!.id;
  const goal = { title: "Version A1", goal: "Build feature A", criteria: ["works"] };
  try {
    const { questionId } = runtime.reviewTaskScope(main, goal.goal);
    store.answerQuestion(main, questionId, "按此范围拟提案");
    const draft = await runtime.prepareTaskPlan(main, questionId, "build-feature-a");
    await writeFixturePlan(draft.writeDirectory);
    const first = await runtime.publishTaskProposal(main, goal, questionId, draft.changeName);
    const second = await runtime.publishTaskProposal(main, { ...goal, title: "Version A2" }, questionId, draft.changeName);
    await runtime.confirm(main, second.proposalId);
    const scopeB = runtime.reviewTaskScope(main, "Build feature B");
    store.answerQuestion(main, scopeB.questionId, "按此范围拟提案");
    const draftB = await runtime.prepareTaskPlan(main, scopeB.questionId, "build-feature-b");
    await writeFixturePlan(draftB.writeDirectory);
    const other = await runtime.publishTaskProposal(main, { ...goal, title: "Version B" }, scopeB.questionId, draftB.changeName);
    await runtime.confirm(main, other.proposalId);
    const aId = `T-${draft.changeName}`, bId = `T-${draftB.changeName}`;
    expect(store.task(aId).changeName).toBe(draft.changeName);
    expect(store.task(bId).changeName).toBe(draftB.changeName);
    const files = unzipSync(await buffer(exportTasks(runtime, [aId, bId])));
    const messages = (id: string): Message[] => JSON.parse(strFromU8(files[`${id}/messages.json`]!));
    const a = messages(aId), b = messages(bId);
    expect(a.some(m => m.proposal?.id === first.proposalId)).toBe(false);
    expect(a.filter(m => m.proposal?.id === second.proposalId).map(m => m.role)).toEqual(["assistant", "user"]);
    expect(a.some(m => m.proposal?.id === other.proposalId)).toBe(false);
    expect(b.filter(m => m.proposal?.id === other.proposalId).map(m => m.role)).toEqual(["assistant", "user"]);
    expect(b.some(m => m.proposal?.id === first.proposalId || m.proposal?.id === second.proposalId)).toBe(false);
    expect(Object.keys(files).every(path => path.startsWith(aId + "/") || path.startsWith(bId + "/"))).toBe(true);
  } finally { await runtime.close(); store.close(); }
});

it("lists protected optional paths as missing without interrupting a multi-task ZIP", async () => {
  const cfg = testConfig(await tempDir(), await tempDir(), 4310);
  const store = new Store(":memory:");
  const runtime = new Runtime(cfg, store);
  try {
    const task = store.insertTask(taskFixture(store));
    const other = store.insertTask(taskFixture(store));
    const marker = "88885555";
    const attachmentId = `A-${marker}aaaa`;
    const session = store.createSession("Task", task.id);
    store.message(session.id, "user", "attachment", {
      attachments: [{ id: attachmentId, name: "notes.txt", mimeType: "text/plain", size: 5 }],
    });
    await mkdir(join(cfg.dataDir, "attachments"), { recursive: true });
    await writeFile(join(cfg.dataDir, "attachments", attachmentId), "notes");
    const reports = join(cfg.dataDir, "reports", task.id);
    await mkdir(reports, { recursive: true });
    const protectedId = `browser-${marker}0000`;
    for (const id of [protectedId, "browser-ready"]) {
      store.check({ id, taskId: task.id, kind: "browser", name: id, command: "open", codeSha: "test",
        exitCode: 0, goalRevision: 1, createdAt: task.createdAt, output: "passed" });
      await writeFile(join(reports, id + ".png"), "image");
    }
    const settings = runtime.factory.modelSettingsStore;
    const connection = { protocol: "anthropic" as const, baseUrl: "https://example.test", modelId: "fixture" };
    const saved = settings.save({ ...connection, apiKey: marker, expectedRevision: 0 });
    const files = unzipSync(await buffer(exportTasks(runtime, [task.id, other.id])));
    expect(Object.keys(files).join("\n")).not.toContain(marker);
    const missing = strFromU8(files[task.id + "/missing-files.txt"]!);
    expect(missing).toContain("browser-[REDACTED]0000: PROTECTED_MATERIAL");
    expect(missing).toContain("A-[REDACTED]aaaa: PROTECTED_MATERIAL");
    expect(Object.values(files).every(bytes => !Buffer.from(bytes).includes(marker))).toBe(true);
    expect(strFromU8(files[task.id + "/reports/browser-ready.png"]!)).toBe("image");
    expect(files[other.id + "/task.json"]).toBeDefined();
    expect(store.checks(task.id).map(check => check.id)).toContain(protectedId);

    settings.save({ ...connection, id: saved.defaultModelId!, apiKey: "task.json", expectedRevision: saved.revision });
    await expect(buffer(exportTasks(runtime, [other.id]))).rejects.toMatchObject({ code: "PROTECTED_MATERIAL" });
  } finally { await runtime.close(); store.close(); }
});

it("snapshots saved keys per download without applying drafts or retired keys", async () => {
  const cfg = testConfig(await tempDir(), await tempDir(), 4310);
  const store = new Store(":memory:");
  const runtime = new Runtime(cfg, store);
  const settings = runtime.factory.modelSettingsStore;
  const task = store.insertTask(taskFixture(store));
  const session = store.createSession("Task", task.id);
  const model = { protocol: "anthropic" as const, baseUrl: "https://example.test", modelId: "fixture" };
  const original = "${exportCurrent} first-key second-key ${exportDraft} draft-key ${exportMissing}";
  store.message(session.id, "user", original);
  vi.stubEnv("exportCurrent", "first-key");
  vi.stubEnv("exportDraft", "draft-key");
  vi.stubEnv("exportMissing", undefined);
  const read = async (stream: ReturnType<typeof exportTasks>) => {
    const files = unzipSync(await buffer(stream));
    return JSON.parse(strFromU8(files[task.id + "/messages.json"]!))[0].content;
  };
  try {
    settings.save({ ...model, apiKey: "${exportCurrent}", expectedRevision: 0 });
    settings.save({ ...model, apiKey: "${exportMissing}", expectedRevision: 1 });
    const before = exportTasks(runtime, [task.id]);
    vi.stubEnv("exportCurrent", "second-key");
    settings.draft({ ...model, apiKey: "${exportDraft}" });
    const after = exportTasks(runtime, [task.id]);
    expect(await read(after)).toBe("[REDACTED] first-key [REDACTED] ${exportDraft} draft-key [REDACTED]");
    expect(await read(before)).toBe("[REDACTED] [REDACTED] second-key ${exportDraft} draft-key [REDACTED]");
    expect(store.messages(session.id)[0]?.content).toBe(original);
  } finally { vi.unstubAllEnvs(); await runtime.close(); store.close(); }
});

it("protects saved MCP and model credentials in each production ZIP snapshot", async () => {
  const cfg = testConfig(await tempDir(), await tempDir(), 4310);
  const mcpTests = new McpTestService(await tempDir());
  const { library } = mcpTests;
  const store = new Store(":memory:");
  const runtime = new Runtime({ ...cfg, mcpTests }, store);
  const envName = "PIDONE_MCP_ZIP_FIXTURE_TOKEN";
  const reference = `\${${envName}}`;
  const direct = "fixture-stdio-zip-private";
  const first = "fixture-http-zip-first", second = "fixture-http-zip-second";
  const modelKey = "fixture-model-zip-private";
  vi.stubEnv(envName, first);
  try {
    const local = library.create({ name: "local-fixture", command: "node", env: { TOKEN: direct } });
    library.create({ name: "http-fixture", url: "https://example.test/mcp", enabled: false,
      headers: { Authorization: `Bearer ${reference}` } });
    runtime.factory.modelSettingsStore.save({ protocol: "anthropic", baseUrl: "https://example.test",
      modelId: "fixture", apiKey: modelKey, expectedRevision: 0 });

    const root = join(cfg.project, "plan");
    await mkdir(root);
    const artifact = join(root, `${first}.md`);
    await writeFile(artifact, "safe contents with a protected path");
    const task = store.insertTask(taskFixture(store, { worktree: cfg.project, changeRoot: root,
      artifacts: { specs: [artifact] } }));
    const session = store.createSession("Task", task.id);
    const text = `${direct} | Bearer ${reference} | ${reference} | Bearer ${first} | ${first} | ${modelKey} | ${second}`;
    const message = store.message(session.id, "assistant", text);
    const name = `${direct}-${reference}-${first}.txt`;
    store.message(session.id, "user", "export materials", { attachments: [
      { id: "A-cafe", name, mimeType: "text/plain", size: 4 },
      { id: "A-beef", name: "private.txt", mimeType: "text/plain", size: Buffer.byteLength(text) },
    ] });
    const attachments = join(cfg.dataDir, "attachments");
    await mkdir(attachments);
    await writeFile(join(attachments, "A-cafe"), "safe");
    await writeFile(join(attachments, "A-beef"), text);

    const before = exportTasks(runtime, [task.id]);
    vi.stubEnv(envName, second);
    library.delete(local.id, local.version);
    const after = exportTasks(runtime, [task.id]);
    const libraryBeforeStreaming = await readFile(library.path);
    const files = unzipSync(await buffer(before));
    const path = (suffix: string) => `${task.id}/${suffix}`;
    const read = (suffix: string) => strFromU8(files[path(suffix)]!);
    for (const credential of [direct, reference, first, modelKey]) {
      expect(Object.keys(files).every(key => !key.includes(credential))).toBe(true);
      expect(Object.values(files).every(bytes => !Buffer.from(bytes).includes(credential))).toBe(true);
    }
    const messages: Message[] = JSON.parse(read("messages.json"));
    expect(messages.find(row => row.id === message.id)?.content)
      .toBe(`[REDACTED] | [REDACTED] | [REDACTED] | [REDACTED] | [REDACTED] | [REDACTED] | ${second}`);
    expect(read("attachments/A-cafe/[REDACTED]-[REDACTED]-[REDACTED].txt")).toBe("safe");
    expect(read("missing-files.txt")).toContain("A-beef: PROTECTED_MATERIAL");
    expect(read("missing-files.txt")).toContain("artifact/[REDACTED].md: PROTECTED_MATERIAL");
    expect(files[path("attachments/A-beef/private.txt")]).toBeUndefined();

    const nextFiles = unzipSync(await buffer(after));
    const nextMessages: Message[] = JSON.parse(strFromU8(nextFiles[path("messages.json")]!));
    expect(nextMessages.find(row => row.id === message.id)?.content)
      .toBe(`${direct} | [REDACTED] | [REDACTED] | Bearer ${first} | ${first} | [REDACTED] | [REDACTED]`);
    expect(store.messages(session.id).find(row => row.id === message.id)?.content).toBe(text);
    expect(store.attachment("A-cafe").name).toBe(name);
    expect(await readFile(join(attachments, "A-beef"), "utf8")).toBe(text);
    expect(await readFile(library.path)).toEqual(libraryBeforeStreaming);
  } finally {
    vi.unstubAllEnvs();
    await runtime.close();
    await mcpTests.stop();
    library.close();
    store.close();
  }
});

it("names task exports with the request's UTC second", async () => {
  const project = await tempDir();
  const cfg = testConfig(project, await tempDir(), 4310);
  const store = new Store(join(cfg.dataDir, "export-name.sqlite"));
  const runtime = new Runtime(cfg, store, controlledFactory(cfg, store, async () => "").factory);
  const app = await buildServer(cfg, store, { logger: false, snapshot: () => runtime.snapshot() });
  registerRuntimeRoutes(app, runtime);
  const headers = { host: "localhost:4310", origin: "http://localhost:4310" };
  const task = store.insertTask(taskFixture(store));
  const request = (taskIds: string[]) => app.inject({ method: "POST", url: "/api/projects/P-000000000001/tasks/export", headers, payload: { taskIds } });
  const disposition = (response: { headers: Record<string, unknown> }) => String(response.headers["content-disposition"]);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-08-09T14:23:05Z") });
  try {
    const first = await request([task.id]);
    expect(first.statusCode).toBe(200);
    expect(disposition(first)).toBe('attachment; filename="pidone-tasks-20260809T142305Z.zip"');
    expect(Object.keys(unzipSync(first.rawPayload)).some(name => name.startsWith(task.id + "/"))).toBe(true);

    // Exports within the same second keep one name; browsers resolve duplicates.
    const sameSecond = await request([task.id]);
    expect(sameSecond.statusCode).toBe(200);
    expect(disposition(sameSecond)).toBe(disposition(first));

    vi.setSystemTime(new Date("2026-08-09T14:23:06Z"));
    const later = await request([task.id]);
    expect(later.statusCode).toBe(200);
    expect(disposition(later)).toBe('attachment; filename="pidone-tasks-20260809T142306Z.zip"');
    expect([disposition(later), disposition(first)].sort()).toEqual([disposition(first), disposition(later)]);

    vi.setSystemTime(new Date("2026-08-09T14:23:04Z"));
    const earlier = await request([task.id]);
    expect([disposition(later), disposition(first), disposition(earlier)].sort()).toEqual(
      [disposition(earlier), disposition(first), disposition(later)]);

    // Failed exports keep the existing error contract without a suggested name.
    const rejected = await request(["T-unknown"]);
    expect(rejected.statusCode).toBe(404);
    expect(rejected.headers["content-disposition"]).toBeUndefined();
  } finally {
    vi.useRealTimers();
    await runtime.close();
    await app.close();
    store.close();
  }
});
