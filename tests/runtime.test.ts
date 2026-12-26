import { it, expect, vi } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { evidence as scopeEvidence } from "../src/server/scope-evidence.js";
import { BackgroundModelFailure } from "../src/server/agents.js";
import { Runtime } from "../src/server/runtime.js";
import { IntegrationBlocked } from "../src/server/engineering.js";
import { AppError, Store, newId, now } from "../src/server/store.js";
import { loadSettings } from "../src/server/config.js";
import type { Message, Task } from "../src/shared/contracts.js";
import { controlledFactory, invoke, submitReport, toolData, waitFor, type Behavior } from "./fakes.js";
import replay from "./fixtures/worker-review-replay.json";
import { exec, fixtureProposalSchema, gitProject, integrationInput, taskFixture, tempDir, testConfig, testConfig as serverConfig, writeFixturePlan, reviewedProposalFixture } from "./helpers.js";
import {
  prepareAttachments,
  saveAttachmentFiles,
} from "../src/server/attachments.js";

function workItem(id: string, ownedPaths: string[], dependencies: string[] = []) {
  return {
    id,
    name: id,
    objective: `Deliver ${id}`,
    assignment: `Complete ${id}`,
    thinkingLevel: "low" as const,
    dependencies,
    ownedPaths,
    acceptanceCriteria: [`Verify ${id}`],
    expectedArtifacts: [`Report the result of ${id}`],
  };
}

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function stubTaskPreparation(runtime: Runtime) {
  const worktree = runtime.config.project;
  vi.spyOn(runtime.engineering, "prepareWorkspace").mockResolvedValue({
    workspace: { worktree, baseSha: "base", baseBranch: "main" },
  });
  return vi.spyOn(runtime.engineering, "prepare").mockImplementation(async (task) =>
    runtime.store.patchTask(task.id, { changeRoot: join(worktree, "change") }),
  );
}

// Lightweight fixture for scheduling and gates, not for successful delivery.
async function completionFixture(behavior: Behavior = async () => "没有后续工作", mainBehavior?: Behavior) {
  const root = await tempDir(), data = await tempDir(), store = new Store(":memory:"),
    config = testConfig(root, data, 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async (input, text, signal, images) => {
    if (input.role !== "main") return behavior(input, text, signal, images);
    if (mainBehavior) return mainBehavior(input, text, signal, images);
    const event = JSON.parse(text);
    if (event.event === "task_delivered")
      await invoke(input, "publish_delivery", { taskId: event.scope.task.id });
    return "已汇报实际结果";
  });
  const runtime = new Runtime(config, store, controlled.factory);
  const task = store.insertTask(taskFixture(store, {
    status: "paused", worktree: root, changeRoot: join(root, "change"),
    commitSha: "current", mergeSha: null,
  }));
  const git = vi.spyOn(runtime.engineering, "git").mockImplementation(
    async (_id, _cwd, args) => args[0] === "rev-parse" ? "current" : "",
  );
  vi.spyOn(runtime.engineering, "taskTip").mockImplementation((task, signal) =>
    runtime.engineering.git(task.id, task.worktree!, ["rev-parse", "HEAD"], signal));
  vi.spyOn(runtime.engineering, "checkpoint").mockImplementation(async (task, _message, signal) => {
    const sha = await runtime.engineering.taskTip(task, signal);
    store.patchTask(task.id, { commitSha: sha });
    return sha;
  });
  const todos = vi.spyOn(runtime.engineering, "todos").mockResolvedValue([
    { id: "1", text: "The page works", done: true },
  ]);
  // Historical, deliberately unphased checks for scheduling and scope reads.
  for (const kind of ["test", "browser"] as const)
    store.check({
      id: newId("check"), taskId: task.id, name: kind, kind,
      command: "fixture", codeSha: "current", goalRevision: 1,
      exitCode: 0, output: "pass", createdAt: now(),
    });
  return {
    runtime, store, controlled, config, task, git, todos,
    close: async () => {
      await runtime.close();
      store.close();
      await Promise.all([root, data].map(path => rm(path, { recursive: true, force: true })));
    },
  };
}

it("lists Worker candidates for TaskLead and rejects incomplete Skill delegations before creating a Worker", async () => {
  const root = await tempDir(), config = testConfig(root, await tempDir(), 4310), store = new Store(":memory:");
  const controlled = controlledFactory(config, store, async () => "done");
  const runtime = new Runtime(config, store, controlled.factory);
  const resources = controlled.factory.resources;
  try {
    const task = store.insertTask(taskFixture(store, { status: "running", worktree: root }));
    vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
    const lead = { role: "taskLead" as const, taskId: task.id, name: "Lead", cwd: root,
      sessionId: store.createSession(task.title, task.id).id };
    const input = { ...lead, tools: runtime["leadTools"](lead.sessionId, task.id) };
    const scope = async () => {
      const [result] = (await invoke(input, "read_scope", {})).content;
      if (result?.type !== "text") throw new Error("Missing scope result");
      return JSON.parse(result.text);
    };
    expect((await scope()).workerSkills).toEqual([]);
    const workerSkill = await resources.createSkill({ name: "worker-only", description: "Worker instructions" });
    const leadSkill = await resources.createSkill({ name: "lead-only", description: "Lead instructions" });
    await resources.setRoleSkill("worker", workerSkill.id, true, workerSkill.selectionVersion);
    await resources.setRoleSkill("taskLead", leadSkill.id, true, leadSkill.selectionVersion);
    expect((await scope()).workerSkills).toEqual([{ id: workerSkill.id, name: workerSkill.name, description: workerSkill.description }]);
    const delegate = (skillIds?: string[]) => invoke(input, "delegate_worker", {
      name: "Worker", objective: "Complete the assigned work", assignment: "Read the summary", thinkingLevel: "low", skillIds,
    });
    await expect(delegate([workerSkill.id, leadSkill.id])).rejects.toThrow(leadSkill.id);
    await expect(invoke(input, "delegate_worker", { workItems: [
      { ...workItem("explicit-a", ["a.txt"]), skillIds: [workerSkill.id] },
      { ...workItem("explicit-b", ["b.txt"]), skillIds: [leadSkill.id] },
    ] })).rejects.toThrow(leadSkill.id);
    expect(store.workItemOutcomes(task.id, task.goalRevision)).toEqual([]);
    const broken = await resources.createSkill({ name: "broken", description: "To be removed" });
    await resources.setRoleSkill("worker", broken.id, true, broken.selectionVersion);
    const snapshot = await resources.snapshot("worker");
    await writeFile(join(snapshot.skillDirs[snapshot.skillIds.indexOf(broken.id)]!, "SKILL.md"), "# Invalid Skill");
    await expect(delegate([workerSkill.id, broken.id])).rejects.toThrow(broken.id);
    const good = await resources.detail(workerSkill.id);
    if (good.contentVersion === undefined) throw new Error("Expected managed Skill version");
    await resources.deleteSkill(workerSkill.id, good.contentVersion);
    await expect(delegate([workerSkill.id])).rejects.toThrow(workerSkill.id);
    expect(store.executions(task.id)).toHaveLength(0);
    expect(store.skillUsage(task.id).records).toEqual([]);
    await delegate();
    await delegate([]);
    await runtime.scope(task.id).workerJobs.drain();
    expect(controlled.runs.filter(r => r.input.role === "worker").map(r => JSON.parse(r.text).skills)).toEqual([undefined, undefined]);
  } finally { await runtime.close(); store.close(); }
});

it("keeps accepted Skill materials for a queued WorkItem until it settles", async () => {
  const prerequisite = gate();
  const root = await tempDir(), config = testConfig(root, await tempDir(), 4310), store = new Store(":memory:");
  const controlled = controlledFactory(config, store, async input => {
    if (input.name === "first") await prerequisite.promise;
    return '{"status":"completed","summary":"Done"}';
  });
  const runtime = new Runtime(config, store, controlled.factory);
  const resources = controlled.factory.resources;
  try {
    const task = store.insertTask(taskFixture(store, { status: "running", worktree: root }));
    const session = store.createSession(task.title, task.id);
    const lead = { role: "taskLead" as const, taskId: task.id, name: "Lead", cwd: root, sessionId: session.id,
      tools: runtime["leadTools"](session.id, task.id) };
    vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
    const skill = await resources.createSkill({ name: "queued-skill", description: "Instructions for the successor" });
    await resources.setRoleSkill("worker", skill.id, true, skill.selectionVersion);
    const receipt = toolData(await invoke(lead, "delegate_worker", { workItems: [
      workItem("first", ["first.txt"]),
      { ...workItem("second", ["second.txt"], ["first"]), skillIds: [skill.id] },
    ] }));
    expect(receipt).toMatchObject({ accepted: true, assignmentIds: ["first", "second"] });
    await waitFor(() => controlled.runs.some(run => run.input.name === "first"));
    expect(controlled.runs.some(run => run.input.name === "second")).toBe(false);
    const { selectionVersion, contentVersion } = await resources.detail(skill.id);
    if (contentVersion === undefined) throw new Error("Expected managed Skill version");
    await resources.setRoleSkill("worker", skill.id, false, selectionVersion);
    await expect(resources.deleteSkill(skill.id, contentVersion)).rejects.toMatchObject({ code: "SKILL_IN_USE" });

    prerequisite.resolve();
    await runtime.scope(task.id).workerJobs.drain();
    const input = controlled.runs.find(run => run.input.name === "second");
    expect(input).toBeDefined();
    expect(JSON.parse(input!.text).skills).toMatchObject([
      { id: skill.id, name: "queued-skill", content: expect.stringContaining("Instructions for the successor") },
    ]);
    await resources.deleteSkill(skill.id, contentVersion);
  } finally { prerequisite.resolve(); await runtime.close(); store.close(); }
});

const deliveryArtifact = "delivery-artifact.txt";
const artifactTest = `node -e "const text=require('node:fs').readFileSync('${deliveryArtifact}','utf8');if(!text.startsWith('Verified artifact'))process.exit(1);console.log(text.trim())"`;
const previewCommand = "node fixture-server.cjs";
const previewSource = `const http = require("node:http");
http.createServer((_request, response) => {
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end('<button onclick="this.textContent=1">0</button>');
}).listen(Number(process.env.PORT), process.env.HOST);
`;

type ControlledInput = Parameters<Behavior>[0];
function taskTools(input: ControlledInput, signal?: AbortSignal) {
  const call = async <T = unknown>(name: string, params: unknown = {}) => toolData<T>(await invoke(input, name, params, signal));
  const check = (phase: "source" | "candidate" | "integrated", command = artifactTest) =>
    call<{ phase: string; exitCode: number; id: string }>("run_check", { phase, name: `${phase} test`, command });
  const browser = (count = "1") => call<{ phase: string; exitCode: number; id: string }>("browser_check", {
    name: "Use the actual counter", steps: [{ action: "click", selector: "button" }, { action: "text", selector: "button", value: count }],
  });
  return { call, check, browser };
}

async function gitHead(cwd: string) { return (await exec("git", ["rev-parse", "HEAD"], { cwd })).stdout.trim(); }

async function realDeliveryFixture(behavior: Behavior, verification: Task["verification"] = "non_application", approval?: "auto" | "human") {
  const project = await gitProject(), data = await tempDir(), config = testConfig(project, data, 4310);
  const store = new Store(":memory:");
  await loadSettings(config);
  const controlled = controlledFactory(config, store, (input, text, signal, images) => {
    if (input.role === "main" && text.startsWith('{"event":"task_delivered"'))
      return invoke(input, "publish_delivery", { taskId: JSON.parse(text).scope.task.id }).then(() => "已汇报实际结果");
    return behavior(input, text, signal, images);
  });
  const runtime = new Runtime(config, store, controlled.factory);
  const close = async () => {
    await runtime.close();
    store.close();
    await Promise.all([project, data].map(path => rm(path, { recursive: true, force: true })));
  };
  try {
    const base = await gitHead(project);
    const task = await runtime.engineering.prepare(store.insertTask(taskFixture(store, {
      status: "paused", implementationStarted: true, verification,
      ...(approval && { deliveryPolicy: { evidenceRequired: true, approval } }),
      confirmedGoal: verification === "web" ? "Run the counter page" : "Deliver a readable verified file, not an application",
      criteria: [verification === "web" ? "Clicking the counter displays 1" : "The artifact contains the verified text"],
    })), new AbortController().signal);
    await writeFixturePlan(task.changeRoot!);
    await writeFile(join(task.changeRoot!, ".openspec.yaml"), "schema: spec-driven\n");
    const spec = join(task.changeRoot!, "specs", "artifact");
    await mkdir(spec, { recursive: true });
    await writeFile(join(spec, "spec.md"), "## ADDED Requirements\n\n### Requirement: Verified artifact\nThe artifact SHALL be usable.\n\n#### Scenario: Open the artifact\n- **WHEN** the user opens it\n- **THEN** its content is available\n");
    await writeFile(join(task.changeRoot!, "tasks.md"), "# Tasks\n\n- [x] Verify the artifact\n");
    await writeFile(join(task.worktree!, deliveryArtifact), "Verified artifact\n");
    if (verification === "web") await writeFile(join(task.worktree!, "fixture-server.cjs"), previewSource);
    await runtime.engineering.refresh(task.id);
    const runs = () => controlled.runs.filter(run => run.input.role === "taskLead" && run.input.taskId === task.id);
    const events = () => runs().map(run => JSON.parse(run.text).event);
    const waitStatus = async (status: Task["status"]) => waitFor(() => {
      const current = store.task(task.id);
      if (current.status === "failed" && status !== "failed") throw new Error(current.pauseReason ?? current.phase);
      return current.status === status && !runtime.scope(task.id).job;
    }, 20_000);
    return { runtime, config, store, controlled, project, base, task, runs, events, waitStatus, close };
  } catch (error) { await close(); throw error; }
}

async function verifyPhase(input: ControlledInput, signal: AbortSignal, phase: "candidate" | "integrated", web = false) {
  const { call, check, browser } = taskTools(input, signal);
  const result = await check(phase);
  expect(result).toMatchObject({ phase, exitCode: 0 });
  if (web) {
    expect(await call("start_preview", { command: previewCommand })).toMatchObject({ phase, url: expect.stringMatching(/^http:/) });
    expect(await browser()).toMatchObject({ phase, exitCode: 0 });
  }
  const evidence = [{ kind: "test", checkRef: result.id, title: "Artifact check", description: `Actual verification of the ${phase} artifact` }];
  return evidence;
}

async function submitCandidate(input: ControlledInput, signal: AbortSignal, web = false) {
  const { call, check } = taskTools(input, signal);
  expect(await check("source")).toMatchObject({ phase: "source", exitCode: 0 });
  expect(await call("prepare_delivery", integrationInput)).toMatchObject({ phase: "candidate", revision: expect.any(Number) });
  const draft = { summary: "Verified artifact", usage: `Open ${deliveryArtifact}`, limitations: [], unverified: [] };
  const evidence = await verifyPhase(input, signal, "candidate", web);
  await call("submit_delivery", { ...draft, evidence });
}

async function finishIntegrated(input: ControlledInput, signal: AbortSignal, web = false, explicit = false) {
  const { call } = taskTools(input, signal);
  const evidence = await verifyPhase(input, signal, "integrated", web);
  await call("submit_delivery", { evidence });
  if (explicit) await call("finish_task", { summary: "Verified by the team" });
}

function localFileBlock() {
  return new IntegrationBlocked(
    "INTEGRATION_APPLY_BLOCKED", "交付会触及用户正在编辑的文件",
    "在任务工作区准备兼容方案", "Please commit or stash your changes", "task-source",
  );
}

it("rejects malformed merge messages before stopping the preview and lets the lead correct them", async () => {
  const accepted = { message: `feat!: add ${"𠮷".repeat(46)}` };
  const f = await realDeliveryFixture(async (input, _text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    expect(input.tools.map(tool => tool.name)).not.toContain("integrate");
    const { call, check } = taskTools(input, signal);
    await expect(call("finish_task", { summary: "Not yet verified" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    for (const [params, error] of [
      [{}, "message"],
      [{ message: "Merge task branch" }, "首行须为"],
      [{ message: "fix(storage): " }, "首行须为"],
      [{ message: accepted.message + "𠮷" }, "最多 50 个字符"],
      [{ message: "fix(storage): prevent deadlock。" }, "末尾不得加句号"],
      [{ message: "fix(storage): prevent deadlock\nMissing blank line" }, "需要一个空行"],
    ] as const) {
      await expect(call("prepare_delivery", params)).rejects.toThrow(error);
    }
    expect(stop).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(await check("source")).toMatchObject({ exitCode: 0 });
    expect(await call("prepare_delivery", accepted)).toMatchObject({ phase: "candidate" });
    expect(await gitHead(f.project)).toBe(f.base);
    await expect(call("submit_delivery", { summary: "Empty", usage: "Open the artifact", limitations: [], unverified: [], evidence: [] })).rejects.toThrow();
    expect(f.store.currentDelivery(f.task.id)?.version).toBeNull();
    await expect(call("finish_task", { summary: "Candidate only" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    reached.resolve();
    await waitFor(() => signal.aborted);
    return "候选已准备";
  });
  const reached = gate();
  const stop = vi.spyOn(f.runtime.previews, "stop");
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await Promise.race([reached.promise, f.runtime.scope(f.task.id).job?.then(() => { throw new Error(f.store.task(f.task.id).pauseReason ?? "No candidate"); })]);
    expect(prepare).toHaveBeenCalledExactlyOnceWith(f.task.id, expect.any(AbortSignal), accepted.message);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "running", mergeSha: null, result: null });
    await f.runtime.pause(f.task.id);
  } finally { await f.close(); }
});

it("settles a rejected Task source check even when the lead never prepares delivery", async () => {
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected continuation on the foreign branch");
    expect(toolData(await invoke(input, "run_check", { name: "Sources", command: "exit 0" }, signal)))
      .toMatchObject({ blocked: true, code: "TASK_SOURCE_CHANGED" });
    await invoke(input, "report_progress", { summary: "等待核对任务的来源分支" }, signal);
    return "等待分支核对";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  const checkpoint = vi.spyOn(f.runtime.engineering, "checkpoint")
    .mockRejectedValue(new IntegrationBlocked("TASK_SOURCE_CHANGED", "任务工作区的来源已变化", "核对分支"));
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(checkpoint).toHaveBeenCalledTimes(1);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", phase: "交付受阻" });
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
  } finally { await f.close(); }
});

it("returns a scoped Main answer before Lead waits, without a restart", async () => {
  const requested = gate(), proceed = gate(), reviewed = gate();
  let request: unknown, questionId = "", answerId = "";
  const behavior: Behavior = async (input, text, signal) => {
    const event = JSON.parse(text);
    const { call } = taskTools(input, signal);
    if (input.role === "main") {
      if (event.event === "lead_request") {
        ({ questionId } = await call("ask_user", { kind: "text", question: "External acceptance?", decisionRequest: event.decisionRequest }));
        requested.resolve();
      }
    } else if (event.event === "task_start") {
      ({ decisionRequest: request } = await call("ask_main", { message: "Permit an external check?", requiresDecision: true, waitForDecision: false }));
      await proceed.promise;
      expect(await call("ask_main", { decisionRequest: request })).toMatchObject({ awaitingMain: false });
    } else if (event.event === "main_decision") {
      expect(event).toMatchObject({ decisionRequest: request, request: "Permit an external check?",
        question: { id: questionId, content: "External acceptance?" }, answer: { id: answerId, content: "No; local checks only" } });
      expect(await call("ask_main", { decisionRequest: request })).toMatchObject({ awaitingMain: false, delivered: true });
      reviewed.resolve();
      await waitFor(() => signal.aborted);
    }
    return "ok";
  };
  const f = await completionFixture(behavior, behavior);
  try {
    await f.runtime.resume(f.task.id);
    await requested.promise;
    f.store.patchTask(f.task.id, { phase: "Other work" });
    const origin = f.task.originMainSessionId;
    const input = { questionId, optionIds: [], text: "No; local checks only" };
    await expect(f.runtime.answer(f.store.createSession("Other").id, input)).rejects.toMatchObject({ code: "QUESTION_NOT_FOUND" });
    const result = await f.runtime.answer(origin, input);
    await expect(f.runtime.answer(origin, input)).rejects.toMatchObject({ code: "QUESTION_ANSWERED" });
    answerId = result.message.id;
    expect(result.message.replyToQuestionId).toBe(questionId);
    proceed.resolve();
    await reviewed.promise;
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead").map(run => JSON.parse(run.text).event))
      .toEqual(["task_start", "main_decision"]);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "running", result: null });
    const events = f.store.eventList(f.task.id).filter(event => event.data.decisionRequest);
    expect(events.map(event => event.data.event)).toEqual(["lead_request", "main_decision_recorded", "main_decision_delivered"]);
    expect(events[1]?.data).toMatchObject({ mainSessionId: origin, questionId, answerId });
    expect(events[2]?.data).toMatchObject({ answerId });
  } finally { proceed.resolve(); await f.close(); }
});

it.each(["save", "reject", "store failure", "pause", "delete", "goal", "finish", "failed"])(
  "keeps a scoped Main answer in flight across the Lead idle boundary (%s)", async outcome => {
    const requested = gate(), proceed = gate(), leadIdle = gate(), acquiring = gate(), release = gate(), reviewed = gate();
    let questionId = "", leadTurns = 0;
    const f = await completionFixture(async (input, text, signal) => {
      if (++leadTurns === 1) {
        await invoke(input, "ask_main", { message: "May the test use the network?", requiresDecision: true }, signal);
        await proceed.promise;
        leadIdle.resolve();
      } else {
        expect(JSON.parse(text)).toMatchObject({ event: "main_decision", answer: { content: "Only via the test endpoint", optionIds: ["limited"] } });
        reviewed.resolve();
        await waitFor(() => signal.aborted);
      }
      return "ready";
    }, async (input, text, signal) => {
      const event = JSON.parse(text);
      if (event.event === "lead_request") {
        ({ questionId } = await taskTools(input, signal).call("ask_user", { kind: "single", question: "May the test use the network?",
          options: [{ id: "limited", label: "Only via the test endpoint" }, { id: "deny", label: "No" }], decisionRequest: event.decisionRequest }));
        requested.resolve();
      }
      return "received";
    });
    try {
      await f.runtime.resume(f.task.id);
      await requested.promise;
      const origin = f.task.originMainSessionId;
      const runtime = f.runtime as unknown as { acquireMain: Runtime["acquireMain"] };
      const original = runtime.acquireMain;
      const acquire = vi.spyOn(runtime, "acquireMain");
      acquire.mockImplementationOnce(async (...args) => {
        acquiring.resolve();
        await release.promise;
        if (outcome === "reject") throw new Error("Model unavailable");
        return original.apply(f.runtime, args);
      });
      if (outcome === "store failure") vi.spyOn(f.store, "answerQuestion").mockImplementationOnce(() => { throw new Error("Cannot save answer"); });
      const answer = f.runtime.answer(origin, { questionId, optionIds: ["limited"], text: "" });
      const result = answer.catch(error => error);
      await acquiring.promise;
      proceed.resolve();
      await leadIdle.promise;
      await waitFor(() => !!f.runtime.scope(f.task.id).wake);
      expect(f.store.task(f.task.id).status).toBe("running");
      if (outcome === "pause") await f.runtime.pause(f.task.id);
      if (outcome === "delete") await f.runtime.deleteTask(f.task.id);
      const status = { goal: "failed", finish: "completed", failed: "failed" }[outcome] as Task["status"] | undefined;
      if (status) {
        f.store.patchTask(f.task.id, { status, ...(outcome === "goal" ? { goalRevision: 2 } : {}) });
        f.runtime.scope(f.task.id).wake?.();
      }
      release.resolve();
      const error = outcome === "reject" ? "Model unavailable" : outcome === "store failure" ? "Cannot save answer" : undefined;
      if (error) expect(await result).toMatchObject({ message: error });
      else expect(await result).toMatchObject({ accepted: true });
      if (outcome === "save") await reviewed.promise;
      else await f.runtime.scope(f.task.id).job;
      expect(leadTurns).toBe(outcome === "save" ? 2 : 1);
      expect(f.store.task(f.task.id)).toMatchObject({ status: status ?? (outcome === "pause" || outcome === "delete" ? "paused" : error ? "failed" : "running"), result: null });
      if (outcome === "delete") expect(f.store.task(f.task.id).deletedAt).not.toBeNull();
      expect(f.store.eventList(f.task.id).filter(event => event.data.event === "main_decision_delivered")).toHaveLength(outcome === "save" ? 1 : 0);
      if (error) {
        expect(f.store.session(origin).pendingQuestionId).toBe(questionId);
        expect(f.store.answerForQuestion(questionId)).toBeUndefined();
      }
      else expect(f.store.answerForQuestion(questionId)?.content).toBe("Only via the test endpoint");
    } finally { proceed.resolve(); release.resolve(); await f.close(); }
  },
);

it("rejects unrelated and stale bindings for a scoped Main answer", async () => {
  const detected = gate(), proceed = gate(), queried = gate();
  let ref!: { taskId: string; goalRevision: number; requestId: string };
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event === "task_start") {
      const { call } = taskTools(input, signal);
      expect(await call("ask_main", { message: "FYI only", waitForDecision: false })).toEqual({ forwarded: true });
      ({ decisionRequest: ref } = await call("ask_main", { message: "Ask specifically about validation", requiresDecision: true, waitForDecision: false }));
      detected.resolve();
      await proceed.promise;
      await expect(call("ask_main", { decisionRequest: { ...ref, taskId: "T-other" } })).rejects.toMatchObject({ code: "MAIN_REQUEST_NOT_ACTIVE" });
      expect(await call("ask_main", { decisionRequest: ref, waitForDecision: false })).toEqual({ decisionRequest: ref, delivered: false, awaitingMain: false });
      await call("ask_main", { decisionRequest: ref });
      queried.resolve();
    }
    return "done";
  }, async (input, text, signal) => {
    if (text === "ordinary question" || text === "other Main") {
      if (text === "ordinary question") await invoke(input, "ask_user", { kind: "text", question: "Unrelated" }, signal);
    }
    return "received";
  });
  try {
    const origin = f.task.originMainSessionId, other = f.store.createSession("Other Main").id;
    await f.runtime.send(origin, "ordinary question");
    await f.runtime.send(other, "other Main");
    await waitFor(() => !!f.store.session(origin).pendingQuestionId && f.controlled.runs.some(run => run.input.sessionId === other));
    const ordinary = f.store.session(origin).pendingQuestionId!;
    await f.runtime.resume(f.task.id);
    await detected.promise;
    const mainInput = (id: string) => f.controlled.runs.find(run => run.input.sessionId === id)!.input;
    const ask = (id: string, decisionRequest: typeof ref) => invoke(mainInput(id), "ask_user", { kind: "text", question: "Bound", decisionRequest });
    await expect(ask(origin, ref)).rejects.toMatchObject({ code: "MAIN_REQUEST_NOT_BINDABLE" });
    expect(f.store.session(origin).pendingQuestionId).toBe(ordinary);
    expect(f.controlled.runs.filter(run => run.input.sessionId === origin)).toHaveLength(1);
    await f.runtime.answer(origin, { questionId: ordinary, optionIds: [], text: "Yes to this unrelated question" });
    await expect(ask(other, ref)).rejects.toMatchObject({ code: "MAIN_REQUEST_NOT_BINDABLE" });
    for (const bad of [{ ...ref, taskId: "T-other" }, { ...ref, goalRevision: ref.goalRevision + 1 }, { ...ref, requestId: "DR-deadbeef" }])
      await expect(ask(origin, bad)).rejects.toMatchObject({ code: "MAIN_REQUEST_NOT_BINDABLE" });
    expect(toolData(await invoke(mainInput(origin), "get_task", { taskId: f.task.id }))).toMatchObject({ decisionRequests: [{ decisionRequest: ref }] });
    expect(toolData(await invoke(mainInput(other), "get_task", { taskId: f.task.id }))).not.toHaveProperty("decisionRequests");
    proceed.resolve();
    await queried.promise;
    await f.runtime.scope(f.task.id).job;
    await expect(ask(origin, ref)).rejects.toMatchObject({ code: "MAIN_REQUEST_NOT_BINDABLE" });
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", phase: "等待 Main 事项答复" });
    expect(f.store.eventList(f.task.id).filter(event => event.data.event === "main_decision_recorded")).toEqual([]);
  } finally { proceed.resolve(); await f.close(); }
});

