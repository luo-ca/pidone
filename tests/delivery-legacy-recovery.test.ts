import Database from "better-sqlite3";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { Runtime } from "../src/server/runtime.js";
import { Store, newId, now } from "../src/server/store.js";
import { controlledFactory, invoke, toolData, waitFor, type Behavior } from "./fakes.js";
import { exec, gitProject, integrationInput, taskFixture, tempDir, testConfig, writeFixturePlan } from "./helpers.js";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { try { while (cleanup.length) await cleanup.pop()!(); } finally { vi.restoreAllMocks(); } });
const git = async (cwd: string, ...args: string[]) => (await exec("git", args, { cwd })).stdout.trimEnd();
const head = (cwd: string) => git(cwd, "rev-parse", "HEAD");
const indexLock = (cwd: string) => git(cwd, "rev-parse", "--path-format=absolute", "--git-path", "index.lock");
const status = (cwd: string) => git(cwd, "status", "--porcelain");
const signal = new AbortController().signal;
const artifact = "legacy.txt";
const app = "app.cjs";
const testCommand = `node -e "const s=require('node:fs').readFileSync('${artifact}','utf8').trim(); if(s!=='Actual legacy artifact')process.exit(1); console.log(s)"`;
const checkSteps = [{ action: "text", selector: "h1", value: "Actual legacy artifact" }];

type CheckReceipt = { id: string; phase: string; exitCode: number };
async function fixture(outcome: "applied" | "interrupted" | "unapplied", behavior: Behavior = async () => "") {
  const project = await gitProject(), data = await tempDir();
  const config = testConfig(project, data, 4310);
  const dbFile = join(data, "project.sqlite");
  let store: Store, runtime: Runtime, controlled: ReturnType<typeof controlledFactory>;
  const open = () => {
    store = new Store(dbFile);
    store.markInterrupted();
    controlled = controlledFactory(config, store, behavior);
    runtime = new Runtime(config, store, controlled.factory);
  };
  const close = async () => { await runtime.close(); store.close(); };
  open();
  cleanup.push(async () => {
    try { await close(); } finally { await Promise.all([project, data].map(dir => rm(dir, { recursive: true, force: true }))); }
  });
  // No persisted policy/verification columns populated: default projected
  // policy is not itself authority to mint a post-upgrade approval.
  const task = await runtime!.engineering.prepare(store!.insertTask(taskFixture(store!, {
    status: "running", implementationStarted: true, title: "Recover actual legacy artifact",
  })), signal);
  const { id, goalRevision } = task, worktree = task.worktree!, root = task.changeRoot!;
  const session = store!.createSession(task.title, id);
  const history = store!.message(session.id, "user", "Keep this actual legacy session history.", { taskId: id });
  await writeFixturePlan(root);
  await writeFile(join(root, ".openspec.yaml"), "schema: spec-driven\n");
  const capability = join(root, "specs", "legacy");
  await mkdir(capability, { recursive: true });
  await writeFile(join(capability, "spec.md"), ["## ADDED Requirements", "", "### Requirement: Serve actual legacy artifact",
    "The app SHALL display the legacy artifact.", "", "#### Scenario: Open the app", "- **WHEN** the app is opened",
    "- **THEN** the legacy artifact is displayed", ""].join("\n"));
  await writeFile(join(root, "tasks.md"), "# Tasks\n\n- [x] Verify the implementation\n");
  await writeFile(join(worktree, artifact), "Actual legacy artifact\n");
  await writeFile(join(worktree, app), `const fs = require('node:fs');
require('node:http').createServer((_, res) => res.writeHead(200, {'Content-Type':'text/html'}).end('<h1>'+fs.readFileSync('${artifact}','utf8').trim()+'</h1>')).listen(Number(process.env.PORT), process.env.HOST);
`);
  await runtime!.engineering.refresh(id, signal);
  const verifiedSha = await runtime!.engineering.checkpoint(store!.task(id), "Old checkpoint", signal);
  const oldCheck = (codeSha: string, kind: "test" | "browser") => store!.check({ id: newId("check"), taskId: id, codeSha,
    goalRevision, kind, name: "Pre-versioning check (no phase)", command: "old command", exitCode: 0, output: "old output", createdAt: now() });
  oldCheck(verifiedSha, "test");
  const base = await head(project);
  const lock = await indexLock(outcome === "unapplied" ? project : worktree);
  // Exercise the old trusted engineering writer only to seed historical state.
  // Locking the target vs. Task index distinguishes actual old Git outcomes.
  if (outcome === "unapplied") await writeFile(lock, "target-owned lock");
  if (outcome === "interrupted") {
    const runner = runtime!.runner;
    const apply = runner.applyBranch.bind(runner);
    vi.spyOn(runner, "applyBranch").mockImplementation(async (...args) => {
      if (args[3] !== "main") await writeFile(lock, "task-owned lock");
      return apply(...args);
    });
  }
  try {
    const integration = runtime!.engineering.integrate(id, signal, integrationInput.message);
    if (outcome === "applied") await integration;
    else await expect(integration).rejects.toMatchObject({ code: outcome === "unapplied" ? "INTEGRATION_APPLY_BLOCKED" : "INTEGRATION_SYNC_BLOCKED" });
  } finally { if (outcome === "interrupted") vi.mocked(runtime!.runner.applyBranch).mockRestore(); }
  const record = store!.latestIntegration(id, goalRevision)!;
  const merge = record.candidate.mergeSha;
  oldCheck(merge, "test"); oldCheck(merge, "browser");
  expect(await head(project)).toBe(outcome === "unapplied" ? base : merge);
  expect(await head(worktree)).toBe(outcome === "applied" ? merge : verifiedSha);
  expect(store!.task(id).mergeSha).toBe(outcome === "applied" ? merge : null);
  return { id, project, data, worktree, lock, base, merge, verifiedSha, record, session, history,
    get runtime() { return runtime; }, get store() { return store; }, get controlled() { return controlled; },
    async restart(withoutIntegrationEvent = false) {
      await close();
      if (withoutIntegrationEvent) {
        const old = new Database(dbFile);
        try {
          old.prepare("DELETE FROM events WHERE taskId = ? AND kind = 'system' AND json_type(data, '$.integration') IS NOT NULL").run(id);
        } finally { old.close(); }
      }
      open();
    },
    async waitStatus(expected: string) {
      await waitFor(() => {
        const task = store.task(id);
        if (task.status === "failed" && expected !== "failed") throw new Error(task.pauseReason ?? task.phase);
        return task.status === expected && !runtime.scope(id).job;
      }, 25_000);
    },
  };
}

