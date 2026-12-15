import { expect, it, vi } from "vitest";
import { readSkillMaterial, referencePrompt, skillCandidates } from "../src/server/chat-candidates.js";
import { mkdir, writeFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ExternalSkillsDiscovery, externalRoots } from "../src/server/external-skills.js";
import { Runtime } from "../src/server/runtime.js";
import { Store } from "../src/server/store.js";
import { loadSettings } from "../src/server/config.js";
import { controlledFactory, invoke, toolData, waitFor } from "./fakes.js";
import { taskFixture, tempDir, testConfig } from "./helpers.js";
import type { RoleResources } from "../src/server/agent-resources.js";

it("uses accepted metadata and ID for candidates and explicit material, never an unselected same-name source", async () => {
  const read = vi.fn(async () => "accepted body");
  const resources: RoleResources = {
    role: "worker", key: "snapshot", skillIds: ["S-xselected"], skillDirs: ["/isolated/selected"],
    skillCatalog: [{ id: "S-xselected", name: "review", description: "Review changes" },
      { id: "S-xother", name: "review", description: "Other source" }],
    readAcceptedExternalFile: read, instruction: "", instructionVersion: "1",
  };
  expect(skillCandidates(resources, "review")).toEqual([{ id: "S-xselected", name: "review", description: "Review changes" }]);
  expect(read).not.toHaveBeenCalled();
  await expect(readSkillMaterial(resources, "S-xother", "review")).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
  const prompt = await referencePrompt("/unused", resources, "$review", [{ kind: "skill", id: "S-xselected", name: "review", start: 0, end: 7 }]);
  expect(prompt).toContain("accepted body");
  expect(prompt).toContain("/isolated/selected");
  expect(read).toHaveBeenCalledWith("S-xselected", "SKILL.md");
  await expect(readSkillMaterial(resources, "S-xselected", "old-name")).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
  read.mockRejectedValueOnce(new Error("redirected"));
  await expect(readSkillMaterial(resources, "S-xselected", "review")).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
});


it("snapshots isolated external sources per role and revalidates at idle and explicit reads", async () => {
  const project = await tempDir(), home = await tempDir(), data = await tempDir();
  const globalDir = join(home, ".claude/skills/global-kit"), projectDir = join(project, ".agents/skills/project-kit");
  const body = (name: string, text: string) => `---\nname: ${name}\ndescription: Example.\n---\n${text}\n`;
  for (const [dir, name] of [[globalDir, "global-kit"], [projectDir, "project-kit"]]) {
    await mkdir(dir!, { recursive: true });
    await writeFile(join(dir!, "SKILL.md"), body(name!, "original"));
  }
  const config = { ...testConfig(project, data, 4310),
    globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))),
    projectSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("project", externalRoots({ scope: "project", projectRoot: project }), project)) };
  await loadSettings(config);
  const store = new Store(":memory:");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const controlled = controlledFactory(config, store, async (_input, text) => { if (text === "hold") await gate; return "done"; });
  const runtime = new Runtime(config, store, controlled.factory), resources = runtime.factory.resources;
  try {
    const found = await resources.discovered(), id = found.skills[0]!.id;
    await resources.loadGlobal([id], found.revision);
    const list = await resources.refreshProject();
    const pid = list.skills.find(s => s.name === "project-kit")!.id;
    for (const role of ["main", "taskLead", "worker"] as const) expect((await resources.snapshot(role)).skillIds).toEqual([]);
    for (const [role, selected] of [["main", id], ["taskLead", pid], ["worker", id]] as const) {
      const item = (await resources.list()).skills.find(s => s.id === selected)!;
      await resources.setRoleSkill(role, selected, true, item.selectionVersion);
      expect((await resources.snapshot(role)).skillIds).toEqual([selected]);
    }
    const first = await resources.snapshot("main");
    const session = store.sessions()[0]!;
    await runtime.send(session.id, "hold");
    await waitFor(() => controlled.inputs.some(input => input.role === "main"));
    const current = await resources.discovered();
    await resources.loadGlobal([], current.revision);
    expect(await runtime.chatCandidates(session.id, "skill", "global")).toMatchObject([{ id }]);
    expect(await first.readAcceptedExternalFile!(id, "SKILL.md")).toContain("original");
    const reference = [{ kind: "skill" as const, id, name: "global-kit", start: 0, end: 11 }];
    await runtime.send(session.id, "$global-kit", [], reference);
    await rm(join(globalDir, "SKILL.md"));
    await expect(runtime.send(session.id, "$global-kit", [], reference)).rejects.toThrow();
    await writeFile(join(globalDir, "SKILL.md"), body("global-kit", "original"));
    release();
    await waitFor(() => store.executions().every(e => e.status !== "running"));
    expect((await resources.snapshot("main")).skillIds).toEqual([]);
    const unloaded = await resources.discovered();
    await resources.loadGlobal([id], unloaded.revision);
    await writeFile(join(globalDir, "SKILL.md"), body("global-kit", "updated"));
    const updated = await resources.snapshot("main");
    expect(updated.key).not.toBe(first.key);
    expect(updated.skillVersions).not.toEqual(first.skillVersions);
    expect(await updated.readAcceptedExternalFile!(id, "SKILL.md")).toContain("updated");
    await rm(join(globalDir, "SKILL.md"));
    await expect(readSkillMaterial(updated, id, "global-kit")).rejects.toMatchObject({ code: "INVALID_REFERENCE" });
    expect((await resources.snapshot("worker")).skillIds).toEqual([]);
    await writeFile(join(globalDir, "SKILL.md"), body("global-kit", "restored"));
    await resources.refreshGlobal();
    expect((await resources.snapshot("worker")).skillIds).toEqual([id]);
    expect((await resources.snapshot("taskLead")).skillIds).toEqual([pid]);
  } finally { release(); await runtime.close(); store.close(); }
});


