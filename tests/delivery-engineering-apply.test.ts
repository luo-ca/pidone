import { readFileSync } from "node:fs";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandRunner, Engineering, exists, type DeliveryApplyControl, type PreparedDelivery } from "../src/server/engineering.js";
import { AppError, Store, newId, now } from "../src/server/store.js";
import { exec, gitProject, integrationInput, taskFixture, tempDir, testConfig, writeFixturePlan } from "./helpers.js";

const page = "Verified artifact\n";
const git = async (cwd: string, ...args: string[]) => (await exec("git", args, { cwd })).stdout.trimEnd();
const head = (cwd: string) => git(cwd, "rev-parse", "HEAD");
const targetLog = () => git(project, "reflog", "show", "--format=%H", "refs/heads/main");
const indexLock = (cwd: string) => git(cwd, "rev-parse", "--path-format=absolute", "--git-path", "index.lock");
const status = (cwd: string) => git(cwd, "status", "--porcelain");
const signal = new AbortController().signal;
let project: string, data: string, store: Store, runner: CommandRunner, engineering: Engineering;

function open() {
  store = new Store(join(data, "project.sqlite"));
  runner = new CommandRunner(store);
  engineering = new Engineering(testConfig(project, data, 4310), store, runner);
}

async function fixture(filename = "page.txt") {
  const task = await engineering.prepare(store.insertTask(taskFixture(store, {
    status: "running", verification: "non_application", deliveryPolicy: { evidenceRequired: true, approval: "human" },
  })), signal);
  const { id, goalRevision } = task;
  const worktree = task.worktree!, plan = task.changeRoot!;
  await writeFixturePlan(plan);
  await writeFile(join(plan, ".openspec.yaml"), "schema: spec-driven\n");
  const capability = join(plan, "specs", filename.split(".")[0]!);
  await mkdir(capability, { recursive: true });
  await writeFile(join(capability, "spec.md"), [
    "## ADDED Requirements", "", "### Requirement: Provide the artifact", "The file SHALL exist.",
    "", "#### Scenario: Open the artifact", "- **WHEN** the user opens the file", "- **THEN** the artifact is available", "",
  ].join("\n"));
  await writeFile(join(plan, "tasks.md"), "# Tasks\n\n- [x] Verify the artifact\n");
  await writeFile(join(worktree, filename), page);
  await engineering.refresh(id, signal);
  const verifiedSha = await engineering.checkpoint(store.task(id), "Checkpoint verified source", signal);
  const checkIn = async (cwd: string) => {
    const result = await runner.exec(id, cwd, process.execPath, ["-e",
      "if (require('node:fs').readFileSync(process.argv[1], 'utf8').trim() !== 'Verified artifact') process.exit(1);",
      filename], { signal, silent: true });
    expect(result.exitCode).toBe(0);
    return { ...result, id: newId("check"), kind: "test" as const, name: "Read actual artifact",
      taskId: id, goalRevision, createdAt: now() };
  };
  const controlRevision = () => store.deliveryControlRevision(id);
  store.check({ ...await checkIn(worktree), codeSha: verifiedSha, phase: "source" });
  const prepared = await engineering.prepareDelivery(id, signal, integrationInput.message);
  const { revision, candidateId } = store.savePreparedDelivery(prepared, controlRevision());
  const { targetSha, mergeSha, archiveName } = prepared.integration.candidate;
  const { worktree: candidate } = await engineering.verifyPreparedDelivery(prepared, signal);
  const scope = { taskId: id, goalRevision, codeSha: mergeSha, phase: "candidate" as const, candidateId, deliveryRevision: revision };
  const check = store.check({ ...await checkIn(candidate), ...scope });
  const evidenceId = newId("evidence");
  store.submitDelivery(id, revision, controlRevision(), {
    summary: "Verified file", usage: `Open ${filename}`, limitations: [], unverified: [],
    evidence: [{ id: evidenceId, kind: "test", title: "Read file", description: "Verify artifact contents", createdAt: check.createdAt,
      phase: "candidate", check: { checkRef: check.id, command: check.command, exitCode: check.exitCode, output: check.output, truncated: false } }],
    provenance: { [evidenceId]: { scope, checkRef: check.id } },
  });
  const approve = () => store.decideDelivery(id, revision, controlRevision(), { decision: "approve", source: "workbench" });
  const begin = () => {
    const control = controlRevision();
    const intent = store.beginDeliveryApplication(id, revision, control);
    return { intent, assertCanWrite: () => {
      if (store.currentDelivery(id)?.candidateId !== candidateId) throw new AppError(409, "DELIVERY_CHANGED", "Candidate changed");
      return store.requireDeliveryApplication(id, revision, control, intent.id);
    } };
  };
  const recordApplied = (intentId: string) => store.recordDeliveryApplied(id, revision, controlRevision(), intentId, mergeSha);
  const recordNotApplied = (intentId: string) => store.recordDeliveryNotApplied(id, revision, controlRevision(), intentId);
  const requireApplied = (): PreparedDelivery => {
    const record = store.currentDelivery(id);
    if (record?.revision !== revision || record.candidateId !== candidateId || record.version?.application?.status !== "applied" ||
        record.version.application.mergeSha !== mergeSha || store.task(id).status !== "running")
      throw new AppError(409, "DELIVERY_CHANGED", "No applied candidate to synchronize");
    return record.prepared;
  };
  const apply = (control: DeliveryApplyControl, abort = signal) => engineering.applyPreparedDelivery(prepared, abort, control);
  return { id, worktree, plan, prepared, verifiedSha, targetSha, mergeSha, archiveName, approve, begin,
    apply, recordApplied, recordNotApplied, requireApplied, revision, controlRevision };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function appendTarget(filename = "later.txt") {
  await writeFile(join(project, filename), "Independent target change\n");
  await git(project, "add", "--", filename);
  await git(project, "commit", "-m", "Advance target independently");
  return head(project);
}

beforeEach(async () => {
  project = await gitProject();
  data = await tempDir();
  open();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await runner?.close();
  store?.close();
  for (const directory of [project, data]) if (directory) await rm(directory, { recursive: true, force: true });
});

describe("protected delivery through a persisted intent", () => {
  it("cannot apply without approval, without a durable intent, or with a different identity; preserves unrelated local content when applied", async () => {
    const f = await fixture();
    const denied = () => store.requireDeliveryApplication(f.id, f.revision, f.controlRevision(), "not-a-persisted-intent");
    const before = await targetLog();
    expect(f.begin).toThrow();
    await expect(f.apply({ assertCanWrite: denied })).rejects.toBeInstanceOf(AppError);
    f.approve();
    await expect(f.apply({ assertCanWrite: denied })).rejects.toBeInstanceOf(AppError);
    const auth = f.begin();
    await expect(f.apply({ assertCanWrite: () => ({ ...auth.assertCanWrite(), locator: "other-candidate" }) }))
      .rejects.toMatchObject({ code: "DELIVERY_CHANGED" });
    expect(await targetLog()).toBe(before);
    await writeFile(join(project, "README.md"), "Staged local work\n");
    await git(project, "add", "README.md");
    await writeFile(join(project, "README.md"), "Unstaged local work\n");
    await writeFile(join(project, "scratch.txt"), "Untracked local work\n");
    const localStatus = await status(project);
    const observed = await f.apply(auth);
    expect(observed).toEqual({ status: "applied", targetSha: f.mergeSha, mergeSha: f.mergeSha });
    expect(await targetLog()).toBe(`${f.mergeSha}\n${before}`);
    expect(await git(project, "show", "-s", "--format=%P", f.mergeSha)).toBe(`${f.targetSha} ${f.prepared.integration.sourceSha}`);
    expect(await status(project)).toBe(localStatus);
    expect(await git(project, "show", ":README.md")).toBe("Staged local work");
    expect(await readFile(join(project, "README.md"), "utf8")).toBe("Unstaged local work\n");
    expect(await readFile(join(project, "scratch.txt"), "utf8")).toBe("Untracked local work\n");
    expect(await head(f.worktree)).toBe(f.verifiedSha);
    expect(store.currentDelivery(f.id)?.version?.application).toBeNull();
  });

  it("rechecks after waiting its turn and after the asynchronous gate", async () => {
    const a = await fixture("first.txt"), b = await fixture("second.txt");
    a.approve(); b.approve();
    const aEntered = deferred(), aRelease = deferred();
    const aAuth = a.begin(), bAuth = b.begin();
    const first = a.apply({ ...aAuth, beforeApply: async () => { aEntered.resolve(); await aRelease.promise; } });
    await aEntered.promise;
    const bEntered = vi.fn(async () => {});
    const second = b.apply({ ...bAuth, beforeApply: bEntered });
    aRelease.resolve();
    expect(await first).toMatchObject({ status: "applied", mergeSha: a.mergeSha });
    expect(await second).toMatchObject({ status: "not_applied", targetSha: a.mergeSha, problem: { code: "TARGET_CHANGED" } });
    expect(bEntered).not.toHaveBeenCalled();
    expect(await exists(join(project, "second.txt"))).toBe(false);
    expect(await head(b.worktree)).toBe(b.verifiedSha);
  });

  it.each(["replaced intent", "pause", "abort", "source edit", "target advance", "local conflict"] as const)(
    "refuses %s after async verification without overwriting local work", async failure => {
      const f = await fixture();
      f.approve();
      const auth = f.begin();
      let target = f.targetSha;
      const attempt = new AbortController();
      const result = await f.apply({ ...auth, beforeApply: async () => {
        if (failure === "replaced intent") {
          f.recordNotApplied(auth.intent.id);
          f.begin();
        } else if (failure === "pause") store.patchTask(f.id, { status: "paused" });
        else if (failure === "abort") attempt.abort();
        else if (failure === "source edit") await writeFile(join(f.worktree, "draft.txt"), "Unverified change\n");
        else if (failure === "target advance") target = await appendTarget();
        else await writeFile(join(project, "page.txt"), "Local artifact collision\n");
      } }, attempt.signal);
      expect(result).toMatchObject({ status: "not_applied", targetSha: target,
        problem: failure === "abort" ? { name: "AbortError" } : { code: expect.any(String) } });
      if (failure === "source edit") {
        expect(result).toMatchObject({ problem: { code: "TASK_SOURCE_CHANGED" } });
        expect(await readFile(join(f.worktree, "draft.txt"), "utf8")).toBe("Unverified change\n");
      }
      if (failure === "target advance") expect(result).toMatchObject({ problem: { code: "TARGET_CHANGED" } });
      if (failure === "local conflict") {
        expect(result).toMatchObject({ problem: { code: "INTEGRATION_APPLY_BLOCKED", diagnostic: expect.stringContaining("page.txt") } });
        expect(await readFile(join(project, "page.txt"), "utf8")).toBe("Local artifact collision\n");
      } else expect(await exists(join(project, "page.txt"))).toBe(false);
      expect(await head(project)).toBe(target);
      expect(await targetLog()).not.toContain(f.mergeSha);
      expect(await head(f.worktree)).toBe(f.verifiedSha);
    });

  it("does not publish if authorization changes inside Git after the named ref was prepared", async () => {
    const f = await fixture();
    f.approve();
    const auth = f.begin();
    const hooks = join(data, "hooks");
    await mkdir(hooks);
    const hook = join(hooks, "reference-transaction");
    const entered = join(hooks, "entered"), release = join(hooks, "continue");
    await writeFile(hook, ["#!/bin/sh", 'if [ "$1" = prepared ] && grep -q " refs/heads/main$"; then',
      '  touch "$(dirname "$0")/entered"', '  while ! test -e "$(dirname "$0")/continue"; do sleep 0.05; done', 'fi', ""].join("\n"));
    await chmod(hook, 0o755);
    await git(project, "config", "core.hooksPath", hooks);
    const running = f.apply(auth);
    try {
      await vi.waitFor(async () => expect(await exists(entered)).toBe(true), { timeout: 5000 });
      store.patchTask(f.id, { status: "paused" });
    } finally { await writeFile(release, ""); }
    expect(await running).toMatchObject({ status: "not_applied", targetSha: f.targetSha });
    expect(await head(project)).toBe(f.targetSha);
    expect(await status(project)).toBe("");
    expect(await exists(await indexLock(project))).toBe(false);
    expect(await exists(await indexLock(f.worktree))).toBe(false);
  });

  it("restores the published index and checkout if authorization is revoked before committing the ref", async () => {
    const f = await fixture();
    f.approve();
    const auth = f.begin();
    const readme = join(project, "README.md");
    await writeFile(readme, "staged user edit\n");
    await git(project, "add", "README.md");
    await writeFile(readme, "unstaged user edit\n");
    const before = await status(project);
    const index = await git(project, "rev-parse", "--path-format=absolute", "--git-path", "index");
    const originalIndex = await readFile(index);
    const reflog = await targetLog();
    let revoked = false;
    const result = await f.apply({ assertCanWrite: () => {
      if (!readFileSync(index).equals(originalIndex) && !revoked) {
        revoked = true;
        store.patchTask(f.id, { status: "paused" });
      }
      return auth.assertCanWrite();
    } });
    expect(revoked).toBe(true);
    expect(result).toMatchObject({ status: "not_applied", targetSha: f.targetSha });
    expect(await targetLog()).toBe(reflog);
    expect(await readFile(index)).toEqual(originalIndex);
    expect(await status(project)).toBe(before);
    expect(await exists(join(project, "page.txt"))).toBe(false);
    expect(await readFile(readme, "utf8")).toBe("unstaged user edit\n");
    expect(await git(project, "show", ":README.md")).toBe("staged user edit");
  });

  it("recovers a real write whose acknowledgement was lost, preserves a sync failure, and after reopen only synchronizes that version", async () => {
    const f = await fixture();
    f.approve();
    const auth = f.begin();
    const beforeLog = await targetLog();
    const applyBranch = runner.applyBranch.bind(runner);
    vi.spyOn(runner, "applyBranch").mockImplementationOnce(async (...args) => {
      await applyBranch(...args);
      throw new Error("Fixture loses the write response after Git has committed");
    });
    expect(await f.apply(auth)).toMatchObject({ status: "applied", mergeSha: f.mergeSha });
    // Lose the Runtime acknowledgement too. Reopen the original SQLite with
    // just the pending intent. A subsequent target advance does not reapply.
    await runner.close();
    store.close();
    open();
    const later = await appendTarget();
    expect(store.currentDelivery(f.id)?.applicationIntent).toMatchObject({ id: auth.intent.id, state: "pending" });
    expect(await engineering.inspectPreparedApplication(f.prepared, signal, "pending"))
      .toEqual({ status: "applied", mergeSha: f.mergeSha, targetSha: later });
    f.recordApplied(auth.intent.id);
    const lock = await indexLock(f.worktree);
    await writeFile(lock, "Fixture owns the index lock", { flag: "wx" });
    await expect(engineering.syncPreparedDelivery(f.prepared, signal, f.requireApplied)).rejects.toMatchObject({
      code: "INTEGRATION_SYNC_BLOCKED", diagnostic: expect.stringContaining("index.lock"),
    });
    store.recordDeliveryBlocked(f.id, f.revision, f.controlRevision(), "fixture: synchronization index locked");
    expect(store.currentDelivery(f.id)?.version).toMatchObject({ application: { status: "applied", mergeSha: f.mergeSha }, synchronization: null });
    expect(await head(f.worktree)).toBe(f.verifiedSha);
    expect(await readFile(lock, "utf8")).toBe("Fixture owns the index lock");
    await runner.close();
    store.close();
    open();
    await rm(lock);
    const paths = await engineering.syncPreparedDelivery(f.prepared, signal, f.requireApplied);
    store.recordDeliverySynchronized(f.id, f.revision, f.controlRevision(), f.mergeSha, paths);
    expect(paths.changeRoot).toBe(join(f.worktree, "openspec/changes/archive", f.archiveName!));
    expect(await exists(f.plan)).toBe(false);
    expect(await head(f.worktree)).toBe(f.mergeSha);
    expect(await head(project)).toBe(later);
    expect(await targetLog()).toBe(`${later}\n${f.mergeSha}\n${beforeLog}`);
    expect(store.currentDelivery(f.id)?.version).toMatchObject({ phase: "verifying", completedAt: null });
  });

  it("does not interpret rewinding a previously published ref as permission to retry", async () => {
    const f = await fixture();
    f.approve();
    const auth = f.begin();
    expect(await f.apply(auth)).toMatchObject({ status: "applied" });
    await git(project, "reset", "--hard", f.targetSha);
    const before = await targetLog();
    expect(await engineering.inspectPreparedApplication(f.prepared, signal, "pending")).toMatchObject({ status: "unknown" });
    expect(await engineering.inspectPreparedApplication(f.prepared, signal, "applied")).toMatchObject({ status: "unknown" });
    expect(await f.apply(auth)).toMatchObject({ status: "unknown" });
    expect(await targetLog()).toBe(before);
  });

  it("reports unknown when the target reference is missing instead of authorizing a blind retry", async () => {
    const f = await fixture();
    f.approve();
    const auth = f.begin();
    await git(project, "switch", "--detach");
    await git(project, "update-ref", "-d", "refs/heads/main", f.targetSha);
    expect(await engineering.inspectPreparedApplication(f.prepared, signal, "pending")).toMatchObject({ status: "unknown" });
    expect(await f.apply(auth)).toMatchObject({ status: "unknown" });
    expect(store.currentDelivery(f.id)?.applicationIntent?.state).toBe("pending");
    expect(await head(project)).toBe(f.targetSha);
    expect(await head(f.worktree)).toBe(f.verifiedSha);
  });
});