it("after SQLite reopen, only synchronizes an actual previous write and requires new Web proof with durable evidence", async () => {
  let release = false;
  let retry = false;
  const f = await fixture("interrupted", async (input, text, actorSignal) => {
    if (input.role !== "taskLead") return "";
    expect(JSON.parse(text)).toMatchObject({ event: "task_start", delivery: { event: "delivery_synchronized", legacyRecovery: true, revision: 1 } });
    expect(input.sessionId).toBe(f.session.id);
    expect(input.tools.some(tool => tool.name === "integrate")).toBe(false);
    const call = (name: string, args: unknown) => invoke(input, name, args, actorSignal);
    await expect(call("finish_task", { summary: "Old checks are not proof" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    await expect(call("prepare_delivery", integrationInput)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    await expect(call("run_check", { phase: "source", name: "Wrong phase", command: testCommand })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    if (!retry) {
      const failed = toolData<CheckReceipt>(await call("run_check", { name: "First official test failed", command: "exit 1" }));
      expect(failed).toMatchObject({ phase: "integrated", exitCode: 1 });
      await expect(call("finish_task", { summary: "No success" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
      release = true;
      await new Promise<void>(resolve => actorSignal.addEventListener("abort", () => resolve(), { once: true }));
      return "";
    }
    const passed = toolData<CheckReceipt>(await call("run_check", { name: "Formal artifact test", command: testCommand }));
    expect(passed).toMatchObject({ phase: "integrated", exitCode: 0 });
    await expect(call("finish_task", { summary: "Cannot skip evidence" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    const preview = toolData<{ url: string; instanceId: string }>(await call("start_preview", { command: `node ${app}` }));
    const browser = toolData<CheckReceipt & { instanceId: string }>(await call("browser_check", { name: "Official browser assertion", steps: checkSteps }));
    expect(browser).toMatchObject({ phase: "integrated", exitCode: 0, instanceId: preview.instanceId });
    expect(await (await fetch(preview.url)).text()).toContain("Actual legacy artifact");
    await expect(call("finish_task", { summary: "Cannot skip evidence even with passing Web checks" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    const document = toolData<{ materialId: string }>(await call("register_delivery_material", { path: artifact }));
    await call("submit_delivery", { evidence: [
      { kind: "test", checkRef: passed.id, title: "Formal test", description: "New check of the actual legacy merge" },
      { kind: "screenshot", checkRef: browser.id, title: "Actual legacy page", description: "New browser assertion of the actual legacy merge" },
      { kind: "document", materialRef: document.materialId, title: "Artifact", description: "Tracked historical artifact from the actual merge" },
    ] });
    return "Independent Web proof is ready."; // Exercise the shared automatic finish gate.
  });
  // Move the named target forward, then leave unrelated staged/unstaged edits.
  await writeFile(join(f.project, "later.txt"), "Another task advanced the target\n");
  await git(f.project, "add", "later.txt");
  await git(f.project, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-m", "Advance target");
  const target = await head(f.project);
  await writeFile(join(f.project, "README.md"), "Staged local edit\n");
  await git(f.project, "add", "README.md");
  await writeFile(join(f.project, "README.md"), "Unstaged local edit\n");
  const targetStatus = await status(f.project);
  const reflog = (cwd: string, ref: string) => git(cwd, "reflog", "show", "--format=%H %gs", ref);
  const before = await reflog(f.project, "refs/heads/main");
  await f.restart();
  expect(f.store.task(f.id).status).toBe("paused");
  expect(f.store.deliveryList(f.id).versions).toEqual([]);
  expect(f.controlled.runs).toEqual([]);
  await f.runtime.resume(f.id);
  await f.waitStatus("failed");
  expect(f.store.task(f.id)).toMatchObject({ mergeSha: f.merge, phase: "已合并，交付受阻", pauseReason: expect.stringContaining("索引锁") });
  expect(f.store.deliveryVersion(f.id, 1)).toMatchObject({ legacyRecovery: true, phase: "blocked", decision: null,
    application: { status: "applied", mergeSha: f.merge, appliedAt: null }, synchronization: null });
  expect(f.store.deliveryPreparedCandidates(f.id)).toEqual([]);
  expect(f.store.currentDelivery(f.id)).toBeUndefined();
  expect(f.controlled.runs.some(run => run.input.role === "taskLead")).toBe(false);
  expect(await readFile(f.lock, "utf8")).toBe("task-owned lock");
  expect(await head(f.worktree)).toBe(f.verifiedSha);
  expect(await reflog(f.project, "refs/heads/main")).toBe(before);
  await rm(f.lock);
  // Task-side edits are also preserved: a conflicting staged path cannot be
  // overwritten by this recovery, even though the target already contains it.
  const local = join(f.worktree, artifact);
  // Removing the file is compatible with a merge that leaves this exact path unchanged,
  // so instead edit a path that the verified merge deletes during OpenSpec archive.
  const taskPlan = join(f.store.task(f.id).changeRoot!, "tasks.md");
  const originalPlan = await readFile(taskPlan, "utf8");
  await writeFile(taskPlan, "Task-local staged changes\n");
  await git(f.worktree, "add", taskPlan);
  await writeFile(taskPlan, "Task-local unstaged changes\n");
  await f.runtime.resume(f.id);
  await f.waitStatus("failed");
  expect(await head(f.worktree)).toBe(f.verifiedSha);
  expect(await readFile(taskPlan, "utf8")).toBe("Task-local unstaged changes\n");
  expect(await git(f.worktree, "show", `:openspec/changes/${f.store.task(f.id).changeName}/tasks.md`)).toBe("Task-local staged changes");
  expect(await readFile(local, "utf8")).toBe("Actual legacy artifact\n");
  await writeFile(taskPlan, originalPlan);
  await git(f.worktree, "add", taskPlan);
  // Recovery follows the recorded target ref, not the currently checked-out branch.
  await git(f.project, "switch", "-c", "unrelated-checkout", target);
  const apply = vi.spyOn(f.runtime.runner, "applyBranch");
  await f.runtime.resume(f.id);
  await waitFor(() => release);
  expect(apply.mock.calls.map(args => args[3])).toEqual([`pidone/${f.id.toLowerCase()}`]);
  expect(f.store.task(f.id).changeRoot).toContain(`/archive/${f.record.candidate.archiveName}`);
  expect(f.store.task(f.id)).toMatchObject({ status: "running", commitSha: f.merge, result: null });
  await f.runtime.pause(f.id);
  await f.waitStatus("paused");
  const taskReflog = await reflog(f.worktree, "HEAD");
  await f.restart();
  retry = true;
  const noWrite = vi.spyOn(f.runtime.runner, "applyBranch");
  await f.runtime.resume(f.id);
  await f.waitStatus("completed");
  expect(noWrite).not.toHaveBeenCalled();
  expect(await reflog(f.worktree, "HEAD")).toBe(taskReflog);
  expect(await reflog(f.project, "refs/heads/main")).toBe(before);
  expect(await head(f.project)).toBe(target);
  expect(await git(f.project, "symbolic-ref", "--short", "HEAD")).toBe("unrelated-checkout");
  expect(await status(f.project)).toBe(targetStatus);
  expect(await git(f.project, "show", ":README.md")).toBe("Staged local edit");
  expect(await readFile(join(f.project, "README.md"), "utf8")).toBe("Unstaged local edit\n");
  expect(f.store.messages(f.session.id).some(message => message.id === f.history.id)).toBe(true);
  expect(f.store.pendingMainActions()).toHaveLength(0);
  const result = f.store.task(f.id).result!;
  expect(result).toMatchObject({ kind: "web", deliveryRevision: 1, mergeSha: f.merge, previewStatus: "running" });
  expect(f.store.checks(f.id).filter(check => check.phase === "integrated").map(check => [check.kind, check.codeSha, check.exitCode])).toEqual([
    ["test", f.merge, 1], ["test", f.merge, 0], ["browser", f.merge, 0],
  ]);
  expect(result.checks.every(id => f.store.checks(f.id).find(check => check.id === id)?.phase === "integrated")).toBe(true);
  await f.restart();
  const detail = await f.runtime.deliveryDetail(f.id, 1);
  expect(detail).toMatchObject({ review: null, version: { legacyRecovery: true, decision: null, phase: "completed", evidenceCount: 3 } });
  const evidence = detail.version.evidence.find(item => item.kind === "document")!;
  expect((await f.runtime.readDeliveryEvidence(f.id, 1, evidence.id)).bytes.toString()).toBe("Actual legacy artifact\n");
}, 60_000);

it("only reverifies a mergeSha-only legacy record when its Task branch and immutable archive identify it", async () => {
  let called = false;
  const f = await fixture("applied", async (input, text, actorSignal) => {
    if (input.role !== "taskLead") return "";
    expect(JSON.parse(text)).toMatchObject({ delivery: { legacyRecovery: true } });
    const check = toolData<CheckReceipt>(await invoke(input, "run_check", { name: "Read tracked artifact", command: testCommand }, actorSignal));
    expect(check).toMatchObject({ phase: "integrated", exitCode: 0 });
    await expect(invoke(input, "finish_task", { summary: "No Web result yet" }, actorSignal)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    called = true;
    await invoke(input, "ask_main", { message: "Still needs a new browser check and running service." }, actorSignal);
    return "";
  });
  await f.restart(true);
  expect(f.store.latestIntegration(f.id, 1)).toBeUndefined();
  const write = vi.spyOn(f.runtime.runner, "applyBranch");
  await f.runtime.resume(f.id);
  await f.waitStatus("failed");
  expect(called).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(f.store.deliveryVersion(f.id, 1)).toMatchObject({ legacyRecovery: true, decision: null, synchronization: { syncedAt: expect.any(String) } });
  expect(f.store.task(f.id).result).toBeNull();
  expect(await head(f.project)).toBe(f.merge);
}, 30_000);

it("blocks copied repositories even when their named ref contains the same historical commit", async () => {
  const f = await fixture("applied");
  const wrong = join(f.data, "wrong-repo");
  await git(f.project, "clone", "--no-local", f.project, wrong);
  await git(wrong, "switch", "-c", `pidone/${f.id.toLowerCase()}`);
  f.store.patchTask(f.id, { worktree: wrong });
  await f.restart();
  await f.runtime.resume(f.id);
  await f.waitStatus("failed");
  expect(f.store.task(f.id).pauseReason).toContain("Git 仓库不一致");
  expect(f.store.deliveryList(f.id).versions).toEqual([]);
  expect(f.controlled.runs.every(run => run.input.role !== "taskLead")).toBe(true);
  expect(await head(wrong)).toBe(f.merge);
  expect(await head(f.project)).toBe(f.merge);
}, 25_000);

it("blocks a recorded historical write removed from the target instead of reconstructing it", async () => {
  const f = await fixture("interrupted");
  await git(f.project, "reset", "--hard", f.base);
  await f.restart();
  await f.runtime.resume(f.id);
  await f.waitStatus("failed");
  expect(f.store.task(f.id).pauseReason).toContain("旧整合记录与实际目标历史不一致");
  expect(f.store.deliveryList(f.id).versions).toEqual([]);
  expect(await head(f.worktree)).toBe(f.verifiedSha);
  expect(await head(f.project)).toBe(f.base);
}, 25_000);

it("a historical pre-write record without a target write does not count as an application or authorize one", async () => {
  const f = await fixture("unapplied", async (input, text, actorSignal) => {
    if (input.role !== "taskLead") return "";
    expect(JSON.parse(text)).toMatchObject({ event: "task_start" });
    await expect(invoke(input, "finish_task", { summary: "Not applied" }, actorSignal)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
    await invoke(input, "ask_main", { message: "New verification and evidence are still required." }, actorSignal);
    return "";
  });
  await rm(f.lock);
  await f.restart();
  await f.runtime.resume(f.id);
  await f.waitStatus("failed");
  expect(f.controlled.runs.filter(run => run.input.role === "taskLead")).toHaveLength(1);
  expect(f.store.task(f.id)).toMatchObject({ mergeSha: null, result: null });
  expect(f.store.deliveryList(f.id).versions).toEqual([]);
  expect(await head(f.project)).toBe(f.base);
}, 25_000);