it("consumes a scoped Main answer and a concurrently released Worker result once each", async () => {
  const requested = gate(), letLeadIdle = gate(), settleWorker = gate();
  let questionId = "", answerEvents = 0, workerEvents = 0;
  const f = await realDeliveryFixture(async (input, text, signal) => {
    const event = JSON.parse(text);
    const { call } = taskTools(input, signal);
    if (input.role === "main") {
      if (event.event === "lead_request") {
        ({ questionId } = await call("ask_user", { kind: "text", question: "Network permission?", decisionRequest: event.decisionRequest }));
        requested.resolve();
      }
    } else if (input.role === "worker") {
      await settleWorker.promise;
      await writeFile(join(input.cwd, deliveryArtifact), "Verified artifact — Worker\n");
      return '{"status":"completed","summary":"Repaired artifact"}';
    } else if (event.event === "task_start") {
      await call("delegate_worker", { workItems: [workItem("repair", [deliveryArtifact])] });
      await call("ask_main", { message: "May we use an external network?", requiresDecision: true });
      await letLeadIdle.promise;
    } else if (event.event === "main_decision") {
      ++answerEvents;
      expect(event.answer.content).toBe("No network");
    } else if (event.event === "task_continue") {
      ++workerEvents;
      expect(event.workerSettlements).toEqual([expect.objectContaining({ workItemId: "repair", status: "completed" })]);
      await submitCandidate(input, signal);
    } else if (event.event === "delivery_synchronized") await finishIntegrated(input, signal);
    return "done";
  }, "non_application", "auto");
  try {
    await f.runtime.resume(f.task.id);
    await requested.promise;
    await waitFor(() => f.store.currentActiveWorkers().length === 1);
    await f.runtime.answer(f.task.originMainSessionId, { questionId, optionIds: [], text: "No network" });
    settleWorker.resolve();
    await f.runtime.scope(f.task.id).workerJobs.drain();
    letLeadIdle.resolve();
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "main_decision", "task_continue", "delivery_synchronized"]);
    expect([answerEvents, workerEvents]).toEqual([1, 1]);
    expect(f.store.currentDelivery(f.task.id)?.version?.decision).toMatchObject({ source: "policy", kind: "approved" });
    expect(await readFile(join(f.project, deliveryArtifact), "utf8")).toBe("Verified artifact — Worker\n");
  } finally { letLeadIdle.resolve(); settleWorker.resolve(); await f.close(); }
});

it("delivers one scoped test permission while requiring fresh evidence for a replacement candidate", async () => {
  const requested = gate(), answered = gate();
  const purpose = "Use the dedicated fixture endpoint only for isolated acceptance and replacement-candidate rechecks on this Task";
  const permission = `Allow: ${purpose}`;
  let questionId = "", previousCheck = "";
  const f = await realDeliveryFixture(async (input, text, signal) => {
    const event = JSON.parse(text);
    const { call, check } = taskTools(input, signal);
    if (input.role === "main") {
      expect(event.event).toBe("lead_request");
      expect(event.message).toBe(purpose);
      ({ questionId } = await call("ask_user", { kind: "text", question: purpose, decisionRequest: event.decisionRequest }));
      requested.resolve();
    } else if (input.role === "worker") {
      await writeFile(join(input.cwd, deliveryArtifact), "Verified artifact — repaired\n");
      return '{"status":"completed","summary":"Repaired the acceptance artifact"}';
    } else if (event.event === "task_start") {
      await call("ask_main", { message: purpose, requiresDecision: true, waitForDecision: false });
      await answered.promise;
    } else if (event.event === "main_decision") {
      expect(event).toMatchObject({ request: purpose, question: { id: questionId }, answer: { content: permission } });
      await submitCandidate(input, signal);
      previousCheck = f.store.checks(f.task.id).find(item => item.phase === "candidate")!.id;
    } else if (event.event === "delivery_synchronized" && event.revision === 1) {
      expect(await check("integrated", "exit 7")).toMatchObject({ exitCode: 7 });
      await call("delegate_worker", { workItems: [workItem("repair", [deliveryArtifact])] });
    } else if (event.event === "task_continue") {
      expect(await check("source")).toMatchObject({ exitCode: 0 });
      expect(await call("prepare_delivery", integrationInput)).toMatchObject({ phase: "candidate", revision: 2 });
      const submit = (checkRef: string) => call("submit_delivery", { summary: "Replacement artifact", usage: `Open ${deliveryArtifact}`,
        limitations: [], unverified: [], evidence: [{ kind: "test", checkRef, title: "Acceptance", description: "Offline fixture check" }] });
      // There is no endpoint request here. Run the same local fixture command
      // for both candidates so that only the new version changes the evidence.
      await expect(submit(previousCheck)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
      expect(f.store.currentDelivery(f.task.id)?.version).toBeNull();
      const current = await check("candidate");
      expect(current).toMatchObject({ phase: "candidate", exitCode: 0 });
      expect(await submit(current.id)).toMatchObject({ revision: 2, evidenceCount: 1 });
    } else if (event.event === "delivery_synchronized" && event.revision === 2) await finishIntegrated(input, signal);
    else throw new Error(`Unexpected Task event: ${event.event}`);
    return "Reviewed";
  }, "non_application", "auto");
  try {
    await f.runtime.resume(f.task.id);
    await requested.promise;
    const origin = f.task.originMainSessionId;
    const input = { questionId, optionIds: [], text: permission };
    const reply = await f.runtime.answer(origin, input);
    await expect(f.runtime.answer(origin, input)).rejects.toMatchObject({ code: "QUESTION_ANSWERED" });
    answered.resolve();
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "main_decision", "delivery_synchronized", "task_continue", "delivery_synchronized"]);
    const decisions = f.store.eventList(f.task.id).filter(event => event.data.decisionRequest);
    expect(decisions.map(event => event.data.event)).toEqual(["lead_request", "main_decision_recorded", "main_decision_delivered"]);
    expect(decisions.slice(1).map(event => event.data.answerId)).toEqual([reply.message.id, reply.message.id]);
    const candidates = f.store.checks(f.task.id).filter(item => item.phase === "candidate");
    expect(candidates.map(item => item.deliveryRevision)).toEqual([1, 2]);
    expect(candidates.map(item => item.command)).toEqual([artifactTest, artifactTest]);
    expect(candidates[1]!.codeSha).not.toBe(candidates[0]!.codeSha);
    expect(f.store.deliveryVersion(f.task.id, 1)).toMatchObject({ phase: "blocked", decision: { kind: "approved", source: "policy" },
      evidence: [{ phase: "candidate", check: { checkRef: previousCheck } }] });
    const formal = f.store.checks(f.task.id).find(item => item.phase === "integrated" && item.deliveryRevision === 2)!;
    expect(f.store.deliveryVersion(f.task.id, 2)).toMatchObject({ phase: "completed", decision: { kind: "approved", source: "policy" },
      evidence: [{ phase: "candidate", check: { checkRef: candidates[1]!.id } }, { phase: "integrated", check: { checkRef: formal.id } }] });
  } finally { answered.resolve(); await f.close(); }
});

it("does not treat a scoped Main answer during manual review as approval", async () => {
  const requested = gate(), submit = gate();
  let questionId = "";
  const f = await realDeliveryFixture(async (input, text, signal) => {
    const event = JSON.parse(text);
    if (input.role === "main") {
      if (event.event === "lead_request") {
        ({ questionId } = await taskTools(input, signal).call("ask_user", { kind: "text", question: "Optional external review?", decisionRequest: event.decisionRequest }));
        requested.resolve();
      }
    } else if (event.event === "task_start") {
      await invoke(input, "ask_main", { message: "Optional external review", requiresDecision: true, waitForDecision: false }, signal);
      await submit.promise;
      await submitCandidate(input, signal);
    }
    return "done";
  }, "non_application", "human");
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await requested.promise;
    submit.resolve();
    await f.waitStatus("pending_review");
    await f.runtime.answer(f.task.originMainSessionId, { questionId, optionIds: [], text: "Yes, optional review only" });
    expect(f.store.task(f.task.id)).toMatchObject({ status: "pending_review", mergeSha: null, result: null });
    expect(f.store.currentDelivery(f.task.id)?.version).toMatchObject({ phase: "pending_review", decision: null });
    expect(f.store.eventList(f.task.id).filter(event => event.data.event === "main_decision_recorded")).toEqual([]);
    expect(f.events()).toEqual(["task_start"]);
    expect(apply).not.toHaveBeenCalled();
    expect(await gitHead(f.project)).toBe(f.base);
  } finally { submit.resolve(); await f.close(); }
});

it.each([
  { busy: false, custom: false }, { busy: false, custom: true },
  { busy: true, custom: false }, { busy: true, custom: true },
])("projects both lead_request snapshots for the receiving Main (busy: $busy, custom: $custom)", async ({ busy, custom }) => {
  const root = await tempDir(), data = await tempDir(), config = testConfig(root, data, 4310);
  const settings = await loadSettings(config);
  settings.roles.main.harness = custom ? "./legacy" : undefined;
  settings.roles.taskLead.harness = custom ? undefined : "./legacy";
  await writeFile(config.settingsFile, JSON.stringify(settings));
  const store = new Store(":memory:"), release = gate();
  const info = "另开 Task 的建议：导出核验结果", decision = "是否允许替换？\n请明确范围。";
  let atForward!: ReturnType<Runtime["readScope"]>;
  const controlled = controlledFactory(config, store, async (input, text, signal) => {
    if (input.role === "main") {
      if (text === "先处理原问题") await release.promise;
      return "收到";
    }
    const { call } = taskTools(input, signal);
    atForward = runtime.readScope(input.taskId!);
    expect(await call("ask_main", { message: info, waitForDecision: false })).toEqual({ forwarded: true });
    await call("report_progress", { summary: "准备确认授权" });
    expect(await call("ask_main", { message: decision })).toEqual({ awaitingMain: true, request: decision });
    return "等待确认";
  });
  const runtime = new Runtime(config, store, controlled.factory);
  try {
    const task = store.insertTask(taskFixture(store, {
      status: "paused", worktree: root, changeRoot: join(root, "change"), goalRevision: 3,
    }));
    const main = task.originMainSessionId, session = store.createSession(task.title, task.id);
    store.createSession("另一场讨论");
    for (let i = 0; i < 12; i++) {
      store.putExecution({
        id: newId("W"), sessionId: session.id, taskId: task.id, role: "worker", name: `模块 ${i}`,
        model: "fixture/controlled", thinkingLevel: "low", status: "completed", assignment: `核对模块 ${i}`,
        result: `检查 src/module-${i}.ts\n` + `模块 ${i}：已核对边界条件，原有行为保持不变。\n`.repeat(80),
        createdAt: now(), updatedAt: now(),
      });
      store.check({
        id: newId("check"), taskId: task.id, name: `模块 ${i}`, kind: "test", command: `node --test module-${i}.test.js`,
        codeSha: "current", goalRevision: task.goalRevision, exitCode: 0, createdAt: now(),
        output: `PASS module-${i}.test.js: keeps the existing behavior\n`.repeat(50),
      });
    }
    if (busy) {
      await runtime.send(main, "先处理原问题");
      await waitFor(() => controlled.runs.length === 1);
      // A settings edit cannot switch the Harness of an in-flight Main.
      settings.roles.main.harness = custom ? undefined : "./later";
      await writeFile(config.settingsFile, JSON.stringify(settings));
    }
    await runtime.resume(task.id);
    await runtime.scope(task.id).job;
    const atDecision = runtime.readScope(task.id);
    expect(atDecision.task).toMatchObject({ status: "failed", phase: "等待 Main 决定", pauseReason: decision });
    if (busy) {
      await waitFor(() => runtime.mainLayer.agents.get(main)?.actor?.sdk.pendingMessageCount === 2);
      release.resolve();
    }
    const received = () => controlled.runs.filter(run => run.input.role === "main" && run.text !== "先处理原问题");
    await waitFor(() => received().length === 2);
    const [forwarded, waiting] = received();
    expect(forwarded!.input).toBe(waiting!.input);
    expect(forwarded!.input).toMatchObject({ sessionId: main, taskId: null });
    expect(store.messages(main).filter(m => m.role === "user").map(m => m.content)).toEqual(busy ? ["先处理原问题"] : []);
    for (const [run, message, scope] of [[forwarded!, info, atForward], [waiting!, decision, atDecision]] as const) {
      const { results, checks, ...facts } = scope;
      const original = JSON.stringify({ event: "lead_request", scope, message });
      expect(results).toHaveLength(12);
      expect(checks).toHaveLength(12);
      console.info(`lead_request ${scope.task.status}: ${original.length} -> ${run.text.length} characters`);
      if (custom) expect(run.text).toBe(original);
      else {
        expect(run.text).toBe(JSON.stringify({ event: "lead_request", scope: facts, message }));
        expect(run.text.length).toBeLessThan(original.length);
      }
    }
    const details = toolData<typeof atDecision>(await invoke(waiting!.input, "get_task", { taskId: task.id }));
    expect(details.results).toEqual(atDecision.results);
    expect(details.checks).toEqual(atDecision.checks);
    await expect(invoke(waiting!.input, "resume_task", { taskId: task.id, decision: "允许" }))
      .rejects.toMatchObject({ code: "USER_INPUT_REQUIRED" });
  } finally {
    release.resolve();
    await runtime.close();
    store.close();
    await Promise.all([root, data].map(path => rm(path, { recursive: true, force: true })));
  }
});

it.each(["resume", "decision"])("settles a Main decision request without integrating and gives %s one recheck", async handoff => {
  const request = "请确认是否授权替换项目现有内容", decision = "先保留本地改动，按兼容方案继续";
  let starts = 0, peerId = "";
  const f = await completionFixture(async (input, text, signal) => {
    if (input.taskId === peerId) {
      await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
      return "";
    }
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected task_continue while waiting for Main");
    if (++starts === 1) {
      await invoke(input, "ask_main", { message: request }, signal);
      await invoke(input, "ask_main", { message: request }, signal);
    } else {
      await invoke(input, "read_scope", {}, signal);
    }
    await invoke(input, "report_progress", { summary: "仍在等待授权" }, signal);
    return "等待 Main 决定";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
  const mainEvents = () => f.controlled.runs.filter(run => run.input.role === "main")
    .map(run => JSON.parse(run.text)).filter(event => event.scope.task.id === f.task.id);
  const leadEvents = () => f.controlled.runs.filter(run => run.input.role === "taskLead" && run.input.taskId === f.task.id)
    .map(run => JSON.parse(run.text).event);
  try {
    const next = taskFixture(f.store, { status: "paused", worktree: f.config.project, changeRoot: join(f.config.project, "next") });
    peerId = next.id;
    f.store.insertTask(next);
    await f.runtime.resume(peerId);
    await waitFor(() => f.controlled.runs.some(run => run.input.taskId === peerId));
    await f.runtime.resume(f.task.id);
    await waitFor(() => mainEvents().length > 0);
    expect(leadEvents()).toEqual(["task_start"]);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: expect.stringContaining(request) });
    expect(mainEvents().map(event => [event.event, event.message])).toEqual([["lead_request", request]]);

    if (handoff === "decision") {
      const main = f.controlled.inputs.find(input => input.role === "main")!;
      await waitFor(() => now() > f.store.task(f.task.id).updatedAt);
      f.store.message(f.task.originMainSessionId, "user", decision);
      await invoke(main, "resume_task", { taskId: f.task.id, decision });
    } else await f.runtime.resume(f.task.id);
    expect(f.store.task(peerId).status).toBe("running");
    await waitFor(() => f.store.task(f.task.id).status === "failed");
    await f.runtime.scope(f.task.id).job;
    expect(leadEvents()).toEqual(["task_start", "task_start"]);
    const restart = f.controlled.runs.findLast(run => run.input.taskId === f.task.id && run.input.role === "taskLead")!;
    const prompt = JSON.parse(restart.text);
    expect(prompt.mainDecision).toEqual(handoff === "decision" ? { request, decision } : { request });
    expect(prompt.scope.checks.map((check: { checkId: string }) => check.checkId)).toEqual(f.store.checks(f.task.id).map(c => c.id));
    expect(mainEvents().map(event => event.event)).toEqual(["lead_request"]);
    expect(f.store.task(f.task.id).pauseReason).toContain(request);
    expect(prepare).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it("resumes only synchronization after a real apply when the Task index is locked, without disturbing another lead", async () => {
  let peerId = "", lock = "";
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    if (input.taskId === peerId) { await waitFor(() => signal.aborted); return ""; }
    if (JSON.parse(text).delivery?.event === "delivery_synchronized") await finishIntegrated(input, signal);
    else await submitCandidate(input, signal);
    return "已记录实际结果";
  });
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  const sync = f.runtime.engineering.syncPreparedDelivery.bind(f.runtime.engineering);
  const syncSpy = vi.spyOn(f.runtime.engineering, "syncPreparedDelivery").mockImplementation(async (...args) => {
    if (!lock) {
      lock = (await exec("git", ["rev-parse", "--path-format=absolute", "--git-path", "index.lock"], { cwd: f.task.worktree! })).stdout.trim();
      await writeFile(lock, "external lock\n", { flag: "wx" });
    }
    return sync(...args);
  });
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("failed");
    const before = f.store.task(f.task.id);
    const applied = await gitHead(f.project);
    expect(before).toMatchObject({ phase: "已合并，交付受阻", mergeSha: applied, result: null, pauseReason: expect.stringMatching(/索引锁|index\.lock/) });
    expect(applied).not.toBe(f.base);
    expect(f.store.currentDelivery(f.task.id)?.version).toMatchObject({ phase: "blocked", application: { status: "applied" } });
    expect(f.store.checks(f.task.id).some(check => check.phase === "integrated")).toBe(false);
    expect(f.events()).toEqual(["task_start"]);
    const peer = f.store.insertTask(taskFixture(f.store, { status: "paused", worktree: f.project, changeRoot: join(f.project, "peer") }));
    peerId = peer.id;
    await f.runtime.resume(peerId);
    await waitFor(() => f.controlled.runs.some(run => run.input.taskId === peerId));
    await f.runtime.resume(f.task.id);
    await f.waitStatus("failed");
    expect(f.store.task(f.task.id)).toMatchObject({ phase: before.phase, pauseReason: before.pauseReason, result: null });
    expect(f.events()).toEqual(["task_start"]);
    expect(apply).toHaveBeenCalledTimes(1);
    await rm(lock);
    await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    expect(f.store.task(peerId).status).toBe("running");
    expect(syncSpy).toHaveBeenCalledTimes(3);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(await gitHead(f.project)).toBe(applied);
    expect(f.store.task(f.task.id).result).toMatchObject({ mergeSha: applied, deliveryRevision: 1 });
  } finally { await f.close(); }
});

it("keeps a Main wait after explicitly repeating the same successful check on the same revision", async () => {
  const request = "请 Main 确认替换范围", command = "git diff --quiet --exit-code";
  let starts = 0;
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event !== "task_start") throw new Error("Unchanged evidence triggered task_continue");
    await invoke(input, "run_check", { name: "核对文件状态", command }, signal);
    if (++starts === 1) await invoke(input, "ask_main", { message: request }, signal);
    await invoke(input, "report_progress", { summary: "仍在等待原决定" }, signal);
    return "等待决定";
  });
  await exec("git", ["init", "--quiet"], { cwd: f.config.project });
  f.store.patchTask(f.task.id, { mergeSha: null });
  vi.spyOn(f.runtime.engineering, "checkpoint").mockResolvedValue("current");
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: request });

    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    const checks = f.store.checks(f.task.id).filter(check => check.command === command);
    expect(checks.map(({ phase, goalRevision, codeSha, exitCode }) => [phase, goalRevision, codeSha, exitCode]))
      .toEqual([["source", 1, "current", 0], ["source", 1, "current", 0]]);
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead").map(run => JSON.parse(run.text).event))
      .toEqual(["task_start", "task_start"]);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: request });
    expect(prepare).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it("gives a resumed Main wait one follow-up for new evidence and stops after a progress-only turn", async () => {
  const request = "等待 Main 确认修改范围";
  let starts = 0, followups = 0;
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event === "task_start") {
      if (++starts === 1) await invoke(input, "ask_main", { message: request }, signal);
      else await invoke(input, "run_check", { name: "新增的环境验证", command: "test -d ." }, signal);
    } else if (++followups > 1) throw new Error("A progress report started another turn");
    await invoke(input, "report_progress", { summary: "仍在等原决定" }, signal);
    return "已核对当前环境";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  vi.spyOn(f.runtime.engineering, "checkpoint").mockResolvedValue("current");
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(f.store.checks(f.task.id).filter(check => check.command === "test -d ."))
      .toEqual([expect.objectContaining({ goalRevision: 1, codeSha: "current", exitCode: 0 })]);
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead").map(run => JSON.parse(run.text).event))
      .toEqual(["task_start", "task_start", "task_continue"]);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: request });
  } finally { await f.close(); }
});

it("preserves a saved legacy integration wait without reapplying an unmerged Task", async () => {
  const reason = "项目已合入，Task 的索引锁占用中\n下一步：待 Git 释放锁后同步";
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected retry of the saved blocker");
    const scope = await invoke(input, "read_scope", {}, signal);
    expect(text + JSON.stringify(scope.content)).toContain("索引锁占用中");
    return "仍在等待";
  });
  f.store.patchTask(f.task.id, { status: "failed", phase: "交付受阻", pauseReason: reason });
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(f.controlled.runs.map(run => run.input.role)).toEqual(["taskLead"]);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", phase: "交付受阻", pauseReason: reason });
    expect(apply).not.toHaveBeenCalled();
    expect(f.store.currentDelivery(f.task.id)).toBeUndefined();
    expect(f.store.task(f.task.id).result).toBeNull();
  } finally { await f.close(); }
});

it("recognizes an applied pre-versioning Task on resume without merging again or inventing approval", async () => {
  const f = await realDeliveryFixture(async () => "Notified");
  try {
    const applied = await gitHead(f.project);
    f.store.patchTask(f.task.id, { status: "failed", phase: "交付受阻", pauseReason: "旧版复验未完成", commitSha: applied, mergeSha: applied });
    const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
    const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
    await expect(f.runtime.resume(f.task.id)).resolves.toMatchObject({ accepted: true });
    await f.waitStatus("failed");
    expect(f.store.task(f.task.id)).toMatchObject({ mergeSha: applied, result: null, pauseReason: expect.stringContaining("旧版") });
    expect(await gitHead(f.project)).toBe(applied);
    expect(prepare).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(f.store.deliveryList(f.task.id).versions).toEqual([]);
  } finally { await f.close(); }
});

it("continues authorized work after an informational Main request", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    switch (JSON.parse(text).event) {
      case "task_start": await invoke(input, "ask_main", { message: "建议后续另开 Task 支持导出", waitForDecision: false }, signal); break;
      case "task_continue": await submitCandidate(input, signal); break;
      case "delivery_synchronized": await finishIntegrated(input, signal); break;
      default: throw new Error(`Unexpected Task event: ${text}`);
    }
    return "已完成当前可推进的工作";
  });
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    expect(apply).toHaveBeenCalledTimes(1);
    expect(f.events()).toEqual(["task_start", "task_continue", "delivery_synchronized"]);
  } finally { await f.close(); }
});

it.each(["decision", "worker"])("continues the waiting Task after a %s handoff", async handoff => {
  const request = "请决定如何处理现有文件";
  const decision = "保留现有文件并采用兼容实现";
  let starts = 0;
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role === "worker") return "已完成授权的兼容性核对";
    if (input.role !== "taskLead") return "Notified";
    const event = JSON.parse(text);
    if (event.event === "task_start") {
      if (++starts === 1) await invoke(input, "ask_main", { message: request }, signal);
      else if (handoff === "decision") {
        expect(event.mainDecision).toMatchObject({ request, decision });
        expect(await taskTools(input, signal).check("source")).toMatchObject({ exitCode: 0 });
      }
      else await invoke(input, "delegate_worker", {
        name: "Review", objective: "Complete the assigned work", assignment: "核对已获授权的兼容实现", thinkingLevel: "low",
      }, signal);
    } else if (event.event === "task_continue") {
      if (starts < 2) throw new Error("Unexpected continuation before resume");
      expect(event.mainDecision).toBeUndefined();
      await submitCandidate(input, signal);
    } else if (event.event === "delivery_synchronized") await finishIntegrated(input, signal);
    else throw new Error(`Unexpected Task event: ${event.event}`);
    return "已记录实际进度";
  });
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: expect.stringContaining(request) });
    if (handoff === "decision") {
      await waitFor(() => f.controlled.inputs.some(input => input.role === "main"));
      const main = f.controlled.inputs.find(input => input.role === "main")!;
      const reply = { taskId: f.task.id, decision };
      await expect(invoke(main, "resume_task", reply)).rejects.toMatchObject({ code: "USER_INPUT_REQUIRED" });
      await waitFor(() => now() > f.store.task(f.task.id).updatedAt);
      f.store.message(f.task.originMainSessionId, "user", decision);
      await invoke(main, "resume_task", reply);
    } else await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    expect(apply).toHaveBeenCalledTimes(1);
    expect(f.events()).toEqual(["task_start", "task_start", "task_continue", "delivery_synchronized"]);
  } finally { await f.close(); }
});

it("drains a Worker already doing authorized work before settling a Main decision request", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const f = await completionFixture(async (input, text, signal) => {
    if (input.role === "worker") { await gate; return "已核对现有状态，仍需授权"; }
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected automatic retry");
    void invoke(input, "delegate_worker", {
      name: "Review", objective: "Complete the assigned work", assignment: "在已授权范围内核对当前文件", thinkingLevel: "low",
    }, signal).catch(() => {});
    await waitFor(() => f.controlled.runs.some(run => run.input.role === "worker"));
    await invoke(input, "ask_main", { message: "请确认后续的替换授权" }, signal);
    return "已提交授权请求";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => f.store.executions(f.task.id).some(e => e.role === "taskLead" && e.status === "completed") ||
      f.store.task(f.task.id).status === "failed");
    expect(f.store.task(f.task.id).status).toBe("running");
    release();
    await f.runtime.scope(f.task.id).job;
    expect(f.store.executions(f.task.id)).toContainEqual(expect.objectContaining({
      role: "worker", result: "已核对现有状态，仍需授权", status: "completed",
    }));
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: expect.stringContaining("替换授权") });
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
  } finally { release(); await f.close(); }
});

it.each([false, true])("reports a block once and settles without another attempt (lead forwarded: %s)", async forwarded => {
  const f = await completionFixture(async (input, _text, signal) => {
    const first = await invoke(input, "prepare_delivery", integrationInput, signal);
    const repeated = await invoke(input, "prepare_delivery", integrationInput, signal);
    expect(first).toEqual(repeated);
    expect(first.content[0]).toMatchObject({ text: expect.stringContaining("INTEGRATION_APPLY_BLOCKED") });
    await invoke(input, "report_progress", { summary: "我会在任务工作区验证兼容版本" }, signal);
    if (forwarded) {
      for (let i = 0; i < 2; i++)
        await invoke(input, "ask_main", { message: "我会在任务工作区验证兼容版本" }, signal);
    }
    return "交付受阻";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery").mockRejectedValue(localFileBlock());
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => f.store.task(f.task.id).status === "failed");
    await f.runtime.scope(f.task.id).job;
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
    expect(f.store.task(f.task.id)).toMatchObject({
      phase: forwarded ? "等待 Main 决定" : "交付受阻", pauseReason: expect.stringContaining("我会在任务工作区验证兼容版本"),
      mergeSha: null, result: null,
    });
    expect(f.store.task(f.task.id).pauseReason).not.toContain("commit or stash");
    await waitFor(() => f.controlled.runs.some(run => run.input.role === "main"));
    const notifications = f.controlled.runs.filter(run => run.input.role === "main").map(run => JSON.parse(run.text));
    expect(notifications.map(item => item.event)).toEqual([forwarded ? "lead_request" : "task_failed"]);
    expect(notifications[0].scope.integrationBlock).toMatchObject({
      code: "INTEGRATION_APPLY_BLOCKED", reason: localFileBlock().message, nextStep: "我会在任务工作区验证兼容版本",
    });
    if (!forwarded) {
      expect(notifications[0].scope.results).toEqual([]);
      expect(notifications[0].scope.checks).toEqual(f.store.checks(f.task.id));
    }
  } finally { await f.close(); }
});

it("reports a project binding blocker in the origin Main once and ends the TaskLead turn", async () => {
  const reason = "请确认项目路径";
  const f = await completionFixture(async (input, _text, signal) => {
    const result = await taskTools(input, signal).call("prepare_delivery", integrationInput);
    expect(result).toMatchObject({ blocked: true, code: "PROJECT_ROOT", reason });
    return "等待核对项目路径";
  });
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery")
    .mockRejectedValue(new IntegrationBlocked("PROJECT_ROOT", reason, "核对项目绑定"));
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", pauseReason: expect.stringContaining(reason) });
    await waitFor(() => f.controlled.runs.some(run => run.input.role === "main"));
    const notifications = f.controlled.runs.filter(run => run.input.role === "main");
    expect(notifications.map(run => [run.input.sessionId, JSON.parse(run.text).event, JSON.parse(run.text).error]))
      .toEqual([[f.task.originMainSessionId, "task_failed", reason]]);
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
  } finally { await f.close(); }
});

