import { expect, it } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ExternalSkillsDiscovery, externalRoots } from "../src/server/external-skills.js";
import { ProjectRegistry, prepareServiceRoot } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { resolveExecutionTeam } from "../src/server/execution-presets.js";
import {
  applyExecutionPreset, type ExecutionCandidates, type ExecutionPreset, type ExecutionPresetFields, type ManagedExecutionModel,
} from "../src/shared/execution-presets.js";
import { exec, tempDir } from "./helpers.js";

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
