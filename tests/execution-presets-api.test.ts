import { expect, it, vi } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ExternalSkillsDiscovery, externalRoots } from "../src/server/external-skills.js";
import { ProjectRegistry, prepareServiceRoot } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { resolveExecutionTeam } from "../src/server/execution-presets.js";
import { newId, now } from "../src/server/store.js";
import {
  applyExecutionPreset, type ExecutionCandidates, type ExecutionPreset, type ExecutionPresetFields, type ExecutionTeam, type ManagedExecutionModel,
} from "../src/shared/execution-presets.js";
import { exec, taskFixture, tempDir } from "./helpers.js";
import { waitFor } from "./fakes.js";

const port = 4310;
const headers = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` };
const bodySentinel = "PRIVATE_SKILL_BODY";
async function skill(dir: string, name: string) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Native skill description.\n---\n${bodySentinel}\n`);
}
async function open(appDir: string, piDir: string, home: string) {
  const config = prepareServiceRoot({ ...serviceConfig(port, appDir, piDir),
    globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))) });
  const registry = new ProjectRegistry(config), projects = new ProjectRuntimeManager(config, registry);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  const call = (url: string, payload?: object, h = headers) => app.inject({ url, headers: h, ...(payload ? { method: "POST", payload } : {}) });
  return { app, projects, call };
}
const prefix = (id: string) => `/api/projects/${id}`;
const directory = async (name: string) => {
  const dir = await tempDir();
  await exec("git", ["init", "--initial-branch=main", dir]);
  await mkdir(join(dir, "openspec"));
  await writeFile(join(dir, "README.md"), name);
  await exec("git", ["add", "README.md"], { cwd: dir });
  await exec("git", ["-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-m", "Initial"], { cwd: dir });
  return dir;
};