it.each(["preview stop", "protected apply"])("settles an unexpected %s failure once while another lead keeps running", async stage => {
  let peerId = "";
  const web = stage === "preview stop";
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    if (input.taskId === peerId) { await waitFor(() => signal.aborted); return ""; }
    expect(JSON.parse(text).event).toBe("task_start");
    await submitCandidate(input, signal, web);
    return "交付结果待核对";
  }, web ? "web" : "non_application");
  const stop = vi.spyOn(f.runtime.previews, "stop");
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  const error = new Error("unrecognized failure");
  if (web) stop.mockRejectedValueOnce(error);
  else apply.mockRejectedValueOnce(error);
  try {
    const peer = f.store.insertTask(taskFixture(f.store, { status: "paused", worktree: f.project, changeRoot: join(f.project, "peer") }));
    peerId = peer.id;
    await f.runtime.resume(peerId);
    await waitFor(() => f.controlled.runs.some(run => run.input.taskId === peerId));
    await f.runtime.resume(f.task.id);
    await f.waitStatus("failed");
    await waitFor(() => f.controlled.runs.some(run => run.input.role === "main"));
    expect(f.store.task(f.task.id)).toMatchObject({ mergeSha: null, result: null });
    expect(f.store.task(peerId).status).toBe("running");
    expect(await gitHead(f.project)).toBe(f.base);
    expect(stop).toHaveBeenCalledTimes(web ? 1 : 0);
    expect(apply).toHaveBeenCalledTimes(1);
    const record = f.store.currentDelivery(f.task.id)!;
    expect(record.version?.synchronization).toBeNull();
    if (web) expect(record.version).toMatchObject({ phase: "blocked", blockedReason: expect.any(String) });
    else expect(record.applicationIntent?.state).toBe("pending");
    expect(f.events()).toEqual(["task_start"]);
    expect(f.controlled.runs.filter(run => run.input.role === "main").map(run => JSON.parse(run.text).event)).toEqual(["task_failed"]);
  } finally { stop.mockRestore(); await f.close(); }
});

it.each(["sync", "unknown"])("keeps the %s block after unrelated code passes a check", async cause => {
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected automatic delivery retry");
    const block = await invoke(input, "prepare_delivery", integrationInput, signal);
    await invoke(input, "run_check", { name: "Unrelated change", command: "exit 0" }, signal);
    expect(await invoke(input, "prepare_delivery", integrationInput, signal)).toEqual(block);
    return "已报告交付阻塞";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  vi.spyOn(f.runtime.engineering, "checkpoint").mockResolvedValue("unrelated");
  f.git.mockImplementation(async (_id, _cwd, args) => args[0] === "rev-parse" ? "unrelated" : "");
  const failure = cause === "sync" ? new IntegrationBlocked("INTEGRATION_SYNC_BLOCKED", "项目已更新", "等待同步") :
    new IntegrationBlocked("INTEGRATION_UNCONFIRMED", "无法确认实际状态", "核对工程状态");
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery").mockRejectedValue(failure);
  try {
    await f.runtime.resume(f.task.id);
    await f.runtime.scope(f.task.id).job;
    expect(f.store.checks(f.task.id)).toContainEqual(expect.objectContaining({ phase: "source", codeSha: "unrelated", exitCode: 0 }));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", phase: "交付受阻" });
  } finally { await f.close(); }
});

it("accepts missing source evidence for the same SHA only after a successful check", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    if (JSON.parse(text).event === "delivery_synchronized") {
      await finishIntegrated(input, signal);
      return "已复验";
    }
    expect(JSON.parse(text).event).toBe("task_start");
    const { call, check } = taskTools(input, signal);
    expect(await check("source", "exit 1")).toMatchObject({ exitCode: 1 });
    const blocked = await call("prepare_delivery", integrationInput);
    expect(blocked).toMatchObject({ blocked: true, code: "CHECK_REQUIRED" });
    expect(await call("prepare_delivery", integrationInput)).toEqual(blocked);
    expect(f.store.currentDelivery(f.task.id)).toBeUndefined();
    await submitCandidate(input, signal);
    return "已补齐验证";
  });
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    const source = f.store.checks(f.task.id).filter(check => check.phase === "source");
    expect(source.map(check => check.exitCode)).toEqual([1, 0]);
    expect(new Set(source.map(check => check.codeSha)).size).toBe(1);
    expect(f.events()).toEqual(["task_start", "delivery_synchronized"]);
  } finally { await f.close(); }
});

it("keeps a TODO block until the real OpenSpec checklist is completed and the source is rechecked", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    if (JSON.parse(text).event === "delivery_synchronized") {
      await finishIntegrated(input, signal);
      return "已复验";
    }
    expect(JSON.parse(text).event).toBe("task_start");
    const { call, check } = taskTools(input, signal);
    const file = join(f.task.changeRoot!, "tasks.md");
    for (const tasks of ["# Tasks\n", "# Tasks\n\n- [x] Read the artifact\n- [ ]\n"]) {
      await writeFile(file, tasks);
      expect(await check("source")).toMatchObject({ exitCode: 0 });
      await expect(call("prepare_delivery", integrationInput)).rejects.toThrow();
      expect(await gitHead(f.project)).toBe(f.base);
      expect(f.store.currentDelivery(f.task.id)).toBeUndefined();
    }
    await writeFile(file, "# Tasks\n\n- [x] Read the artifact\n");
    await submitCandidate(input, signal);
    return "已补齐计划";
  });
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "delivery_synchronized"]);
  } finally { await f.close(); }
});

it.each(["tool", "task"])("distinguishes %s cancellation during active candidate preparation", async source => {
  const toolController = new AbortController();
  const f = await completionFixture(async (input, text) => {
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected automatic delivery retry");
    await invoke(input, "prepare_delivery", integrationInput, toolController.signal);
    return "工具调用已结束";
  });
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery").mockImplementation(async (_id, signal) =>
    new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })));
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => prepare.mock.calls.length === 1);
    if (source === "tool") toolController.abort();
    else await f.runtime.pause(f.task.id);
    await f.runtime.scope(f.task.id).job;
    if (source === "tool") expect(f.store.task(f.task.id)).toMatchObject({ status: "failed", result: null });
    else {
      expect(f.store.task(f.task.id).status).toBe("paused");
      expect(f.runtime.readScope(f.task.id).integrationBlock).toBeUndefined();
    }
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
  } finally { await f.close(); }
});

it("keeps a paused preparation's late cancellation out of a resumed Task", async () => {
  let release!: () => void, resolveCancelled!: (error: unknown) => void;
  const finishCancelled = new Promise<void>(resolve => { release = resolve; });
  const cancelledResult = new Promise<unknown>(resolve => { resolveCancelled = resolve; });
  let starts = 0;
  const f = await completionFixture(async (input, text, signal) => {
    if (JSON.parse(text).event !== "task_start") throw new Error("Unexpected automatic delivery retry");
    if (++starts === 1) {
      resolveCancelled(await invoke(input, "prepare_delivery", integrationInput, signal).then(() => undefined, error => error));
    } else {
      release();
      await cancelledResult;
      await invoke(input, "prepare_delivery", integrationInput, signal);
    }
    return "已核对本轮交付";
  });
  f.store.patchTask(f.task.id, { mergeSha: null });
  const confirmedBlock = new IntegrationBlocked("INTEGRATION_SYNC_BLOCKED", "项目已更新，任务工作区仍有本地改动", "核对保留的文件");
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery")
    .mockImplementationOnce(async (_id, signal) => {
      await finishCancelled;
      signal.throwIfAborted();
      throw new Error("Expected the paused integration to be cancelled");
    })
    .mockRejectedValue(confirmedBlock);
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => prepare.mock.calls.length === 1);
    const paused = f.runtime.pause(f.task.id);
    await waitFor(() => f.store.task(f.task.id).status === "pausing");
    release();
    await paused;
    expect(f.store.task(f.task.id).status).toBe("paused");
    await f.runtime.resume(f.task.id);
    await waitFor(() => f.store.task(f.task.id).status === "failed");
    expect(await cancelledResult).toMatchObject({ name: "AbortError" });
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(f.store.task(f.task.id).pauseReason).toContain(confirmedBlock.message);
  } finally { release(); await f.close(); }
});

it.each(["conflict", "workspace-conflict", "lock"])("hands a product decision to the same Task once during a %s preparation block", async cause => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    const event = JSON.parse(text);
    const { call, check } = taskTools(input, signal);
    if (event.event === "task_start") {
      expect(await check("source")).toMatchObject({ exitCode: 0 });
      expect(await call("prepare_delivery", integrationInput)).toMatchObject({ blocked: true, code: error.code });
      await call("ask_user", {
        question: "输入框为空时，要灰显还是隐藏发送按钮？",
        kind: "single",
        options: [{ id: "disabled", label: "灰显", recommended: true }, { id: "hidden", label: "隐藏" }],
      });
    } else if (event.event === "question_answer") {
      expect(event.answer.content).toBe("灰显");
      if (cause !== "lock") {
        await writeFile(join(input.cwd, deliveryArtifact), "Verified artifact — compatible\n");
        await submitCandidate(input, signal);
      }
    } else if (event.event === "delivery_synchronized") await finishIntegrated(input, signal);
    else throw new Error(`Unexpected Task event: ${event.event}`);
    return "已说明方案";
  });
  const error = cause === "conflict" ? localFileBlock() : cause === "workspace-conflict" ?
    new IntegrationBlocked("TASK_SOURCE_CHANGED", "任务工作区发生冲突", "核对任务工作区", undefined, "workspace-conflict") :
    new IntegrationBlocked("INTEGRATION_UNCONFIRMED", "索引仍被占用", "等待解锁");
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery").mockRejectedValueOnce(error);
  const session = f.store.createSession(f.task.title, f.task.id);
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => !!f.store.session(session.id).pendingQuestionId);
    await waitFor(() => f.store.executions(f.task.id).some(e => e.role === "taskLead" && e.status === "completed"));
    expect(f.store.task(f.task.id).status).toBe("running");
    expect(f.events()).toEqual(["task_start"]);
    expect(await gitHead(f.project)).toBe(f.base);
    const questionId = f.store.session(session.id).pendingQuestionId!;
    await f.runtime.answer(session.id, { questionId, optionIds: ["disabled"], text: "" });
    if (cause === "lock") {
      await f.waitStatus("failed");
      expect(f.store.task(f.task.id)).toMatchObject({ phase: "交付受阻", mergeSha: null, result: null });
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(f.events()).toEqual(["task_start", "question_answer"]);
    } else {
      await f.waitStatus("completed");
      expect(prepare).toHaveBeenCalledTimes(2);
      expect(f.events()).toEqual(["task_start", "question_answer", "delivery_synchronized"]);
      const source = f.store.checks(f.task.id).filter(check => check.phase === "source");
      expect(source.map(check => check.exitCode)).toEqual([0, 0]);
      expect(source[0]?.codeSha).not.toBe(source[1]?.codeSha);
      expect(await readFile(join(f.project, deliveryArtifact), "utf8")).toBe("Verified artifact — compatible\n");
    }
    expect(f.runs().every(run => run.input.sessionId === session.id)).toBe(true);
  } finally { await f.close(); }
});

it.each(["before wait", "after wait", "partial failure"] as const)(
  "reviews a released compatible repair %s before stopping at the old block", async timing => {
    const writing = gate(), leadWait = gate(), leaveLead = gate();
    const upstream = "# Independent change on main\n";
    let reviewCount = 0;
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role === "worker") {
        expect(input.name).toBe("repair");
        await writing.promise;
        await writeFile(join(input.cwd, "README.md"), upstream);
        return timing === "partial failure" ? '{"status":"failed","summary":"Aligned README; artifact still needs work"}' :
          '{"status":"completed","summary":"Aligned README with main"}';
      }
      if (input.role !== "taskLead") return "Notified";
      const event = JSON.parse(text).event;
      const { call, check } = taskTools(input, signal);
      if (event === "task_start") {
        await writeFile(join(input.cwd, "README.md"), "# Conflicting source\n");
        expect(await check("source")).toMatchObject({ exitCode: 0 });
        expect(await call("prepare_delivery", integrationInput)).toMatchObject({ blocked: true, code: "INTEGRATION_CONFLICT" });
        await call("delegate_worker", { workItems: [workItem("repair", ["README.md"]),
          ...(timing === "partial failure" ? [workItem("dependent", [deliveryArtifact], ["repair"])] : [])] });
        await leaveLead.promise;
      } else if (event === "task_continue") {
        ++reviewCount;
        const scope = f.runtime.scope(f.task.id);
        expect(scope.workerJobs.size).toBe(0);
        const outcomes = scope.workerJobs.outcomes(f.store.task(f.task.id), f.store);
        expect(outcomes).toHaveLength(timing === "partial failure" ? 2 : 1);
        expect(outcomes.find(item => item.id === "repair")).toMatchObject(timing === "partial failure"
          ? { status: "failed", reason: "Aligned README; artifact still needs work", workerId: expect.any(String) }
          : { status: "completed", result: "Aligned README with main", workerId: expect.any(String) });
        if (timing === "partial failure") {
          expect(outcomes.find(item => item.id === "dependent")).toMatchObject({ status: "blocked", reason: expect.stringContaining("repair") });
        }
        expect(await readFile(join(input.cwd, "README.md"), "utf8")).toBe(upstream);
        expect(await call("prepare_delivery", integrationInput)).toMatchObject({ blocked: true, code: "INTEGRATION_CONFLICT" });
        if (timing === "partial failure") await writeFile(join(input.cwd, deliveryArtifact), "Verified artifact — repaired\n");
        await submitCandidate(input, signal);
      } else if (event === "delivery_synchronized") await finishIntegrated(input, signal);
      else throw new Error(`Unexpected Task event: ${event}`);
      return "Reviewed";
    }, "non_application", "auto");
    const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
    const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
    const hooks = f.runtime as unknown as { waitForTaskChange(...args: unknown[]): Promise<void> };
    const waitForChange = hooks.waitForTaskChange.bind(f.runtime);
    vi.spyOn(hooks, "waitForTaskChange").mockImplementation((...args) => {
      const waiting = waitForChange(...args);
      leadWait.resolve();
      return waiting;
    });
    try {
      await writeFile(join(f.project, "README.md"), upstream);
      await exec("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-am", "Advance main"], { cwd: f.project });
      const target = await gitHead(f.project);
      await f.runtime.resume(f.task.id);
      await waitFor(() => f.store.currentActiveWorkers().length === 1);
      if (timing === "before wait") {
        writing.resolve();
        await f.runtime.scope(f.task.id).workerJobs.drain();
        leaveLead.resolve();
      } else {
        leaveLead.resolve();
        await leadWait.promise;
        expect(f.store.task(f.task.id).status).toBe("running");
        writing.resolve();
      }
      await f.waitStatus("completed");
      expect(reviewCount).toBe(1);
      expect(f.events()).toEqual(["task_start", "task_continue", "delivery_synchronized"]);
      expect(apply).toHaveBeenCalledTimes(1);
      expect(prepare).toHaveBeenCalledTimes(2);
      expect((await exec("git", ["rev-parse", "HEAD^1"], { cwd: f.project })).stdout.trim()).toBe(target);
      expect(await readFile(join(f.project, "README.md"), "utf8")).toBe(upstream);
      const checks = f.store.checks(f.task.id);
      expect(checks.map(c => c.phase)).toEqual(["source", "source", "candidate", "integrated"]);
      expect(checks[1]!.codeSha).not.toBe(checks[0]!.codeSha);
      expect(f.store.currentDelivery(f.task.id)?.prepared.integration.verifiedSha).toBe(checks[1]!.codeSha);
    } finally { writing.resolve(); leaveLead.resolve(); await f.close(); }
  });

it("keeps a new settlement across review admission and lets a real question take priority", async () => {
  const writeFirst = gate(), acceptingFirst = gate(), releaseFirst = gate(), waitingForAnswer = gate();
  const upstream = "# Independent change on main\n";
  let questionId = "";
  const batches: string[][] = [];
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role === "worker") {
      if (input.name === "diagnose") {
        await writeFirst.promise;
        await writeFile(join(input.cwd, deliveryArtifact), "Verified artifact — diagnosis complete\n");
      } else await writeFile(join(input.cwd, "README.md"), upstream);
      return '{"status":"completed","summary":"Work item settled"}';
    }
    if (input.role !== "taskLead") return "Notified";
    const event = JSON.parse(text);
    const { call, check } = taskTools(input, signal);
    if (event.event === "task_start") {
      await writeFile(join(input.cwd, "README.md"), "# Conflicting source\n");
      expect(await check("source")).toMatchObject({ exitCode: 0 });
      expect(await call("prepare_delivery", integrationInput)).toMatchObject({ blocked: true, code: "INTEGRATION_CONFLICT" });
      await call("delegate_worker", { workItems: [workItem("diagnose", [deliveryArtifact])] });
    } else if (event.event === "task_continue") {
      expect(f.runtime.scope(f.task.id).workerJobs.size).toBe(0);
      batches.push(event.workerSettlements.map((item: { workItemId: string }) => item.workItemId));
      if (batches.length === 1) {
        ({ questionId } = await call("ask_user", { kind: "text", question: "Which local acceptance criterion applies?" }));
      } else await submitCandidate(input, signal);
    } else if (event.event === "question_answer") {
      expect(event).toMatchObject({ question: { id: questionId }, answer: { content: "Use the verified text" } });
    } else if (event.event === "delivery_synchronized") await finishIntegrated(input, signal);
    else throw new Error(`Unexpected Task event: ${event.event}`);
    return "Reviewed";
  }, "non_application", "auto");
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
  const createActor = f.controlled.factory.createActor.bind(f.controlled.factory);
  vi.spyOn(f.controlled.factory, "createActor").mockImplementation(async input => {
    const actor = await createActor(input);
    if (input.role !== "taskLead") return actor;
    const run = actor.run.bind(actor);
    actor.run = async (...args) => {
      if (JSON.parse(args[0]).event === "task_continue" && !batches.length) {
        // The first prompt was serialized, but its SDK start callback has not
        // accepted the snapshot. Settle real, separately admitted work here.
        await invoke(input, "delegate_worker", { workItems: [workItem("repair", ["README.md"])] });
        await f.runtime.scope(f.task.id).workerJobs.drain();
        acceptingFirst.resolve();
        await releaseFirst.promise;
      }
      return run(...args);
    };
    return actor;
  });
  const hooks = f.runtime as unknown as { waitForQuestion(...args: unknown[]): Promise<unknown> };
  const waitForQuestion = hooks.waitForQuestion.bind(f.runtime);
  vi.spyOn(hooks, "waitForQuestion").mockImplementation((...args) => {
    const waiting = waitForQuestion(...args);
    waitingForAnswer.resolve();
    return waiting;
  });
  try {
    await writeFile(join(f.project, "README.md"), upstream);
    await exec("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "-am", "Advance main"], { cwd: f.project });
    await f.runtime.resume(f.task.id);
    const stopped = f.runtime.scope(f.task.id).job!.then(() => { throw new Error(f.store.task(f.task.id).pauseReason ?? "Lead stopped before review"); });
    await Promise.race([waitFor(() => f.store.currentActiveWorkers().some(worker => worker.name === "diagnose")), stopped]);
    writeFirst.resolve();
    await Promise.race([acceptingFirst.promise, stopped]);
    expect(f.events()).toEqual(["task_start"]);
    expect(f.store.workItemOutcomes(f.task.id, 1).map(item => [item.id, item.status]))
      .toEqual([["diagnose", "completed"], ["repair", "completed"]]);
    releaseFirst.resolve();
    await Promise.race([waitingForAnswer.promise, stopped]);
    expect(f.store.task(f.task.id).status).toBe("running");
    expect(f.events()).toEqual(["task_start", "task_continue"]);
    expect(prepare).toHaveBeenCalledTimes(1);
    await f.runtime.answer(f.runs()[0]!.input.sessionId, { questionId, optionIds: [], text: "Use the verified text" });
    await f.waitStatus("completed");
    expect(batches).toEqual([["diagnose"], ["repair"]]);
    expect(f.events()).toEqual(["task_start", "task_continue", "question_answer", "task_continue", "delivery_synchronized"]);
    expect(prepare).toHaveBeenCalledTimes(2);
    await waitFor(() => f.store.messages(f.task.originMainSessionId).some(message => message.type === "completion"));
    expect(f.controlled.runs.filter(run => run.input.role === "main").map(run => JSON.parse(run.text).event)).toEqual(["task_delivered"]);
    expect(f.store.checks(f.task.id).map(check => check.phase)).toEqual(["source", "source", "candidate", "integrated"]);
    expect(await readFile(join(f.project, deliveryArtifact), "utf8")).toBe("Verified artifact — diagnosis complete\n");
  } finally { writeFirst.resolve(); releaseFirst.resolve(); await f.close(); }
});

it.each(["same version", "new source"] as const)(
  "reviews post-merge diagnosis and verifies the %s without replaying the old application", async repair => {
    let firstMerge = "";
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role === "worker") {
        if (repair === "new source") await writeFile(join(input.cwd, deliveryArtifact), "Verified artifact — repaired\n");
        return '{"status":"completed","summary":"Diagnosed the formal failure"}';
      }
      if (input.role !== "taskLead") return "Notified";
      const event = JSON.parse(text);
      const { call, check } = taskTools(input, signal);
      if (event.event === "task_start") await submitCandidate(input, signal);
      else if (event.event === "delivery_synchronized" && event.revision === 1) {
        firstMerge = await gitHead(f.project);
        expect(await check("integrated", "exit 7")).toMatchObject({ phase: "integrated", exitCode: 7 });
        await call("delegate_worker", { workItems: [workItem("diagnose", [deliveryArtifact])] });
      } else if (event.event === "task_continue") {
        expect(await gitHead(f.project)).toBe(firstMerge);
        expect(f.runtime.scope(f.task.id).workerJobs.size).toBe(0);
        if (repair === "same version") {
          await expect(call("prepare_delivery", integrationInput)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
          await finishIntegrated(input, signal);
        } else {
          await expect(check("integrated")).rejects.toMatchObject({ code: "DELIVERY_CHANGED" });
          await expect(call("prepare_delivery", integrationInput)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
          await submitCandidate(input, signal);
        }
      } else if (event.event === "delivery_synchronized" && event.revision === 2) await finishIntegrated(input, signal);
      else throw new Error(`Unexpected Task event: ${event.event}`);
      return "Reviewed";
    }, "non_application", "auto");
    const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
    try {
      await f.runtime.resume(f.task.id);
      await f.waitStatus("completed");
      const versions = f.store.deliveryList(f.task.id).versions;
      expect(f.events()).toEqual(["task_start", "delivery_synchronized", "task_continue", ...(repair === "new source" ? ["delivery_synchronized"] : [])]);
      expect(f.store.deliveryVersion(f.task.id, 1)).toMatchObject({
        application: { status: "applied", mergeSha: firstMerge }, synchronization: expect.any(Object),
      });
      expect(f.store.checks(f.task.id).filter(c => c.phase === "integrated").map(c => [c.deliveryRevision, c.exitCode]))
        .toEqual([[1, 7], [repair === "new source" ? 2 : 1, 0]]);
      expect(apply).toHaveBeenCalledTimes(repair === "new source" ? 2 : 1);
      if (repair === "new source") {
        expect(versions.map(v => v.revision)).toEqual([2, 1]);
        expect(f.store.deliveryVersion(f.task.id, 1)).toMatchObject({ phase: "blocked", blockedReason: "已合并，正式测试未通过" });
        expect(f.store.deliveryVersion(f.task.id, 2)).toMatchObject({ decision: { kind: "approved", source: "policy" }, phase: "completed" });
        expect((await exec("git", ["rev-parse", "HEAD^1"], { cwd: f.project })).stdout.trim()).toBe(firstMerge);
      } else expect(await gitHead(f.project)).toBe(firstMerge);
    } finally { await f.close(); }
  });

it.each(["empty plan", "unfinished plan", "candidate checks only", "stopped preview", "dirty workspace", "changed code"] as const)(
  "does not complete a synchronized delivery with %s", async missing => {
    const reached = gate();
    const web = missing === "stopped preview";
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role !== "taskLead") return "Notified";
      if (JSON.parse(text).event === "task_start") await submitCandidate(input, signal, web);
      else {
        const task = f.store.task(f.task.id);
        expect(JSON.parse(text).event).toBe("delivery_synchronized");
        const { call } = taskTools(input, signal);
        if (missing !== "candidate checks only") await finishIntegrated(input, signal, web);
        if (missing === "empty plan") vi.spyOn(f.runtime.engineering, "todos").mockResolvedValueOnce([]);
        if (missing === "unfinished plan") vi.spyOn(f.runtime.engineering, "todos").mockResolvedValueOnce([{ id: "1", text: "Not done", done: false }]);
        if (web) await f.runtime.previews.stop(task.id);
        if (missing === "dirty workspace" || missing === "changed code")
          await writeFile(join(task.worktree!, deliveryArtifact), "Unverified different content\n");
        if (missing === "changed code") await f.runtime.engineering.checkpoint(task, "Unverified change", signal);
        await expect(call("finish_task", { summary: "Nothing left" })).rejects.toMatchObject({
          code: ["dirty workspace", "changed code"].includes(missing) ? "DELIVERY_CHANGED" : "DELIVERY_NOT_READY",
        });
        reached.resolve();
        await waitFor(() => signal.aborted, 20_000);
      }
      return "已验证当前阶段";
    }, web ? "web" : "non_application");
    try {
      await f.runtime.resume(f.task.id);
      await Promise.race([reached.promise, f.runtime.scope(f.task.id).job?.then(() => { throw new Error(f.store.task(f.task.id).pauseReason ?? "No finish gate"); })]);
      expect(f.store.task(f.task.id)).toMatchObject({ status: "running", result: null });
      expect(f.store.eventList(f.task.id).some(event => event.kind === "delivery")).toBe(false);
      await f.runtime.pause(f.task.id);
    } finally { await f.close(); }
  },
);

it.each(["test", "browser"] as const)(
  "uses the latest current %s result for both completion paths and can finish after a successful recheck",
  async (kind) => {
    let previous = "", failed = "", rechecked = "";
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role !== "taskLead") return "Notified";
      const { call, check, browser } = taskTools(input, signal);
      const event = JSON.parse(text).event;
      if (event === "task_start" && !previous) await submitCandidate(input, signal, true);
      else if (event === "delivery_synchronized") {
        await finishIntegrated(input, signal, true);
        previous = f.store.checks(f.task.id).findLast(item => item.phase === "integrated" && item.kind === kind)!.id;
        const result = kind === "test" ? await check("integrated", "exit 1") : await browser("wrong value");
        expect(result).toMatchObject({ phase: "integrated", exitCode: 1 });
        failed = result.id;
        await expect(call("finish_task", { summary: "Too early" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
      } else if (event === "task_start" && failed) {
        if (kind === "browser") await call("start_preview", { command: previewCommand });
        const result = kind === "test" ? await check("integrated") : await browser();
        expect(result).toMatchObject({ phase: "integrated", exitCode: 0 });
        rechecked = result.id;
        if (kind === "test") {
          await call("start_preview", { command: previewCommand });
          expect(await browser()).toMatchObject({ phase: "integrated", exitCode: 0 });
        }
        // Unphased historical failures never participate in this delivery.
        for (const scope of [{ goalRevision: 0 }, { codeSha: "earlier" }]) {
          const old = f.store.deliveryCheck(f.task.id, failed)!;
          f.store.check({ ...old, ...scope, id: newId("check"), phase: undefined, candidateId: undefined, deliveryRevision: undefined, createdAt: now() });
        }
      } else throw new Error(`Unexpected Task event: ${event}`);
      return "没有后续工作";
    }, "web");
    try {
      await f.runtime.resume(f.task.id);
      await f.waitStatus("failed");
      expect(f.store.task(f.task.id)).toMatchObject({ phase: "已合并，交付受阻", result: null });
      expect(f.store.eventList(f.task.id).some(event => event.kind === "delivery")).toBe(false);
      expect(failed).not.toBe("");
      await f.runtime.resume(f.task.id);
      await f.waitStatus("completed");
      const result = f.store.task(f.task.id).result!;
      expect(result.checks).toHaveLength(2);
      expect(result.checks).toContain(rechecked);
      expect(result.checks).not.toContain(previous);
      expect(result.checks).not.toContain(failed);
      expect(f.store.checks(f.task.id).filter(check => check.phase === "integrated" && check.kind === kind).map(check => check.exitCode)).toEqual([0, 1, 0]);
      expect(f.events()).toEqual(["task_start", "delivery_synchronized", "task_start"]);
    } finally { await f.close(); }
  },
);

