import { createServer } from "node:http";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadSettings } from "../src/server/config.js";
import { managedExecutionModel } from "../src/server/model-settings.js";
import { Runtime } from "../src/server/runtime.js";
import { Store } from "../src/server/store.js";
import type { Goal, Task } from "../src/shared/contracts.js";
import { applyExecutionPreset } from "../src/shared/execution-presets.js";
import { waitFor } from "./fakes.js";
import { gitProject, reviewedProposalFixture, taskFixture, tempDir, testConfig } from "./helpers.js";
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