it("serves validated presets through real project routes and reopens them across projects", async () => {
  const [root, home, aDir, bDir] = await Promise.all([tempDir(), tempDir(), directory("A"), directory("B")]);
  await skill(join(home, ".agents/skills/shared"), "shared-method");
  await skill(join(home, ".agents/skills/other"), "another-method");
  await skill(join(aDir, ".agents/skills/local"), "private-a");
  await skill(join(bDir, ".agents/skills/local"), "private-b");
  const appDir = join(root, "app"), piDir = join(root, "pi");
  let service = await open(appDir, piDir, home);
  try {
    const { call, projects } = service;
    const a = await projects.add(aDir), b = await projects.add(bDir);
    const [runtimeA, runtimeB] = await Promise.all([projects.start(a.id), projects.start(b.id)]);
    const apiA = prefix(a.id), apiB = prefix(b.id), presets = "/execution-presets", candidates = "/execution-team-candidates";
    const model = { protocol: "anthropic" as const, modelId: "same-model", baseUrl: "https://host.example.test/path?key=URL_SECRET", apiKey: "MANAGED_SECRET" };
    const modelStore = runtimeA.factory.modelSettingsStore;
    modelStore.save({ ...model, expectedRevision: 0 });
    modelStore.save({ ...model, baseUrl: "https://host.example.test/other", expectedRevision: 1, assignTo: "worker" });
    const baseline = modelStore.read();
    const resources = runtimeA.factory.resources;
    const managed = await resources.createSkill({ name: "shared-method", description: "Same native name." });
    const discovered = await resources.discovered();
    const shared = discovered.skills.find(item => item.name === "shared-method")!;
    const unloaded = discovered.skills.find(item => item.name === "another-method")!;
    expect(shared).toBeDefined(); expect(unloaded).toBeDefined();
    await resources.loadGlobal([shared.id], discovered.revision);
    const aLocal = (await resources.list()).skills.find(item => item.name === "private-a")!;
    const bLocal = (await runtimeB.factory.resources.list()).skills.find(item => item.name === "private-b")!;
    await resources.setRoleSkill("taskLead", aLocal.id, true, 0);
    await runtimeB.factory.resources.setRoleSkill("worker", bLocal.id, true, 0);
    await resources.writeInstruction("taskLead", "PRIVATE_ROLE_TEXT", (await resources.snapshot("taskLead")).instructionVersion);
    const response = await call(apiA + candidates);
    expect(response.statusCode).toBe(200);
    const catalog = response.json<ExecutionCandidates>();
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.body).not.toMatch(/URL_SECRET|MANAGED_SECRET|PRIVATE_SKILL_BODY|PRIVATE_ROLE_TEXT|SKILL\.md|baseUrl/);
    expect(response.body).not.toContain(aDir);
    expect(catalog.models.map(({ modelId, endpointHost }) => [modelId, endpointHost])).toEqual([
      ["same-model", "host.example.test"], ["same-model", "host.example.test"],
    ]);
    const refs = catalog.models.map(item => item.ref as ManagedExecutionModel);
    expect(refs[0]!.connectionId).not.toBe(refs[1]!.connectionId);
    expect(catalog.defaults).toMatchObject({ taskLead: { model: refs[0], skillIds: [aLocal.id] }, worker: { model: refs[1], skillIds: [] } });
    expect(catalog.skills.map(s => [s.id, s.scope])).toEqual(expect.arrayContaining([[managed.id, "global"], [shared.id, "global"], [aLocal.id, "project"]]));
    expect(catalog.skills.map(s => s.id)).not.toContain(unloaded.id);
    expect(await resolveExecutionTeam(runtimeA.factory)).toEqual({ taskLead: { model: refs[0], skillIds: [aLocal.id] }, worker: { model: refs[1], skillIds: [] } });

    const fields: ExecutionPresetFields = { name: "Reusable", models: { taskLead: refs[0]!, worker: refs[1]! }, skills: { taskLead: [shared.id], worker: [] } };
    expect((await call(apiA + presets, fields, { ...headers, host: "evil.example.test" })).json().code).toBe("INVALID_HOST");
    expect((await call(apiA + presets, fields, { ...headers, origin: "http://evil.example.test" })).json().code).toBe("INVALID_ORIGIN");
    expect((await call(prefix("P-000000000000") + presets, fields)).statusCode).toBe(404);
    expect((await call(apiA + presets, { ...fields, PRIVATE_ROLE_TEXT: "not accepted" })).body).not.toContain("PRIVATE_ROLE_TEXT");
    expect((await call(apiA + presets, { ...fields, skills: { taskLead: [aLocal.id], worker: [] } })).json()).toMatchObject({
      code: "EXECUTION_SELECTION_INVALID", issues: [{ role: "taskLead", skillId: aLocal.id, code: "SKILL_PROJECT_ONLY" }],
    });
    expect((await call(apiB + presets, { ...fields, skills: { taskLead: [aLocal.id], worker: [] } })).json()).toMatchObject({
      issues: [{ role: "taskLead", skillId: aLocal.id, code: "SKILL_UNAVAILABLE" }],
    });
    expect((await call(apiA + presets, { ...fields, skills: { taskLead: [], worker: [unloaded.id] } })).json()).toMatchObject({
      issues: [{ role: "worker", skillId: unloaded.id, code: "SKILL_NOT_LOADED" }],
    });
    expect((await call(apiA + presets, { ...fields, skills: { taskLead: [shared.id, managed.id], worker: [] } })).json()).toMatchObject({
      issues: [expect.objectContaining({ code: "SKILL_NAME_CONFLICT", skillId: shared.id }), expect.objectContaining({ code: "SKILL_NAME_CONFLICT", skillId: managed.id })],
    });
    expect((await call(apiA + presets, { ...fields, models: { ...fields.models, worker: { ...refs[1], fingerprint: "0".repeat(64) } } })).json()).toMatchObject({
      issues: [{ role: "worker", code: "EXECUTION_MODEL_UNAVAILABLE" }],
    });
    expect((await call(apiA + presets)).json()).toEqual({ presets: [] });

    const created = await call(apiA + presets, fields);
    expect(created.statusCode).toBe(201);
    expect(created.body).not.toMatch(/URL_SECRET|MANAGED_SECRET|PRIVATE_SKILL_BODY|PRIVATE_ROLE_TEXT|SKILL\.md|baseUrl/);
    const preset = created.json<ExecutionPreset>();
    expect((await call(apiA + presets, { ...fields, name: " reusable " })).json().code).toBe("EXECUTION_PRESET_NAME_CONFLICT");
    expect((await call(apiB + presets)).json()).toEqual({ presets: [preset] });
    expect(modelStore.read()).toEqual(baseline);
    await service.app.close();
    service = await open(appDir, piDir, home);
    const reopened = await service.projects.start(b.id);
    expect((await service.call(apiB + presets)).json()).toEqual({ presets: [preset] });
    const dest = (await service.call(apiB + candidates)).json<ExecutionCandidates>();
    expect(dest.skills.map(s => s.id)).not.toContain(aLocal.id);
    const expanded = applyExecutionPreset(preset, dest.defaults);
    expect(expanded).toEqual({ taskLead: { model: refs[0], skillIds: [shared.id] }, worker: { model: refs[1], skillIds: [bLocal.id] } });
    expect(await resolveExecutionTeam(reopened.factory, expanded)).toEqual(expanded);
    const url = `${apiB}${presets}/${preset.id}`;
    expect((await service.call(url, { ...fields, name: "Edited", expectedVersion: 1 })).json()).toMatchObject({ name: "Edited", version: 2 });
    expect((await service.call(url, { ...fields, name: "Stale", expectedVersion: 1 })).json().code).toBe("EXECUTION_PRESET_VERSION_CONFLICT");
    expect((await service.call(`${url}/delete`, { expectedVersion: 2, confirmed: false })).statusCode).toBe(400);
    expect((await service.call(`${url}/delete`, { expectedVersion: 2, confirmed: true })).statusCode).toBe(204);
    expect((await service.call(apiB + presets)).json()).toEqual({ presets: [] });
    expect(await resolveExecutionTeam(reopened.factory, expanded)).toEqual(expanded);
    expect(reopened.factory.modelSettingsStore.read()).toEqual(baseline);
  } finally { await service.app.close(); }
});