it.each(["pause", "delete", "new failed check", "worker admission"] as const)(
  "revalidates completion during final evidence reads: %s", async change => {
    const evidenceRead = gate(), release = gate(), finishSettled = gate();
    let reached = false, finishError: unknown;
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role !== "taskLead") return "Notified";
      if (JSON.parse(text).event === "task_start") await submitCandidate(input, signal);
      else if (JSON.parse(text).event === "delivery_synchronized") {
        await finishIntegrated(input, signal);
        const todos = f.runtime.engineering.todos.bind(f.runtime.engineering);
        vi.spyOn(f.runtime.engineering, "todos").mockImplementationOnce(async (...args) => {
          reached = true;
          evidenceRead.resolve();
          await release.promise;
          return todos(...args);
        });
        if (change !== "worker admission") {
          finishError = await taskTools(input, signal).call("finish_task", { summary: "Verified earlier" }).catch(error => error);
          finishSettled.resolve();
          if (change === "new failed check") expect(finishError).toMatchObject({ code: "DELIVERY_NOT_READY" });
        }
      } else if (change === "new failed check") await waitFor(() => signal.aborted, 20_000);
      else throw new Error(`Unexpected Task event: ${text}`);
      return "Reviewed";
    });
    try {
      await f.runtime.resume(f.task.id);
      await Promise.race([evidenceRead.promise, f.runtime.scope(f.task.id).job?.then(() => { throw new Error(f.store.task(f.task.id).pauseReason ?? "No final evidence read"); })]);
      expect(reached).toBe(true);
      expect(f.store.task(f.task.id).result).toBeNull();
      if (change === "worker admission") {
        const lead = f.runs().at(-1)!.input;
        await expect(invoke(lead, "delegate_worker", { name: "Late", objective: "Update the result", assignment: "Modify a file", thinkingLevel: "low" }))
          .rejects.toMatchObject({ code: "WORKTREE_BUSY" });
        expect(f.store.workItemOutcomes(f.task.id, 1)).toEqual([]);
        release.resolve();
        await f.waitStatus("completed");
      } else if (change === "new failed check") {
        // Inject a newly settled check at the persistence boundary. Tool-level
        // checks are intentionally excluded by the active finalization gate.
        const latest = f.store.checks(f.task.id).findLast(item => item.phase === "integrated")!;
        f.store.check({ ...latest, id: newId("check"), exitCode: 1, output: "Concurrent failure" });
        release.resolve();
        await waitFor(() => f.events().includes("task_continue") || f.store.task(f.task.id).status === "failed");
        expect(finishError).toMatchObject({ code: "DELIVERY_NOT_READY" });
        expect(f.store.task(f.task.id).result).toBeNull();
        expect(f.store.eventList(f.task.id).some(event => event.kind === "delivery")).toBe(false);
      } else {
        const stopping = change === "pause" ? f.runtime.pause(f.task.id) : f.runtime.deleteTask(f.task.id);
        await waitFor(() => f.runtime.scope(f.task.id).controller.signal.aborted);
        release.resolve();
        await stopping;
        await finishSettled.promise;
        expect(finishError).toBeInstanceOf(Error);
        expect(f.store.task(f.task.id)).toMatchObject({ status: "paused", result: null, deletedAt: change === "delete" ? expect.any(String) : null });
        expect(f.store.eventList(f.task.id).some(event => event.kind === "delivery")).toBe(false);
      }
    } finally { release.resolve(); await f.close(); }
  },
);

it.each(["explicit", "automatic"] as const)(
  "closes a verified goal through %s completion, keeps its preview and lets another lead keep running",
  async (mode) => {
    let peerId = "";
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role !== "taskLead") return "Notified";
      if (input.taskId === peerId) await waitFor(() => signal.aborted, 20_000);
      else if (JSON.parse(text).event === "task_start") await submitCandidate(input, signal, true);
      else if (JSON.parse(text).event === "delivery_synchronized") await finishIntegrated(input, signal, true, mode === "explicit");
      else throw new Error(`Unexpected Task event: ${text}`);
      return "没有后续工作";
    }, "web");
    try {
      const stop = vi.spyOn(f.runtime.previews, "stop");
      const next = taskFixture(f.store, {
        worktree: f.config.project, changeRoot: join(f.config.project, "next-change"),
      });
      peerId = next.id;
      f.store.insertTask({ ...next, status: "paused" });
      await f.runtime.resume(peerId);
      await waitFor(() => f.controlled.runs.some(run => run.input.taskId === peerId));
      await f.runtime.resume(f.task.id);
      await f.waitStatus("completed");
      await waitFor(() => f.store.task(next.id).status === "running" &&
        f.store.messages(f.task.originMainSessionId).some(message => message.type === "completion"));
      expect(f.events()).toEqual(["task_start", "delivery_synchronized"]);
      const preview = f.runtime.previews.get(f.task.id)!;
      const sha = await gitHead(f.project);
      expect(f.store.task(f.task.id).result).toMatchObject({
        kind: "web", url: preview.url, commitSha: sha, mergeSha: sha, previewStatus: "running", deliveryRevision: 1,
        checks: f.store.checks(f.task.id).filter(check => check.phase === "integrated").map(check => check.id),
      });
      if (mode === "automatic") expect(f.store.task(f.task.id).result?.summary).not.toBe("没有后续工作");
      expect(f.store.eventList(f.task.id).filter(event => event.kind === "delivery")).toHaveLength(1);
      expect(f.store.messages(f.task.originMainSessionId).filter(message => message.type === "completion")).toHaveLength(1);
      await expect(f.runtime.finish(f.task.id, "Late completion")).rejects.toMatchObject({ code: "TASK_NOT_RUNNING" });
      expect(stop).toHaveBeenCalledTimes(1); // Only the candidate preview was stopped.
      expect(stop.mock.calls[0]![1]).not.toBe(preview.instanceId);
      expect(await (await fetch(preview.url)).text()).toContain("<button");
      expect(f.runtime.previews.get(f.task.id)?.ready).toBe(true);
      expect(f.store.task(f.task.id).status).toBe("completed");
    } finally { await f.close(); }
  },
);

it.each(["empty plan", "blank checked item", "unfinished plan", "old checks"] as const)(
  "continues planning or verification rather than completing a task without a submitted version (%s)",
  async (missing) => {
    let calls = 0;
    const f = await completionFixture(async (_input, _text, signal) => {
      if (++calls > 1)
        await new Promise<void>((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true }));
      return "没有后续工作";
    });
    if (missing === "empty plan") f.todos.mockResolvedValue([]);
    if (missing === "blank checked item") f.todos.mockResolvedValue([{ id: "1", text: "", done: true }]);
    if (missing === "unfinished plan") f.todos.mockResolvedValue([{ id: "1", text: "Not done", done: false }]);
    if (missing === "old checks") f.store.patchTask(f.task.id, { goalRevision: 2 });
    try {
      await f.runtime.resume(f.task.id);
      await waitFor(() => calls === 2);
      expect(JSON.parse(f.controlled.runs.filter(run => run.input.role === "taskLead")[1]!.text).event).toBe("task_continue");
      expect(f.store.task(f.task.id)).toMatchObject({ status: "running", result: null });
    } finally { await f.close(); }
  },
);

it("dispatches independent WorkItems concurrently, waits for overlapping writes and blocks failed dependencies", async () => {
  const root = await tempDir(), store = new Store(":memory:");
  const config = testConfig(root, await tempDir(), 4310);
  const writable = gate();
  const controlled = controlledFactory(config, store, async (input, text) => {
    if (input.role !== "worker") return "Ready";
    if (input.name === "A") await writable.promise;
    if (!JSON.parse(text).workItem) return "Single result";
    return JSON.stringify({ status: input.name === "B" ? "failed" : "completed", summary: input.name });
  });
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  const task = store.insertTask(taskFixture(store, { status: "running", worktree: root }));
  const session = store.createSession(task.title, task.id);
  const outcomes = () => store.workItemOutcomes(task.id, task.goalRevision);
  try {
    await runtime.send(session.id, "Review the plan");
    await waitFor(() => controlled.runs.some(run => run.input.role === "taskLead"));
    const lead = controlled.inputs.find(input => input.role === "taskLead")!;
    const batch = invoke(lead, "delegate_worker", {
      workItems: [
        workItem("A", ["src"]),
        workItem("B", ["test"]),
        workItem("overlap", ["src/index.ts"]),
        workItem("dependent", ["report"], ["B"]),
      ],
    });
    try {
      await waitFor(() => outcomes().some(item => item.id === "dependent" && item.status === "blocked"));
      expect(outcomes()).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: "A", status: "claimed" }),
        expect.objectContaining({ id: "B", status: "failed", reason: "B" }),
      ]));
      expect(controlled.runs.filter(run => run.input.role === "worker").map(run => run.input.name).sort()).toEqual(["A", "B"]);
    } finally {
      writable.resolve();
      await batch;
    }
    await waitFor(() => outcomes().some(item => item.id === "overlap" && item.status === "completed"));
    await invoke(lead, "delegate_worker", { name: "Single", objective: "Complete the assigned work", assignment: "Review", thinkingLevel: "low" });
    await waitFor(() => runtime.readScope(task.id).results.some(result => result.result === "Single result"));
  } finally {
    writable.resolve();
    await runtime.close();
    store.close();
  }
});

it.each(["single", "batch"] as const)("acknowledges a %s delegation before initialization and reports a start failure", async kind => {
  const root = await tempDir(), store = new Store(":memory:");
  const config = testConfig(root, await tempDir(), 4310);
  const initialization = gate();
  const controlled = controlledFactory(config, store, async () => "Ready");
  const create = controlled.factory.createActor.bind(controlled.factory);
  controlled.factory.createActor = async input => {
    if (input.role === "worker") {
      await initialization.promise;
      throw new Error("Worker initialization failed");
    }
    return create(input);
  };
  const runtime = new Runtime(config, store, controlled.factory);
  const requirePlan = vi.spyOn(runtime.engineering, "requirePlan")
    .mockRejectedValueOnce(new AppError(409, "PLAN_NOT_READY", "Missing checklist"))
    .mockResolvedValue();
  const task = store.insertTask(taskFixture(store, { status: "running", worktree: root, implementationStarted: false }));
  const session = store.createSession(task.title, task.id);
  try {
    await runtime.send(session.id, "Review the plan");
    await waitFor(() => controlled.runs.some(run => run.input.role === "taskLead"));
    const lead = controlled.inputs.find(input => input.role === "taskLead")!;
    const args = kind === "batch" ? { workItems: [workItem("A", ["a.ts"])] }
      : { name: "A", objective: "Complete the assigned work", assignment: "Review", thinkingLevel: "low" };
    await expect(invoke(lead, "delegate_worker", args)).rejects.toMatchObject({ code: "PLAN_NOT_READY" });
    expect(store.workItemOutcomes(task.id, task.goalRevision)).toEqual([]);
    const receipt = toolData<{ assignmentIds: string[] }>(await invoke(lead, "delegate_worker", args));
    expect(receipt).toMatchObject({ accepted: true, goalRevision: task.goalRevision });
    expect(receipt.assignmentIds).toHaveLength(1);
    expect(requirePlan).toHaveBeenCalledTimes(2);
    expect(runtime.scope(task.id).workerJobs.size).toBe(1);
    expect(store.task(task.id).implementationStarted).toBe(false);
    expect(store.currentActiveWorkers()).toEqual([]);
    initialization.resolve();
    await waitFor(() => store.workItemOutcomes(task.id, task.goalRevision).some(item => item.status === "failed"));
    const scope = toolData(await invoke(lead, "read_scope", {}));
    expect(scope).toMatchObject({ workItems: [{
      id: receipt.assignmentIds[0], status: "failed", reason: "Worker initialization failed",
    }] });
    expect(store.task(task.id).implementationStarted).toBe(false);
  } finally {
    initialization.resolve();
    await runtime.close();
    store.close();
  }
});

it("revokes queued WorkItems without waiting for their prerequisites and validates the request's scope", async () => {
  const root = await tempDir(), store = new Store(":memory:");
  const config = testConfig(root, await tempDir(), 4310);
  const holdWriter = gate();
  const controlled = controlledFactory(config, store, async input => {
    if (input.role !== "worker") return "Ready";
    await holdWriter.promise;
    return JSON.stringify({ status: "completed", summary: "Written" });
  });
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  const task = store.insertTask(taskFixture(store, { status: "running", worktree: root, goalRevision: 2 }));
  const other = store.insertTask(taskFixture(store, { status: "running", worktree: root, goalRevision: 2 }));
  const outcomes = () => store.workItemOutcomes(task.id, task.goalRevision);
  try {
    await runtime.send(store.createSession(task.title, task.id).id, "Inspect work");
    await runtime.send(store.createSession(other.title, other.id).id, "Inspect other work");
    await waitFor(() => controlled.runs.filter(run => run.input.role === "taskLead").length === 2);
    const lead = controlled.inputs.find(input => input.taskId === task.id)!;
    const otherLead = controlled.inputs.find(input => input.taskId === other.id)!;
    await invoke(lead, "delegate_worker", { workItems: [
      workItem("active", ["src"]),
      workItem("waiting-for-path", ["src/index.ts"]),
      workItem("waiting-for-dependency", ["checks"], ["active"]),
      workItem("dependent", ["docs"], ["waiting-for-dependency"]),
    ] });
    await waitFor(() => store.currentActiveWorkers().some(execution => execution.name === "active"));
    await expect(invoke(otherLead, "cancel_work_item", { assignmentId: "active", goalRevision: 2 }))
      .rejects.toMatchObject({ code: "WORK_ITEM_NOT_FOUND" });
    await expect(invoke(lead, "cancel_work_item", { assignmentId: "active", goalRevision: 1 }))
      .rejects.toMatchObject({ code: "STALE_GOAL" });
    for (const assignmentId of ["waiting-for-path", "waiting-for-dependency"]) {
      expect(toolData(await invoke(lead, "cancel_work_item", { assignmentId, goalRevision: 2 })))
        .toMatchObject({ id: assignmentId, status: "cancelling" });
    }
    await waitFor(() => outcomes().some(item => item.id === "dependent" && item.status === "blocked"));
    expect(outcomes()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "waiting-for-path", status: "cancelled" }),
      expect.objectContaining({ id: "waiting-for-dependency", status: "cancelled" }),
    ]));
    expect(toolData(await invoke(lead, "cancel_work_item", { assignmentId: "waiting-for-path", goalRevision: 2 })))
      .toMatchObject({ id: "waiting-for-path", status: "cancelled" });
    expect(controlled.runs.filter(run => run.input.role === "worker").map(run => run.input.name)).toEqual(["active"]);
    expect(store.currentActiveWorkers()).toHaveLength(1);
  } finally {
    holdWriter.resolve();
    await runtime.close();
    store.close();
  }
});

it.each(["replace", "pause"] as const)(
  "holds a revoked WorkItem's write range until its actual stop when asked to %s",
  async action => {
    const workerA = gate(), workerB = gate(), confirmStop = gate();
    const f = await completionFixture(async (input, text, signal) => {
      if (input.role === "worker") {
        if (input.name === "A") {
          await writeFile(join(input.cwd, "a.txt"), "original draft");
          await workerA.promise;
        } else if (input.name === "B") {
          await workerB.promise;
        } else {
          expect(await readFile(join(input.cwd, "a.txt"), "utf8")).toBe("original draft");
        }
        return JSON.stringify({ status: "completed", summary: "Reviewed" });
      }
      if (text.includes('"event":"task_start"')) {
        await invoke(input, "delegate_worker", { workItems: [workItem("A", ["a.txt"]), workItem("B", ["b.txt"])] }, signal);
        return "Delegated";
      }
      if (text === "Change A's approach") {
        await invoke(input, "cancel_work_item", { assignmentId: "A", goalRevision: 1 }, signal);
        return "A is stopping. B continues.";
      }
      if (action === "replace") {
        const view = toolData<{ workItems: { id: string; status: string }[] }>(await invoke(input, "read_scope", {}, signal));
        if (view.workItems.some(item => item.id === "A" && item.status === "cancelled") &&
            !view.workItems.some(item => item.id === "replacement")) {
          await invoke(input, "delegate_worker", { workItems: [workItem("replacement", ["a.txt"])] }, signal);
        }
      }
      return "Reviewing";
    });
    vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
    const create = f.controlled.factory.createActor.bind(f.controlled.factory);
    f.controlled.factory.createActor = async input => {
      const actor = await create(input);
      if (input.role === "worker" && input.name === "A") {
        const abort = actor.abort.bind(actor);
        actor.abort = async () => {
          await abort();
          await confirmStop.promise;
        };
      }
      return actor;
    };
    const outcomes = () => f.store.workItemOutcomes(f.task.id, f.task.goalRevision);
    const hasRun = (name: string) => f.controlled.runs.some(run => run.input.role === "worker" && run.input.name === name);
    try {
      await f.runtime.resume(f.task.id);
      await waitFor(() => f.store.currentActiveWorkers().length === 2);
      const session = f.store.createSession(f.task.title, f.task.id);
      await f.runtime.send(session.id, "Change A's approach");
      await waitFor(() => f.store.messages(session.id).some(message => message.content === "A is stopping. B continues."));
      const lead = f.controlled.inputs.find(input => input.role === "taskLead")!;
      expect(outcomes()).toEqual(expect.arrayContaining([expect.objectContaining({ id: "A", status: "cancelling" })]));
      await invoke(lead, "delegate_worker", { workItems: [workItem("overlapping-probe", ["a.txt"])] });
      expect(outcomes()).toEqual(expect.arrayContaining([expect.objectContaining({ id: "overlapping-probe", status: "queued" })]));
      expect(hasRun("overlapping-probe")).toBe(false);
      if (action === "pause") {
        const paused = f.runtime.pause(f.task.id);
        await waitFor(() => f.store.task(f.task.id).status === "pausing");
        confirmStop.resolve();
        await paused;
        expect(f.store.task(f.task.id).status).toBe("paused");
        expect(hasRun("overlapping-probe")).toBe(false);
      } else {
        await invoke(lead, "cancel_work_item", { assignmentId: "overlapping-probe", goalRevision: 1 });
        await waitFor(() => outcomes().some(item => item.id === "overlapping-probe" && item.status === "cancelled"));
        expect(hasRun("replacement")).toBe(false);
        confirmStop.resolve();
        await waitFor(() => outcomes().some(item => item.id === "replacement" && item.status === "completed"));
        expect(outcomes()).toEqual(expect.arrayContaining([expect.objectContaining({ id: "A", status: "cancelled" })]));
        expect(f.store.currentActiveWorkers().map(execution => execution.name)).toEqual(["B"]);
      }
    } finally { workerA.resolve(); workerB.resolve(); confirmStop.resolve(); await f.close(); }
  },
);

it("keeps formal worktree operations exclusive with Worker admission in either order", async () => {
  const formal = gate(), worker = gate();
  const f = await completionFixture(async input => {
    if (input.role === "worker") await worker.promise;
    return "Done";
  });
  vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
  const checkpoint = vi.mocked(f.runtime.engineering.checkpoint);
  checkpoint.mockImplementationOnce(async () => { await formal.promise; throw new Error("Controlled end of check"); });
  f.store.patchTask(f.task.id, { status: "running" });
  try {
    const session = f.store.createSession(f.task.title, f.task.id);
    await f.runtime.send(session.id, "Look at the task");
    await waitFor(() => f.controlled.runs.some(run => run.input.role === "taskLead"));
    const lead = f.controlled.inputs.find(input => input.role === "taskLead")!;
    const check = f.runtime.runCheck(f.task.id, "Formal", "exit 0").catch(error => error);
    await waitFor(() => checkpoint.mock.calls.length === 1);
    const args = { name: "Writer", objective: "Complete the assigned work", assignment: "Write", thinkingLevel: "low" };
    await expect(invoke(lead, "delegate_worker", args)).rejects.toMatchObject({ code: "WORKTREE_BUSY" });
    expect(f.store.workItemOutcomes(f.task.id, f.task.goalRevision)).toEqual([]);
    formal.resolve();
    expect(await check).toMatchObject({ message: "Controlled end of check" });
    await invoke(lead, "delegate_worker", args);
    await waitFor(() => f.store.currentActiveWorkers().length === 1);
    await expect(f.runtime.runCheck(f.task.id, "Formal", "exit 0")).rejects.toMatchObject({ code: "WORKERS_ACTIVE" });
    expect(toolData(await invoke(lead, "prepare_delivery", integrationInput)))
      .toMatchObject({ ok: false, code: "WORKERS_ACTIVE", action: "wait_for_events" });
    expect(checkpoint.mock.calls).toHaveLength(1);
  } finally { formal.resolve(); worker.resolve(); await f.close(); }
});

it("replays formal gate outcomes and reports the occupied stage before any engineering side effect", async () => {
  const work = gate(), admit = gate(), init = gate(), stopping = gate();
  const f = await realDeliveryFixture(async input => {
    if (input.role === "worker") await work.promise;
    return "Ready";
  }, "web");
  vi.spyOn(f.runtime.engineering, "requirePlan").mockImplementation(async () => { await admit.promise; });
  const create = f.controlled.factory.createActor.bind(f.controlled.factory);
  f.controlled.factory.createActor = async input => {
    if (input.name === "writer") await init.promise;
    const actor = await create(input);
    if (input.name === "writer") {
      const abort = actor.abort.bind(actor);
      actor.abort = async () => { await abort(); await stopping.promise; };
    }
    return actor;
  };
  const preview = vi.spyOn(f.runtime.previews, "start");
  const command = vi.spyOn(f.runtime.runner, "run");
  const checkpoint = vi.spyOn(f.runtime.engineering, "checkpoint");
  f.store.patchTask(f.task.id, { status: "running", mergeSha: null });
  const sessionId = f.store.createSession(f.task.title, f.task.id).id;
  try {
    await f.runtime.send(sessionId, "Read the task");
    await waitFor(() => !!f.runtime.scope(f.task.id).lead);
    const lead = f.controlled.inputs.find(i => i.role === "taskLead")!;
    const call = async (tool: string) => toolData<{code?: string; blockedBy?: unknown[]; action?: string; url?: string}>(
      await invoke(lead, tool, tool === "run_check" ? { name: "Check", command: "fixture-check" } : { command: previewCommand }));
    const dispatch = invoke(lead, "delegate_worker", {workItems: [
      workItem("writer", ["a"]), workItem("next", ["b"], ["writer"]),
    ]});
    await waitFor(() => vi.mocked(f.runtime.engineering.requirePlan).mock.calls.length > 0);
    expect((await call("start_preview")).blockedBy).toEqual([{ status: "admitting" }]);
    admit.resolve();
    await dispatch;
    await waitFor(() => f.store.workItemOutcomes(f.task.id, 1).some(x => x.status === "claimed"));
    expect((await call("start_preview")).blockedBy).toMatchObject([
      { workItemId: "writer", status: "starting" }, { workItemId: "next", status: "queued" },
    ]);
    init.resolve();
    await waitFor(() => f.store.currentActiveWorkers().length === 1);
    const workerGates = replay.gates.filter(g => g.outcome === "WORKERS_ACTIVE");
    expect(workerGates.filter(g => g.tool === "start_preview")).toHaveLength(5);
    expect(workerGates.filter(g => g.tool === "run_check")).toHaveLength(1);
    for (const sample of workerGates) {
      expect(await call(sample.tool)).toMatchObject({ code: sample.outcome, action: "wait_for_events",
        blockedBy: [{ workItemId: "writer", status: "running", workerId: expect.any(String) },
          { workItemId: "next", status: "queued" }] });
    }
    await invoke(lead, "cancel_work_item", { assignmentId: "writer", goalRevision: 1 });
    expect((await call("run_check")).blockedBy).toMatchObject([{ status: "cancelling" }, { status: "queued" }]);
    stopping.resolve();
    await f.runtime.scope(f.task.id).workerJobs.drain();
    // The archived trace records the old gate. The live replacement directs
    // the lead to prepare a candidate, not to update the target branch.
    await expect(call("start_preview")).rejects.toMatchObject({ code: "DELIVERY_NOT_READY", message: expect.stringContaining("准备交付候选") });
    expect(checkpoint).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    expect(command.mock.calls.some(args => args[2] === "fixture-check")).toBe(false);
    expect(f.store.checks(f.task.id)).toEqual([]);
    await waitFor(() => !f.runtime.snapshot().busySessionIds.includes(sessionId));
    expect(await taskTools(lead).check("source")).toMatchObject({ exitCode: 0 });
    const candidate = await taskTools(lead).call<{ worktree: string }>("prepare_delivery", integrationInput);
    const ready = await call("start_preview");
    expect(ready).toMatchObject({ phase: "candidate", url: expect.stringMatching(/^http:/) });
    expect(candidate.worktree).not.toBe(f.task.worktree);
    expect(await gitHead(f.project)).toBe(f.base);
    expect(await (await fetch(ready.url!)).text()).toContain("<button");
    expect(preview).toHaveBeenCalledTimes(1);
  } finally {
    admit.resolve(); init.resolve(); stopping.resolve(); work.resolve(); await f.close();
  }
});

it.each(["early", "question", "main", "cancel", "settle", "pause", "goal update"] as const)(
  "consumes only current write reviews across %s", async timing => {
    const first = gate(), work = gate();
    const reviews: { range: string }[][] = [];
    let peakLead = 0, activeLead = 0;
    const fixture = timing === "settle" ? realDeliveryFixture : completionFixture;
    const f = await fixture(async (input, text, signal) => {
      if (input.role === "worker") {
        if (input.name === "source") await work.promise;
        return '{"status":"completed","summary":"done"}';
      }
      if (input.role !== "taskLead") return "Notified";
      peakLead = Math.max(peakLead, ++activeLead);
      try {
        const prompt = JSON.parse(text);
        if (prompt.event === "task_start") {
          await invoke(input, "delegate_worker", { workItems: [
            workItem("source", ["source.md"]), workItem("downstream", ["check.md"], ["source"]),
          ] }, signal);
          if (timing === "question") await invoke(input, "ask_user", { kind: "text", question: "Review?" }, signal);
          if (timing === "main") await invoke(input, "ask_main", { message: "Need a decision" }, signal);
          if (timing === "settle") {
            const result = toolData(await invoke(input, "start_preview", { command: "preview" }, signal));
            expect(result).toMatchObject({ code: "WORKERS_ACTIVE" });
          }
          await first.promise;
        }
        if (timing === "settle" && prompt.event === "task_continue") await submitCandidate(input, signal);
        if (timing === "settle" && prompt.event === "delivery_synchronized") await finishIntegrated(input, signal);
        if (prompt.workerReviews) {
          reviews.push(prompt.workerReviews);
          if (timing === "cancel")
            await invoke(input, "cancel_work_item", { assignmentId: "source", goalRevision: 1 }, signal);
        }
        return "Reviewed";
      } finally { activeLead--; }
    });
    vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
    const scope = f.runtime.scope(f.task.id);
    try {
      for (const path of ["source.md", "probe.md"]) await writeFile(join(f.task.worktree!, path), "output");
      await f.runtime.resume(f.task.id);
      await waitFor(() => f.store.currentActiveWorkers().length === 1);
      const observe = f.controlled.inputs.find(i => i.name === "source")!.onWorkerWrite!;
      observe(join(f.task.worktree!, "source.md"));
      if (timing !== "cancel") observe(join(f.task.worktree!, "probe.md"));
      expect(scope.workerJobs.pendingWriteReviews().length).toBe(timing === "cancel" ? 1 : 2);
      expect(reviews).toEqual([]);
      if (timing === "pause" || timing === "goal update") {
        const stop = timing === "pause" ? f.runtime.pause(f.task.id) :
          f.runtime.changeGoal(f.task.originMainSessionId, f.task.id, 1, {
            title: "Replan", goal: "Update goal", criteria: ["Evidence"],
          }).catch(() => {});
        await waitFor(() => scope.controller.signal.aborted);
        first.resolve(); work.resolve(); await stop;
        observe(join(f.task.worktree!, "source.md"));
        expect(scope.workerJobs.pendingWriteReviews()).toEqual([]);
        expect(reviews).toEqual([]);
        return;
      }
      if (timing === "settle") {
        work.resolve();
        await scope.workerJobs.drain();
      }
      first.resolve();
      if (timing === "question" || timing === "main") {
        await waitFor(() => !scope.leadTurn);
        expect(reviews).toEqual([]);
        if (timing === "question") {
          const sid = scope.lead!.record.sessionId;
          await f.runtime.answer(sid, { questionId: f.store.session(sid).pendingQuestionId!, optionIds: [], text: "Go" });
        } else work.resolve();
      }
      if (timing === "main" || timing === "settle") {
        await scope.job;
        expect(reviews).toEqual([]);
        if (timing === "settle") expect(f.store.task(f.task.id).status).toBe("completed");
      } else {
        await waitFor(() => reviews.length > 0);
        if (timing === "cancel") {
          await scope.workerJobs.drain();
          observe(join(f.task.worktree!, "probe.md"));
        }
        expect(reviews.map(r => r.map(fact => fact.range))).toEqual([timing === "cancel" ? ["inside"] : ["inside","outside"]]);
        expect(scope.workerJobs.pendingWriteReviews()).toEqual([]);
      }
      expect(peakLead).toBe(1);
    } finally { first.resolve(); work.resolve(); await f.close(); }
  },
);

