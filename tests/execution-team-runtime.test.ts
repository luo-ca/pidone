import { createServer } from "node:http";
import { once } from "node:events";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { loadSettings } from "../src/server/config.js";
import { managedExecutionModel } from "../src/server/model-settings.js";
import { Runtime } from "../src/server/runtime.js";
import { Store, newId, now } from "../src/server/store.js";
import type { Goal, Task } from "../src/shared/contracts.js";
import { applyExecutionPreset, type ExecutionTeam } from "../src/shared/execution-presets.js";
import { waitFor } from "./fakes.js";
import { gitProject, integrationInput, reviewedProposalFixture, taskFixture, tempDir, testConfig, writeFixturePlan } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

type Part = { type: string; text?: string; tool_use_id?: string; content?: Part[] | string };
type Request = {
  path: string;
  key?: string;
  body: { model: string; messages: { role: string; content: Part[] }[]; system: unknown };
  recent: Part[];
};
const text = (value: unknown) => JSON.stringify(value);
const tool = (name: string, args: object, id = name) => anthropicToolResponse(name, args).replaceAll("toolu_fixture", `toolu_${id}`);
function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}
function eventOf(request: Request) {
  const part = request.recent.find(part => part.type === "text" && part.text?.startsWith('{"event":'));
  return part ? JSON.parse(part.text!) : undefined;
}
function expectRoleIndex(request: Request, selected: string[], others: string[]) {
  const system = text(request.body.system);
  for (const name of selected) expect(system).toContain(`<name>${name}</name>`);
  for (const name of others) expect(system).not.toContain(`<name>${name}</name>`);
  expect(system).not.toContain("PRIVATE_SKILL_BODY");
}
const goal = (name: string): Goal => ({ title: name, goal: `Produce the ${name} inventory.`, criteria: ["Inventory available"], verification: "non_application" });
const assignment = (name: string, skillIds?: string[]) => ({ name, objective: `Verify ${name}`, assignment: name, thinkingLevel: "low", ...(skillIds && { skillIds }) });
const workItem = (id: string, dependencies: string[]) => ({ ...assignment(id), id, dependencies, ownedPaths: [`${id}.txt`],
  acceptanceCriteria: ["Return the check result"], expectedArtifacts: ["Check result"] });

