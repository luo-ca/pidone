import { it, expect } from "vitest";
import { mkdir, writeFile, readFile, symlink, unlink, rename } from "node:fs/promises";
import { join } from "node:path";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ExternalSkillsDiscovery, externalRoots } from "../src/server/external-skills.js";
import { ProjectRegistry, prepareServiceRoot } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { exec, gitProject, tempDir } from "./helpers.js";

it("isolates discovered, loaded and project role resources through the API", async () => {
  const root = await tempDir(), home = await tempDir();
  const dir = join(home, ".claude/skills/example");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "SKILL.md"), "---\nname: example\ndescription: Example.\n---\n");
  await writeFile(join(dir, "guide.md"), "on demand");
  const base = serviceConfig(4310, join(root, "app"), join(root, "pi"));
  const config = prepareServiceRoot({ ...base, globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))) });
  const registry = new ProjectRegistry(config), projects = new ProjectRuntimeManager(config, registry);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
  const get = (url: string) => app.inject({ url, headers });
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, headers, payload });
  try {
    expect((await get("/api/projects")).json()).toEqual([]);
    const discovered = (await get("/api/skills/discovered")).json();
    expect(discovered).toMatchObject({ loadedIds: [], revision: 0, scanStatus: "ready" });
    expect(discovered.skills).toHaveLength(1);
    const id = discovered.skills[0].id;
    const bogus = `S-x${"0".repeat(64)}`;
    expect((await post("/api/skills/discovered", { ids: [id, bogus], expectedRevision: discovered.revision })).statusCode).toBe(409);
    expect((await get("/api/skills/discovered")).json()).toEqual(discovered);
    expect((await get(`/api/skills/${id}`)).statusCode).toBe(404);
    expect((await get(`/api/skills/${id}/file?path=guide.md`)).statusCode).not.toBe(200);
    const loaded = await post("/api/skills/discovered", { ids: [id], expectedRevision: discovered.revision });
    expect(loaded.statusCode).toBe(200);
    expect(loaded.json()).toMatchObject({ loadedIds: [id], addedCount: 1 });
    expect((await get("/api/projects")).json()).toEqual([]);
    const aRoot = await gitProject(), bRoot = await gitProject();
    const localDir = join(aRoot, ".agents/skills/a-local");
    await mkdir(localDir, { recursive: true });
    await writeFile(join(localDir, "SKILL.md"), "---\nname: a-local\ndescription: Project A only.\n---\n");
    const a = (await post("/api/projects", { path: aRoot })).json().id;
    const b = (await post("/api/projects", { path: bRoot })).json().id;
    await projects.start(a); await projects.start(b);
    const pa = `/api/projects/${a}/agent-resources`, pb = `/api/projects/${b}/agent-resources`;
    const list = (await get(pa)).json();
    const privateId = list.skills.find((skill: { name: string }) => skill.name === "a-local").id;
    expect((await get(`/api/skills/${privateId}`)).statusCode).toBe(404);
    expect((await get(`${pb}/skills/${privateId}`)).statusCode).toBe(404);
    expect((await post(`${pb}/roles/main/skills`, { skillId: privateId, selected: true, expectedVersion: 0 })).statusCode).toBe(404);
    expect(list.roles.every((r: { skillIds: string[] }) => !r.skillIds.length)).toBe(true);
    expect((await get(`/api/skills/${id}`)).json()).toMatchObject({ id, tree: { children: expect.arrayContaining([expect.objectContaining({ path: "SKILL.md" })]) } });
    expect((await get(`/api/skills/${id}/file?path=SKILL.md`)).json().content).toContain("name: example");
    expect((await get(`${pa}/skills/${id}/file?path=guide.md`)).json().content).toBe("on demand");
    expect((await post(`${pa}/roles/main/skills`, { skillId: id, selected: true, expectedVersion: list.skills.find((s: { id: string }) => s.id === id).selectionVersion })).statusCode).toBe(200);
    expect((await get(pb)).json().roles.every((r: { skillIds: string[] }) => !r.skillIds.length)).toBe(true);
    const current = (await get("/api/skills/discovered")).json();
    expect((await post("/api/skills/discovered", { ids: [], expectedRevision: current.revision })).statusCode).toBe(200);
    const unavailable = (await get(pa)).json();
    expect(unavailable.skills.find((skill: { id: string }) => skill.id === id)).toMatchObject({ available: false, roles: ["main"] });
    expect(unavailable.roles.find((r: { role: string }) => r.role === "main").skillIds).toContain(id);
    expect((await get(`/api/skills/${id}`)).statusCode).toBe(404);
    expect((await get(`${pa}/skills/${id}/file?path=guide.md`)).statusCode).toBe(404);
    expect((await post(`${pb}/roles/main/skills`, { skillId: id, selected: true, expectedVersion: 0 })).statusCode).toBe(404);
    const unloaded = (await get("/api/skills/discovered")).json();
    expect((await post("/api/skills/discovered", { ids: [id], expectedRevision: unloaded.revision })).statusCode).toBe(200);
    const restored = (await get(pa)).json();
    expect(restored.skills.find((skill: { id: string }) => skill.id === id)).toMatchObject({ available: true, roles: ["main"] });
    expect(await readFile(join(dir, "guide.md"), "utf8")).toBe("on demand");
  } finally { await app.close(); }
});


