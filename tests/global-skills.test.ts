import { it, expect, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { AgentResources } from "../src/server/agent-resources.js";
import { tempDir, testConfig, gitProject } from "./helpers.js";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { ProjectRegistry, prepareServiceRoot } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { Runtime } from "../src/server/runtime.js";

const md = (description: string) => `---\nname: shared-kit\ndescription: ${description}\n---\n`;
async function setup() {
  const global = await tempDir(), a = testConfig(await tempDir(), await tempDir(), 4310), b = testConfig(await tempDir(), await tempDir(), 4311);
  a.globalSkillsDir = b.globalSkillsDir = global;
  return { global, a, b, A: new AgentResources(a), B: new AgentResources(b) };
}
async function legacy(data: string, id: string, description: string) {
  const root = join(data, "agent-resources", "skills", id);
  await mkdir(join(root, "content", "shared-kit", "references"), { recursive: true });
  await writeFile(join(root, "resource.json"), JSON.stringify({ id, name: "shared-kit", sourceDirectory: "shared-kit", roles: { main: true, taskLead: false, worker: false }, version: 1 }));
  await writeFile(join(root, "content", "shared-kit", "SKILL.md"), md(description));
  await writeFile(join(root, "content", "shared-kit", "references", "guide.md"), "guide");
}
it("shares complete imports but keeps role state project-local across restart and deletion", async () => {
  const { a, b, A, B } = await setup();
  const skill = await A.importSkill({ files: Object.entries({ "SKILL.md": md("Shared."), "references/guide.md": "guide" }).map(([path, content]) => ({ path: `shared-kit/${path}`, data: Buffer.from(content).toString("base64") })) });
  expect((await B.readFile(skill.id, "references/guide.md")).content).toBe("guide");
  expect((await B.list()).roles.every(r => !r.skillIds.length)).toBe(true);
  await B.setRoleSkill("worker", skill.id, true, (await B.list()).skills[0]!.selectionVersion);
  const worker = (await B.list()).roles.find(r => r.role === "worker")!;
  await B.writeInstruction("worker", "B only", worker.instructionVersion);
  expect((await A.list()).roles.every(r => !r.skillIds.length && !r.instruction)).toBe(true);
  const restarted = new AgentResources(b);
  expect((await restarted.snapshot("worker")).skillIds).toEqual([skill.id]);
  expect((await restarted.snapshot("main")).skillIds).toEqual([]);
  expect((await restarted.list()).roles.find(r => r.role === "worker")!.instruction).toBe("B only");
  await A.deleteSkill(skill.id, (await A.detail(skill.id)).contentVersion!);
  expect((await restarted.list()).skills).toEqual([]);
  expect((await restarted.snapshot("worker")).skillIds).toEqual([]);
  const replacement = await new AgentResources(a).createSkill({ name: "shared-kit", description: "Again." });
  expect(replacement.id).not.toBe(skill.id);
  expect((await restarted.snapshot("worker")).skillIds).toEqual([]);
});
it("migrates identical legacy content once and leaves conflicts unbound and on disk", async () => {
  const { a, b, A, B } = await setup();
  await legacy(a.dataDir, "S-aaaa", "Original.");
  await legacy(b.dataDir, "S-bbbb", "Original.");
  const first = await A.list(), second = await B.list();
  expect(second.skills).toHaveLength(1);
  expect(second.skills[0]!.id).toBe(first.skills[0]!.id);
  expect(second.roles.find(r => r.role === "main")!.skillIds).toEqual([first.skills[0]!.id]);
  const c = testConfig(await tempDir(), await tempDir(), 4312); c.globalSkillsDir = a.globalSkillsDir;
  await legacy(c.dataDir, "S-cccc", "Different.");
  const conflict = await new AgentResources(c).list();
  expect(conflict.roles.find(r => r.role === "main")!.skillIds).toEqual([]);
  expect(JSON.stringify(conflict)).toMatch(/冲突/);
  expect(await readFile(join(c.dataDir, "agent-resources/skills/S-cccc/content/shared-kit/SKILL.md"), "utf8")).toBe(md("Different."));
});
it("preserves and warns about malformed or unsafe legacy entries without blocking valid migration", async () => {
  const { a, A } = await setup();
  await legacy(a.dataDir, "S-aaaa", "Valid.");
  await legacy(a.dataDir, "S-bbbb", "Bad.");
  const root = join(a.dataDir, "agent-resources/skills");
  await writeFile(join(root, "S-bbbb/resource.json"), "{");
  await legacy(a.dataDir, "S-cccc", "Bad.");
  const path = join(root, "S-cccc/resource.json");
  const record = JSON.parse(await readFile(path, "utf8"));
  record.name = "../../outside";
  await writeFile(path, JSON.stringify(record));
  await legacy(a.dataDir, "S-dddd", "Bad.");
  await symlink(join(root, "S-aaaa/content/shared-kit/SKILL.md"), join(root, "S-dddd/content/shared-kit/references/link"));
  const result = await A.list();
  expect(result.skills).toHaveLength(1);
  expect(result.roles.find(r => r.role === "main")!.skillIds).toEqual([result.skills[0]!.id]);
  expect(result.migrationWarnings).toHaveLength(3);
  expect(await readFile(join(root, "S-bbbb/resource.json"), "utf8")).toBe("{");
  expect((await new AgentResources(a).list()).migrationWarnings).toEqual(result.migrationWarnings);
});
it("writes project state when the global library is on a different filesystem", async (context) => {
  let global: string;
  try { global = await mkdtemp("/dev/shm/pidone-skills-"); }
  catch { context.skip(); return; }
  try {
    const config = testConfig(await tempDir(), await tempDir(), 4313);
    config.globalSkillsDir = global;
    if ((await stat(global)).dev === (await stat(config.dataDir)).dev) { context.skip(); return; }
    const resources = new AgentResources(config);
    const skill = await resources.createSkill({ name: "separate-fs", description: "Test." });
    await resources.setRoleSkill("main", skill.id, true, skill.selectionVersion);
    const role = (await resources.list()).roles.find(r => r.role === "main")!;
    await resources.writeInstruction("main", "project", role.instructionVersion);
    expect((await new AgentResources(config).snapshot("main")).instruction).toBe("project");
  } finally { await rm(global, { recursive: true, force: true }); }
});
it("rejects edits and deletion while another Node process holds a project lease", async () => {
  const { global, a, A, B } = await setup();
  const skill = await A.createSkill({ name: "shared-kit", description: "Held." });
  await A.setRoleSkill("main", skill.id, true, skill.selectionVersion);
  const child = spawn(process.execPath, ["--import", "tsx", "tests/skill-lease-child.ts", a.dataDir, global], { stdio: ["pipe", "pipe", "pipe"] });
  try {
    const ready = await Promise.race([once(child.stdout, "data").then(([data]) => String(data)), once(child, "exit").then(() => "exited"), new Promise<string>(resolve => setTimeout(() => resolve("timeout"), 10000))]);
    expect(ready).toContain("ready");
    const detail = await B.detail(skill.id), file = await B.readFile(skill.id, "SKILL.md");
    await expect(B.saveFile(skill.id, "SKILL.md", md("Changed."), file.version)).rejects.toMatchObject({ code: "SKILL_IN_USE" });
    await expect(B.deleteSkill(skill.id, detail.contentVersion!)).rejects.toMatchObject({ code: "SKILL_IN_USE" });
    child.stdin.write("release\n");
    await once(child, "exit");
    await B.deleteSkill(skill.id, detail.contentVersion!);
  } finally { child.kill(); }
});

it("serves a shared library without starting or migrating projects and protects cross-entry edits", async () => {
  const root = await tempDir();
  const config = prepareServiceRoot(serviceConfig(4310, join(root, "app"), join(root, "pi")));
  const registry = new ProjectRegistry(config);
  const open = vi.fn((...args: ConstructorParameters<typeof Runtime>) => new Runtime(...args));
  const projects = new ProjectRuntimeManager(config, registry, open);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
  const get = (url: string) => app.inject({ url, headers });
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, headers, payload });
  try {
    expect((await get("/api/skills")).json()).toEqual({ skills: [] });
    const created = await post("/api/skills", { name: "shared-kit", description: "Shared." });
    expect(created.statusCode).toBe(200);
    const skill = created.json();
    expect(skill).not.toHaveProperty("roles");
    expect(skill).not.toHaveProperty("selectionVersion");
    expect(open).not.toHaveBeenCalled();
    const notify = vi.spyOn(projects, "broadcast").mockImplementationOnce(() => { throw new Error("notification failed"); });
    const imported = await post("/api/skills/import", { files: [{ path: "other/SKILL.md", data: Buffer.from("---\nname: other\ndescription: Other.\n---\n").toString("base64") }] });
    expect(imported.statusCode).toBe(200);
    notify.mockRestore();
    const other = imported.json();
    expect((await post(`/api/skills/${other.id}/files`, { path: "references/guide.md", content: "guide" })).statusCode).toBe(200);
    const detail = (await get(`/api/skills/${other.id}`)).json();
    const guide = detail.tree.children.find((entry: { name: string }) => entry.name === "references");
    expect((await post(`/api/skills/${other.id}/delete`, { path: "references", expectedVersion: guide.version, confirmed: true })).statusCode).toBe(200);
    const current = (await get(`/api/skills/${other.id}`)).json();
    expect((await post(`/api/skills/${other.id}/delete-skill`, { expectedVersion: current.contentVersion, confirmed: true })).statusCode).toBe(200);
    expect((await get("/api/projects")).json()).toEqual([]);
    expect((await app.inject({ url: "/api/skills", headers: { host: "evil.example" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/skills", headers: { ...headers, origin: "http://evil.example" }, payload: {} })).statusCode).toBe(403);
    const aResponse = await post("/api/projects", { path: await gitProject() });
    const bResponse = await post("/api/projects", { path: await gitProject() });
    expect(aResponse.statusCode, aResponse.body).toBe(201);
    expect(bResponse.statusCode, bResponse.body).toBe(201);
    const a = aResponse.json().id;
    const b = bResponse.json().id;
    await legacy(join(config.root, "projects", a), "S-aaaa", "Legacy distinct.");
    const privatePath = join(config.root, "projects", a, "agent-resources");
    const legacyFile = join(privatePath, "skills/S-aaaa/content/shared-kit/SKILL.md");
    const beforeLegacy = await readFile(legacyFile, "utf8");
    // A corrupt private selection would fail a project load; global routes must not read it.
    await writeFile(join(privatePath, "skill-selections.json"), "invalid private data");
    expect((await get("/api/skills")).json().skills).toHaveLength(1);
    expect((await post("/api/skills/import", { files: [{ path: "../escape/SKILL.md", data: Buffer.from(md("Bad.")).toString("base64") }] })).statusCode).toBe(400);
    expect((await post("/api/skills/import", { files: [{ path: "bad/SKILL.md", data: "not-base64" }] })).statusCode).toBe(400);
    expect((await post(`/api/skills/${skill.id}/files`, { path: "../escape", content: "bad" })).statusCode).toBe(400);
    expect(await readFile(join(privatePath, "skill-selections.json"), "utf8")).toBe("invalid private data");
    expect(await readFile(legacyFile, "utf8")).toBe(beforeLegacy);
    expect(open).not.toHaveBeenCalled();
    await rm(join(privatePath, "skill-selections.json"));
    const runtimeA = await projects.start(a);
    await projects.start(b);
    const pa = `/api/projects/${a}/agent-resources`, pb = `/api/projects/${b}/agent-resources`;
    const listA = (await get(pa)).json();
    const listB = (await get(pb)).json();
    expect(listA.skills.find((s: { id: string }) => s.id === skill.id)).toBeTruthy();
    expect(listB.roles.every((r: { skillIds: string[] }) => !r.skillIds.length)).toBe(true);
    expect((await post(`${pa}/roles/worker/skills`, { skillId: skill.id, selected: true, expectedVersion: 0 })).statusCode).toBe(200);
    expect((await get(pb)).json().roles.every((r: { skillIds: string[] }) => !r.skillIds.length)).toBe(true);
    const originalFile = (await get(`/api/skills/${skill.id}/file?path=SKILL.md`)).json();
    const lease = await runtimeA.factory.resources.acquire("worker");
    const denied = await post(`/api/skills/${skill.id}/delete-skill`, { expectedVersion: skill.contentVersion, confirmed: true });
    expect(denied.json().code).toBe("SKILL_IN_USE");
    expect((await get(pa)).json().roles.find((r: { role: string }) => r.role === "worker").skillIds).toContain(skill.id);
    expect((await get(`/api/skills/${skill.id}/file?path=SKILL.md`)).json()).toEqual(originalFile);
    lease.release();
    await runtimeA.factory.resources.close();
    const file = (await get(`/api/skills/${skill.id}/file?path=SKILL.md`)).json();
    const changed = await post(`/api/skills/${skill.id}/file`, { path: "SKILL.md", content: md("Changed."), expectedVersion: file.version });
    expect(changed.statusCode).toBe(200);
    const stale = await post(`${pa}/skills/${skill.id}/file`, { path: "SKILL.md", content: md("Stale."), expectedVersion: file.version });
    expect(stale.json().code).toBe("RESOURCE_VERSION_CONFLICT");
    expect((await get(`${pb}/skills/${skill.id}/file?path=SKILL.md`)).json().content).toBe(md("Changed."));
    const globalDetail = (await get(`/api/skills/${skill.id}`)).json();
    expect(globalDetail).not.toHaveProperty("roles");
    expect((await post(`/api/skills/${skill.id}/delete-skill`, { expectedVersion: globalDetail.contentVersion, confirmed: true })).statusCode).toBe(200);
    expect((await get(pa)).json().roles.find((r: { role: string }) => r.role === "worker").skillIds).not.toContain(skill.id);
    const replacement = await post("/api/skills/import", { files: [{ path: "shared-kit/SKILL.md", data: Buffer.from(md("Changed.")).toString("base64") }] });
    expect(replacement.statusCode).toBe(200);
    expect(replacement.json().id).not.toBe(skill.id);
    expect((await get(pa)).json().roles.find((r: { role: string }) => r.role === "worker").skillIds).toEqual([]);
  } finally { await app.close(); }
});