it("counts only executing implementation Workers through initialization and completion", async () => {
  let releaseInit!: () => void, releaseWork!: () => void, initializing = false;
  const initGate = new Promise<void>(resolve => { releaseInit = resolve; });
  const workGate = new Promise<void>(resolve => { releaseWork = resolve; });
  const f = await completionFixture(async (input, _text, signal) => {
    if (input.role === "worker") {
      await workGate;
      return JSON.stringify({ status: "completed", summary: "done" });
    }
    void invoke(input, "delegate_worker", {
      workItems: [workItem("First", ["first"]), workItem("Second", ["second"])],
    }, signal).catch(() => {});
    await new Promise<void>((_resolve, reject) => signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true }));
    return "";
  });
  const create = f.controlled.factory.createActor.bind(f.controlled.factory);
  f.controlled.factory.createActor = async input => {
    if (input.role === "worker" && input.name === "Second") { initializing = true; await initGate; }
    return create(input);
  };
  try {
    vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
    await f.runtime.resume(f.task.id);
    await waitFor(() => initializing && f.store.currentActiveWorkers().length === 1);
    expect(f.store.currentActiveWorkers().map(worker => worker.name)).toEqual(["First"]);
    releaseInit();
    await waitFor(() => f.store.currentActiveWorkers().length === 2);
    expect(f.store.currentActiveWorkers().map(worker => worker.name).sort()).toEqual(["First", "Second"]);
    releaseWork();
    await waitFor(() => f.store.currentActiveWorkers().length === 0);
  } finally { releaseInit(); releaseWork(); await f.close(); }
});

it("does not finish a verified goal while a Worker is still initializing", async () => {
  let initializing = false, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role === "worker") return "Worker finished";
    if (input.role !== "taskLead") return "Notified";
    if (JSON.parse(text).event === "task_start") {
      void invoke(input, "delegate_worker", {
        name: "Initializing Worker", objective: "Complete the assigned work", assignment: "Read the current result", thinkingLevel: "low",
      }, signal).catch(() => {});
      await waitFor(() => initializing);
    } else if (JSON.parse(text).event === "task_continue") await submitCandidate(input, signal);
    else if (JSON.parse(text).event === "delivery_synchronized") await finishIntegrated(input, signal);
    return "Reviewing";
  });
  const create = f.controlled.factory.createActor.bind(f.controlled.factory);
  f.controlled.factory.createActor = async input => {
    if (input.role === "worker") { initializing = true; await gate; }
    return create(input);
  };
  try {
    vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
    await f.runtime.resume(f.task.id);
    await waitFor(() => initializing && f.store.executions(f.task.id)
      .some(execution => execution.role === "taskLead" && execution.status === "completed"));
    expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
    expect(f.runtime.scope(f.task.id).workers.size).toBe(0);
    expect(f.runtime.scope(f.task.id).workerJobs.size).toBe(1);
    const input = f.runs()[0]!.input;
    expect(await taskTools(input).call("finish_task", { summary: "Too early" }))
      .toMatchObject({ code: "WORKERS_ACTIVE", action: "wait_for_events" });
    expect(f.store.task(f.task.id)).toMatchObject({ status: "running", result: null });
    release();
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "task_continue", "delivery_synchronized"]);
  } finally { release(); await f.close(); }
});

it.each(["early", "late"] as const)("delivers a %s answer before automatically completing an otherwise verified goal", async (timing) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    const event = JSON.parse(text).event;
    if (event === "task_start") await submitCandidate(input, signal);
    else if (event === "delivery_synchronized") {
      await finishIntegrated(input, signal);
      await invoke(input, "ask_user", { question: "补充交付说明？", kind: "text" }, signal);
      await gate;
    }
    return "Reviewed";
  });
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => f.controlled.inputs.some(input => input.role === "taskLead"));
    const lead = f.controlled.inputs.find(input => input.role === "taskLead")!;
    await waitFor(() => !!f.store.session(lead.sessionId).pendingQuestionId);
    if (timing === "late") {
      release();
      await waitFor(() => !f.runtime.scope(f.task.id).leadTurn);
    }
    expect(f.store.task(f.task.id)).toMatchObject({ status: "running", result: null });
    expect(f.events()).toEqual(["task_start", "delivery_synchronized"]);
    const answer = { questionId: f.store.session(lead.sessionId).pendingQuestionId!, optionIds: [], text: "沿用已验证成果即可" };
    await f.runtime.answer(lead.sessionId, answer);
    expect(f.store.session(lead.sessionId).pendingQuestionId).toBeNull();
    await expect(f.runtime.answer(lead.sessionId, answer)).rejects.toMatchObject({ code: "QUESTION_ANSWERED" });
    release();
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "delivery_synchronized", "question_answer"]);
    expect(JSON.parse(f.runs().at(-1)!.text)).toMatchObject({ event: "question_answer", answer: { content: "沿用已验证成果即可" } });
  } finally { release(); await f.close(); }
});

it("retains an accepted answer when another question is published before the turn ends", async () => {
  let releaseFirst!: () => void, releaseSecond!: () => void;
  const first = new Promise<void>(resolve => { releaseFirst = resolve; });
  const second = new Promise<void>(resolve => { releaseSecond = resolve; });
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    const event = JSON.parse(text).event;
    if (event === "task_start") await submitCandidate(input, signal);
    else if (event === "delivery_synchronized") {
      await finishIntegrated(input, signal);
      await invoke(input, "ask_user", { question: "第一项说明？", kind: "text" }, signal);
      await first;
      await invoke(input, "ask_user", { question: "第二项说明？", kind: "text" }, signal);
      await second;
    }
    return "Reviewed";
  });
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => f.controlled.inputs.some(input => input.role === "taskLead"));
    const lead = f.controlled.inputs.find(input => input.role === "taskLead")!;
    await waitFor(() => !!f.store.session(lead.sessionId).pendingQuestionId);
    const firstId = f.store.session(lead.sessionId).pendingQuestionId!;
    await f.runtime.answer(lead.sessionId, { questionId: firstId, optionIds: [], text: "说明一" });
    releaseFirst();
    await waitFor(() => !!f.store.session(lead.sessionId).pendingQuestionId);
    const secondId = f.store.session(lead.sessionId).pendingQuestionId!;
    await f.runtime.answer(lead.sessionId, { questionId: secondId, optionIds: [], text: "说明二" });
    await expect(f.runtime.finish(f.task.id, "Too early")).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    releaseSecond();
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "delivery_synchronized", "question_answer", "question_answer"]);
    expect(f.runs().slice(2).map(run => JSON.parse(run.text))).toMatchObject([
      { question: { id: firstId }, answer: { content: "说明一" } },
      { question: { id: secondId }, answer: { content: "说明二" } },
    ]);
  } finally { releaseFirst(); releaseSecond(); await f.close(); }
});

it("reports a repository read error after synchronization without automatically retrying the TaskLead", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Notified";
    if (JSON.parse(text).event === "task_start") await submitCandidate(input, signal);
    else if (JSON.parse(text).event === "delivery_synchronized") {
      await finishIntegrated(input, signal);
      const git = f.runtime.engineering.git.bind(f.runtime.engineering);
      vi.spyOn(f.runtime.engineering, "git").mockImplementation(async (...args) => {
        if (args[1] === f.task.worktree && args[2].includes("--show-toplevel")) throw new Error("Cannot read repository");
        return git(...args);
      });
    } else throw new Error(`Unexpected Task event: ${text}`);
    return "Reviewed";
  });
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("failed");
    expect(f.events()).toEqual(["task_start", "delivery_synchronized"]);
    expect(f.store.task(f.task.id)).toMatchObject({ pauseReason: "Cannot read repository", result: null });
  } finally { await f.close(); }
});

it("confirms once, delegates actual scope work and pauses all workers without coupling Main stop", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let runtime: Runtime;
  const controlled = controlledFactory(
    config,
    store,
    async (input, _text, signal) => {
      if (input.role === "main") return "Main summary";
      if (input.role === "taskLead") {
        await invoke(
          input,
          "delegate_worker",
          {
            name: "Coder",
            objective: "Complete the assigned work", assignment: "Wait for task cancellation",
            thinkingLevel: "medium",
          },
          signal,
        );
        return "Waiting";
      }
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        ),
      );
      return "unreachable";
    },
  );
  runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  stubTaskPreparation(runtime);
  const a = store.sessions()[0]!,
    b = store.createSession("Main B");
  const goal = { title: "Goal", goal: "Build a page", criteria: ["Works"] };
  await reviewedProposalFixture(runtime, a.id, goal);
  expect(store.listTasks()).toHaveLength(0);
  expect(
    store.messages(a.id).find((m) => m.proposal)?.type,
  ).toBe("attention");
  const task = await runtime.confirm(
    a.id,
    store.session(a.id).pendingProposal!.id,
  );
  expect("id" in task).toBe(true);
  const id = store.listTasks()[0]!.id;
  await waitFor(() => runtime.scope(id).workers.size === 1);
  expect(controlled.inputs.filter((i) => i.role === "taskLead")).toHaveLength(
    1,
  );
  const worker = controlled.inputs.find((i) => i.role === "worker")!;
  const lead = controlled.inputs.find((i) => i.role === "taskLead")!;
  expect(worker.tools.map((t) => t.name)).not.toContain("finish_task");
  expect(lead.tools.map((t) => t.name)).not.toContain("send_message");
  expect(worker.tools.map((t) => t.name)).not.toContain("send_message");
  await expect(invoke(worker, "read_scope", { taskId: "not-this-scope" })).rejects.toThrow();
  const read = await invoke(worker, "read_scope", {});
  expect(JSON.stringify(read)).toContain(id);
  expect(JSON.stringify(read)).not.toContain("not-this-scope");
  await runtime.stopSession(a.id);
  expect(store.task(id).status).toBe("running");
  await runtime.pause(id, "Scope-wide pause");
  expect(store.task(id).status).toBe("paused");
  expect(
    store
      .executions(id)
      .filter((e) => e.role === "worker")
      .every((e) => e.status === "paused"),
  ).toBe(true);
  await waitFor(() =>
    store.messages(a.id).some((m) => m.content === "Main summary"),
  );
  expect(store.messages(b.id)).toEqual([]);
  await expect(runtime.confirm(a.id, "expired-confirmation")).rejects.toThrow(
    "摘要已变化",
  );
  await runtime.close();
  store.close();
});

it("binds ask_user to the calling Main or TaskLead and keeps it away from Workers", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role === "main") {
        await invoke(
          input,
          "ask_user",
          {
            question: "Main 问题",
            kind: "single",
            options: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
          },
          signal,
        );
        return "Main asked";
      }
      if (input.role === "taskLead") {
        void invoke(
          input,
          "delegate_worker",
          { name: "Reader", objective: "Complete the assigned work", assignment: "Read", thinkingLevel: "low" },
          signal,
        ).catch(() => {});
        await invoke(
          input,
          "ask_user",
          {
            question: "TaskLead 问题",
            kind: "multi",
            options: [
              { id: "x", label: "X" },
              { id: "y", label: "Y" },
            ],
          },
          signal,
        );
        return "Lead asked";
      }
      return "Worker read";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory),
    a = store.sessions()[0]!,
    b = store.createSession("Main B");
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  try {
    await runtime.send(a.id, "ask main");
    await waitFor(() => !!store.session(a.id).pendingQuestionId);
    const mainQuestion = store
      .messages(a.id)
      .find((message) => message.question)!;
    expect(mainQuestion.type).toBe("attention");
    expect(store.messages(b.id)).toEqual([]);
    const mainInput = controlled.inputs.find((input) => input.role === "main")!;
    expect(mainInput.tools.map((tool) => tool.name)).toContain("ask_user");
    await expect(
      invoke(mainInput, "ask_user", {
        question: " ",
        kind: "text",
      }),
    ).rejects.toThrow();
    await expect(
      invoke(mainInput, "ask_user", {
        question: "重复选项",
        kind: "single",
        options: [{ id: "same", label: "A" }, { id: "same", label: "B" }],
      }),
    ).rejects.toThrow("重复");
    expect(store.session(a.id).pendingQuestionId).toBe(mainQuestion.id);
    const task = store.insertTask(
      taskFixture(store, { status: "running", worktree: root }),
    );
    const taskSession = store.createSession(task.title, task.id);
    await runtime.send(taskSession.id, "ask lead");
    await waitFor(() => !!store.session(taskSession.id).pendingQuestionId);
    const leadQuestion = store
      .messages(taskSession.id)
      .find((message) => message.question)!;
    expect(leadQuestion.type).toBe("normal");
    expect(
      store
        .eventList()
        .find(
          (event) =>
            (event.data.message as { id?: string } | undefined)?.id ===
            leadQuestion.id,
        )?.role,
    ).toBe("taskLead");
    await waitFor(() =>
      controlled.inputs.some((input) => input.role === "worker"),
    );
    const worker = controlled.inputs.find((input) => input.role === "worker")!;
    expect(worker.tools.map((tool) => tool.name)).not.toContain("ask_user");
    expect(worker.tools.map((tool) => tool.name)).not.toContain("ask_main");
  } finally {
    await runtime.close();
    store.close();
  }
});

it("routes an answer to A while B pauses and resumes and C continues working", async () => {
  let aId: string, cId: string;
  let advanceC!: () => void;
  const cMayReport = new Promise<void>(resolve => { advanceC = resolve; });
  const f = await completionFixture(async (input, text, signal) => {
    if (input.taskId === aId && JSON.parse(text).event === "task_start") {
      await invoke(input, "ask_user", { question: "A 的验收条件？", kind: "text" }, signal);
      return "等待 A 的回答";
    }
    if (input.taskId === cId) {
      await cMayReport;
      await invoke(input, "report_progress", { summary: "C 已完成独立检查" }, signal);
    }
    if (!signal.aborted)
      await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    return "结束";
  });
  aId = f.task.id;
  const peer = (name: string) => f.store.insertTask(taskFixture(f.store, {
    status: "paused", worktree: f.config.project, changeRoot: join(f.config.project, name),
  }));
  const b = peer("B"), c = peer("C");
  cId = c.id;
  try {
    await Promise.all([aId, b.id, c.id].map(id => f.runtime.resume(id)));
    const aSession = f.store.createSession("A", aId);
    await waitFor(() => !!f.store.session(aSession.id).pendingQuestionId &&
      f.controlled.runs.filter(run => run.input.role === "taskLead").length === 3);
    const questionId = f.store.session(aSession.id).pendingQuestionId!;
    const bScope = f.runtime.scope(b.id);
    await f.runtime.pause(b.id);
    advanceC();
    await waitFor(() => f.store.task(c.id).phase === "C 已完成独立检查");
    expect(f.store.session(aSession.id).pendingQuestionId).toBe(questionId);

    await f.runtime.answer(aSession.id, { questionId, optionIds: [], text: "按 A 的条件验收" });
    const leadRuns = () => f.controlled.runs.filter(run => run.input.role === "taskLead");
    await waitFor(() => leadRuns().some(run => JSON.parse(run.text).event === "question_answer"));
    expect(f.store.task(b.id).status).toBe("paused");
    await f.runtime.resume(b.id);
    await waitFor(() => leadRuns().filter(run => run.input.taskId === b.id).length === 2);
    expect(f.runtime.scope(b.id)).toBe(bScope);
    expect(leadRuns().filter(run => JSON.parse(run.text).event === "question_answer")
      .map(run => [run.input.taskId, JSON.parse(run.text).answer.content])).toEqual([[aId, "按 A 的条件验收"]]);
    expect(f.store.listTasks().every(task => task.status === "running")).toBe(true);
  } finally { advanceC(); await f.close(); }
});

it("waits a running TaskLead for exactly one answer while Workers finish", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role === "main") return "Main";
      if (input.role === "worker") return "Worker completed";
      if (text.includes("task_start")) {
        void invoke(
          input,
          "delegate_worker",
          { name: "Waiting Worker", objective: "Complete the assigned work", assignment: "Work", thinkingLevel: "low" },
          signal,
        ).catch(() => {});
        await invoke(
          input,
          "ask_user",
          {
            question: "继续当前实现吗？",
            kind: "confirm",
            options: [
              { id: "yes", label: "继续" },
              { id: "no", label: "停止" },
            ],
          },
          signal,
        );
        return "等待回答";
      }
      return "继续实现";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  stubTaskPreparation(runtime);
  const main = store.sessions()[0]!;
  await reviewedProposalFixture(runtime, main.id, {
    title: "Question task",
    goal: "Implement waiting",
    criteria: ["Works"],
  });
  await runtime.confirm(main.id, store.session(main.id).pendingProposal!.id);
  const task = store.listTasks()[0]!,
    taskSession = store.createSession(task.title, task.id);
  try {
    await waitFor(() => !!store.session(taskSession.id).pendingQuestionId);
    const question = store
      .messages(taskSession.id)
      .find((message) => message.question)!;
    await waitFor(() =>
      store
        .executions(task.id)
        .some((execution) => execution.role === "worker" && execution.status === "completed"),
    );
    expect(store.task(task.id).status).toBe("running");
    expect(
      controlled.runs.filter((run) => run.input.role === "taskLead"),
    ).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(
      controlled.runs.filter((run) => run.input.role === "taskLead"),
    ).toHaveLength(1);
    expect(
      controlled.runs.some((run) => run.text.includes("task_continue")),
    ).toBe(false);
    expect(store.session(taskSession.id).pendingQuestionId).toBe(question.id);
    const accepted = await runtime.answer(taskSession.id, {
      questionId: question.id,
      optionIds: ["yes"],
      text: "",
    });
    expect(accepted.accepted).toBe(true);
    await waitFor(() =>
      controlled.runs.some((run) => run.text.includes("question_answer")),
    );
    const answered = controlled.runs.filter((run) =>
      run.text.includes("question_answer"),
    );
    expect(answered).toHaveLength(1);
    expect(answered[0]?.input.role).toBe("taskLead");
    expect(answered[0]?.text).toContain(question.content);
    expect(answered[0]?.text).not.toContain("task_continue");
    expect(
      controlled.inputs.filter((input) => input.role === "taskLead"),
    ).toHaveLength(1);
    expect(store.task(task.id).status).toBe("running");
  } finally {
    await runtime.pause(task.id);
    await runtime.close();
    store.close();
  }
});

it.each(["answer first", "worker first", "together"] as const)(
  "keeps an owned question on the original TaskLead when the answer and settlement arrive %s",
  async timing => {
    const work = gate();
    let liveTurns = 0, mostLiveTurns = 0;
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (input.role === "worker") {
        await work.promise;
        return "Worker settled";
      }
      if (input.role !== "taskLead") return "Notified";
      ++liveTurns;
      mostLiveTurns = Math.max(mostLiveTurns, liveTurns);
      try {
        if (text.includes('"event":"task_start"')) {
          await invoke(input, "delegate_worker", { name: "A", objective: "Complete the assigned work", assignment: "Review", thinkingLevel: "low" }, signal);
          return "Worker dispatched";
        }
        if (text === "Ask a question during the work") {
          await invoke(input, "ask_user", { question: "Which already approved check comes first?", kind: "text" }, signal);
          return "Waiting for your choice";
        }
        if (text.includes('"event":"question_answer"')) return "Answer received";
        if (JSON.parse(text).event === "task_continue") await submitCandidate(input, signal);
        else if (JSON.parse(text).event === "delivery_synchronized") await finishIntegrated(input, signal);
        return "Reviewing";
      } finally { --liveTurns; }
    });
    vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
    const answered = () => f.controlled.runs.filter(run => run.input.role === "taskLead" &&
      run.text.includes('"event":"question_answer"'));
    try {
      await f.runtime.resume(f.task.id);
      await waitFor(() => f.store.currentActiveWorkers().length === 1);
      const session = f.store.createSession(f.task.title, f.task.id);
      await f.runtime.send(session.id, "Ask a question during the work");
      await waitFor(() => f.store.messages(session.id).some(message => message.content === "Waiting for your choice"));
      const questionId = f.store.session(session.id).pendingQuestionId!;
      const answer = () => f.runtime.answer(session.id, { questionId, optionIds: [], text: "Keyboard first" });
      if (timing === "worker first") {
        work.resolve();
        await waitFor(() => f.runtime.scope(f.task.id).workerJobs.size === 0);
        expect(f.store.task(f.task.id).status).toBe("running");
        expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(2);
      }
      const submission = answer();
      if (timing === "together") work.resolve();
      await submission;
      await waitFor(() => f.store.messages(session.id).some(message => message.content === "Answer received"));
      if (timing === "answer first") expect(f.store.currentActiveWorkers()).toHaveLength(1);
      work.resolve();
      await f.waitStatus("completed");
      expect(answered()).toHaveLength(1);
      expect(answered()[0]!.input.sessionId).toBe(session.id);
      expect(mostLiveTurns).toBe(1);
    } finally { work.resolve(); await f.close(); }
  },
);

it("rechecks a foreground question before starting an already selected background continuation", async () => {
  const workerA = gate(), workerB = gate();
  const attemptedContinuation = gate();
  const f = await completionFixture(async (input, text, signal) => {
    if (input.role === "worker") {
      await (input.name === "A" ? workerA : workerB).promise;
      return JSON.stringify({ status: "completed", summary: "Done" });
    }
    if (text.includes('"event":"task_start"')) {
      await invoke(input, "delegate_worker", { workItems: [workItem("A", ["a.ts"])] }, signal);
      await invoke(input, "delegate_worker", { workItems: [workItem("B", ["b.ts"])] }, signal);
      return "Dispatched";
    }
    if (text === "Ask before you continue") {
      await invoke(input, "ask_user", { question: "Which check first?", kind: "text" }, signal);
      return "Waiting for confirmation";
    }
    if (text.includes('"event":"question_answer"')) return "Answer received";
    return "Reviewing";
  });
  vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
  const session = f.store.createSession(f.task.title, f.task.id);
  const scheduling = f.runtime as unknown as {
    runScheduledLead(...args: unknown[]): Promise<unknown>;
  };
  const runScheduledLead = scheduling.runScheduledLead.bind(f.runtime);
  let scheduled = 0;
  vi.spyOn(scheduling, "runScheduledLead").mockImplementation(async (...args) => {
    if (++scheduled !== 2) return runScheduledLead(...args);
    // Admit a foreground turn after the background loop has selected its
    // continuation, but before the final idle boundary starts a model call.
    await f.runtime.send(session.id, "Ask before you continue");
    await waitFor(() => f.store.messages(session.id).some(message => message.content === "Waiting for confirmation"));
    try { return await runScheduledLead(...args); }
    finally { attemptedContinuation.resolve(); }
  });
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => f.store.currentActiveWorkers().length === 2);
    workerA.resolve();
    await attemptedContinuation.promise;
    const questionId = f.store.session(session.id).pendingQuestionId!;
    expect(questionId).toBeTruthy();
    expect(f.controlled.runs.some(run => run.text.includes('"event":"task_continue"'))).toBe(false);
    expect(f.store.currentActiveWorkers().map(worker => worker.name)).toEqual(["B"]);
    await f.runtime.answer(session.id, { questionId, optionIds: [], text: "Keyboard first" });
    await waitFor(() => f.store.messages(session.id).some(message => message.content === "Answer received"));
    expect(f.controlled.runs.filter(run => run.text.includes('"event":"question_answer"'))).toHaveLength(1);
  } finally {
    workerA.resolve();
    workerB.resolve();
    await f.close();
  }
});

it("pause ends a pending question wait and a later answer does not resume the Task", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role === "main") return "Main";
      if (input.role === "worker") return "Worker";
      if (text.includes("task_start")) {
        await invoke(
          input,
          "ask_user",
          { question: "暂停后还继续吗？", kind: "action", options: [{ id: "go", label: "继续" }] },
          signal,
        );
        return "等待回答";
      }
      return "已回答";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory);
  stubTaskPreparation(runtime);
  const main = store.sessions()[0]!;
  await reviewedProposalFixture(runtime, main.id, {
    title: "Pause task",
    goal: "Pause waiting",
    criteria: ["Works"],
  });
  await runtime.confirm(main.id, store.session(main.id).pendingProposal!.id);
  const task = store.listTasks()[0]!,
    taskSession = store.createSession(task.title, task.id);
  try {
    await waitFor(() => !!store.session(taskSession.id).pendingQuestionId);
    const question = store
      .messages(taskSession.id)
      .find((message) => message.question)!;
    await runtime.pause(task.id, "User pause");
    expect(store.task(task.id).status).toBe("paused");
    const accepted = await runtime.answer(taskSession.id, {
      questionId: question.id,
      optionIds: ["go"],
      text: "",
    });
    expect(accepted.accepted).toBe(true);
    await waitFor(() =>
      controlled.runs.some((run) => run.text.includes("question_answer")),
    );
    expect(store.task(task.id).status).toBe("paused");
  } finally {
    await runtime.pause(task.id).catch(() => {});
    await runtime.close();
    store.close();
  }
});

it("hands early and late answers to Main exactly once without closing ordinary chat", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let hold = true;
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role !== "main") return "Worker";
      if (text === "ask") {
        await invoke(
          input,
          "ask_user",
          {
            question: "先做哪一项？",
            kind: "single",
            options: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
          },
          signal,
        );
        if (hold) await gate;
        return "问题已发布";
      }
      return "收到";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory),
    a = store.sessions()[0]!,
    b = store.createSession("Main B");
  try {
    void runtime.send(a.id, "ask");
    await waitFor(() => !!store.session(a.id).pendingQuestionId);
    const question = store.messages(a.id).find((message) => message.question)!;
    await runtime.send(a.id, "普通聊天不会回答问题");
    expect(store.session(a.id).pendingQuestionId).toBe(question.id);
    await runtime.answer(a.id, {
      questionId: question.id,
      optionIds: ["a"],
      text: "",
    });
    release();
    await waitFor(() =>
      controlled.runs.some((run) => run.text.includes("question_answer")),
    );
    expect(
      controlled.runs.filter((run) => run.text.includes("question_answer")),
    ).toHaveLength(1);
    expect(
      store.messages(a.id).filter((message) => message.role === "user"),
    ).toHaveLength(3);
    hold = false;
    await runtime.send(a.id, "ask");
    await waitFor(() => !!store.session(a.id).pendingQuestionId);
    const lateQuestion = store
      .messages(a.id)
      .find(
        (message) =>
          message.question &&
          message.id === store.session(a.id).pendingQuestionId,
      )!;
    await runtime.answer(a.id, {
      questionId: lateQuestion.id,
      optionIds: ["b"],
      text: "",
    });
    await waitFor(
      () =>
        controlled.runs.filter((run) => run.text.includes("question_answer"))
          .length === 2,
    );
    expect(
      controlled.runs.filter((run) => run.text.includes("question_answer")),
    ).toHaveLength(2);
    await runtime.send(b.id, "hello B");
    await waitFor(() =>
      controlled.runs.some(
        (run) => run.input.sessionId === b.id && run.text === "hello B",
      ),
    );
    expect(store.session(a.id).pendingQuestionId).toBeNull();
  } finally {
    release();
    await runtime.close();
    store.close();
  }
});

it("keeps an accepted answer when the following model call fails and never resends it", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role !== "main") return "Worker";
      if (text === "ask") {
        await invoke(
          input,
          "ask_user",
          { question: "这次会失败吗？", kind: "text" },
          signal,
        );
        return "问题已发布";
      }
      throw new Error("Controlled model failure");
    },
  );
  const runtime = new Runtime(config, store, controlled.factory),
    main = store.sessions()[0]!;
  try {
    await runtime.send(main.id, "ask");
    await waitFor(() => !!store.session(main.id).pendingQuestionId);
    const question = store.messages(main.id).find((message) => message.question)!;
    const accepted = await runtime.answer(main.id, {
      questionId: question.id,
      optionIds: [],
      text: "会失败",
    });
    expect(accepted.accepted).toBe(true);
    await waitFor(() =>
      store
        .messages(main.id)
        .some((message) => message.content.includes("操作未完成")),
    );
    expect(
      store.messages(main.id).find((message) => message.id === accepted.message.id)
        ?.content,
    ).toBe("会失败");
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(
      controlled.runs.filter((run) => run.text.includes("question_answer")),
    ).toHaveLength(1);
    expect(
      store.messages(main.id).filter((message) => message.replyToQuestionId === question.id),
    ).toHaveLength(1);
  } finally {
    await runtime.close();
    store.close();
  }
});

it("does not start a waiting Main for background Task notifications", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role !== "main") return "Worker";
      if (text === "ask") {
        await invoke(
          input,
          "ask_user",
          { question: "继续吗？", kind: "text" },
          signal,
        );
        return "问题已发布";
      }
      return "收到回答";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory),
    main = store.sessions()[0]!;
  try {
    await runtime.send(main.id, "ask");
    await waitFor(() => !!store.session(main.id).pendingQuestionId);
    const task = store.insertTask(
      taskFixture(store, { status: "running", originMainSessionId: main.id }),
    );
    const sessionId = store.createSession(task.title, task.id).id;
    const lead = { role: "taskLead" as const, taskId: task.id, sessionId, name: "Lead", cwd: root,
      tools: runtime["leadTools"](sessionId, task.id) };
    const message = "等待 Main 决定替换范围";
    await invoke(lead, "ask_main", { message, waitForDecision: false });
    await runtime.pause(task.id, "Background pause");
    expect(store.eventList(task.id).filter(event => event.data.event === "lead_request").map(event => event.data))
      .toEqual([{ event: "lead_request", message }]);
    const question = store.messages(main.id).find((message) => message.question)!;
    expect(store.session(main.id).pendingQuestionId).toBe(question.id);
    await runtime.answer(main.id, {
      questionId: question.id,
      text: "继续",
      optionIds: [],
    });
    await waitFor(() =>
      controlled.runs.some((run) => run.text.includes("question_answer")),
    );
    expect(controlled.runs.map(run => run.text)).toEqual(["ask", expect.stringContaining("question_answer")]);
    expect(controlled.runs[1]!.text).toContain("继续");
  } finally {
    await runtime.close();
    store.close();
  }
});