it("binds two confirmed teams through real SDK HTTP, queued Workers, restart and a confirmed goal revision", async () => {
  const project = await gitProject(), data = await tempDir(), config = testConfig(project, data, 4310);
  await loadSettings(config);
  const db = join(data, "execution.sqlite");
  let store = new Store(db), runtime = new Runtime(config, store);
  const start = gate(), predecessor = gate();
  const requests: Request[] = [];
  let a: Task, b: Task, selectedWorker: string, foreignWorker: string, startAfter = false;
  const ask = () => tool("ask_user", { kind: "text", question: "Check lifecycle?" });
  const server = createServer(async (incoming, reply) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Request["body"];
    const request = { path: incoming.url!, key: incoming.headers["x-api-key"] as string, body, recent: body.messages.at(-1)?.content ?? [] };
    requests.push(request);
    const fact = eventOf(request), prompt = request.recent.find(part => part.type === "text")?.text;
    const receipt = request.recent.find(part => part.type === "tool_result");
    let response = anthropicTextResponse("Fixture result");
    if (fact?.event === "task_start") {
      if (!startAfter) await start.wait;
      response = tool("read_scope", { view: "summary" });
    } else if (fact?.event === "task_continue") response = ask();
    else if (fact?.event === "goal_update") {
      // Real native file write and real OpenSpec validation through the control tool.
      response = tool("write", { path: "openspec/changes/" + b.changeName + "/proposal.md", content: "# Proposal\n\nUpdated Beta inventory scope.\n" });
    } else if (fact?.event === "worker_assignment") {
      if (fact.assignment === "before") await predecessor.wait;
      response = fact.workItem ? tool("submit_work_item_result", { status: "completed", summary: "Checked" }) : anthropicTextResponse("Checked");
    } else if (receipt?.tool_use_id === "toolu_read_scope") response = ask();
    else if (prompt?.startsWith("read-worker-index")) response = tool("read_scope", { view: "summary" }, "current_worker_index");
    else if (receipt?.tool_use_id === "toolu_write") response = tool("complete_plan_update", { summary: "Updated worktree plan" });
    else if (prompt?.startsWith("dispatch-batch")) response = tool("delegate_worker", { workItems: [workItem("before", []), workItem("after", ["before"])] }, "batch");
    else if (prompt?.startsWith("dispatch-beta")) response = tool("delegate_worker", assignment("beta-only"), "beta");
    else if (prompt?.startsWith("dispatch-explicit")) response = tool("delegate_worker", assignment("explicit-alpha", [selectedWorker]), "alpha");
    else if (prompt?.startsWith("dispatch-invalid")) response = tool("delegate_worker", assignment("invalid-alpha", [foreignWorker]), "invalid");
    else if (prompt?.startsWith("dispatch-removed")) response = tool("delegate_worker", assignment("removed-alpha", [selectedWorker]), "removed");
    if (!reply.destroyed) reply.writeHead(200, { "Content-Type": "text/event-stream" }).end(response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback port");
  const model = (route: string, key: string) => ({ protocol: "anthropic" as const, modelId: "same-model", baseUrl: `http://127.0.0.1:${address.port}/${route}`, apiKey: key });
  const byEvent = (event: string, taskId?: string) => requests.filter(request => {
    const fact = eventOf(request);
    return fact?.event === event && (!taskId || (fact.scope ?? fact.oldScope)?.task.id === taskId);
  });
  const responseTo = (id: string, after = 0) => requests.slice(after).find(request => request.recent.some(part => part.tool_use_id === `toolu_${id}`));
  const idle = (id: string) => waitFor(() => !runtime.snapshot().busySessionIds.includes(id), 12_000);
  const deleteSkill = async (id: string) => {
    const resources = runtime.factory.resources;
    const detail = await resources.detail(id);
    return resources.deleteSkill(id, detail.contentVersion!);
  };
  const leadSession = (task: Task) => store.createSession(task.title, task.id).id;
  const skillCandidates = async (sessionId: string) => (await runtime.chatCandidates(sessionId, "skill", "")).flatMap(item => "id" in item ? [item.id] : []);
  const workerExecution = (task: Task, name: string) => store.executions(task.id).find(execution => execution.role === "worker" && execution.name === name);
  const verifyRequest = (request: Request, route: string, key: string) => {
    expect(request.path).toMatch(new RegExp(`^/${route}/`));
    expect(request.key).toBe(key);
    expect(request.body.model).toBe("same-model");
  };
  try {
    const settings = runtime.factory.modelSettingsStore, resources = runtime.factory.resources;
    const keyA = "test-alpha-key", keyAfterRestart = "test-alpha-restart-key", keyNew = "test-alpha-updated-key";
    const keyB = "test-beta-key", keyDefault = "test-default-key";
    const alphaModel = model("alpha", keyA), betaModel = model("beta", keyB), defaultModel = model("main", keyDefault);
    settings.save({ ...alphaModel, expectedRevision: 0 });
    settings.save({ ...betaModel, expectedRevision: 1 });
    settings.save({ ...defaultModel, expectedRevision: 2 });
    const [alpha, beta, other] = settings.read().models.map(managedExecutionModel);
    const install = (name: string) => resources.importSkill({ files: [{ path: `${name}/SKILL.md`, data: Buffer.from(
      `---\nname: ${name}\ndescription: Inventory check ${name}.\n---\n\nPRIVATE_SKILL_BODY_${name}\n`).toString("base64") }] });
    const lead = await install("alpha-lead"), worker = await install("alpha-worker"), lazy = await install("alpha-lazy");
    const bWorker = await install("beta-worker"), common = await install("project-default");
    selectedWorker = worker.id;
    foreignWorker = bWorker.id;
    const setRole = async (role: "main" | "taskLead" | "worker", id: string, enabled: boolean) => {
      const current = (await resources.list()).skills.find(skill => skill.id === id)!;
      await resources.setRoleSkill(role, id, enabled, current.selectionVersion);
    };
    await setRole("taskLead", lead.id, true);
    await setRole("worker", worker.id, true);
    await setRole("worker", lazy.id, true);
    await setRole("main", common.id, true);
    const preset = settings.saveExecutionPreset({ name: "Beta", models: { taskLead: beta!, worker: beta! }, skills: { taskLead: [], worker: [bWorker.id] } });
    const betaTeam = applyExecutionPreset(preset, { taskLead: { skillIds: [lead.id], projectSkillIds: [] }, worker: { skillIds: [worker.id], projectSkillIds: [] } });
    const main = store.sessions()[0]!.id;
    store.renameSession(main, "Loopback Main");
    a = await runtime.confirm(main, (await reviewedProposalFixture(runtime, main, goal("Alpha"))).proposalId) as Task;
    b = await runtime.confirm(main, (await reviewedProposalFixture(runtime, main, goal("Beta"))).proposalId, "confirm", "human", betaTeam) as Task;
    const teamA = store.taskExecutionTeam(a.id)!;
    expect(teamA.taskLead).toEqual({ model: alpha, skillIds: [lead.id] });
    expect(teamA.worker.model).toEqual(alpha);
    expect([...teamA.worker.skillIds].sort()).toEqual([worker.id, lazy.id].sort());
    expect(store.taskExecutionTeam(b.id)).toEqual(betaTeam);
    expect(runtime.mcpGrants).toBeUndefined();
    expect(store.taskMcpCeiling(a.id, "taskLead")).toEqual([]);
    expect(store.taskMcpCeiling(b.id, "worker")).toEqual([]);
    const sa = leadSession(a), sb = leadSession(b);
    await waitFor(() => byEvent("task_start").length === 2, 12_000);
    expect([store.task(a.id).status, store.task(b.id).status]).toEqual(["running", "running"]);
    for (const [task, route, key, scopedWorker] of [[a, "alpha", keyA, worker], [b, "beta", keyB, bWorker]] as const) {
      const request = byEvent("task_start", task.id)[0]!;
      verifyRequest(request, route, key);
      const expected = (task.id === a.id ? [scopedWorker, lazy] : [scopedWorker]).map(({ id, name, description }) => ({ id, name, description }));
      expect(eventOf(request).scope.workerSkills).toHaveLength(expected.length);
      expect(eventOf(request).scope.workerSkills).toEqual(expect.arrayContaining(expected));
      expectRoleIndex(request, task.id === a.id ? [lead.name] : [], [worker.name, bWorker.name, common.name]);
      const actual = store.executions(task.id).find(execution => execution.role === "taskLead")!;
      expect(actual.model).toBe(`pidone-${task.id === a.id ? alpha!.connectionId : beta!.connectionId}/same-model`);
    }
    await expect(deleteSkill(lead.id)).rejects.toMatchObject({ code: "SKILL_IN_USE" });
    start.release();
    await waitFor(() => !!store.session(sa).pendingQuestionId && !!store.session(sb).pendingQuestionId, 12_000);
    expect(requests.filter(r => r.recent.some(part => part.tool_use_id === "toolu_read_scope")).map(request => {
      const receipt = text(request.recent);
      return [request.path.split("/")[1], receipt.includes(worker.id), receipt.includes(bWorker.id)];
    }).sort()).toEqual([["alpha", true, false], ["beta", false, true]]);
    expect(await skillCandidates(sa)).toEqual([lead.id]);
    expect(await skillCandidates(sb)).toEqual([]);
    expect(await skillCandidates(main)).toEqual([common.id]);
    expect(store.skillUsage(a.id).records).toEqual([]);
    expect(store.skillUsage(b.id).records).toEqual([]);
    await runtime.send(sa, "$alpha-lead", [{ name: "dot.png", mimeType: "image/png",
      data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" }],
    [{ kind: "skill", id: lead.id, name: lead.name, start: 0, end: 11 }]);
    await idle(sa);
    const withImage = requests.find(request => text(request.recent).includes("PRIVATE_SKILL_BODY_alpha-lead"))!;
    verifyRequest(withImage, "alpha", keyA);
    expect(withImage.recent.some(part => part.type === "image")).toBe(true);
    await expect(runtime.send(sb, "$alpha-lead", [], [{ kind: "skill", id: lead.id, name: lead.name, start: 0, end: 11 }])).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
    await runtime.send(sa, "dispatch-batch");
    await runtime.send(sb, "dispatch-beta");
    await waitFor(() => byEvent("worker_assignment", a.id).length === 1 && workerExecution(b, "beta-only")?.status === "completed", 12_000);
    expect(store.workItemOutcomes(a.id, 1).find(item => item.id === "after")?.status).toBe("queued");
    await expect(deleteSkill(worker.id)).rejects.toMatchObject({ code: "SKILL_IN_USE" });
    const betaRequest = byEvent("worker_assignment", b.id)[0]!;
    verifyRequest(betaRequest, "beta", keyB);
    expectRoleIndex(betaRequest, [bWorker.name], [lead.name, worker.name, common.name]);
    expect(text(betaRequest.recent)).not.toContain("PRIVATE_SKILL_BODY");

    settings.assign({ expectedRevision: 3, defaultModelId: other!.connectionId, roles: { taskLead: other!.connectionId, worker: other!.connectionId } });
    settings.save({ ...alphaModel, id: alpha!.connectionId, apiKey: keyAfterRestart, expectedRevision: 4 });
    const changedPreset = settings.saveExecutionPreset({ name: preset.name, models: { taskLead: other!, worker: other! }, skills: { taskLead: [], worker: [] } }, { id: preset.id, expectedVersion: preset.version });
    settings.deleteExecutionPreset(preset.id, changedPreset.version);
    await setRole("taskLead", lead.id, false);
    await setRole("worker", worker.id, false);
    await setRole("taskLead", common.id, true);
    await setRole("worker", common.id, true);
    predecessor.release();
    await waitFor(() => workerExecution(a, "after")?.status === "completed", 12_000);
    await runtime.scope(a.id).workerJobs.drain();
    const queued = byEvent("worker_assignment", a.id);
    expect(queued.map(request => eventOf(request).assignment)).toEqual(["before", "after"]);
    for (const request of queued) {
      verifyRequest(request, "alpha", keyA); // Already admitted, including the job without explicit skillIds.
      expectRoleIndex(request, [worker.name, lazy.name], [lead.name, bWorker.name, common.name]);
      expect(text(request.recent)).not.toContain("PRIVATE_SKILL_BODY");
    }
    expect(store.workItemOutcomes(a.id, 1).map(item => item.workerId).sort()).toEqual(
      [workerExecution(a, "before")!.id, workerExecution(a, "after")!.id].sort());
    const idsBeforeRestart = store.executions().map(execution => execution.id);
    await Promise.all([runtime.pause(a.id, "Lifecycle test"), runtime.pause(b.id, "Lifecycle test")]);
    await runtime.close();
    store.close();
    store = new Store(db);
    runtime = new Runtime(config, store);
    expect(store.taskExecutionTeam(a.id)).toEqual(teamA);
    expect(store.taskExecutionTeam(b.id)).toEqual(betaTeam);
    expect(runtime.factory.modelSettingsStore.listExecutionPresets()).toEqual([]);
    expect([leadSession(a), leadSession(b)]).toEqual([sa, sb]);
    startAfter = true;
    await runtime.resume(a.id);
    await waitFor(() => byEvent("task_start", a.id).length === 2 && !!store.session(sa).pendingQuestionId, 12_000);
    const update = runtime.proposal(main, { ...goal("Beta revised") }, { taskId: b.id, baseRevision: 1 }).proposalId;
    await runtime.confirm(main, update);
    await waitFor(() => store.task(b.id).goalRevision === 2 && byEvent("task_start", b.id).length === 2, 12_000);
    expect(store.taskExecutionTeam(b.id)).toEqual(betaTeam);
    verifyRequest(byEvent("goal_update", b.id)[0]!, "beta", keyB);
    verifyRequest(byEvent("task_start", b.id)[1]!, "beta", keyB);
    verifyRequest(byEvent("task_start", a.id)[1]!, "alpha", keyAfterRestart);
    const currentSettings = runtime.factory.modelSettingsStore;
    const unsub = store.onEvent(event => {
      if (event.sessionId === sa && text(event.data).includes("Alpha question answer after restart")) {
        unsub();
        currentSettings.save({ ...alphaModel, id: alpha!.connectionId, apiKey: keyNew, expectedRevision: 5 });
      }
    });
    const answeredQuestionId = store.session(sa).pendingQuestionId!;
    await runtime.answer(sa, { questionId: answeredQuestionId, text: "Alpha question answer after restart", optionIds: [] });
    await waitFor(() => byEvent("question_answer").some(request => text(request.recent).includes("Alpha question answer after restart")), 12_000);
    verifyRequest(byEvent("question_answer").find(request => text(request.recent).includes("Alpha question answer after restart"))!, "alpha", keyAfterRestart);
    expect(await skillCandidates(sa)).toEqual([lead.id]);
    expect(await skillCandidates(sb)).toEqual([]);
    const explicit = requests.length;
    await runtime.send(sa, "dispatch-explicit");
    await runtime.send(sb, "dispatch-beta");
    await waitFor(() => workerExecution(a, "explicit-alpha")?.status === "completed" &&
      byEvent("worker_assignment", b.id).length === 2, 12_000);
    const alphaReq = byEvent("worker_assignment", a.id).find(request => eventOf(request).assignment === "explicit-alpha")!;
    verifyRequest(alphaReq, "alpha", keyNew);
    verifyRequest(byEvent("worker_assignment", b.id)[1]!, "beta", keyB);
    expect(eventOf(alphaReq).skills).toMatchObject([{ id: worker.id, content: expect.stringContaining("PRIVATE_SKILL_BODY_alpha-worker") }]);
    expect(text(alphaReq.recent)).not.toContain("PRIVATE_SKILL_BODY_alpha-lazy");
    const explicitExecution = workerExecution(a, "explicit-alpha")!;
    expect(idsBeforeRestart).not.toContain(explicitExecution.id);
    expect(explicitExecution.model).toBe(`pidone-${alpha!.connectionId}/same-model`);
    expect(store.skillUsage(a.id).records).toEqual(expect.arrayContaining([
      expect.objectContaining({ skillId: lead.id, source: "prompt", role: "taskLead" }),
      expect.objectContaining({ skillId: worker.id, source: "delegation", memberId: explicitExecution.id }),
    ]));
    expect(store.skillUsage(a.id).records).toHaveLength(2);
    expect(store.skillUsage(b.id).records).toEqual([]);
    await runtime.send(sa, "dispatch-invalid");
    await waitFor(() => !!responseTo("invalid", explicit), 12_000);
    expect(text(responseTo("invalid", explicit)!.recent)).toContain(bWorker.id);
    expect(workerExecution(a, "invalid-alpha")).toBeUndefined();
    const alphaScope = runtime.scope(a.id);
    await alphaScope.workerJobs.drain();
    // After the answer and Worker settlement, the scheduled Lead can take a new
    // lease for task_continue even if the session briefly appears idle. Wait for
    // its next question and the Lead turn to release the accepted resource slot.
    await waitFor(() => {
      const pending = store.session(sa).pendingQuestionId;
      return !!pending && pending !== answeredQuestionId && !alphaScope.leadTurn && alphaScope.leadSlot?.users === 0;
    }, 12_000);
    await deleteSkill(lead.id);
    await deleteSkill(worker.id);
    expect(await runtime.chatCandidates(sa, "skill", "")).toEqual([]);
    await expect(runtime.send(sa, "$alpha-lead", [], [{ kind: "skill", id: lead.id, name: lead.name, start: 0, end: 11 }])).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
    await runtime.send(sa, "dispatch-removed");
    await waitFor(() => !!responseTo("removed", explicit), 12_000);
    expect(text(responseTo("removed", explicit)!.recent)).toContain(worker.id);
    expect(workerExecution(a, "removed-alpha")).toBeUndefined();
    expect(store.eventList(a.id).filter(event => event.data.code === "EXECUTION_SELECTION_INVALID").map(event => event.role).sort()).toEqual(["taskLead", "worker"]);
    const read = requests.length;
    await runtime.send(sa, "read-worker-index");
    await waitFor(() => !!responseTo("current_worker_index", read), 12_000);
    const receipt = responseTo("current_worker_index", read)!.recent.find(part => part.tool_use_id === "toolu_current_worker_index")!;
    const result = typeof receipt.content === "string" ? receipt.content : receipt.content?.find(part => part.type === "text")?.text;
    expect(result).toBeDefined();
    expect(JSON.parse(result!).workerSkills).toEqual([{ id: lazy.id, name: lazy.name, description: lazy.description }]);
    const legacy = store.insertTask(taskFixture(store, { title: "Legacy", status: "paused" }));
    expect(store.taskMcpCeiling(legacy.id, "taskLead")).toEqual([]);
    expect(store.taskMcpCeiling(legacy.id, "worker")).toEqual([]);
    await runtime.send(leadSession(legacy), "legacy-default");
    await runtime.send(main, "main-default");
    await waitFor(() => ["legacy-default", "main-default"].every(value => requests.some(r => text(r.recent).includes(value))), 12_000);
    for (const value of ["legacy-default", "main-default"]) {
      const request = requests.find(r => text(r.recent).includes(value))!;
      verifyRequest(request, "main", keyDefault);
      expectRoleIndex(request, [common.name], [lead.name, worker.name, bWorker.name]);
    }
    currentSettings.save({ ...defaultModel, id: alpha!.connectionId, expectedRevision: 6 });
    await idle(sa);
    await expect(runtime.send(sa, "must not fall back")).rejects.toMatchObject({ code: "EXECUTION_MODEL_UNAVAILABLE", message: expect.stringContaining(a.id) });
    expect(requests.some(r => text(r.recent).includes("must not fall back"))).toBe(false);
    const bindings = text(store.raw.prepare("SELECT * FROM task_execution_teams").all());
    const publicEvents = text(store.eventList());
    for (const secret of [keyA, keyAfterRestart, keyNew, keyB, keyDefault]) {
      expect(bindings.includes(secret)).toBe(false);
      expect(publicEvents.includes(secret)).toBe(false);
    }
    expect(bindings.includes("PRIVATE_SKILL_BODY")).toBe(false);
    expect(publicEvents.includes("PRIVATE_SKILL_BODY_alpha-worker")).toBe(false);
    console.info("execution-team SDK loopback", { alpha: { task: a.id, lead: store.executions(a.id).filter(e => e.role === "taskLead").map(e => e.id), workers: ["before", "after", "explicit-alpha"].map(name => workerExecution(a, name)?.id) },
      beta: { task: b.id, lead: store.executions(b.id).filter(e => e.role === "taskLead").map(e => e.id), workers: store.executions(b.id).filter(e => e.role === "worker").map(e => e.id) } });
  } finally {
    start.release(); predecessor.release();
    try { await runtime.close(); } finally {
      store.close();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await Promise.all([project, data].map(dir => rm(dir, { recursive: true, force: true })));
    }
  }
}, 45_000);

it("switches future calls across a live SDK turn, an inherited Worker queue, restart, goal control and review", async () => {
  const [project, data] = await Promise.all([gitProject(), tempDir()]);
  const config = testConfig(project, data, 4310), db = join(data, "switch.sqlite");
  await loadSettings(config);
  let store = new Store(db), runtime = new Runtime(config, store);
  const leadInitialization = gate(), workerPreparation = gate(), holdLead = gate(), holdSteering = gate(), holdWorker = gate(), holdReview = gate(), goalPreparation = gate();
  let initializing = false, preparingWorker = false, preparingGoal = false;
  let task: Task, review: Task, bWorkerId: string, aWorkerId: string;
  const requests: Request[] = [];
  const server = createServer(async (incoming, reply) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()) as Request["body"];
    const request = { path: incoming.url!, key: incoming.headers["x-api-key"] as string, body, recent: body.messages.at(-1)?.content ?? [] };
    requests.push(request);
    const fact = eventOf(request), prompt = request.recent.find(part => part.type === "text")?.text;
    const receipt = request.recent.find(part => part.type === "tool_result")?.tool_use_id;
    let response = anthropicTextResponse("Fixture response");
    if (receipt === "toolu_old_batch") {
      // The SDK is still inside A, with one Worker running and a dependent queued.
      await holdLead.wait;
      response = tool("read_scope", { view: "summary" }, "live_index");
    } else if (receipt === "toolu_live_index") response = tool("delegate_worker", assignment("stale-explicit", [aWorkerId]), "stale_explicit");
    else if (receipt === "toolu_stale_explicit") response = tool("delegate_worker", assignment("new-explicit", [bWorkerId]), "new_explicit");
    else if (receipt === "toolu_new_explicit") await holdSteering.wait;
    else if (receipt === "toolu_goal_write") response = tool("complete_plan_update", { summary: "Updated proposal" });
    else if (fact?.event === "worker_assignment" && fact.assignment === "old-running") {
      await holdWorker.wait;
      response = tool("submit_work_item_result", { status: "completed", summary: "Released" });
    } else if (fact?.event === "worker_assignment" && fact.workItem) response = tool("submit_work_item_result", { status: "completed", summary: "Checked" });
    else if (fact?.event === "task_start" || fact?.event === "task_continue") {
      if ((fact.scope.task.id === task.id && fact.scope.task.goalRevision === 1) || fact.scope.task.goalRevision === 2)
        response = tool("ask_user", { kind: "text", question: "Continue inventory?" });
    } else if (fact?.event === "goal_update") {
      response = tool("write", { path: `openspec/changes/${task.changeName}/proposal.md`, content: "# Proposal\n\nNew inventory scope.\n" }, "goal_write");
    } else if (fact?.event === "delivery_review_request" && fact.userRequest === "Review and delegate") {
      await holdReview.wait;
      response = tool("delegate_worker", assignment("review-after-switch"), "review_worker");
    } else if (prompt === "dispatch-old") {
      response = tool("delegate_worker", { workItems: [workItem("old-running", []), workItem("old-queued", ["old-running"])] }, "old_batch");
    }
    if (!reply.destroyed) reply.writeHead(200, { "Content-Type": "text/event-stream" }).end(response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback port");
  const settings = runtime.factory.modelSettingsStore, resources = runtime.factory.resources;
  const model = (route: string) => ({ protocol: "anthropic" as const, modelId: "same-model", baseUrl: `http://127.0.0.1:${address.port}/${route}`, apiKey: `private-${route}-key` });
  const requestFor = (predicate: (request: Request) => boolean) => requests.find(predicate);
  const receiptFor = (id: string) => requestFor(request => request.recent.some(part => part.tool_use_id === `toolu_${id}`));
  const findEvent = (event: string, match: (fact: ReturnType<typeof eventOf>) => boolean = () => true) => requestFor(request => {
    const fact = eventOf(request);
    return fact?.event === event && match(fact);
  });
  const idle = (id: string) => waitFor(() => !runtime.snapshot().busySessionIds.includes(id), 12_000);
  const after = (expected: () => Request | undefined) => waitFor(() => !!expected(), 12_000).then(() => expected()!);
  const actor = (task: Task, name: string) => store.executions(task.id).find(execution => execution.name === name && execution.role === "worker");
  const install = (name: string) => resources.importSkill({ files: [{ path: `${name}/SKILL.md`, data: Buffer.from(
    `---\nname: ${name}\ndescription: Inventory method.\n---\n\nPRIVATE_SKILL_BODY_${name}\n`).toString("base64") }] });
  const evidence: { phase: string; route: string; role: string; taskId: string | null; executionId: string; sessionId: string; skillIndex: string[]; skillUse: { skillId: string; source: string; memberId: string }[] }[] = [];
  try {
    settings.save({ ...model("route-a"), expectedRevision: 0 });
    settings.save({ ...model("route-b"), expectedRevision: 1 });
    const [aRef, bRef] = settings.read().models.map(managedExecutionModel);
    const [aLead, aWorker, bLead, bWorker, mainSkill] = await Promise.all(["a-lead", "a-worker", "b-lead", "b-worker", "main-index"].map(install));
    aWorkerId = aWorker!.id; bWorkerId = bWorker!.id;
    const aTeam: ExecutionTeam = { taskLead: { model: aRef!, skillIds: [aLead!.id] }, worker: { model: aRef!, skillIds: [aWorkerId] } };
    const bTeam: ExecutionTeam = { taskLead: { model: bRef!, skillIds: [bLead!.id] }, worker: { model: bRef!, skillIds: [bWorkerId] } };
    const configBefore = settings.read();
    await resources.setRoleSkill("taskLead", aLead!.id, true, aLead!.selectionVersion);
    await resources.setRoleSkill("worker", aWorkerId, true, aWorker!.selectionVersion);
    await resources.setRoleSkill("main", mainSkill!.id, true, mainSkill!.selectionVersion);
    const assertRoute = (request: Request, route: "route-a" | "route-b", skillIndex: string[]) => {
      expect(request.path).toMatch(new RegExp(`^/${route}/`));
      expect(request.key).toBe(`private-${route}-key`);
      expect(request.body.model).toBe("same-model");
      expectRoleIndex(request, skillIndex, [aLead!, aWorker!, bLead!, bWorker!, mainSkill!].map(s => s.name).filter(name => !skillIndex.includes(name)));
    };
    const capture = (phase: string, request: Request, route: "route-a" | "route-b", skillIndex: string[], execution: NonNullable<ReturnType<typeof actor>>) => {
      assertRoute(request, route, skillIndex);
      expect(execution.model).toBe(`pidone-${route === "route-a" ? aRef!.connectionId : bRef!.connectionId}/same-model`);
      const skillUse = execution.taskId ? store.skillUsage(execution.taskId).records.filter(usage => usage.memberId === execution.id)
        .map(({ skillId, source, memberId }) => ({ skillId, source, memberId })) : [];
      evidence.push({ phase, route, role: execution.role, taskId: execution.taskId, executionId: execution.id, sessionId: execution.sessionId, skillIndex, skillUse });
    };
    const legacyTask = async (title: string, human = false) => {
      const created = await runtime.engineering.prepare(store.insertTask(taskFixture(store, { title, status: "paused", verification: "non_application",
        ...(human && { deliveryPolicy: { evidenceRequired: true as const, approval: "human" as const } }) })), new AbortController().signal);
      await writeFixturePlan(created.changeRoot!);
      return runtime.engineering.refresh(created.id);
    };
    const taskLead = (task: Task) => {
      const id = runtime.scope(task.id).lead?.record.id;
      return store.executions(task.id).find(e => e.id === id)!;
    };
    task = await legacyTask("Switching legacy task");
    const taskSession = store.createSession(task.title, task.id).id;
    const main = store.renameSession(task.originMainSessionId, "Isolated Main").id;
    const buildActor = runtime.factory.createActor.bind(runtime.factory);
    const createActor = vi.spyOn(runtime.factory, "createActor").mockImplementation(async input => {
      if (input.taskId === task.id && input.role === "taskLead" && !initializing) {
        initializing = true;
        await leadInitialization.wait;
      }
      return buildActor(input);
    });
    await runtime.resume(task.id);
    await waitFor(() => initializing, 12_000);
    // Install B while a previously inherited A Lead is initializing.
    expect(runtime.taskExecutionTeam(task.id)).toBeNull();
    expect(await runtime.applyTaskExecutionTeam(task.id, { expectedTeam: null, team: bTeam })).toEqual(bTeam);
    expect(requests).toHaveLength(0);
    expect((await runtime.chatCandidates(taskSession, "skill", "")).map(value => "id" in value && value.id)).toEqual([aLead!.id]);
    leadInitialization.release();
    const starting = await after(() => findEvent("task_start", fact => fact.scope.task.id === task.id));
    await waitFor(() => !!store.session(taskSession).pendingQuestionId && runtime.scope(task.id).leadSlot?.users === 0, 12_000);
    const firstLead = taskLead(task);
    capture("legacy-lead-initialization", starting, "route-a", [aLead!.name], firstLead);
    const inherited = await legacyTask("Inherited queue task");
    const inheritedSession = store.createSession(inherited.title, inherited.id).id;
    // Start a legacy task without dispatching a scheduled turn, so this chat owns the model turn.
    store.patchTask(inherited.id, { status: "running" });
    const actualResolve = runtime.factory.resolveModel.bind(runtime.factory);
    const select = vi.spyOn(runtime.factory, "resolveModel").mockImplementation(async (...args) => {
      if (args[0] === "worker" && !args[3] && !preparingWorker) {
        preparingWorker = true;
        await workerPreparation.wait;
      }
      return actualResolve(...args);
    });
    await runtime.send(inheritedSession, "dispatch-old");
    await waitFor(() => preparingWorker, 12_000);
    const beforeApply = requests.length;
    const disappearing = await install("disappearing-worker");
    const staleTeam: ExecutionTeam = { ...bTeam, worker: { ...bTeam.worker, skillIds: [disappearing.id] } };
    // Observe the apply joining the admission queue, not its resource validation.
    const queueAdmission = vi.spyOn(runtime as unknown as {
      prepareWorkerAdmission(taskId: string, accept: () => Promise<unknown>): Promise<unknown>;
    }, "prepareWorkerAdmission");
    const switching = runtime.applyTaskExecutionTeam(inherited.id, { expectedTeam: null, team: staleTeam })
      .then(team => ({ team }), error => ({ error }));
    try {
      await waitFor(() => queueAdmission.mock.calls.some(([id]) => id === inherited.id));
      expect(runtime.taskExecutionTeam(inherited.id)).toBeNull();
      expect(requests).toHaveLength(beforeApply);
      await resources.deleteSkill(disappearing.id, (await resources.detail(disappearing.id)).contentVersion!);
    } finally {
      workerPreparation.release();
      queueAdmission.mockRestore();
      await switching;
    }
    expect(await switching).toMatchObject({ error: { code: "EXECUTION_SELECTION_INVALID", issues: [
      expect.objectContaining({ role: "worker", kind: "skill", code: "SKILL_UNAVAILABLE", skillId: disappearing.id }),
    ] } });
    expect(runtime.taskExecutionTeam(inherited.id)).toBeNull();
    expect(store.workItemOutcomes(inherited.id, 1).map(item => item.id).sort()).toEqual(["old-queued", "old-running"]);
    expect(await runtime.applyTaskExecutionTeam(inherited.id, { expectedTeam: null, team: aTeam })).toEqual(aTeam);
    select.mockRestore();
    const running = await after(() => findEvent("worker_assignment", fact => fact.assignment === "old-running"));
    const during = await after(() => receiptFor("old_batch"));
    expect(store.workItemOutcomes(inherited.id, 1)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "old-running", status: "claimed" }), expect.objectContaining({ id: "old-queued", status: "queued" }),
    ]));
    const pendingRequests = requests.length, pendingEvents = store.lastSeq;
    await runtime.applyTaskExecutionTeam(inherited.id, { expectedTeam: aTeam, team: bTeam });
    expect(requests).toHaveLength(pendingRequests);
    expect(store.lastSeq).toBe(pendingEvents);
    expect((await runtime.chatCandidates(inheritedSession, "skill", "")).map(value => "id" in value && value.id)).toEqual([aLead!.id]);
    capture("old-worker-running", running, "route-a", [aWorker!.name], actor(inherited, "old-running")!);
    const inFlightLead = taskLead(inherited);
    capture("old-lead-in-flight", during, "route-a", [aLead!.name], inFlightLead);
    const png = { name: "dot.png", mimeType: "image/png" as const, data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=" };
    holdLead.release();
    const liveIndex = await after(() => receiptFor("live_index"));
    expect(text(liveIndex.recent)).toContain(bWorkerId);
    expect(text(liveIndex.recent)).not.toContain(aWorkerId);
    assertRoute(liveIndex, "route-a", [aLead!.name]);
    expect(text((await after(() => receiptFor("stale_explicit"))).recent)).toContain(aWorkerId);
    const newReceipt = await after(() => receiptFor("new_explicit"));
    const result = newReceipt.recent.find(part => part.tool_use_id === "toolu_new_explicit");
    const receiptText = typeof result?.content === "string" ? result.content : result?.content?.find(part => part.type === "text")?.text;
    expect(JSON.parse(receiptText!)).toMatchObject({ accepted: true });
    assertRoute(newReceipt, "route-a", [aLead!.name]);
    expect(store.workItemOutcomes(inherited.id, 1)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "old-queued", status: "queued" }), expect.objectContaining({ name: "new-explicit", status: "queued" }),
    ]));
    // A bound steering input keeps A after application, including reference content and image handling.
    await runtime.send(inheritedSession, "$a-lead", [png], [{ kind: "skill", id: aLead!.id, name: aLead!.name, start: 0, end: 7 }]);
    await expect(runtime.send(inheritedSession, "$b-lead", [], [{ kind: "skill", id: bLead!.id, name: bLead!.name, start: 0, end: 7 }])).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
    holdSteering.release();
    holdWorker.release();
    await runtime.scope(inherited.id).workerJobs.drain();
    await idle(inheritedSession);
    const nextWorker = await after(() => findEvent("worker_assignment", fact => fact.assignment === "new-explicit"));
    expect(eventOf(nextWorker).skills).toMatchObject([{ id: bWorkerId, content: expect.stringContaining("PRIVATE_SKILL_BODY_b-worker") }]);
    expect(actor(inherited, "new-explicit")?.status).toBe("completed");
    expect(actor(inherited, "stale-explicit")).toBeUndefined();
    capture("new-worker-from-old-lead", nextWorker, "route-b", [bWorker!.name], actor(inherited, "new-explicit")!);
    expect(evidence.at(-1)!.skillUse).toEqual([{ skillId: bWorkerId, source: "delegation", memberId: actor(inherited, "new-explicit")!.id }]);
    const queued = await after(() => findEvent("worker_assignment", fact => fact.assignment === "old-queued"));
    expect(eventOf(queued).skills).toBeUndefined();
    capture("old-worker-queued", queued, "route-a", [aWorker!.name], actor(inherited, "old-queued")!);
    for (const name of ["old-running", "old-queued"]) expect(store.workItemOutcomes(inherited.id, 1).find(item => item.id === name)?.workerId).toBe(actor(inherited, name)!.id);
    const steered = await after(() => requestFor(r => text(r.recent).includes("PRIVATE_SKILL_BODY_a-lead") && r.recent.some(p => p.type === "image")));
    capture("old-lead-steered-reference-and-image", steered, "route-a", [aLead!.name], inFlightLead);
    expect(evidence.at(-1)!.skillUse).toEqual([{ skillId: aLead!.id, source: "prompt", memberId: inFlightLead.id }]);
    expect((await runtime.chatCandidates(inheritedSession, "skill", "")).map(value => "id" in value && value.id)).toEqual([bLead!.id]);
    await runtime.send(inheritedSession, "$b-lead", [png], [{ kind: "skill", id: bLead!.id, name: bLead!.name, start: 0, end: 7 }]);
    await idle(inheritedSession);
    const bChat = await after(() => requestFor(r => text(r.recent).includes("PRIVATE_SKILL_BODY_b-lead")));
    const bChatLead = taskLead(inherited);
    expect(bChat.recent.some(p => p.type === "image")).toBe(true);
    expect(bChatLead.id).not.toBe(inFlightLead.id);
    expect(bChatLead.sessionId).toBe(inFlightLead.sessionId);
    expect(text(bChat.body.messages.slice(0, -1))).toContain("dispatch-old");
    capture("idle-lead-chat", bChat, "route-b", [bLead!.name], bChatLead);
    expect(evidence.at(-1)!.skillUse).toEqual([{ skillId: bLead!.id, source: "prompt", memberId: bChatLead.id }]);

    const pending = store.session(taskSession).pendingQuestionId!;
    // The next idle answer reserves B before publishing acceptance. Switch
    // to A from that event; the accepted answer must still consume B.
    let switchOnAnswer: Promise<ExecutionTeam> | undefined;
    const offAnswer = store.onEvent(event => {
      if (event.sessionId === taskSession && text(event.data).includes("Answer on selected B")) {
        offAnswer();
        switchOnAnswer = runtime.applyTaskExecutionTeam(task.id, { expectedTeam: bTeam, team: aTeam });
        void switchOnAnswer.catch(() => {});
      }
    });
    const answered = await runtime.answer(taskSession, { questionId: pending, text: "Answer on selected B", optionIds: [] });
    offAnswer();
    expect(await switchOnAnswer).toEqual(aTeam);
    expect(answered.accepted).toBe(true);
    const answer = await after(() => findEvent("question_answer", fact => fact.answer.content === "Answer on selected B"));
    await waitFor(() => runtime.scope(task.id).leadSlot?.users === 0, 12_000);
    const answerExecution = store.executions(task.id).find(e => e.assignment.includes("Answer on selected B"))!;
    capture("accepted-answer-keeps-its-lead", answer, "route-b", [bLead!.name], answerExecution);
    await runtime.applyTaskExecutionTeam(task.id, { expectedTeam: aTeam, team: bTeam });
    expect(runtime.taskExecutionTeam(inherited.id)).toEqual(bTeam);
    expect(settings.read()).toEqual(configBefore);
    expect((await resources.snapshot("worker")).skillIds).toEqual([aWorkerId]);
    const outsider = store.insertTask(taskFixture(store, { status: "paused", title: "Parallel unbound" }));
    await runtime.send(store.createSession(outsider.title, outsider.id).id, "unbound-other-chat");
    await runtime.send(main, "main-unchanged-chat");
    for (const [session, prompt, index, role] of [[main, "main-unchanged-chat", mainSkill!.name, "main"],
      [store.createSession(outsider.title, outsider.id).id, "unbound-other-chat", aLead!.name, "taskLead"]] as const) {
      const request = await after(() => requestFor(r => r.recent.some(part => part.text === prompt)));
      await idle(session);
      const execution = store.executions().find(e => e.sessionId === session && e.role === role && e.assignment.includes(prompt))!;
      capture(prompt, request, "route-a", [index], execution);
    }
    createActor.mockRestore();
    await Promise.all([runtime.pause(task.id), runtime.pause(inherited.id)]);
    await runtime.close();
    store.close();
    store = new Store(db);
    runtime = new Runtime(config, store);
    expect(runtime.taskExecutionTeam(task.id)).toEqual(bTeam);
    expect(runtime.taskExecutionTeam(inherited.id)).toEqual(bTeam);
    expect(runtime.taskExecutionTeam(outsider.id)).toBeNull();
    expect(store.createSession(task.title, task.id).id).toBe(taskSession);
    const resumeIndex = requests.length;
    await runtime.resume(task.id);
    const resumed = await after(() => requests.slice(resumeIndex).find(r => eventOf(r)?.event === "task_start" && eventOf(r).scope.task.id === task.id));
    await waitFor(() => !!store.session(taskSession).pendingQuestionId && runtime.scope(task.id).leadSlot?.users === 0, 12_000);
    capture("resume-after-restart", resumed, "route-b", [bLead!.name], taskLead(task));

    const goalResolve = runtime.factory.resolveModel.bind(runtime.factory);
    let bLeadResolutions = 0;
    const resolvingGoal = vi.spyOn(runtime.factory, "resolveModel").mockImplementation(async (...args) => {
      if (args[0] === "taskLead" && args[3]?.source === "managed" && args[3].connectionId === bRef!.connectionId && ++bLeadResolutions === 2) {
        preparingGoal = true;
        await goalPreparation.wait;
      }
      return goalResolve(...args);
    });
    const proposal = runtime.proposal(main, goal("Revised switch inventory"), { taskId: task.id, baseRevision: 1 });
    await runtime.confirm(main, proposal.proposalId);
    await waitFor(() => preparingGoal, 12_000);
    await runtime.applyTaskExecutionTeam(task.id, { expectedTeam: bTeam, team: aTeam });
    goalPreparation.release();
    const goalRequest = await after(() => findEvent("goal_update"));
    const postGoal = await after(() => findEvent("task_start", fact => fact.scope.task.id === task.id && fact.scope.task.goalRevision === 2));
    await waitFor(() => !!store.session(taskSession).pendingQuestionId && runtime.scope(task.id).leadSlot?.users === 0, 12_000);
    const controlLead = store.executions(task.id).find(execution => execution.name.includes("目标更新"))!;
    capture("goal-control-preparing-during-switch", goalRequest, "route-b", [bLead!.name], controlLead);
    capture("new-lead-after-confirmed-goal", postGoal, "route-a", [aLead!.name], taskLead(task));
    expect(runtime.taskExecutionTeam(task.id)).toEqual(aTeam);
    resolvingGoal.mockRestore();

    review = await legacyTask("Human review task", true);
    await runtime.applyTaskExecutionTeam(review.id, { expectedTeam: null, team: aTeam });
    // Prepare a real checked candidate without issuing setup model calls.
    await mkdir(join(review.changeRoot!, "specs", "inventory"), { recursive: true });
    await writeFile(join(review.changeRoot!, ".openspec.yaml"), "schema: spec-driven\n");
    await writeFile(join(review.changeRoot!, "specs", "inventory", "spec.md"), "## ADDED Requirements\n\n### Requirement: Inventory\nThe report SHALL exist.\n\n#### Scenario: Read report\n- **WHEN** opening the report\n- **THEN** its contents are available\n");
    await writeFile(join(review.changeRoot!, "tasks.md"), "# Tasks\n\n- [x] Verify inventory\n");
    await writeFile(join(review.worktree!, "inventory.txt"), "Inventory report\n");
    store.patchTask(review.id, { status: "running" });
    await runtime.runCheck(review.id, "Source inventory", "test -f inventory.txt");
    const prepared = await runtime.engineering.prepareDelivery(review.id, new AbortController().signal, integrationInput.message);
    const control = store.deliveryControlRevision(review.id), record = store.savePreparedDelivery(prepared, control);
    const scope = { taskId: review.id, goalRevision: 1, phase: "candidate" as const, candidateId: record.candidateId,
      codeSha: prepared.integration.candidate.mergeSha, deliveryRevision: record.revision };
    const workspace = await runtime.engineering.verifyPreparedDelivery(prepared, new AbortController().signal);
    const checked = await runtime.runner.run(review.id, workspace.worktree, "test -f inventory.txt");
    expect(checked.exitCode).toBe(0);
    const check = store.check({ ...scope, id: newId("check"), name: "Candidate inventory", kind: "test", command: "test -f inventory.txt",
      exitCode: checked.exitCode!, output: checked.output, createdAt: now() });
    const evidenceId = newId("evidence");
    store.submitDelivery(review.id, record.revision, control, { summary: "Review inventory", usage: "Read inventory.txt", limitations: [], unverified: [],
      evidence: [{ id: evidenceId, phase: "candidate", kind: "test", title: "Inventory check", description: "Checked in candidate",
        check: { checkRef: check.id, command: check.command, exitCode: check.exitCode!, output: check.output, truncated: false }, createdAt: now() }],
      provenance: { [evidenceId]: { scope, checkRef: check.id } } });
    const version = store.deliveryVersion(review.id, 1), reviewSession = store.createSession(review.title, review.id).id;
    runtime.deliveryRequest(review.id, 1, { kind: "message", content: "Review and delegate" });
    const reviewLead = await after(() => findEvent("delivery_review_request", fact => fact.userRequest === "Review and delegate"));
    const reviewingLead = taskLead(review), reqs = requests.length, lastSeq = store.lastSeq;
    await runtime.applyTaskExecutionTeam(review.id, { expectedTeam: aTeam, team: bTeam });
    expect(store.lastSeq).toBe(lastSeq);
    expect(requests).toHaveLength(reqs);
    holdReview.release();
    const reviewWorker = await after(() => findEvent("delivery_review_worker", fact => fact.assignment === "review-after-switch"));
    await after(() => receiptFor("review_worker"));
    await idle(reviewSession);
    capture("review-lead-in-flight", reviewLead, "route-a", [aLead!.name], reviewingLead);
    capture("new-review-worker", reviewWorker, "route-b", [bWorker!.name], actor(review, "review-after-switch")!);
    expect(eventOf(reviewWorker).skills).toBeUndefined();
    expect(store.skillUsage(review.id).records).toEqual([]);
    expect(store.deliveryVersion(review.id, 1)).toEqual(version);
    expect(store.task(review.id).status).toBe("pending_review");
    runtime.deliveryRequest(review.id, 1, { kind: "message", content: "Fresh review" });
    const freshReview = await after(() => findEvent("delivery_review_request", fact => fact.userRequest === "Fresh review"));
    await idle(reviewSession);
    capture("next-review-lead", freshReview, "route-b", [bLead!.name], taskLead(review));
    expect(store.task(review.id).mergeSha).toBeNull();

    const evidencePath = process.env.PIDONE_EXECUTION_TEAM_ROUTE_EVIDENCE;
    if (evidencePath) await writeFile(evidencePath, JSON.stringify({ transport: "Pi SDK via isolated HTTP loopback", evidence }, null, 2) + "\n");
  } finally {
    for (const pending of [leadInitialization, workerPreparation, holdLead, holdSteering, holdWorker, holdReview, goalPreparation]) pending.release();
    try { await runtime.close(); } finally {
      store.close();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      await Promise.all([project, data].map(dir => rm(dir, { recursive: true, force: true })));
    }
  }
}, 75_000);