it("persists loaded and assigned resources across a real service reconstruction and scopes refresh", async () => {
  const root = await tempDir(), home = await tempDir();
  const aRoot = await gitProject(), bRoot = await gitProject();
  const skill = async (dir: string, name: string) => {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: Test.\n---\n`);
  };
  await skill(join(home, ".claude/skills/global"), "global-one");
  await skill(join(aRoot, ".claude/skills/a"), "project-a");
  await skill(join(bRoot, ".claude/skills/b"), "project-b");
  const worktree = join(root, "task-worktree");
  await exec("git", ["worktree", "add", "-b", "task-fixture", worktree], { cwd: aRoot });
  await skill(join(worktree, ".agents/skills/worktree-only"), "worktree-only");
  const open = async () => {
    const base = serviceConfig(4310, join(root, "app"), join(root, "pi"));
    const config = prepareServiceRoot({ ...base, globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))) });
    const registry = new ProjectRegistry(config), projects = new ProjectRuntimeManager(config, registry);
    const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
    const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
    return { app, projects, get: (url: string) => app.inject({ url, headers }), post: (url: string, payload: object = {}) => app.inject({ method: "POST", url, headers, payload }) };
  };
  let service = await open();
  const a = (await service.post("/api/projects", { path: aRoot })).json().id;
  const b = (await service.post("/api/projects", { path: bRoot })).json().id;
  const found = (await service.get("/api/skills/discovered")).json();
  const id = found.skills[0].id;
  expect((await service.post("/api/skills/discovered", { ids: [id], expectedRevision: found.revision })).statusCode).toBe(200);
  await service.projects.start(a);
  const pa = `/api/projects/${a}/agent-resources`;
  expect((await service.post(`${pa}/refresh`)).statusCode).toBe(200);
  const list = (await service.get(pa)).json();
  expect(list.skills.map((s: { name: string }) => s.name)).toContain("project-a");
  expect(list.skills.map((s: { name: string }) => s.name)).not.toContain("project-b");
  expect(list.skills.map((s: { name: string }) => s.name)).not.toContain("worktree-only");
  expect((await service.post(`${pa}/roles/main/skills`, { skillId: id, selected: true, expectedVersion: 0 })).statusCode).toBe(200);
  await service.app.close();
  service = await open();
  try {
    expect((await service.post("/api/skills/refresh")).statusCode).toBe(200);
    const projects = (await service.get("/api/projects")).json();
    expect(projects.find((p: { id: string }) => p.id === a).status).toBe("unloaded");
    expect(projects.find((p: { id: string }) => p.id === b).status).toBe("unloaded");
    expect((await service.get("/api/skills")).json().skills.map((s: { name: string }) => s.name)).toEqual(["global-one"]);
    await service.projects.start(a);
    expect((await service.get(pa)).json().roles.find((r: { role: string }) => r.role === "main").skillIds).toContain(id);
    expect((await service.post(`${pa}/refresh`)).json().skills.map((s: { name: string }) => s.name)).toContain("project-a");
  } finally { await service.app.close(); }
});

it("serializes global revisions and role same-name replacements", async () => {
  const root = await tempDir(), home = await tempDir();
  for (const path of [".claude/skills/one", ".codex/skills/two"]) {
    const dir = join(home, path); await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "SKILL.md"), "---\nname: same-name\ndescription: Test.\n---\n");
  }
  const base = serviceConfig(4310, join(root, "app"), join(root, "pi"));
  const config = prepareServiceRoot({ ...base, globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))) });
  const registry = new ProjectRegistry(config), projects = new ProjectRuntimeManager(config, registry);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
  const get = (url: string) => app.inject({ url, headers });
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, headers, payload });
  try {
    const found = (await get("/api/skills/discovered")).json();
    const ids = found.skills.map((s: { id: string }) => s.id);
    expect(ids).toHaveLength(2);
    const responses = await Promise.all(ids.map((id: string) => post("/api/skills/discovered", { ids: [id], expectedRevision: found.revision })));
    expect(responses.map(r => r.statusCode).sort()).toEqual([200, 409]);
    const current = (await get("/api/skills/discovered")).json();
    expect((await post("/api/skills/discovered", { ids, expectedRevision: current.revision })).statusCode).toBe(200);
    const project = (await post("/api/projects", { path: await gitProject() })).json().id;
    await projects.start(project);
    const path = `/api/projects/${project}/agent-resources`, role = `${path}/roles/main/skills`;
    expect((await post(role, { skillId: ids[0], selected: true, expectedVersion: 0 })).statusCode).toBe(200);
    const before = (await get(path)).json();
    const old = before.skills.find((s: { id: string }) => s.id === ids[0]);
    const target = before.skills.find((s: { id: string }) => s.id === ids[1]);
    expect((await post(role, { skillId: ids[1], selected: true, expectedVersion: target.selectionVersion, replace: { skillId: ids[0], expectedVersion: old.selectionVersion - 1 } })).statusCode).toBe(409);
    expect((await get(path)).json().roles).toEqual(before.roles);
    expect((await post(role, { skillId: ids[1], selected: true, expectedVersion: target.selectionVersion, replace: { skillId: ids[0], expectedVersion: old.selectionVersion } })).statusCode).toBe(200);
    const after = (await get(path)).json();
    expect(after.roles.find((r: { role: string }) => r.role === "main").skillIds).toEqual([ids[1]]);
    expect(after.roles.filter((r: { role: string }) => r.role !== "main")).toEqual(before.roles.filter((r: { role: string }) => r.role !== "main"));

    const renamed = "renamed-skill";
    await writeFile(join(target.directory, "SKILL.md"), `---\nname: ${renamed}\ndescription: Renamed at the same path.\n---\n`);
    const stillLoaded = (await get("/api/skills/discovered")).json();
    expect((await post("/api/skills/discovered", { ids: [ids[0]], expectedRevision: stillLoaded.revision })).statusCode).toBe(200);
    const rescanned = (await post("/api/skills/refresh", {})).json();
    expect(rescanned.skills.find((s: { id: string }) => s.id === ids[1])).toMatchObject({ name: renamed, available: true });
    expect((await post("/api/skills/discovered", { ids, expectedRevision: rescanned.revision })).statusCode).toBe(200);
    const renamedList = (await get(path)).json();
    const stale = renamedList.skills.find((s: { id: string }) => s.id === ids[1]);
    expect(stale).toMatchObject({ name: "same-name", available: false, roles: ["main"] });
    expect((await get(`${path}/skills/${ids[1]}`)).statusCode).toBe(404);
    expect((await post(role, { skillId: ids[1], selected: false, expectedVersion: stale.selectionVersion })).statusCode).toBe(200);
    const fresh = (await get(path)).json().skills.find((s: { id: string }) => s.id === ids[1]);
    expect(fresh).toMatchObject({ name: renamed, available: true, roles: [] });
    expect((await post(role, { skillId: ids[1], selected: true, expectedVersion: stale.selectionVersion })).statusCode).toBe(409);
    expect((await post(role, { skillId: ids[1], selected: true, expectedVersion: fresh.selectionVersion })).statusCode).toBe(200);
  } finally { await app.close(); }
});

it("rejects external writes and link retargeting without modifying source files", async () => {
  const root = await tempDir(), home = await tempDir(), projectRoot = await gitProject();
  const dir = join(home, ".claude/skills/example"), projectDir = join(projectRoot, ".agents/skills/local");
  for (const d of [dir, projectDir]) { await mkdir(d, { recursive: true }); await writeFile(join(d, "SKILL.md"), "---\nname: example\ndescription: Test.\n---\n"); }
  const base = serviceConfig(4310, join(root, "app"), join(root, "pi"));
  const config = prepareServiceRoot({ ...base, globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))) });
  const registry = new ProjectRegistry(config), projects = new ProjectRuntimeManager(config, registry);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
  const get = (url: string) => app.inject({ url, headers });
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, headers, payload });
  try {
    const found = (await get("/api/skills/discovered")).json(), id = found.skills[0].id;
    expect((await post("/api/skills/discovered", { ids: [id], expectedRevision: found.revision })).statusCode).toBe(200);
    const project = (await post("/api/projects", { path: projectRoot })).json().id;
    await projects.start(project);
    const pa = `/api/projects/${project}/agent-resources`;
    const list = (await get(pa)).json();
    const local = list.skills.find((s: { scope: string }) => s.scope === "project");
    expect(local).toBeDefined();
    for (const [prefix, skillId] of [["/api/skills", id], [`${pa}/skills`, local.id]]) {
      expect((await post(`${prefix}/${skillId}/files`, { path: "new.md", content: "bad" })).statusCode).not.toBe(200);
      expect((await post(`${prefix}/${skillId}/file`, { path: "SKILL.md", content: "bad", expectedVersion: "x" })).statusCode).not.toBe(200);
      expect((await post(`${prefix}/${skillId}/delete`, { path: "SKILL.md", expectedVersion: "x", confirmed: true })).statusCode).not.toBe(200);
      expect((await post(`${prefix}/${skillId}/delete-skill`, { expectedVersion: "x", confirmed: true })).statusCode).not.toBe(200);
      expect((await get(`${prefix}/${skillId}/file?path=..%2FSKILL.md`)).statusCode).not.toBe(200);
    }
    const original = await readFile(join(dir, "SKILL.md"), "utf8");
    expect(original).toContain("name: example");
    expect(await readFile(join(projectDir, "SKILL.md"), "utf8")).toBe(original);
    const outside = join(root, "outside.md"); await writeFile(outside, "secret");
    await symlink(outside, join(dir, "escape.md"));
    expect((await get(`/api/skills/${id}/file?path=escape.md`)).statusCode).not.toBe(200);
    await unlink(join(dir, "SKILL.md")); await symlink(outside, join(dir, "SKILL.md"));
    expect((await get(`/api/skills/${id}`)).statusCode).not.toBe(200);
    expect(await readFile(outside, "utf8")).toBe("secret");
    await unlink(join(dir, "SKILL.md"));
    await writeFile(join(dir, "SKILL.md"), original);
    await rename(dir, `${dir}-moved`);
    const outsideDir = join(root, "outside-skill");
    await mkdir(outsideDir); await writeFile(join(outsideDir, "SKILL.md"), original);
    await symlink(outsideDir, dir, "dir");
    expect((await get(`/api/skills/${id}`)).statusCode).not.toBe(200);
    expect(await readFile(join(outsideDir, "SKILL.md"), "utf8")).toBe(original);
  } finally { await app.close(); }
});