it("records an explicit proposal rejection and rechecks the current proposal after model preflight", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Main reply"),
    runtime = new Runtime(config, store, controlled.factory),
    main = store.sessions()[0]!;
  try {
    await reviewedProposalFixture(runtime, main.id, {
      title: "Rejected goal",
      goal: "Do not run",
      criteria: ["Never"],
    });
    const rejected = store.session(main.id).pendingProposal!;
    const result = await runtime.confirm(main.id, rejected.id, "reject");
    expect("rejected" in result && result.rejected).toBe(true);
    expect(store.listTasks()).toEqual([]);
    expect(store.session(main.id).pendingProposal).toBeNull();
    const rejection = store.messages(main.id).find(
      (message) =>
        message.role === "user" &&
        message.content === "暂不创建任务：Rejected goal",
    );
    expect(rejection).toBeDefined();
    // A rejection must not carry the proposal id that apply_confirmed_change
    // treats as execution approval.
    expect(rejection?.proposal).toBeNull();
    await waitFor(() =>
      controlled.runs.some((run) => run.text.includes("proposal_rejected")),
    );
    await expect(
      runtime.confirm(main.id, rejected.id, "reject"),
    ).rejects.toThrow("摘要已变化");
    await reviewedProposalFixture(runtime, main.id, {
      title: "Race goal",
      goal: "Only current proposal runs",
      criteria: ["Current"],
    });
    const raced = store.session(main.id).pendingProposal!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const resolve = controlled.factory.resolveModel.bind(
      controlled.factory,
    );
    vi.spyOn(controlled.factory, "resolveModel").mockImplementation(
      async (...args) => {
        await gate;
        return resolve(...args);
      },
    );
    const pending = runtime.confirm(main.id, raced.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    store.patchSession(main.id, {
      pendingProposal: { ...raced, id: "P-replaced" },
    });
    release();
    await expect(pending).rejects.toThrow("摘要已变化");
    expect(store.listTasks()).toEqual([]);
  } finally {
    await runtime.close();
    store.close();
  }
});

it.each(["early", "late"] as const)("waits for a %s answer inside goal-update control before completing validation", async (timing) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let planRevision = 0;
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.name.includes("目标更新")) {
        if (text.includes("question_answer")) {
          await invoke(
            input,
            "complete_plan_update",
            { summary: "Updated" },
            signal,
          );
          return "Completed";
        }
        await writeFile(
          join(input.cwd, "openspec", "changes", "existing", "proposal.md"),
          `Updated confirmed goal ${++planRevision}`,
        );
        await invoke(
          input,
          "ask_user",
          {
            question: "按这个顺序继续吗？",
            kind: "confirm",
            options: [
              { id: "yes", label: "继续" },
              { id: "no", label: "停止" },
            ],
          },
          signal,
        );
        await gate;
        return "等待回答";
      }
      return "Main";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory),
    changeRoot = join(root, "openspec", "changes", "existing");
  vi.spyOn(runtime.engineering, "workflowSchema").mockResolvedValue(fixtureProposalSchema);
  await mkdir(changeRoot, { recursive: true });
  const task = store.insertTask(
    taskFixture(store, {
      status: "paused",
      worktree: root,
      changeName: "existing",
      changeRoot,
    }),
  );
  vi.spyOn(runtime.engineering, "cli").mockResolvedValue("{}");
  vi.spyOn(runtime.engineering, "refresh").mockImplementation(async () =>
    store.task(task.id),
  );
  vi.spyOn(
    runtime as unknown as { schedule(): void },
    "schedule",
  ).mockImplementation(() => {});
  const taskSession = store.createSession(task.title, task.id);
  const pending = runtime.changeGoal(task.originMainSessionId, task.id, 1, {
    title: "Revised",
    goal: "New confirmed behavior",
    criteria: ["Revised works"],
  });
  try {
    await waitFor(() => !!store.session(taskSession.id).pendingQuestionId);
    const question = store
      .messages(taskSession.id)
      .find((message) => message.question)!;
    expect(store.task(task.id).status).toBe("paused");
    expect(store.task(task.id).goalRevision).toBe(1);
    if (timing === "late") {
      release();
      await waitFor(() => store.executions(task.id).some(execution => execution.name.includes("目标更新") && execution.status === "completed"));
    }
    await runtime.answer(taskSession.id, {
      questionId: question.id,
      optionIds: ["yes"],
      text: "",
    });
    release();
    const updated = await pending;
    expect(updated.goalRevision).toBe(2);
    expect(updated.confirmedGoal).toBe("New confirmed behavior");
    expect(controlled.runs.filter(run => run.input.name.includes("目标更新") && run.text.includes("question_answer"))).toHaveLength(1);
  } finally {
    release();
    await pending.catch(() => {});
    await runtime.close();
    store.close();
  }
});

it("sends typed Main messages from the bound session and rejects invalid input", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Response"),
    runtime = new Runtime(config, store, controlled.factory),
    a = store.sessions()[0]!,
    b = store.createSession("Main B");
  await runtime.send(a.id, "hello");
  await runtime.send(b.id, "hello B");
  await waitFor(
    () => controlled.inputs.filter((input) => input.role === "main").length === 2,
  );
  const [mainA, mainB] = controlled.inputs.filter(
    (input) => input.role === "main",
  );
  await invoke(mainA!, "send_message", { content: "默认普通消息" });
  await invoke(mainA!, "send_message", {
    type: "attention",
    content: "请补充必要的验收信息",
  });
  await expect(
    invoke(mainA!, "send_message", { type: "urgent", content: "Unknown" }),
  ).rejects.toThrow();
  await expect(
    invoke(mainA!, "send_message", { type: "attention", content: "   " }),
  ).rejects.toThrow();
  await invoke(mainB!, "send_message", { content: "只属于 B" });
  expect(store.messages(a.id).map((message) => message.content)).toEqual(
    expect.arrayContaining(["默认普通消息", "请补充必要的验收信息"]),
  );
  expect(
    store.messages(a.id).find((message) => message.content === "默认普通消息")
      ?.type,
  ).toBe("normal");
  expect(
    store
      .messages(a.id)
      .find((message) => message.content === "请补充必要的验收信息")?.type,
  ).toBe("attention");
  expect(
    store.messages(b.id).some((message) => message.content === "只属于 B"),
  ).toBe(true);
  expect(
    store
      .messages(b.id)
      .some((message) => message.content === "请补充必要的验收信息"),
  ).toBe(false);
  const event = store
    .eventList()
    .find(
      (row) =>
        (row.data.message as { content?: string } | undefined)?.content ===
        "请补充必要的验收信息",
    );
  expect(event?.role).toBe("main");
  expect(event?.sessionId).toBe(a.id);
  await runtime.close();
  store.close();
});

it("shares worker results, preserves task identity and rejects stale goal updates", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Response"),
    runtime = new Runtime(config, store, controlled.factory);
  const task = store.insertTask(
    taskFixture(store, {
      status: "paused",
      goalRevision: 2,
      tags: ["保留"],
      worktree: root,
      changeRoot: join(root, "change"),
    }),
  );
  store.putExecution({
    id: newId("W"),
    taskId: task.id,
    sessionId: task.originMainSessionId,
    role: "worker",
    name: "A",
    model: "fixture",
    thinkingLevel: null,
    status: "completed",
    assignment: "Build",
    result: "Artifact is in app.js",
    createdAt: now(),
    updatedAt: now(),
  });
  expect(runtime.readScope(task.id).results[0]?.result).toBe(
    "Artifact is in app.js",
  );
  await expect(
    runtime.changeGoal(task.originMainSessionId, task.id, 1, {
      title: "New",
      goal: "Different",
      criteria: ["New behavior"],
    }),
  ).rejects.toThrow("版本 2");
  expect(store.task(task.id).confirmedGoal).toBe(task.confirmedGoal);
  expect(store.task(task.id).tags).toEqual(["保留"]);
  const a = store.createSession("Task A", task.id),
    b = store.createSession("Task B", task.id);
  expect(a.id).toBe(b.id);
  await runtime.send(a.id, "Inspect");
  await runtime.send(b.id, "Inspect again");
  await waitFor(() =>
    controlled.inputs.some((input) => input.role === "taskLead"),
  );
  expect(
    controlled.inputs.filter((input) => input.role === "taskLead"),
  ).toHaveLength(1);
  await runtime.close();
  store.close();
});

it("applies a goal change only after stopped work and successful artifact validation", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let planRevision = 0;
  const controlled = controlledFactory(
    config,
    store,
    async (input, _text, signal) => {
      if (input.name.includes("目标更新")) {
        expect(store.task(input.taskId!).status).toBe("paused");
        const shared = await invoke(input, "read_scope", {}, signal);
        const context = JSON.parse((shared.content[0] as { text: string }).text);
        expect(context.control.kind).toBe("goal_update");
        if (!planRevision) await invoke(input, "ask_main", { message: "正在更新计划", waitForDecision: false }, signal);
        expect(context.control.attachments.map((file: { name: string }) => file.name))
          .toEqual([planRevision ? "updated.md" : "original.md"]);
        await writeFile(
          join(input.cwd, "openspec", "changes", "existing", "proposal.md"),
          `Updated confirmed goal ${++planRevision}`,
        );
        await invoke(
          input,
          "complete_plan_update",
          { summary: "Updated" },
          signal,
        );
      }
      return "Updated";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory),
    changeRoot = join(root, "openspec", "changes", "existing");
  vi.spyOn(runtime.engineering, "workflowSchema").mockResolvedValue(fixtureProposalSchema);
  await mkdir(changeRoot, { recursive: true });
  const task = store.insertTask(
    taskFixture(store, {
      status: "paused",
      tags: ["旧标签"],
      worktree: root,
      changeName: "existing",
      changeRoot,
    }),
  );
  const materials = await prepareAttachments(
    ["original.md", "updated.md"].map((name) => ({
      name,
      mimeType: "text/plain",
      data: Buffer.from(name).toString("base64"),
    })),
  );
  await saveAttachmentFiles(config.dataDir, materials);
  store.message(task.originMainSessionId, "user", "Reference materials", {
    attachments: materials,
  });
  store.patchTask(task.id, { attachmentIds: [materials[0]!.id] });
  vi.spyOn(runtime.engineering, "cli").mockResolvedValue("{}");
  vi.spyOn(runtime.engineering, "refresh").mockImplementation(async () =>
    store.task(task.id),
  );
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  const updated = await runtime.changeGoal(
    task.originMainSessionId,
    task.id,
    1,
    {
      title: "Revised",
      goal: "New confirmed behavior",
      criteria: ["Revised works"],
      tags: [" 聊天 ", "UX", "ux"],
    },
  );
  expect(updated.id).toBe(task.id);
  expect(updated.goalRevision).toBe(2);
  expect(updated.confirmedGoal).toBe("New confirmed behavior");
  const request = () => controlled.runs.find(run => run.input.role === "main" && JSON.parse(run.text).event === "lead_request");
  await waitFor(() => !!request());
  const forwarded = JSON.parse(request()!.text);
  expect(forwarded).toMatchObject({ event: "lead_request", message: "正在更新计划", scope: {
    task: { id: task.id, goalRevision: 1, status: "paused" },
    control: { kind: "goal_update", goal: { goal: updated.confirmedGoal }, attachments: [{ name: "original.md" }] },
  } });
  expect(updated.attachmentIds).toEqual([materials[0]!.id]);
  expect(updated.tags).toEqual(["聊天", "UX"]);
  const replaced = await runtime.changeGoal(
    task.originMainSessionId,
    task.id,
    2,
    {
      title: "Replaced materials",
      goal: "Use the updated reference",
      criteria: ["Updated"],
      attachmentIds: [materials[1]!.id],
    },
  );
  expect(replaced.attachmentIds).toEqual([materials[1]!.id]);
  expect(replaced.tags).toEqual(["聊天", "UX"]);
  expect(
    controlled.runs.filter((run) => run.input.name.includes("目标更新")).at(-1)
      ?.text,
  ).toContain(materials[1]!.id);
  const broken = store.insertTask(
    taskFixture(store, {
      status: "paused",
      tags: ["保留"],
      worktree: root,
      changeName: "existing",
      changeRoot,
      attachmentIds: [materials[0]!.id],
    }),
  );
  vi.mocked(runtime.engineering.cli).mockRejectedValue(
    new Error("Invalid artifact"),
  );
  await expect(
    runtime.changeGoal(broken.originMainSessionId, broken.id, 1, {
      title: "Bad update",
      goal: "New goal",
      criteria: ["New"],
      attachmentIds: [materials[1]!.id],
      tags: ["不应生效"],
    }),
  ).rejects.toThrow();
  expect(store.task(broken.id).status).toBe("paused");
  expect(store.task(broken.id).goalRevision).toBe(1);
  expect(store.task(broken.id).attachmentIds).toEqual([materials[0]!.id]);
  expect(store.task(broken.id).tags).toEqual(["保留"]);
  await runtime.close();
  store.close();
});

it("keeps proposed tags in the proposal until confirmation and persists them on the new task", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Response"),
    runtime = new Runtime(config, store, controlled.factory);
  stubTaskPreparation(runtime);
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  const main = store.sessions()[0]!,
    existing = store.insertTask(
      taskFixture(store, { status: "paused", tags: ["保留"] }),
    );
  await reviewedProposalFixture(runtime, main.id, {
    title: "Tagged goal",
    goal: "Build a tagged page",
    criteria: ["Works"],
    tags: [" 聊天 ", "UX", "ux"],
  });
  expect(store.listTasks()).toHaveLength(1);
  expect(store.task(existing.id).tags).toEqual(["保留"]);
  expect(store.session(main.id).pendingProposal?.tags).toEqual(["聊天", "UX"]);
  const created = await runtime.confirm(
    main.id,
    store.session(main.id).pendingProposal!.id,
  );
  expect(store.task((created as Task).id).tags).toEqual(["聊天", "UX"]);

  runtime.proposal(
    main.id,
    {
      title: "Changed goal",
      goal: "Replace the tags",
      criteria: ["Works"],
      tags: ["新分类"],
    },
    { taskId: existing.id, baseRevision: 1 },
  );
  expect(store.task(existing.id).tags).toEqual(["保留"]);
  expect(store.session(main.id).pendingProposal?.tags).toEqual(["新分类"]);
  await runtime.close();
  store.close();
});

it("does not apply replacement tags when a goal update is stopped", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let entered!: () => void;
  const started = new Promise<void>((resolve) => (entered = resolve));
  const controlled = controlledFactory(config, store, async (input, _text, signal) => {
    if (!input.name.includes("目标更新")) return "Response";
    entered();
    await new Promise<void>((_resolve, reject) =>
      signal.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true },
      ),
    );
    return "";
  });
  const runtime = new Runtime(config, store, controlled.factory),
    changeRoot = join(root, "openspec", "changes", "existing");
  vi.spyOn(runtime.engineering, "workflowSchema").mockResolvedValue(fixtureProposalSchema);
  await mkdir(changeRoot, { recursive: true });
  const task = store.insertTask(
    taskFixture(store, {
      status: "paused",
      tags: ["保留"],
      worktree: root,
      changeName: "existing",
      changeRoot,
    }),
  );
  vi.spyOn(runtime.engineering, "cli").mockResolvedValue("{}");
  vi.spyOn(runtime.engineering, "refresh").mockImplementation(async () =>
    store.task(task.id),
  );
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  const updating = runtime.changeGoal(task.originMainSessionId, task.id, 1, {
    title: "Stopped goal",
    goal: "Should not replace tags",
    criteria: ["New"],
    tags: ["新分类"],
  });
  await started;
  await runtime.pause(task.id, "验收中停止目标更新");
  await expect(updating).rejects.toThrow();
  expect(store.task(task.id).tags).toEqual(["保留"]);
  await runtime.close();
  store.close();
});

it("exposes tag metadata maintenance only to Main and preserves task execution facts", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(
    config,
    store,
    async (input, _text, signal) => {
      if (input.role === "main") return "Response";
      if (input.role === "taskLead") {
        await invoke(
          input,
          "delegate_worker",
          { name: "Coder", objective: "Complete the assigned work", assignment: "Wait", thinkingLevel: "low" },
          signal,
        );
        return "";
      }
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        ),
      );
      return "";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  const main = store.sessions()[0]!;
  const completed = store.insertTask(
    taskFixture(store, {
      status: "completed",
      phase: "已验证并交付",
      worktree: root,
      goalRevision: 4,
      result: {
        summary: "Delivered",
        url: "http://127.0.0.1:9999",
        commitSha: "abc",
        mergeSha: "abc",
        checks: ["check-1"],
        deliveredAt: now(),
        previewStatus: "running",
      },
    }),
  );
  store.putExecution({
    id: "W-completed",
    taskId: completed.id,
    sessionId: completed.originMainSessionId,
    role: "worker",
    name: "Coder",
    model: "fixture/model",
    thinkingLevel: "high",
    status: "completed",
    assignment: "Build",
    result: "Done",
    createdAt: now(),
    updatedAt: now(),
  });
  store.check({
    id: "check-1",
    taskId: completed.id,
    name: "Tests",
    kind: "test",
    command: "pnpm test",
    codeSha: "abc",
    goalRevision: 4,
    exitCode: 0,
    output: "pass",
    createdAt: now(),
  });
  const running = store.insertTask(
    taskFixture(store, { status: "running", phase: "执行中", worktree: root }),
  );
  const taskSession = store.createSession("Task chat", running.id);
  await runtime.send(main.id, "hello");
  await runtime.send(taskSession.id, "inspect");
  await waitFor(
    () =>
      controlled.inputs.some((input) => input.role === "main") &&
      controlled.inputs.some((input) => input.role === "worker"),
  );
  const mainInput = controlled.inputs.find((input) => input.role === "main")!,
    leadInput = controlled.inputs.find((input) => input.role === "taskLead")!,
    workerInput = controlled.inputs.find((input) => input.role === "worker")!;
  expect(mainInput.tools.map((item) => item.name)).toContain("set_task_tags");
  expect(leadInput.tools.map((item) => item.name)).not.toContain("set_task_tags");
  expect(workerInput.tools.map((item) => item.name)).not.toContain("set_task_tags");

  const before = store.task(completed.id),
    executions = store.executions(completed.id),
    checks = store.checks(completed.id),
    taskCount = store.listTasks().length;
  const saved = await invoke(mainInput, "set_task_tags", {
    taskId: completed.id,
    tags: [" 聊天 ", "UX", "ux"],
  });
  expect(JSON.parse((saved as { content: { text: string }[] }).content[0]!.text)).toEqual({
    taskId: completed.id,
    tags: ["聊天", "UX"],
  });
  expect(store.task(completed.id)).toMatchObject({
    ...before,
    tags: ["聊天", "UX"],
  });
  expect(store.executions(completed.id)).toEqual(executions);
  expect(store.checks(completed.id)).toEqual(checks);
  expect(store.listTasks()).toHaveLength(taskCount);

  for (const tags of [
    ["   "],
    ["bad\u0007name"],
    ["x".repeat(41)],
    ["only", 3],
    Array.from({ length: 11 }, (_, index) => `t${index}`),
  ]) {
    await expect(
      invoke(mainInput, "set_task_tags", { taskId: completed.id, tags }),
    ).rejects.toThrow();
    expect(store.task(completed.id).tags).toEqual(["聊天", "UX"]);
  }
  await expect(
    invoke(mainInput, "set_task_tags", { taskId: "T-missing", tags: ["聊天"] }),
  ).rejects.toThrow("找不到这个 Task");
  expect(store.task(completed.id).tags).toEqual(["聊天", "UX"]);
  await invoke(mainInput, "set_task_tags", { taskId: completed.id, tags: [] });
  expect(store.task(completed.id).tags).toEqual([]);

  const paused = store.insertTask(
    taskFixture(store, {
      status: "paused",
      phase: "已暂停",
      pauseReason: "等待用户",
      worktree: root,
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
  );
  store.message(main.id, "user", "给这个任务加标签并继续");
  await invoke(mainInput, "set_task_tags", {
    taskId: paused.id,
    tags: ["修复"],
  });
  expect(store.task(paused.id)).toMatchObject({
    status: "paused",
    phase: "已暂停",
    pauseReason: "等待用户",
    tags: ["修复"],
  });
  await invoke(mainInput, "resume_task", { taskId: paused.id });
  expect(store.task(paused.id).status).toBe("queued");
  await runtime.close();
  store.close();
});

it("does not record passing evidence when a real command changes its verification input", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const runtime = new Runtime(config, store),
    worktree = join(config.dataDir, "verification-worktree"),
    task = store.insertTask(taskFixture(store, { status: "running", worktree }));
  try {
    await exec("git", ["worktree", "add", "-qb", `pidone/${task.id.toLowerCase()}`, worktree, "HEAD"], { cwd: root });
    await expect(runtime.runCheck(task.id, "Changing input", `node -e "require('node:fs').appendFileSync('README.md','changed')"`))
      .rejects.toThrow("验证期间代码或目标发生变化");
    expect(store.checks(task.id)).toEqual([]);
    expect(store.eventList(task.id).some((event) => event.data.exitCode === 0)).toBe(true);
    const checked = await runtime.runCheck(task.id, "Stable input", `node -e "console.log('verified')"`);
    expect(checked.exitCode).toBe(0);
    expect(checked.codeSha).toBe(await runtime.engineering.git(task.id, worktree, ["rev-parse", "HEAD"]));
  } finally { await runtime.close(); store.close(); }
});

it("rejects self-reports and candidate-only checks, and retains a completed delivery when Main starts a linked iteration", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead") return "Delivery summary";
    const { call } = taskTools(input, signal);
    if (JSON.parse(text).event === "task_start") {
      await expect(call("finish_task", { summary: "Worker says done" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
      await submitCandidate(input, signal);
    } else {
      expect(JSON.parse(text).event).toBe("delivery_synchronized");
      await expect(call("finish_task", { summary: "Only the candidate passed" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
      await finishIntegrated(input, signal, false, true);
    }
    return "Verified";
  });
  const { runtime, store, task, controlled } = f;
  try {
    await runtime.resume(task.id);
    await f.waitStatus("completed");
    const delivery = store.task(task.id).result!;
    expect(delivery).toMatchObject({ summary: "Verified by the team", deliveryRevision: 1, kind: "materials" });
    const unfinished = store.insertTask(taskFixture(store, { status: "running", originMainSessionId: task.originMainSessionId }));
    const otherMain = store.createSession("Other Main");
    await runtime.send(otherMain.id, "unrelated discussion");
    await waitFor(() => [task.originMainSessionId, otherMain.id].every(sessionId =>
      controlled.inputs.some(input => input.role === "main" && input.sessionId === sessionId)));
    const deliveryMain = controlled.inputs.find(input => input.role === "main" && input.sessionId === task.originMainSessionId)!;
    const unrelatedMain = controlled.inputs.find(input => input.role === "main" && input.sessionId === otherMain.id)!;
    await expect(invoke(deliveryMain, "publish_delivery", { taskId: unfinished.id })).rejects.toThrow("没有该任务的已验证交付结果");
    await expect(invoke(unrelatedMain, "publish_delivery", { taskId: task.id })).rejects.toThrow("没有该任务的已验证交付结果");
    await invoke(deliveryMain, "publish_delivery", { taskId: task.id });
    await invoke(deliveryMain, "publish_delivery", { taskId: task.id });
    const completions = store.messages(task.originMainSessionId).filter(message => message.type === "completion");
    expect(completions).toHaveLength(1);
    expect(completions[0]?.delivery).toEqual(delivery);
    expect(store.eventList().find(event => (event.data.message as Message | undefined)?.id === completions[0]?.id)?.role).toBe("main");
    await expect(runtime.resume(task.id)).rejects.toThrow("完成后的修改");
    await reviewedProposalFixture(runtime, task.originMainSessionId, {
      title: "Iteration", goal: "Improve the delivery", criteria: ["Improved"], relatedTaskId: task.id,
    });
    stubTaskPreparation(runtime).mockRejectedValue(new Error("Controlled iteration setup"));
    await runtime.confirm(task.originMainSessionId, store.session(task.originMainSessionId).pendingProposal!.id);
    const iteration = store.listTasks().find(t => t.relatedTaskId === task.id)!;
    expect(iteration.id).not.toBe(task.id);
    expect(iteration.changeName).not.toBe(task.changeName);
    expect(store.task(task.id).result).toEqual(delivery);
  } finally { await f.close(); }
});

it("allows complete workers to collaborate and share results without write modes", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let release!: () => void;
  const gate = new Promise<void>((accept) => {
    release = accept;
  });
  let consumed = false;
  const controlled = controlledFactory(
    config,
    store,
    async (input, text, signal) => {
      if (input.role === "main") return "Summary";
      if (input.role === "worker") {
        if (input.name === "A") {
          await gate;
          await writeFile(join(input.cwd, "app.js"), "// actual Worker output\n");
          return JSON.stringify({ status: "completed", summary: "Result A: app.js" });
        }
        const result = await invoke(input, "read_scope", {}, signal);
        consumed = JSON.stringify(result).includes("Result A");
        if (input.name === "B")
          expect(await readFile(join(input.cwd, "app.js"), "utf8")).toContain("actual Worker output");
        return JSON.parse(text).workItem
          ? JSON.stringify({ status: "completed", summary: "Reviewed A" })
          : "Reviewed A";
      }
      await invoke(
        input,
        "delegate_worker",
        { workItems: [workItem("A", ["app.js"])] },
        signal,
      );
      await invoke(
        input,
        "delegate_worker",
        { name: "B", objective: "Complete the assigned work", assignment: "Review result A", thinkingLevel: "high" },
        signal,
      );
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        ),
      );
      return "";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  stubTaskPreparation(runtime);
  const session = store.sessions()[0]!;
  await reviewedProposalFixture(runtime, session.id, {
    title: "Shared",
    goal: "Collaborate",
    criteria: ["Done"],
  });
  await runtime.confirm(
    session.id,
    store.session(session.id).pendingProposal!.id,
  );
  const task = store.listTasks()[0]!;
  await waitFor(() => runtime.scope(task.id).workers.size === 1);
  const lead = controlled.inputs.find((input) => input.role === "taskLead")!;
  const scope = await invoke(lead, "read_scope", {});
  expect(scope).not.toHaveProperty("workerProfiles");
  await expect(
    invoke(lead, "delegate_worker", {
      name: "Old profile",
      objective: "Complete the assigned work", assignment: "Use the removed profile selection",
      thinkingLevel: "low",
      profile: "worker",
    }),
  ).rejects.toThrow();
  const queued = invoke(lead, "delegate_worker", {
    name: "Concurrent",
    objective: "Complete the assigned work", assignment: "Also write",
    thinkingLevel: "medium",
  });
  expect(controlled.inputs.find((input) => input.name === "Concurrent")).toBeUndefined();
  const workerCount = controlled.inputs.filter((input) => input.role === "worker").length;
  for (const thinkingLevel of [undefined, "ultra"]) {
    await expect(
      invoke(lead, "delegate_worker", {
        name: "Invalid level",
      objective: "Complete the assigned work",
        assignment: "Read the code",
        thinkingLevel,
      }),
    ).rejects.toThrow();
  }
  expect(controlled.inputs.filter((input) => input.role === "worker")).toHaveLength(workerCount);
  release();
  await queued;
  await waitFor(() => consumed && store.executions(task.id).filter(e => e.role === "worker" && e.status === "completed").length === 3);
  expect(
    store.executions(task.id).filter((e) => e.role === "worker"),
  ).toHaveLength(3);
  expect(
    controlled.inputs
      .filter((input) => input.role === "worker")
      .map((input) => [input.name, input.thinkingLevel])
      .sort(),
  ).toEqual([["A", "low"], ["B", "high"], ["Concurrent", "medium"]]);
  const workerResources = controlled.inputs
    .filter((input) => input.role === "worker")
    .map((input) => input.resources?.key);
  expect(new Set(workerResources).size).toBe(1);
  expect(workerResources[0]).toBeTruthy();
  await runtime.pause(task.id);
  await runtime.close();
  store.close();
});

it("ignores former execution allowances and still stops all work on user pause", async () => {
  const root = await gitProject(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310),
    settings = await loadSettings(config);
  await writeFile(config.settingsFile, JSON.stringify({
    ...settings, limits: { modelTurns: 1, taskMinutes: 0.0001, commandSeconds: 0.001 },
  }));
  expect(await loadSettings(config)).not.toHaveProperty("limits");
  const controlled = controlledFactory(
    config,
    store,
    async (input, _text, signal) => {
      if (input.role === "main") return "Actual task state.";
      if (input.role === "taskLead")
        await invoke(
          input,
          "delegate_worker",
          { name: "Coder", objective: "Complete the assigned work", assignment: "Work", thinkingLevel: "medium" },
          signal,
        );
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        ),
      );
      return "";
    },
  );
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  stubTaskPreparation(runtime);
  const main = store.sessions()[0]!;
  await reviewedProposalFixture(runtime, main.id, {
    title: "Continuous",
    goal: "Continue until the user stops",
    criteria: ["Done"],
  });
  await runtime.confirm(main.id, store.session(main.id).pendingProposal!.id);
  const task = store.listTasks()[0]!;
  await waitFor(() => runtime.scope(task.id).workers.size === 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(store.task(task.id).status).toBe("running");
  await runtime.pause(task.id, "Explicit user pause");
  expect(store.task(task.id).status).toBe("paused");
  expect(store.task(task.id).pauseReason).toBe("Explicit user pause");
  await runtime.close();
  store.close();
});

it("moves a running task to the recycle bin only after its worker and task conversation stop", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let workerStarted!: () => void;
  const started = new Promise<void>((resolve) => (workerStarted = resolve));
  const controlled = controlledFactory(config, store, async (input, _text, signal) => {
    if (input.role === "main") return "Main reply";
    if (input.role === "taskLead") {
      await invoke(
        input,
        "delegate_worker",
        { name: "Coder", objective: "Complete the assigned work", assignment: "Wait", thinkingLevel: "low" },
        signal,
      );
      return "";
    }
    workerStarted();
    await new Promise<void>((_resolve, reject) =>
      signal.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true },
      ),
    );
    return "";
  });
  const runtime = new Runtime(config, store, controlled.factory),
    main = store.sessions()[0]!,
    other = store.createSession("Other Main");
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  const task = store.insertTask(taskFixture(store, { status: "running", worktree: root })),
    taskSession = store.createSession("Task chat", task.id);
  try {
    const sending = runtime.send(taskSession.id, "work").catch(() => null);
    await started;
    const deleted = await runtime.deleteTask(task.id);
    expect(deleted).toMatchObject({ id: task.id, status: "paused" });
    expect(deleted.deletedAt).not.toBeNull();
    await sending;
    expect(store.listTasks()).toEqual([]);
    expect(store.listTrash().map((row) => row.id)).toEqual([task.id]);
    await waitFor(() =>
      store.executions(task.id).every((execution) => execution.status !== "running"),
    );
    const writes = store.messages(taskSession.id).length;
    expect(store.messages(taskSession.id).some((message) => message.role === "user")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(store.messages(taskSession.id)).toHaveLength(writes);
    await expect(runtime.send(taskSession.id, "again")).rejects.toThrow("回收站");
    await runtime.send(other.id, "still works");
    await waitFor(() => store.messages(other.id).some((message) => message.content === "Main reply"));
    expect(store.task(task.id).deletedAt).not.toBeNull();
    expect(store.messages(main.id)).toEqual([]);
  } finally {
    await runtime.close();
    store.close();
  }
});