it("reads and applies only the selected task's complete team, with compare-and-set and no lifecycle writes", async () => {
  const [root, aDir, bDir] = await Promise.all([tempDir(), directory("A"), directory("B")]);
  const appDir = join(root, "app"), piDir = join(root, "pi"), home = join(root, "home");
  await skill(join(aDir, ".agents/skills/a"), "local-a");
  await skill(join(bDir, ".agents/skills/b"), "local-b");
  await skill(join(home, ".agents/skills/loaded"), "duplicate");
  await skill(join(home, ".agents/skills/unloaded"), "unloaded");
  const service = await open(appDir, piDir, home);
  const { app, projects, call } = service;
  try {
    const a = await projects.add(aDir), b = await projects.add(bDir);
    const [runtime, other] = await Promise.all([projects.start(a.id), projects.start(b.id)]);
    const { store, factory } = runtime, settings = factory.modelSettingsStore;
    const noModelCall = vi.spyOn(factory, "createActor").mockRejectedValue(new Error("Unexpected actor request"));
    const schedule = vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
    settings.save({ protocol: "anthropic", modelId: "same", baseUrl: "https://loopback.invalid/PRIVATE_PATH", apiKey: "PRIVATE_KEY", expectedRevision: 0 });
    settings.save({ protocol: "anthropic", modelId: "same", baseUrl: "https://loopback.invalid/other", apiKey: "OTHER_KEY", expectedRevision: 1, assignTo: "worker" });
    const resources = factory.resources;
    const managed = await resources.createSkill({ name: "duplicate", description: "Same skill name." });
    const discovered = await resources.discovered();
    const duplicate = discovered.skills.find(s => s.name === "duplicate")!;
    const unloaded = discovered.skills.find(s => s.name === "unloaded")!;
    await resources.loadGlobal([duplicate.id], discovered.revision);
    const local = (await resources.list()).skills.find(s => s.name === "local-a")!;
    const foreign = (await other.factory.resources.list()).skills.find(s => s.name === "local-b")!;
    await resources.setRoleSkill("taskLead", local.id, true, 0);
    const assigned = await resolveExecutionTeam(factory);
    const changed: ExecutionTeam = {
      taskLead: { model: assigned.worker.model, skillIds: [] },
      worker: { model: assigned.taskLead.model, skillIds: [duplicate.id, local.id] },
    };
    const blank: ExecutionTeam = { ...changed, worker: { ...changed.worker, skillIds: [] } };
    const task = store.insertTask(taskFixture(store, { status: "paused" }));
    const session = store.createSession(task.title, task.id);
    store.message(session.id, "user", "Existing conversation");
    const unrelated = store.insertTask(taskFixture(store, { status: "completed" }));
    store.applyTaskExecutionTeam(unrelated.id, { expectedTeam: null, team: assigned });
    const path = (id: string) => `${prefix(a.id)}/tasks/${id}/execution-team`;
    const url = path(task.id);
    const taskRow = (id: string) => store.raw.prepare("SELECT * FROM tasks WHERE id=?").get(id);
    const changes = () => store.raw.prepare("SELECT total_changes() AS n").pluck().get() as number;
    const row = taskRow(task.id), seq = store.lastSeq, count = changes();
    const config = settings.read(), snapshot = await resources.snapshot("taskLead");
    expect((await call(url)).json()).toEqual({ team: null });
    expect((await call(url)).headers["cache-control"]).toBe("private, no-store");
    expect((await call(url + "?unexpected=PRIVATE_FIELD")).body).not.toContain("PRIVATE_FIELD");
    expect(changes()).toBe(count);
    const request = { expectedTeam: null, team: changed };
    const unauthorized = await call(url, request, { ...headers, origin: "http://foreign.invalid" });
    expect([unauthorized.statusCode, unauthorized.json().code]).toEqual([403, "INVALID_ORIGIN"]);
    const cross = `${prefix(b.id)}/tasks/${task.id}/execution-team`;
    for (const missing of [cross, path("T-missing")]) {
      expect((await call(missing)).json().code).toBe("TASK_NOT_FOUND");
      expect((await call(missing, request)).json().code).toBe("TASK_NOT_FOUND");
    }
    for (const malformed of [{ team: changed }, { ...request, PRIVATE_FIELD: "PRIVATE_KEY" },
      { ...request, team: { taskLead: changed.taskLead } }, { ...request, team: { ...changed, worker: { ...changed.worker, skillIds: [local.id, local.id] } } }]) {
      const result = await call(url, malformed);
      expect(result.statusCode, result.body).toBe(400);
      expect(result.json().code).toBe("INVALID_INPUT");
      expect(result.body).not.toMatch(/PRIVATE_FIELD|PRIVATE_KEY/);
    }
    const badModel = await call(url, { ...request, team: { ...changed, taskLead: { ...changed.taskLead, model: { ...changed.taskLead.model, fingerprint: "0".repeat(64) } } } });
    expect(badModel.json()).toMatchObject({ code: "EXECUTION_SELECTION_INVALID", issues: [{ role: "taskLead", kind: "model", code: "EXECUTION_MODEL_UNAVAILABLE" }] });
    for (const [ids, codes] of [[[foreign.id], ["SKILL_UNAVAILABLE"]], [[unloaded.id], ["SKILL_NOT_LOADED"]], [[duplicate.id, managed.id], ["SKILL_NAME_CONFLICT", "SKILL_NAME_CONFLICT"]]] as const) {
      const invalid = await call(url, { ...request, team: { ...changed, worker: { ...changed.worker, skillIds: ids } } });
      expect(invalid.statusCode).toBe(409);
      expect(invalid.json().issues).toEqual(codes.map(code => expect.objectContaining({ role: "worker", kind: "skill", code })));
    }
    expect(changes()).toBe(count);
    const updates = await Promise.all([call(url, request), call(url, { ...request, team: blank })]);
    expect(updates.map(r => r.statusCode).sort()).toEqual([200, 409]);
    expect(updates.find(r => r.statusCode === 409)!.json().code).toBe("TASK_EXECUTION_TEAM_CHANGED");
    const saved = updates.find(r => r.statusCode === 200)!.json<{ team: ExecutionTeam }>().team;
    expect((await call(url)).json()).toEqual({ team: saved });
    expect(changes()).toBe(count + 1);
    const updated = await call(url, { expectedTeam: saved, team: changed });
    expect(updated.json()).toEqual({ team: changed });
    expect(updated.headers["cache-control"]).toBe("private, no-store");
    expect(updated.body).not.toMatch(/PRIVATE_PATH|PRIVATE_KEY|OTHER_KEY|PRIVATE_SKILL_BODY/);
    // A failure after the UPSERT runs must roll back both roles, not expose SQLite diagnostics.
    store.raw.exec(`CREATE TRIGGER reject_team AFTER UPDATE ON task_execution_teams BEGIN SELECT RAISE(ABORT, 'PRIVATE_SQL_DETAIL'); END`);
    const failed = await call(url, { expectedTeam: changed, team: blank });
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain("PRIVATE_SQL_DETAIL");
    expect((await call(url)).json()).toEqual({ team: changed });
    store.raw.exec("DROP TRIGGER reject_team");
    // A now-invalid expected value is still a valid concurrency baseline.
    await resources.loadGlobal([], (await resources.discovered()).revision);
    expect((await call(url)).json()).toEqual({ team: changed });
    expect((await call(url, { expectedTeam: changed, team: blank })).json()).toEqual({ team: blank });
    expect(taskRow(task.id)).toEqual(row);
    expect(store.lastSeq).toBe(seq);
    expect(store.executions(task.id)).toEqual([]);
    expect(store.messages(session.id).map(m => m.content)).toEqual(["Existing conversation"]);
    expect(store.taskExecutionTeam(unrelated.id)).toEqual(assigned);
    expect(settings.read()).toEqual(config);
    expect((await resources.snapshot("taskLead")).key).toBe(snapshot.key);

    for (const status of ["queued", "running", "pausing", "failed", "completed"] as const) {
      const source = store.insertTask(taskFixture(store, { status }));
      const before = taskRow(source.id), beforeSeq = store.lastSeq;
      expect((await call(path(source.id), { expectedTeam: null, team: blank })).json()).toEqual({ team: blank });
      expect(taskRow(source.id)).toEqual(before);
      expect(store.lastSeq).toBe(beforeSeq);
    }
    const review = store.insertTask(taskFixture(store, { status: "running", baseBranch: "main", worktree: aDir,
      verification: "non_application", deliveryPolicy: { evidenceRequired: true, approval: "human" } }));
    const sha = "a".repeat(40), control = store.deliveryControlRevision(review.id);
    const record = store.savePreparedDelivery({ taskId: review.id, baseBranch: "main", sourceWorktree: aDir,
      sourceFingerprint: "source", repository: { root: aDir, gitDir: join(aDir, ".git"), commonDir: join(aDir, ".git"), fingerprint: "fixture" },
      integration: { goalRevision: 1, verifiedSha: sha, sourceSha: sha, candidate: { targetSha: sha, mergeSha: sha, archiveName: "archive" } }, locator: "candidate" }, control);
    const scope = { taskId: review.id, goalRevision: 1, codeSha: sha, phase: "candidate" as const, candidateId: record.candidateId, deliveryRevision: record.revision };
    const check = store.check({ ...scope, id: newId("check"), name: "Fixture", kind: "test", command: "report", exitCode: 0, output: "Fixture", createdAt: now() });
    const id = newId("evidence");
    store.submitDelivery(review.id, record.revision, control, { summary: "Fixture", usage: "Read the report", limitations: [], unverified: [],
      evidence: [{ id, kind: "test", title: "Fixture", description: "Candidate check", phase: "candidate", createdAt: now(),
        check: { checkRef: check.id, command: check.command, exitCode: 0, output: check.output, truncated: false } }], provenance: { [id]: { scope, checkRef: check.id } } });
    const reviewRow = taskRow(review.id), reviewSeq = store.lastSeq, versions = store.deliveryList(review.id);
    expect(store.task(review.id).status).toBe("pending_review");
    expect((await call(path(review.id), { expectedTeam: null, team: blank })).json()).toEqual({ team: blank });
    expect(taskRow(review.id)).toEqual(reviewRow);
    expect(store.deliveryList(review.id)).toEqual(versions);
    expect(store.lastSeq).toBe(reviewSeq);
    expect(schedule).not.toHaveBeenCalled();
    expect(noModelCall).not.toHaveBeenCalled();

    const racing = store.insertTask(taskFixture(store, { status: "paused" }));
    const racingUrl = path(racing.id);
    let releaseValidation!: () => void, releaseRemoval!: () => void;
    const validate = new Promise<void>(resolve => { releaseValidation = resolve; });
    const remove = new Promise<void>(resolve => { releaseRemoval = resolve; });
    const actualValidate = resources.validateExecutionSkills.bind(resources);
    const validation = vi.spyOn(resources, "validateExecutionSkills").mockImplementationOnce(async (...args) => {
      await validate;
      return actualValidate(...args);
    });
    const stopping = vi.spyOn(runtime.previews, "stop").mockImplementationOnce(async () => { await remove; });
    const writing = call(racingUrl, { expectedTeam: null, team: blank });
    let deleting: Promise<unknown> | undefined;
    try {
      await waitFor(() => validation.mock.calls.length > 0);
      deleting = call(`${prefix(a.id)}/tasks/${racing.id}/delete`, {});
      await waitFor(() => stopping.mock.calls.length > 0);
      releaseValidation();
      const denied = await writing;
      expect(denied.json().code).toBe("TASK_REMOVING");
      expect(store.taskExecutionTeam(racing.id)).toBeUndefined();
    } finally { releaseValidation(); releaseRemoval(); await writing; await deleting; }
    expect((await call(racingUrl)).json().code).toBe("TASK_DELETED");
    expect((await call(racingUrl, { expectedTeam: null, team: blank })).json().code).toBe("TASK_DELETED");
    expect(store.taskExecutionTeam(racing.id)).toBeUndefined();
    const corrupt = store.insertTask(taskFixture(store, { status: "paused" }));
    store.raw.prepare("INSERT INTO task_execution_teams VALUES (?, ?)").run(corrupt.id, "PRIVATE_CORRUPT_TEAM");
    const damaged = await call(path(corrupt.id));
    expect([damaged.statusCode, damaged.json().code]).toEqual([500, "TASK_EXECUTION_TEAM_CORRUPT"]);
    expect(damaged.body).not.toContain("PRIVATE_CORRUPT_TEAM");
    expect((await call(path(corrupt.id), { expectedTeam: null, team: blank })).json().code).toBe("TASK_EXECUTION_TEAM_CORRUPT");

    const shutdown = store.insertTask(taskFixture(store, { status: "paused" }));
    let finishValidation!: () => void;
    const duringShutdown = new Promise<void>(resolve => { finishValidation = resolve; });
    validation.mockImplementationOnce(async (...args) => { await duringShutdown; return actualValidate(...args); });
    const validations = validation.mock.calls.length;
    const pending = call(path(shutdown.id), { expectedTeam: null, team: blank });
    let stopped: Promise<void> | undefined;
    try {
      await waitFor(() => validation.mock.calls.length > validations);
      stopped = projects.stop(a.id, true);
      expect((await call(url)).json().code).toBe("PROJECT_NOT_RUNNING");
      finishValidation();
      expect((await pending).json().code).toBe("PROJECT_NOT_RUNNING");
    } finally {
      finishValidation();
      await pending;
      await stopped;
    }
    await projects.start(a.id);
    expect((await call(path(shutdown.id))).json()).toEqual({ team: null });
    expect((await call(url)).json()).toEqual({ team: blank });
    expect((await call(path(unrelated.id))).json()).toEqual({ team: assigned });
  } finally {
    await app.close();
    await Promise.all([root, aDir, bDir].map(dir => rm(dir, { recursive: true, force: true })));
  }
});