it.each(["unload", "redirect"])("pins queued external material and handles %s without same-name fallback", async mode => {
  const project = await tempDir(), home = await tempDir(), data = await tempDir();
  const original = join(home, ".claude/skills/selected"), alternate = join(home, ".codex/skills/alternate");
  for (const [dir, marker] of [[original, "ORIGINAL"], [alternate, "ALTERNATE"]]) {
    await mkdir(dir!, { recursive: true });
    await writeFile(join(dir!, "SKILL.md"), `---\nname: shared-name\ndescription: Example.\n---\n${marker}\n`);
  }
  const config = { ...testConfig(project, data, 4310), globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} }))) };
  await loadSettings(config);
  const store = new Store(":memory:");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const controlled = controlledFactory(config, store, async input => {
    if (input.name === "first") await gate;
    return '{"status":"completed","summary":"Done"}';
  });
  const runtime = new Runtime(config, store, controlled.factory), resources = runtime.factory.resources;
  try {
    const discovered = await resources.discovered();
    const selected = discovered.skills.find(s => s.directory === original)!;
    const other = discovered.skills.find(s => s.directory === alternate)!;
    expect(selected).toBeDefined(); expect(other).toBeDefined();
    await resources.loadGlobal([selected.id, other.id], discovered.revision);
    const entry = (await resources.list()).skills.find(s => s.id === selected.id)!;
    await resources.setRoleSkill("worker", selected.id, true, entry.selectionVersion);
    const task = store.insertTask(taskFixture(store, { status: "running", worktree: project }));
    const session = store.createSession(task.title, task.id);
    const lead = { role: "taskLead" as const, taskId: task.id, name: "Lead", cwd: project, sessionId: session.id, tools: runtime["leadTools"](session.id, task.id) };
    vi.spyOn(runtime.engineering, "requirePlan").mockResolvedValue();
    const item = (id: string, dependencies: string[]) => ({ id, name: id, objective: `Complete ${id}`, assignment: `Complete ${id}`, thinkingLevel: "low" as const, dependencies, ownedPaths: [`${id}.txt`], acceptanceCriteria: ["Verify"], expectedArtifacts: ["Report"], ...(id === "second" ? { skillIds: [selected.id] } : {}) });
    expect(toolData(await invoke(lead, "delegate_worker", { workItems: [item("first", []), item("second", ["first"])] }))).toMatchObject({ accepted: true });
    await waitFor(() => controlled.runs.some(run => run.input.name === "first"));
    if (mode === "unload") {
      const current = await resources.discovered();
      await resources.loadGlobal([other.id], current.revision);
      await expect(invoke(lead, "delegate_worker", { name: "later", objective: "Later", assignment: "Later", thinkingLevel: "low", skillIds: [selected.id] })).rejects.toThrow(selected.id);
    } else {
      await rm(original, { recursive: true });
      await symlink(alternate, original, "dir");
    }
    release();
    await runtime.scope(task.id).workerJobs.drain();
    const second = controlled.runs.find(run => run.input.name === "second");
    if (mode === "unload") {
      expect(JSON.parse(second!.text).skills).toMatchObject([{ id: selected.id, content: expect.stringContaining("ORIGINAL") }]);
      expect(second!.text).not.toContain("ALTERNATE");
    } else {
      expect(second).toBeUndefined();
      expect(store.workItemOutcomes(task.id, task.goalRevision).find(o => o.id === "second")).toMatchObject({ status: "failed", reason: expect.stringContaining(selected.id) });
    }
  } finally { release(); await runtime.close(); store.close(); }
});