it("stops a paused task's new conversation when it is deleted", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let leadStarted!: () => void;
  const started = new Promise<void>((resolve) => (leadStarted = resolve));
  const controlled = controlledFactory(config, store, async (input, _text, signal) => {
    if (input.role !== "taskLead") return "Main reply";
    leadStarted();
    await new Promise<void>((_resolve, reject) =>
      signal.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true },
      ),
    );
    return "";
  });
  const runtime = new Runtime(config, store, controlled.factory);
  const task = store.insertTask(
      taskFixture(store, { status: "paused", worktree: root, pauseReason: "等待用户" }),
    ),
    taskSession = store.createSession("Task chat", task.id);
  try {
    const sending = runtime.send(taskSession.id, "new question").catch(() => null);
    await started;
    const deleted = await runtime.deleteTask(task.id);
    await sending;
    expect(deleted.deletedAt).not.toBeNull();
    expect(store.task(task.id).status).toBe("paused");
    expect(store.messages(taskSession.id).some((message) => message.role === "assistant")).toBe(false);
  } finally {
    await runtime.close();
    store.close();
  }
});

it("keeps a completed delivery completed, stops its preview and never re-executes on restore", async () => {
  const store = new Store(":memory:"),
    config = serverConfig(await tempDir(), await tempDir(), 4310);
  await loadSettings(config);
  const runtime = new Runtime(config, store),
    stop = vi.spyOn(runtime.previews, "stop").mockResolvedValue();
  const task = store.insertTask(
    taskFixture(store, {
      status: "completed",
      phase: "已验证并交付",
      result: {
        summary: "Delivered",
        url: "http://127.0.0.1:9999",
        commitSha: "abc",
        mergeSha: "abc",
        checks: [],
        deliveredAt: now(),
        previewStatus: "running",
      },
    }),
  );
  try {
    const deleted = await runtime.deleteTask(task.id);
    expect(stop).toHaveBeenCalledWith(task.id);
    expect(deleted).toMatchObject({ status: "completed", deletedAt: expect.any(String) });
    expect(deleted.result?.previewStatus).toBe("stopped");
    const restored = await runtime.restoreTask(task.id);
    expect(restored).toMatchObject({ id: task.id, status: "completed", deletedAt: null });
    expect(restored.result?.previewStatus).toBe("stopped");
    expect(store.executions(task.id)).toEqual([]);
  } finally {
    await runtime.close();
    store.close();
  }
});

it("does not enter the recycle bin when owned activity cannot be confirmed stopped", async () => {
  const store = new Store(":memory:"),
    config = serverConfig(await tempDir(), await tempDir(), 4310);
  await loadSettings(config);
  const runtime = new Runtime(config, store);
  vi.spyOn(runtime.previews, "stop").mockRejectedValue(new Error("preview refused to stop"));
  const task = store.insertTask(taskFixture(store, { status: "paused" }));
  try {
    await expect(runtime.deleteTask(task.id)).rejects.toThrow("preview refused");
    expect(store.task(task.id).deletedAt).toBeNull();
    expect(store.listTrash()).toEqual([]);
    expect(store.listTasks().map((row) => row.id)).toEqual([task.id]);
  } finally {
    vi.restoreAllMocks();
    await runtime.close();
    store.close();
  }
});

it("settles an in-flight goal update and unanswered question before deleting without requeueing", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  let updateStarted!: () => void;
  const started = new Promise<void>((resolve) => (updateStarted = resolve));
  const controlled = controlledFactory(config, store, async (input, _text, signal) => {
    if (!input.name.includes("目标更新")) return "Response";
    updateStarted();
    await invoke(
      input,
      "ask_user",
      {
        question: "工件怎么整理？",
        kind: "single",
        options: [
          { id: "a", label: "A" },
          { id: "b", label: "B" },
        ],
      },
      signal,
    );
    await new Promise<void>((_resolve, reject) =>
      signal.addEventListener(
        "abort",
        () => reject(new DOMException("Aborted", "AbortError")),
        { once: true },
      ),
    );
    return "";
  });
  const runtime = new Runtime(config, store, controlled.factory),
    changeRoot = join(root, "openspec", "changes", "existing");
  vi.spyOn(runtime.engineering, "workflowSchema").mockResolvedValue(fixtureProposalSchema);
  await mkdir(changeRoot, { recursive: true });
  const task = store.insertTask(
      taskFixture(store, {
        status: "paused",
        worktree: root,
        changeName: "existing",
        changeRoot,
      }),
    ),
    goalSession = store.createSession("Goal chat", task.id);
  vi.spyOn(runtime.engineering, "cli").mockResolvedValue("{}");
  vi.spyOn(runtime.engineering, "refresh").mockImplementation(async () => store.task(task.id));
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  try {
    const updating = runtime.changeGoal(task.originMainSessionId, task.id, 1, {
      title: "Changed goal",
      goal: "Change while deleting",
      criteria: ["New"],
    }).catch((error) => error);
    await started;
    await waitFor(() => !!store.session(goalSession.id).pendingQuestionId);
    const deleted = await runtime.deleteTask(task.id);
    const failure = await updating;
    expect(failure).toBeInstanceOf(Error);
    expect(deleted.deletedAt).not.toBeNull();
    expect(store.task(task.id)).toMatchObject({
      status: "paused",
      goalRevision: 1,
      confirmedGoal: "Build a useful page",
    });
    expect(store.task(task.id).pauseReason).not.toBe("目标工件更新未完成：");
    expect(store.listTasks()).toEqual([]);
    expect(runtime.snapshot().sessions.some((session) => session.taskId === task.id)).toBe(false);
    expect(store.sessions().some((session) => session.taskId === task.id)).toBe(true);
  } finally {
    await runtime.close();
    store.close();
  }
});

it("restores without executing, requires explicit confirmation to purge and keeps chat history", async () => {
  const store = new Store(":memory:"),
    config = serverConfig(await tempDir(), await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Response"),
    runtime = new Runtime(config, store, controlled.factory),
    task = store.insertTask(taskFixture(store, { status: "paused" })),
    taskSession = store.createSession("Task chat", task.id);
  store.message(taskSession.id, "user", "保留的对话");
  try {
    await runtime.deleteTask(task.id);
    const runs = controlled.runs.length;
    await expect(runtime.purgeTask(task.id, false)).rejects.toThrow("明确确认");
    expect(store.task(task.id).deletedAt).not.toBeNull();
    const restored = await runtime.restoreTask(task.id);
    expect(restored).toMatchObject({ id: task.id, status: "paused", deletedAt: null });
    expect(controlled.runs).toHaveLength(runs);
    await runtime.deleteTask(task.id);
    expect(await runtime.purgeTask(task.id, true)).toEqual({ taskId: task.id, purged: true });
    expect(() => store.task(task.id)).toThrow("找不到这个 Task");
    expect(store.listTrash()).toEqual([]);
    expect(store.messages(taskSession.id).map((message) => message.content)).toEqual([
      "保留的对话",
    ]);
    await expect(runtime.purgeTask(task.id, true)).rejects.toThrow("找不到这个 Task");
  } finally {
    await runtime.close();
    store.close();
  }
});

it("lets Main inspect and manage recycled tasks and permits one explicit restore-and-continue", async () => {
  const store = new Store(":memory:"),
    config = serverConfig(await tempDir(), await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Main reply"),
    runtime = new Runtime(config, store, controlled.factory),
    main = store.sessions()[0]!;
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  const task = store.insertTask(
      taskFixture(store, { status: "paused", pauseReason: "等待用户", updatedAt: now() }),
    ),
    taskSession = store.createSession("Task chat", task.id);
  store.message(taskSession.id, "user", "历史");
  try {
    await runtime.deleteTask(task.id);
    await runtime.send(main.id, "管理回收站");
    await waitFor(() => controlled.inputs.some((input) => input.role === "main"));
    const mainInput = controlled.inputs.find((input) => input.role === "main")!;
    const listed = await invoke(mainInput, "list_tasks", { deleted: true });
    expect(JSON.parse((listed as { content: { text: string }[] }).content[0]!.text)).toMatchObject([
      { id: task.id, deletedAt: expect.any(String) },
    ]);
    const read = await invoke(mainInput, "get_task", { taskId: task.id });
    expect(JSON.parse((read as { content: { text: string }[] }).content[0]!.text)).toMatchObject({
      task: { id: task.id, deletedAt: expect.any(String) },
    });
    await invoke(mainInput, "set_task_tags", { taskId: task.id, tags: ["回收"] });
    expect(store.task(task.id)).toMatchObject({ tags: ["回收"], deletedAt: expect.any(String) });
    await expect(invoke(mainInput, "purge_task", { taskId: task.id })).rejects.toThrow();
    expect(() => store.task(task.id)).not.toThrow();
    await invoke(mainInput, "delete_task", { taskId: task.id });
    expect(() => store.task(task.id)).not.toThrow();
    store.message(main.id, "user", "恢复并继续");
    await invoke(mainInput, "resume_task", { taskId: task.id });
    expect(store.task(task.id).deletedAt).toBeNull();
    expect(["queued", "running"]).toContain(store.task(task.id).status);
    await runtime.pause(task.id, "验收后暂停");
    store.setTaskDeleted(task.id, now());
    store.patchTask(task.id, { pauseReason: "目标工件更新未完成：旧计划" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    store.message(main.id, "user", "把回收站里这个任务继续");
    await expect(invoke(mainInput, "resume_task", { taskId: task.id })).rejects.toThrow("工件");
    expect(store.task(task.id).deletedAt).not.toBeNull();
    await runtime.restoreTask(task.id);
    await invoke(mainInput, "restore_task", { taskId: task.id });
  } finally {
    await runtime.close();
    store.close();
  }
});

it("does not start a goal-update control that is still preparing when deletion begins", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async () => "Response");
  const resolveModel = controlled.factory.resolveModel.bind(controlled.factory);
  let preparing!: () => void;
  const started = new Promise<void>((resolve) => (preparing = resolve));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let gated = false;
  controlled.factory.resolveModel = async (name) => {
    if (name === "taskLead" && !gated) {
      gated = true;
      preparing();
      await gate;
    }
    return resolveModel(name);
  };
  const runtime = new Runtime(config, store, controlled.factory),
    changeRoot = join(root, "openspec", "changes", "preparing");
  vi.spyOn(runtime.engineering, "workflowSchema").mockResolvedValue(fixtureProposalSchema);
  await mkdir(changeRoot, { recursive: true });
  const task = store.insertTask(
    taskFixture(store, {
      status: "paused",
      worktree: root,
      changeName: "preparing",
      changeRoot,
    }),
  );
  vi.spyOn(runtime.engineering, "cli").mockResolvedValue("{}");
  vi.spyOn(runtime.engineering, "refresh").mockImplementation(async () => store.task(task.id));
  vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
  try {
    const updating = runtime.changeGoal(task.originMainSessionId, task.id, 1, {
      title: "Preparing goal",
      goal: "Start while deleting",
      criteria: ["New"],
    }).catch((error) => error);
    await started;
    const deleting = runtime.deleteTask(task.id);
    let settled = false;
    void deleting.finally(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(settled).toBe(false);
    release();
    expect(await updating).toBeInstanceOf(Error);
    const deleted = await deleting;
    expect(deleted.deletedAt).not.toBeNull();
    expect(store.task(task.id).goalRevision).toBe(1);
    expect(store.task(task.id).pauseReason).not.toContain("工件更新未完成");
    expect(controlled.inputs.some((input) => input.name.includes("目标更新"))).toBe(false);
  } finally {
    await runtime.close();
    store.close();
  }
});

it("cancels a task conversation whose TaskLead is still initializing before deleting", async () => {
  const root = await tempDir(),
    store = new Store(":memory:"),
    config = serverConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const controlled = controlledFactory(config, store, async (input) => {
    if (input.role === "taskLead") return "Unexpected lead run";
    return "Main reply";
  });
  const createActor = controlled.factory.createActor.bind(controlled.factory);
  let initializing!: () => void;
  const started = new Promise<void>((resolve) => (initializing = resolve));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let gated = false;
  controlled.factory.createActor = async (input) => {
    if (input.role === "taskLead" && !gated) {
      gated = true;
      initializing();
      await gate;
    }
    return createActor(input);
  };
  const runtime = new Runtime(config, store, controlled.factory),
    otherMain = store.createSession("Other Main"),
    task = store.insertTask(
      taskFixture(store, {
        status: "paused",
        worktree: root,
        pauseReason: "等待用户",
      }),
    ),
    taskSession = store.createSession("Task chat", task.id);
  try {
    const sending = runtime.send(taskSession.id, "new task question").catch(() => null);
    await started;
    const deleting = runtime.deleteTask(task.id);
    let settled = false;
    void deleting.finally(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(settled).toBe(false);
    release();
    const deleted = await deleting;
    await sending;
    expect(deleted.deletedAt).not.toBeNull();
    expect(store.task(task.id)).toMatchObject({
      status: "paused",
      deletedAt: expect.any(String),
    });
    expect(store.messages(taskSession.id).filter((message) => message.role === "assistant")).toEqual([]);
    expect(controlled.runs.filter((run) => run.input.role === "taskLead")).toEqual([]);
    expect(
      store.executions(task.id).some((execution) => execution.role === "taskLead" && execution.result),
    ).toBe(false);
    await runtime.send(otherMain.id, "still works");
    await waitFor(() => store.messages(otherMain.id).some((message) => message.content === "Main reply"));
    expect(store.listTasks()).toEqual([]);
    expect(store.listTrash().map((row) => row.id)).toEqual([task.id]);
  } finally {
    await runtime.close();
    store.close();
  }
});

it.each(["selection", "unavailable", "cancel"])("captures only a live Worker index on start: %s", async mode => {
  const config = testConfig(await tempDir(), await tempDir(), 4310);
  const store = new Store(":memory:");
  const hold = gate(), reading = gate();
  const controlled = controlledFactory(config, store, async (_, __, signal) => {
    await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    return "";
  });
  const runtime = new Runtime(config, store, controlled.factory);
  const resources = controlled.factory.resources;
  try {
    const skill = await resources.createSkill({ name: "worker-only", description: "For the Worker" });
    await resources.setRoleSkill("worker", skill.id, true, skill.selectionVersion);
    const other = await resources.createSkill({ name: "lead-only", description: "Private" });
    await resources.setRoleSkill("taskLead", other.id, true, other.selectionVersion);
    const snapshot = resources.snapshot.bind(resources);
    vi.spyOn(resources, "snapshot").mockImplementation(async role => {
      if (role === "worker") {
        reading.resolve();
        if (mode === "unavailable") throw Error("private location");
        if (mode === "cancel") await hold.promise;
      }
      return snapshot(role);
    });
    const task = store.insertTask(taskFixture(store, { status: "paused", worktree: config.project, changeRoot: join(config.project, "plan") }));
    await runtime.resume(task.id);
    await reading.promise;
    if (mode === "cancel") {
      const stopped = runtime.pause(task.id, "stop");
      hold.resolve();
      await stopped;
      expect(controlled.runs).toHaveLength(0);
      return;
    }
    await waitFor(() => controlled.runs.length > 0);
    const { text, input } = controlled.runs[0]!;
    expect(JSON.parse(text).scope.workerSkills).toEqual(mode === "unavailable" ? null :
      [{ id: skill.id, name: skill.name, description: skill.description }]);
    expect(text).not.toContain("private location");
    if (mode === "selection") {
      vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
      await resources.deleteSkill(skill.id, (await resources.detail(skill.id)).contentVersion!);
      await expect(invoke(input, "delegate_worker", { workItems: [{ ...workItem("a", ["a"]), skillIds: [skill.id] }] }))
        .rejects.toThrow(skill.id);
      expect(store.workerAssignmentSummaries(task.id)).toHaveLength(0);
    }
  } finally { hold.resolve(); await runtime.close(); store.close(); }
});

it("hands the lead a reviewed plan and still blocks delegation if the tracking file disappears", async () => {
  const root = await gitProject(), store = new Store(":memory:");
  const config = testConfig(root, await tempDir(), 4310);
  await loadSettings(config);
  const attempts: string[] = [];
  const controlled = controlledFactory(config, store, async (input, text, signal) => {
    if (input.role !== "taskLead") return "done";
    const task = store.task(input.taskId!);
    const delegate = () => invoke(input, "delegate_worker", {
      name:"Builder", objective: "Complete the assigned work", assignment:"Implement the first TODO", thinkingLevel:"low",
    },signal);
    expect(JSON.parse(text).scope.todos).toMatchObject([{text:"Verify the implementation", done:false}]);
    expect(JSON.parse(text).scope.workerSkills).toEqual([]);
    await rm(join(task.changeRoot!, "tasks.md"));
    const before = store.sessions().length;
    await expect(delegate()).rejects.toMatchObject({code:"PLAN_NOT_READY"});
    expect(store.sessions()).toHaveLength(before);
    expect(store.task(task.id).implementationStarted).toBe(false);
    attempts.push("refused");
    await writeFixturePlan(task.changeRoot!);
    const view = await runtime.view(task.id);
    expect(view.todos[0]?.done).toBe(false);
    expect(view.implementationStarted).toBe(false);
    await delegate();
    attempts.push("accepted");
    await new Promise<void>((_resolve,reject) => signal.addEventListener("abort", () => reject(new Error("Stopped")), {once:true}));
    return "";
  });
  const runtime = new Runtime(config,store,controlled.factory);
  try {
    const main = store.sessions()[0]!;
    await reviewedProposalFixture(runtime,main.id,{title:"Plan first",goal:"Implement a feature",criteria:["Works"]});
    await runtime.confirm(main.id,store.session(main.id).pendingProposal!.id);
    const taskId = store.listTasks()[0]!.id;
    await waitFor(
      () => attempts.includes("accepted") && controlled.runs.some(run =>
        run.input.role === "worker" && run.input.taskId === taskId && run.input.name === "Builder"),
      25_000,
    );
    expect(attempts).toEqual(["refused", "accepted"]);
    expect(store.task(taskId).implementationStarted).toBe(true);
    expect(controlled.runs.filter(run => run.input.role === "worker")).toHaveLength(1);
  } finally { await runtime.close(); store.close(); }
});

it.each(["pause", "goal change"] as const)("cancels delegation during the plan check on %s", async reason => {
  const config = testConfig(await tempDir(), await tempDir(), 4310);
  await loadSettings(config);
  const store = new Store(":memory:");
  const controlled = controlledFactory(config, store, async () => "Ready");
  const runtime = new Runtime(config, store, controlled.factory);
  const task = store.insertTask(taskFixture(store, {status: "running", worktree: config.project}));
  const session = store.createSession(task.title, task.id);
  let markEntered!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { markEntered = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  vi.spyOn(runtime.engineering, "requirePlan").mockImplementation(async () => {
    markEntered();
    await gate;
  });
  try {
    await runtime.send(session.id, "Read the confirmed goal");
    await waitFor(() => controlled.runs.some(run => run.input.role === "taskLead"));
    const lead = controlled.inputs.find(input => input.role === "taskLead")!;
    const before = store.sessions().length;
    const result = invoke(lead, "delegate_worker", {name:"Coder", objective: "Complete the assigned work", assignment:"Implement", thinkingLevel:"low"})
      .then(() => undefined, error => error);
    await entered;
    const stopping = reason === "pause" ? runtime.pause(task.id, "Stop planning") : undefined;
    if (reason === "goal change") store.patchTask(task.id, {goalRevision:2});
    release();
    expect(await result).toBeInstanceOf(Error);
    await stopping;
    expect(controlled.inputs.filter(input => input.role === "worker")).toHaveLength(0);
    expect(store.sessions()).toHaveLength(before);
    expect(store.task(task.id).implementationStarted).toBe(false);
  } finally { release(); await runtime.close(); store.close(); }
});

it.each(["pause", "close"])("drops an accepted Worker candidate on %s before completion", async mode => {
  const accepted = gate(), cleanup = gate();
  const config = testConfig(await tempDir(), await tempDir(), 4310);
  const store = new Store(":memory:");
  const controlled = controlledFactory(config, store, async input => {
    if (input.role !== "worker") return "ready";
    await submitReport(input, { status: "completed", summary: "candidate" });
    accepted.resolve();
    await cleanup.promise;
    return "";
  });
  const runtime = new Runtime(config, store, controlled.factory);
  vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
  const task = store.insertTask(taskFixture(store, { status: "running", worktree: config.project }));
  try {
    await runtime.send(store.createSession(task.title, task.id).id, "review");
    await waitFor(() => controlled.inputs.length > 0);
    await invoke(controlled.inputs[0]!, "delegate_worker", { workItems: [
      workItem("first", ["a"]), workItem("next", ["b"], ["first"]),
    ] });
    await accepted.promise;
    if (mode === "pause") await runtime.pause(task.id, "wait");
    else await runtime.close();
    expect(store.workItemOutcomes(task.id, 1).every(item => item.status !== "completed")).toBe(true);
    expect(controlled.inputs.some(i => i.name === "next")).toBe(false);
    expect(runtime.readScope(task.id).results).toHaveLength(0);
  } finally {
    cleanup.resolve();
    if (mode === "pause") await runtime.close();
    store.close();
  }
});

it("only projects new public settlements into a bounded continuation", async () => {
  const f = await completionFixture();
  try {
    const { task, store } = f;
    const changed = ["old","running","saved","a","b","c","d"];
    const index = () => scopeEvidence(store,task,{changed,keys:["fake-secret"]}).summary.results;
    for (const id of ["old","running","other","saved","a","b","c","d"]) {
      const run = { id:"W-"+id, taskId:task.id, name:id, role:"worker" as const, model:"fixture",
        sessionId:task.originMainSessionId, status:"completed" as const, assignment:"", thinkingLevel:null,
        result:id==="saved" ? "Result fake-secret" : id+"x".repeat(800), createdAt:now(),updatedAt:now() };
      store.putExecution(run);
      store.event({taskId:task.id,kind:"task",actorId:run.id,summary:id,data:{
        workItemId:id,goalRevision:id==="old" ? 0 : 1,
        workItemStatus:id==="running" ? "running" : id==="saved" ? "blocked" : "completed",
      }});
    }
    const rows=index();
    expect(rows.slice(0,3).every(r=>!r.summary)).toBe(true);
    expect(rows[3]).toMatchObject({summary:"Result [REDACTED]",summaryTruncated:true,workItemStatus:"blocked"});
    expect(rows.slice(4).every(r=>r.summaryTruncated)).toBe(true);
    expect(rows.reduce((n,r)=>n+(r.summary?.length??0),0)).toBeLessThanOrEqual(1536);
    expect(JSON.stringify(scopeEvidence(store,task).summary)).not.toContain("fake-secret");
    expect(scopeEvidence(store,{...task,goalRevision:2},{changed,keys:[]}).summary.results.every(r=>!r.summary)).toBe(true);
  } finally { await f.close(); }
});

it("indexes only visible task evidence by exact ID and preserves its revision, bounds and legacy shape", async () => {
  const f = await completionFixture(), other = await completionFixture();
  try {
    const { store, runtime, task } = f;
    const lead = { role: "taskLead" as const, name: "lead", sessionId: store.createSession("lead", task.id).id,
      taskId: task.id, cwd: f.config.project, tools: [runtime["scopeTool"](task.id, "taskLead")] };
    const worker = { ...lead, role: "worker" as const, tools: [runtime["scopeTool"](task.id, "worker")] };
    const read = async (args: object, input: Parameters<typeof invoke>[0] = lead) => toolData(await invoke(input, "read_scope", args));
    const check = store.checks(task.id)[0]!;
    const old = { ...check, id: "old", goalRevision: 0, codeSha: "earlier", exitCode: 1, output: "x".repeat(6000) };
    store.check(old);
    store.check({ ...check, id: "later", createdAt: now() });
    const execution = { id: "W-old", taskId: task.id, sessionId: lead.sessionId, role: "worker" as const, model: "fixture",
      name: "old", thinkingLevel: null, status: "completed" as const, assignment: "", result: "y".repeat(12000),
      createdAt: now(), updatedAt: now() };
    store.putExecution(execution);
    store.putExecution({ ...execution, id: "W-unknown" });
    store.event({ taskId: task.id, kind: "task", actorId: execution.id, summary: "old",
      data: { workItemId: "source", goalRevision: 0, workItemStatus: "blocked" } });
    const snapshot = { seq: store.lastSeq, task: store.task(task.id), checks: store.checks(task.id) };
    expect(await read({})).toMatchObject({ results: [{ id: execution.id, result: "y".repeat(10_000) },
      { id: "W-unknown", result: "y".repeat(10_000) }], workerSkills: [], todos: [] });
    const index = await read({ view: "summary" });
    expect(index).toMatchObject({ results: [
      { workerId: execution.id, goalState: "historical", workItemStatus: "blocked", executionStatus: "completed", truncated: true },
      { workerId: "W-unknown", goalState: "unknown", codeSha: null },
    ], workerSkills: [], todos: [] });
    expect(JSON.stringify(index)).not.toContain("yyyy");
    expect(await read({ view: "summary" }, worker)).not.toHaveProperty("workItems");
    expect(await read({ view: "check", checkId: old.id }, worker)).toMatchObject({
      goalState: "historical", codeSha: "earlier", exitCode: 1, truncated: true, output: "x".repeat(5000) });
    expect(await read({ view: "result", workerId: execution.id })).toMatchObject({ result: "y".repeat(10000), goalRevision: 0 });
    for (const selector of [{ workerId: execution.id }, { view: "result" }, { view: "check", workerId: "wrong" },
      { view: "summary", projectId: "other" }, { view: "summary", taskId: other.task.id },
      { view: "result", workerId: "absent" }, { view: "check", checkId: other.store.checks(other.task.id)[0]!.id }])
      await expect(read(selector)).rejects.toThrow();
    expect({ seq: store.lastSeq, task: store.task(task.id), checks: store.checks(task.id) }).toEqual(snapshot);
    for (let i = 0; i < 12; i++) store.putExecution({ ...execution, id: "W-" + i });
    await expect(read({ view: "result", workerId: execution.id })).rejects.toMatchObject({ code: "EVIDENCE_UNAVAILABLE" });
  } finally { await f.close(); await other.close(); }
});

it("drains running Workers on background model failure, blocks delivery and resumes only on request", async () => {
  const ready = gate(), worker = gate(), second = gate();
  let starts = 0;
  const f = await completionFixture(async (input, text, signal) => {
    if (input.role === "worker") {
      if (input.name === "independent") return JSON.stringify({ status:"completed", summary:"other Task" });
      if (input.name === "C") { second.resolve(); await worker.promise; throw Error("own model error"); }
      ready.resolve();
      await worker.promise;
      signal.throwIfAborted();
      await writeFile(join(input.cwd, "a"), "kept");
      await submitReport(input, { status: "completed", summary: "saved" });
      return "";
    }
    if (text === "status") return "waiting";
    if (++starts > 1) {
      await invoke(input, "ask_main", { message: "The original task is ready for the next decision" }, signal);
      return "ready";
    }
    await invoke(input, "delegate_worker", { workItems: [
      workItem("A", ["a"]), workItem("B", ["b"], ["A"]), workItem("C", ["c"]),
    ] });
    await Promise.all([ready.promise, second.promise]);
    throw new BackgroundModelFailure("upstream stopped");
  });
  vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
  const { id } = f.task;
  try {
    await f.runtime.resume(id);
    const scope = f.runtime.scope(id);
    await waitFor(() => scope.workerJobs.closing);
    const lead = f.controlled.inputs.find(i => i.role === "taskLead")!;
    expect(f.store.task(id)).toMatchObject({status:"running", pauseReason:"upstream stopped"});
    expect(scope.controller.signal.aborted).toBe(false);
    await f.runtime.send(lead.sessionId, "status");
    await waitFor(() => f.store.messages(lead.sessionId).some(m => m.content === "waiting"));
    const denied = {code:"TASK_NOT_RUNNING"};
    await expect(invoke(lead, "delegate_worker", {workItems:[workItem("late", ["x"])]})).rejects.toMatchObject(denied);
    await expect(invoke(lead, "report_progress", {summary:"overwrite"})).rejects.toMatchObject(denied);
    await expect(invoke(lead, "prepare_delivery", integrationInput)).rejects.toMatchObject(denied);
    await expect(invoke(lead, "run_delivery", deliveryArgs)).rejects.toMatchObject(denied);
    await expect(invoke(lead, "start_preview", {command:"exit 1"})).rejects.toMatchObject(denied);
    await expect(f.runtime.runCheck(id, "blocked", "exit 1")).rejects.toMatchObject(denied);
    await expect(f.runtime.finish(id, "blocked")).rejects.toMatchObject(denied);
    const other = f.store.insertTask(taskFixture(f.store, {status:"running", worktree:await tempDir()}));
    const session = f.store.createSession("independent task",other.id);
    await f.runtime.send(session.id, "status");
    await waitFor(() => f.controlled.runs.some(r => r.input.taskId === other.id));
    const otherLead = f.controlled.inputs.find(i => i.taskId === other.id)!;
    await invoke(otherLead,"delegate_worker",{workItems:[workItem("independent",["a"])]});
    await f.runtime.scope(other.id).workerJobs.drain();
    expect(f.store.workItemOutcomes(other.id,1)).toMatchObject([{status:"completed",result:"other Task"}]);
    worker.resolve();
    await scope.job;
    expect(await readFile(join(f.config.project, "a"), "utf8")).toBe("kept");
    expect(f.store.workItemOutcomes(id, 1)).toMatchObject([
      { id:"A", status:"completed", result:"saved" }, { id:"B", status:"cancelled", workerId:null },
      { id:"C", status:"failed", reason:"own model error" },
    ]);
    expect(f.store.task(id)).toMatchObject({status:"failed", pauseReason:"upstream stopped", result:null});
    expect(f.store.eventList(id).filter(e => e.kind === "delivery")).toEqual([]);
    expect(starts).toBe(1);
    await waitFor(() => f.controlled.runs.some(r => r.input.role === "main"));
    expect(f.controlled.runs.filter(r => r.input.role === "main").map(r => JSON.parse(r.text).event)).toEqual(["task_failed"]);
    await f.runtime.resume(id);
    await scope.job;
    expect(starts).toBe(2);
    expect(f.store.task(id)).toMatchObject({ status: "failed", phase: "等待 Main 决定" });
    expect(scope.workerJobs.closing).toBe(false);
  } finally { worker.resolve(); await f.close(); }
});

it.each(["unknown", "worktree", "pause", "delete", "close", "goal"] as const)(
  "honors %s instead of leaving a Worker alive or overwriting the stop", async action => {
    const started = gate();
    let aborted = false;
    const f = await completionFixture(async (input, _text, signal) => {
      if (input.role === "worker") {
        started.resolve();
        await new Promise<void>(resolve => signal.addEventListener("abort", () => { aborted = true; resolve(); }, { once: true }));
        return "late";
      }
      await invoke(input, "delegate_worker", { workItems: [workItem("A", ["a"])] });
      await started.promise;
      if (action === "unknown") throw new AppError(502, "MODEL_FAILED", "500");
      throw new BackgroundModelFailure("model failed");
    });
    const {id} = f.task;
    vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue();
    if (action === "worktree") vi.mocked(f.runtime.engineering.taskTip).mockRejectedValue(new Error("lost source"));
    try {
      await f.runtime.resume(id);
      const scope = f.runtime.scope(id);
      if (action === "pause" || action === "delete" || action === "close" || action === "goal") {
        await waitFor(() => scope.workerJobs.closing);
        if (action === "pause") await f.runtime.pause(id, "user stop");
        if (action === "delete") await f.runtime.deleteTask(id);
        if (action === "close") await f.runtime.close();
        if (action === "goal") {
          const change = f.runtime.changeGoal(f.task.originMainSessionId, id, 1,
            {title:"changed", goal:"new", criteria:["new"]}).catch(() => {});
          await waitFor(() => aborted);
          await f.runtime.pause(id, "cancel control");
          await change;
        }
        expect(f.store.task(id).status).not.toBe("failed");
        if (action === "delete") expect(f.store.task(id).deletedAt).toBeTruthy();
        if (action === "pause") expect(f.store.task(id).pauseReason).toBe("user stop");
      } else {
        await scope.job;
        expect(f.store.task(id)).toMatchObject({status:"failed", pauseReason:action === "unknown" ? "500" : "lost source"});
      }
      expect(aborted).toBe(true);
      expect(scope.workerJobs.size).toBe(0);
      expect(f.store.workItemOutcomes(id,1)).toMatchObject([{ status:"cancelled" }]);
    } finally { await f.close(); }
  });

it("keeps a committed delivery if a final model error arrives after completion", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (JSON.parse(text).event === "task_start") {
      await submitCandidate(input, signal);
      return "Candidate submitted";
    }
    await finishIntegrated(input, signal, false, true);
    throw new BackgroundModelFailure("too late");
  });
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    expect(f.store.task(f.task.id)).toMatchObject({ status: "completed", result: { summary: "Verified by the team" } });
    expect(f.store.eventList(f.task.id).filter(event => event.kind === "delivery")).toHaveLength(1);
  } finally { await f.close(); }
});

const deliveryArgs = {
  goalRevision: 1, ...integrationInput,
  candidateCheck: { name: "Candidate test", command: artifactTest },
  mergedCheck: { name: "Integrated test", command: artifactTest },
};
const deliveryWebArgs = {
  ...deliveryArgs, preview: { command: previewCommand },
  browser: { name: "Observed counter behavior", steps: [
    { action: "click", selector: "button" }, { action: "text", selector: "button", value: "1" },
  ] },
};

async function submitCombinedResult(call: ReturnType<typeof taskTools>["call"], phase: "candidate" | "integrated", checkRef: string) {
  const evidence = [{ kind: "test", checkRef, title: "Artifact check", description: "Actual verification of the artifact" }];
  return call("submit_delivery", phase === "candidate" ?
    { evidence, summary: "Verified artifact", usage: "Open the artifact", limitations: [], unverified: [] } : { evidence });
}

it.each([true, false])("combined delivery offers only applicable submission references when browser steps are known (%s)", async known => {
  let verified = false;
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role !== "taskLead" || JSON.parse(text).event !== "task_start") return "";
    const { call, browser } = taskTools(input, signal);
    const reply = await call<{ instanceId: string; checks: { id:string }[];
      submissionRefs: { kind:string; checkRef:string; instanceId?:string }[] }>("run_delivery",
      { ...deliveryWebArgs, browser: known ? deliveryWebArgs.browser : undefined });
    const [source, candidate, run] = reply.checks;
    const refs = [{ kind:"test", checkRef:candidate!.id },
      ...(known ? [{ kind:"run", checkRef:run!.id, instanceId:reply.instanceId }] : [])];
    expect(reply.submissionRefs).toEqual(refs);
    const evidence = refs.map(ref => ({ ...ref, title:"Result", description:"Counter behavior" }));
    const draft = { summary:"Verified counter",usage:"Open preview",limitations:[],unverified:[] };
    if (!known) {
      const checked = await browser();
      evidence.push({ kind:"run", checkRef:checked.id, instanceId:reply.instanceId, title:"Run", description:"Actual click" });
    }
    await expect(call("submit_delivery", { ...draft, evidence:[{...evidence[0],checkRef:source!.id},...evidence] }))
      .rejects.toMatchObject({ code:"DELIVERY_EVIDENCE_REFERENCE" });
    expect(f.store.currentDelivery(f.task.id)?.version).toBeFalsy();
    await call("submit_delivery", { ...draft, evidence });
    verified = true;
    return "";
  }, "web", "human");
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("pending_review");
    expect(verified).toBe(true);
    const checks = f.store.checks(f.task.id);
    expect(checks.map(c=>c.phase)).toEqual(["source","candidate","candidate"]);
    expect(checks.slice(0, 2).map(c => c.command)).toEqual([artifactTest, artifactTest]);
  } finally { await f.close(); }
});

it("combined delivery waits for workbench approval and checks the synchronized version independently", async () => {
  const active = 'test -d "openspec/changes/$1"';
  const archived = 'test ! -d "openspec/changes/$1" && test -d openspec/changes/archive/*-"$1"';
  const f = await realDeliveryFixture(async (input, text, signal) => {
    const { call } = taskTools(input, signal);
    const context = JSON.parse(text);
    const event = context.delivery?.event ?? context.event;
    type Receipt = { checks: { id: string; phase: string }[]; submissionRefs: { kind: string; checkRef: string }[] };
    const checkChange = (condition: string) => `sh -c '${condition}' sh '${f.task.changeName}'`;
    const args = {
      ...deliveryArgs,
      sourceCheck: { name: "Active change test", command: `${checkChange(active)} && ${artifactTest}` },
      candidateCheck: { name: "Archived candidate test", command: `${checkChange(archived)} && ${artifactTest}` },
      mergedCheck: { name: "Synchronized archive test", command: `${checkChange(archived)} && ${artifactTest} && echo synchronized` },
    };
    const received = await call<Receipt>("run_delivery", args);
    expect(f.store.checks(f.task.id)).toMatchObject(event === "task_start" ?
      [args.sourceCheck, args.candidateCheck] : [args.sourceCheck, args.candidateCheck, args.mergedCheck]);
    if (event === "task_start") {
      expect(received, JSON.stringify(received)).toMatchObject({ ok: true, phase: "candidate", next: "submit_delivery", mergeSha: null,
        completed: ["plan", "source", "prepare", "candidateCheck"], checks: [{ phase: "source" }, { phase: "candidate" }] });
      expect(await call("run_delivery", deliveryArgs)).toMatchObject({ ok: false, code: "INTEGRATION_EXISTS", checks: [] });
      await expect(call("finish_task", { summary: "Candidate only" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
      expect(await gitHead(f.project)).toBe(f.base);
      expect(received.submissionRefs).toEqual([{ kind: "test", checkRef: received.checks[1]!.id }]);
      await submitCombinedResult(call, "candidate", received.submissionRefs[0]!.checkRef);
    } else {
      expect(event).toBe("delivery_synchronized");
      expect(received, JSON.stringify(received)).toMatchObject({ ok: true, phase: "integrated", next: "submit_delivery",
        completed: ["mergedCheck"], checks: [{ phase: "integrated", codeSha: await gitHead(f.project) }] });
      expect(received.submissionRefs).toEqual([{ kind: "test", checkRef: received.checks[0]!.id }]);
      await submitCombinedResult(call, "integrated", received.submissionRefs[0]!.checkRef);
    }
    return "Verification recorded";
  }, "non_application", "human");
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("pending_review");
    const record = f.store.currentDelivery(f.task.id)!;
    expect(record.version?.decision).toBeNull();
    expect(apply).not.toHaveBeenCalled();
    expect(await gitHead(f.project)).toBe(f.base);
    await f.runtime.deliveryDecision(f.task.id, record.revision, { decision: "approve" }, () => {});
    await f.waitStatus("completed");
    const checks = f.store.checks(f.task.id);
    expect(checks.map(check => check.phase)).toEqual(["source", "candidate", "integrated"]);
    expect(new Set(checks.map(check => check.id)).size).toBe(3);
    expect(checks[1]!.codeSha).toBe(checks[2]!.codeSha);
    expect(f.store.task(f.task.id).result?.checks).toEqual([checks[2]!.id]);
    expect(f.runs().map(run => {
      const input = JSON.parse(run.text);
      return input.delivery?.event ?? input.event;
    })).toEqual(["task_start", "delivery_synchronized"]);
    expect(apply).toHaveBeenCalledTimes(1);
  } finally { await f.close(); }
});

it.each(["plan", "source", "candidateCheck", "mergedCheck"] as const)(
  "combined delivery stops at %s and preserves only the work accomplished", async stage => {
    const f = await realDeliveryFixture(async (input, text, signal) => {
      const { call } = taskTools(input, signal);
      if (stage === "mergedCheck" && JSON.parse(text).event === "task_start") {
        await submitCandidate(input, signal);
        return "Candidate submitted";
      }
      const received = await call("run_delivery", {
        ...deliveryArgs,
        sourceCheck: { name: "Source test", command: stage === "source" ? "exit 1" : `${artifactTest} && echo source` },
        candidateCheck: { name: "Candidate test", command: stage === "candidateCheck" ? "echo candidate && exit 1" : artifactTest },
        mergedCheck: { name: "Integrated test", command: "echo integrated && exit 1" },
      });
      expect(received).toMatchObject({ ok: false, stage, code: stage === "plan" ? "TODOS_UNFINISHED" : "CHECK_FAILED" });
      if (stage === "plan") {
        expect(received).toMatchObject({ unfinishedTodos: [{ text: "Verify the artifact" }], checks: [] });
        expect(await call("run_delivery", deliveryArgs)).toMatchObject({ ok: false, stage, code: "TODOS_UNFINISHED" });
      }
      throw new BackgroundModelFailure("End controlled trial");
    });
    const start = vi.spyOn(f.runtime.previews, "start");
    const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
    try {
      if (stage === "plan") await writeFile(join(f.task.changeRoot!, "tasks.md"), "# Tasks\n\n- [ ] Verify the artifact\n");
      await f.runtime.resume(f.task.id);
      await f.waitStatus("failed");
      const checks = f.store.checks(f.task.id).map(check => [check.phase, check.command, check.exitCode]);
      expect(checks).toEqual(stage === "plan" ? [] : stage === "source" ? [["source", "exit 1", 1]] :
        stage === "candidateCheck" ? [["source", `${artifactTest} && echo source`, 0], ["candidate", "echo candidate && exit 1", 1]] :
          [["source", artifactTest, 0], ["candidate", artifactTest, 0], ["integrated", "echo integrated && exit 1", 1]]);
      expect(f.store.task(f.task.id).pauseReason).toBe("End controlled trial");
      expect(start).not.toHaveBeenCalled();
      if (stage === "plan" || stage === "source") expect(f.store.currentDelivery(f.task.id)).toBeFalsy();
      expect(apply).toHaveBeenCalledTimes(stage === "mergedCheck" ? 1 : 0);
      expect((await gitHead(f.project)) === f.base).toBe(stage !== "mergedCheck");
    } finally { await f.close(); }
  });

it.each(["no build", "combined build", "single-step build"] as const)(
  "formal preview uses artifacts from the checked revision with %s", async mode => {
    const build = { name: "Build integrated sources", command: "node build.cjs" };
    const preview = { command: "node serve-build.cjs" };
    const browser = { name: "Read the built page", steps: [{ action: "text", selector: "main", value: "Verified artifact" }] };
    let workspace: string | undefined;
    const f = await realDeliveryFixture(async (input, text, signal) => {
      if (JSON.parse(text).event === "task_start") {
        await submitCandidate(input, signal, true);
        return "Candidate submitted";
      }
      const { call } = taskTools(input, signal);
      if (mode === "single-step build") {
        expect(await call("run_check", { ...build, phase: "integrated" })).toMatchObject({ exitCode: 0 });
        await call("start_preview", preview);
        expect(await call("browser_check", browser)).toMatchObject({ phase: "integrated", exitCode: 0 });
      } else {
        const receipt = await call("run_delivery", { ...deliveryArgs, preview, browser,
          mergedCheck: mode === "no build" ? deliveryArgs.mergedCheck : build });
        if (mode === "no build") {
          expect(receipt).toMatchObject({ ok: false, stage: "preview", code: "PREVIEW_EXITED" });
          throw new BackgroundModelFailure("Build output missing");
        }
        expect(receipt).toMatchObject({ ok: true, phase: "integrated", completed: ["mergedCheck", "preview", "browser"] });
      }
      return "Verified the built page";
    }, "web");
    const cwd = f.task.worktree!;
    try {
      const ignore = join(cwd, ".gitignore");
      await writeFile(ignore, (await readFile(ignore, "utf8").catch(() => "")) + "\n/dist/\n");
      await writeFile(join(cwd, "build.cjs"), 'const fs = require("node:fs"); fs.mkdirSync("dist", {recursive: true}); fs.copyFileSync("delivery-artifact.txt", "dist/page.txt");');
      await writeFile(join(cwd, "serve-build.cjs"), `
        const body = require("node:fs").readFileSync("dist/page.txt", "utf8");
        require("node:http").createServer((_req, res) => {
          res.setHeader("Content-Type", "text/html");
          res.end("<main>" + body + "</main>");
        }).listen(process.env.PORT, process.env.HOST);
      `);
      await mkdir(join(cwd, "dist"), { recursive: true });
      await writeFile(join(cwd, "dist", "page.txt"), "Previous build");
      await f.runtime.resume(f.task.id);
      await f.waitStatus(mode === "no build" ? "failed" : "completed");
      expect(await readFile(join(cwd, "dist", "page.txt"), "utf8")).toBe("Previous build");
      const checks = f.store.checks(f.task.id).filter(check => check.phase === "integrated" && check.kind === "browser");
      if (mode === "no build") {
        expect(f.store.task(f.task.id).pauseReason).toBe("Build output missing");
        expect(checks).toEqual([]);
        expect(f.runtime.previews.hasActivity).toBe(false);
      } else {
        workspace = f.runtime.previews.get(f.task.id)?.workspace?.path;
        expect(workspace).toBeDefined();
        expect(checks).toMatchObject([{ exitCode: 0, instanceId: f.runtime.previews.get(f.task.id)?.instanceId }]);
        expect(await readFile(join(workspace!, "dist", "page.txt"), "utf8")).toBe("Verified artifact\n");
      }
    } finally { await f.close(); }
    if (workspace) expect(existsSync(workspace)).toBe(false);
  }, 20_000);

it("combined delivery rejects invalid late arguments and stale or foreground calls before work", async () => {
  const f = await realDeliveryFixture(async (input, _, signal) => {
    const { call } = taskTools(input, signal);
    for (const invalid of [{ goalRevision: 2 }, { skip: true }, { message: "bad" }, { preview: { command: " " } },
      { sourceCheck: { name: "check", command: " " } }, { mergedCheck: { name: "check", command: " " } }, { browser: { name: "bad", steps: [{ action: "count", selector: "x" }] } },
      { browser: { name: "bad", steps: [{ action: "click", selector: "x" }] } },
      { browser: { name: "bad", steps: [{ action: "text", selector: "x", value: "" }] } }])
      await expect(call("run_delivery", { ...deliveryWebArgs, ...invalid })).rejects.toThrow();
    await call("ask_main", { message: "Pending decision" });
    await expect(call("run_delivery", deliveryWebArgs)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    return "Wait for Main";
  }, "web");
  const checkpoint = vi.spyOn(f.runtime.engineering, "checkpoint");
  try {
    await f.runtime.resume(f.task.id);
    await waitFor(() => !f.runtime.scope(f.task.id).job && f.events().length > 0);
    const lead = f.runs()[0]!.input;
    f.store.patchTask(f.task.id, { status: "running" });
    await expect(invoke(lead, "run_delivery", deliveryWebArgs)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    expect(f.store.checks(f.task.id)).toEqual([]);
    expect(checkpoint).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it.each(["pause", "delete", "close", "cancel", "goal"] as const)("combined delivery releases the worktree on %s", async mode => {
  const started = gate(), release = gate(), exited = gate();
  const abort = new AbortController();
  const refusals: string[] = [];
  const f = await realDeliveryFixture(async (input, _, signal) => {
    const done = invoke(input, "run_delivery", deliveryArgs, mode === "cancel" ? abort.signal : signal).catch(error => error);
    await started.promise;
    for (const [name, args] of [["delegate_worker", { workItems: [workItem("late", ["x"])] }], ["run_delivery", deliveryArgs]] as const)
      await invoke(input, name, args, signal).catch(error => refusals.push(error.code));
    release.resolve();
    try { await done; } finally { exited.resolve(); }
    throw new BackgroundModelFailure("End controlled trial");
  });
  const actualRun = f.runtime.runner.run.bind(f.runtime.runner);
  vi.spyOn(f.runtime.runner, "run").mockImplementation(async (id, cwd, command, options) => {
    if (command !== artifactTest) return actualRun(id, cwd, command, options);
    started.resolve();
    await release.promise;
    if (mode === "goal") f.store.patchTask(f.task.id, { goalRevision: 2 });
    else if (!options?.signal?.aborted)
      await new Promise<void>(resolve => options?.signal?.addEventListener("abort", () => resolve(), { once: true }));
    return { command, exitCode: 0, output: "late" };
  });
  const prepare = vi.spyOn(f.runtime.engineering, "prepareDelivery");
  try {
    await f.runtime.resume(f.task.id);
    const job = f.runtime.scope(f.task.id).job;
    await Promise.race([release.promise, job?.then(() => { throw new Error(f.store.task(f.task.id).pauseReason ?? "No source check"); })]);
    expect(refusals).toEqual(["WORKTREE_BUSY", "WORKTREE_BUSY"]);
    if (mode === "pause") await f.runtime.pause(f.task.id, "stop");
    if (mode === "delete") await f.runtime.deleteTask(f.task.id);
    if (mode === "close") await f.runtime.close();
    if (mode === "cancel") abort.abort();
    await exited.promise;
    await job;
    expect(prepare).not.toHaveBeenCalled();
    expect(f.store.task(f.task.id).mergeSha).toBeNull();
    expect(f.runtime.scope(f.task.id).workerJobs.hasWorktreeOperation).toBe(false);
  } finally { release.resolve(); abort.abort(); await f.close(); }
});

it("combined delivery cannot consume an early answer or prevent its normal handoff", async () => {
  const asked = gate(), release = gate();
  const f = await realDeliveryFixture(async (input, text, signal) => {
    const { event } = JSON.parse(text);
    const { call } = taskTools(input, signal);
    if (event === "task_start") {
      await call("ask_user", { kind: "text", question: "Which page?" });
      asked.resolve();
      await release.promise;
      await expect(call("run_delivery", deliveryArgs)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    } else if (event === "question_answer") {
      const receipt = await call<{ checks: { id: string }[] }>("run_delivery", deliveryArgs);
      await submitCombinedResult(call, "candidate", receipt.checks[1]!.id);
    } else if (event === "delivery_synchronized") await finishIntegrated(input, signal);
    else throw new Error("Unexpected continuation");
    return "Answer processed";
  });
  try {
    await f.runtime.resume(f.task.id);
    await asked.promise;
    const session = f.runs()[0]!.input.sessionId;
    const questionId = f.store.session(session).pendingQuestionId!;
    await f.runtime.answer(session, { questionId, text: "Page one", optionIds: [] });
    release.resolve();
    await f.waitStatus("completed");
    expect(f.events()).toEqual(["task_start", "question_answer", "delivery_synchronized"]);
    expect(f.store.messages(session).filter(message => message.replyToQuestionId === questionId)).toHaveLength(1);
  } finally { release.resolve(); await f.close(); }
});

it("combined delivery waits for active and cancelling Workers without any candidate side effect", async () => {
  const working = gate(), release = gate();
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (input.role === "worker") {
      working.resolve();
      await release.promise;
      return "";
    }
    if (JSON.parse(text).event !== "task_start") throw new BackgroundModelFailure("End controlled trial");
    const { call } = taskTools(input, signal);
    await call("delegate_worker", { workItems: [workItem("fix", ["a"])] });
    await working.promise;
    const first = await call("run_delivery", deliveryArgs);
    expect(first).toMatchObject({ code: "WORKERS_ACTIVE", action: "wait_for_events", blockedBy: [{ workItemId: "fix" }] });
    await call("cancel_work_item", { assignmentId: "fix", goalRevision: 1 });
    expect(await call("run_delivery", deliveryArgs)).toMatchObject({ code: "WORKERS_ACTIVE", blockedBy: [{ workItemId: "fix" }] });
    release.resolve();
    return "Waiting for Worker";
  });
  const checkpoint = vi.spyOn(f.runtime.engineering, "checkpoint");
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("failed");
    expect(f.store.task(f.task.id).pauseReason).toBe("End controlled trial");
    expect(checkpoint).not.toHaveBeenCalled();
    expect(f.store.workItemOutcomes(f.task.id, 1)).toMatchObject([{ status: "cancelled" }]);
  } finally { release.resolve(); await f.close(); }
});

it("retains the confirmed merge when a failed combined browser check is repaired through the single tool", async () => {
  const f = await realDeliveryFixture(async (input, text, signal) => {
    if (JSON.parse(text).event === "task_start") {
      await submitCandidate(input, signal, true);
      return "Candidate submitted";
    }
    const { call, browser } = taskTools(input, signal);
    const received = await call("run_delivery", deliveryWebArgs);
    expect(received).toMatchObject({ stage: "browser", code: "BROWSER_FAILED", mergeSha: await gitHead(f.project) });
    expect(received).not.toHaveProperty("submissionRefs");
    expect(await browser()).toMatchObject({ phase: "integrated", exitCode: 0 });
    return "Verified the running version";
  }, "web");
  const apply = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  const actualVerify = f.runtime.previews.verify.bind(f.runtime.previews);
  vi.spyOn(f.runtime.previews, "verify").mockImplementation((...args) => {
    if (args[1][0]?.selector === "button" && args[2] &&
        f.runtime.previews.get(f.task.id)?.phase === "integrated" &&
        !f.store.checks(f.task.id).some(check => check.phase === "integrated" && check.kind === "browser"))
      return Promise.reject(new Error("Temporary failure"));
    return actualVerify(...args);
  });
  try {
    await f.runtime.resume(f.task.id);
    await f.waitStatus("completed");
    expect(apply).toHaveBeenCalledTimes(1);
    expect(f.store.checks(f.task.id).filter(check => check.phase === "integrated" && check.kind === "browser").map(check => check.exitCode))
      .toEqual([1, 0]);
    expect(f.store.eventList(f.task.id).filter(event => event.kind === "delivery")).toHaveLength(1);
  } finally { await f.close(); }
});

it("admits Single once, rejects delegation, restores the decision and rechecks the plan at start", async () => {
  const decision = { goalRevision: 1, executionStrategy: "single", summary: "Shared investigation",
    firstAction: { name: "write", args: { path: "note", content: "ok" } } };
  const ready = gate();
  let error: unknown;
  const f = await completionFixture(async (input, _, signal) => {
    try {
      await expect(invoke(input, "report_progress", { ...decision, goalRevision: 2 })).rejects.toMatchObject({ code: "STALE_GOAL" });
      await expect(invoke(input, "report_progress", decision, signal)).rejects.toThrow("no TODO");
      await invoke(input, "report_progress", { summary: "Ordinary update" });
      expect(f.store.task(f.task.id).implementationStarted).toBe(false);
      expect(f.runtime.readScope(f.task.id).strategy?.strategyReason).toBe(decision.summary);
      await expect(invoke(input, "delegate_worker", { workItems: [workItem("A", ["a"])] })).rejects.toMatchObject({ code: "STRATEGY_CONFLICT" });
      await invoke(input, "report_progress", decision, signal);
      expect(toolData(await invoke(input, "report_progress", decision, signal))).toMatchObject({ alreadyStarted: true });
    } catch (e) { error = e; } finally { ready.resolve(); }
    return "done";
  });
  const check = vi.spyOn(f.runtime.engineering, "requirePlan").mockResolvedValue().mockRejectedValueOnce(new Error("no TODO"));
  try {
    await f.runtime.resume(f.task.id);
    await ready.promise;
    if (error) throw error;
    expect(check).toHaveBeenCalledTimes(2);
    expect(f.store.task(f.task.id).implementationStarted).toBe(true);
    expect(f.store.workItemOutcomes(f.task.id, 1)).toEqual([]);
  } finally { await f.close(); }
});
