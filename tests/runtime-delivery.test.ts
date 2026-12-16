import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { Runtime } from "../src/server/runtime.js";
import { AppError, Store } from "../src/server/store.js";
import { controlledFactory, invoke, toolData, waitFor, type Behavior } from "./fakes.js";
import { exec, gitProject, integrationInput, taskFixture, tempDir, testConfig, writeFixturePlan } from "./helpers.js";

const dataOf = async <T>(result: ReturnType<typeof invoke>) => toolData<T>(await result);

const git = async (cwd: string, ...args: string[]) => (await exec("git", args, { cwd })).stdout.trimEnd();
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { try { while (cleanup.length) await cleanup.pop()!(); } finally { vi.restoreAllMocks(); } });
const artifact = "artifact.txt";
const testCommand = `node -e "const text=require('node:fs').readFileSync('${artifact}','utf8');if(!text.startsWith('Verified artifact'))process.exit(1);console.log(text.trim())"`;

const previewCommand = "node app.cjs";
const steps = [{ action: "text", selector: "h1", value: "Delivery check" }];
const app = `require("node:http").createServer((_, response) => {
  response.writeHead(200, { "content-type": "text/html" });
  response.end("<h1>Delivery check</h1>");
}).listen(Number(process.env.PORT), process.env.HOST);\n`;

type CheckReceipt = { id: string; phase: string; exitCode: number; instanceId?: string };
async function createFixture(approval: "auto" | "human", reviewBehavior?: Behavior, web = false) {
  const project = await gitProject(), data = await tempDir(), db = join(data, "project.sqlite");
  cleanup.push(async () => { await rm(data, { recursive: true, force: true }); await rm(project, { recursive: true, force: true }); });
  const base = await git(project, "rev-parse", "HEAD");
  let store: Store, runtime: Runtime, controlled: ReturnType<typeof controlledFactory>;
  let candidateCheckRejected = false;
  const open = () => {
    store = new Store(db);
    store.markInterrupted();
    const config = testConfig(project, data, 4310);
    controlled = controlledFactory(config, store, async (input, text, signal, images) => {
      const event = JSON.parse(text);
      if (input.role === "worker" && event.event === "delivery_review_worker") {
        expect(event.revision).toBe(1);
        expect(input.implementationWorker).not.toBe(true);
        expect(await readFile(join(input.cwd, artifact), "utf8")).toBe("Verified artifact\n");
        return "Read the actual candidate file without writing.";
      }
      if (input.role !== "taskLead") return "";
      if (event.event === "delivery_review_request") return reviewBehavior ? reviewBehavior(input, text, signal, images) : "Reviewed without changing anything";
      expect(input.tools?.some(tool => tool.name === "integrate")).toBe(false);
      const task = store.task(input.taskId!);
      const version = store.currentDelivery(task.id)?.version;
      const call = (name: string, args: unknown) => invoke(input, name, args, signal);
      const captureRun = async (phase: "candidate" | "integrated") => {
        const { instanceId } = await dataOf<{ instanceId: string }>(call("start_preview", { command: previewCommand }));
        const report = await dataOf<CheckReceipt>(call("browser_check", { name: "Verify actual behavior", steps }));
        expect(report).toMatchObject({ phase, exitCode: 0, instanceId });
        return { kind: "run" as const, instanceId, checkRef: report.id, title: "Real service", description: "Actual browser behavior" };
      };
      if (version?.synchronization) {
        await expect(call("finish_task", { summary: "Too early" })).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
        candidateCheckRejected = true;
        const result = await dataOf<CheckReceipt>(call("run_check", { name: "Read synchronized result", command: testCommand, outputs: [] }));
        expect(result.phase).toBe("integrated");
        const material = await dataOf<{ materialId: string }>(call("register_delivery_material", { path: artifact }));
        const evidence = [{ kind: "document", materialRef: material.materialId, title: "Official file", description: "Actual file from synchronized worktree" }];
        const run = web ? await captureRun("integrated") : undefined;
        await call("submit_delivery", { evidence: [...evidence, ...(run ? [run] : [])] });
        // Human uses explicit finish; auto exercises the shared end-of-turn gate.
        if (approval === "human") await call("finish_task", { summary: "Verified official artifact" });
        return "";
      }
      if (event.event !== "task_start") throw new Error(`Unexpected continuation: ${event.event}`);
      if (!event.scope.strategy) {
        await call("report_progress", { executionStrategy: "single", summary: "One artifact", goalRevision: task.goalRevision,
          firstAction: { name: "bash", args: { command: testCommand } } });
      } else expect(event.scope.strategy.executionStrategy).toBe("single");
      if (event.delivery?.event === "delivery_changes_requested")
        await writeFile(join(task.worktree!, artifact), "Verified artifact — revised\n");
      const source = await dataOf<{ id: string; phase: string }>(call("run_check", { name: "Read source", command: testCommand }));
      expect(source.phase).toBe("source");
      await call("prepare_delivery", integrationInput);
      const candidate = await dataOf<{ phase: string; id: string }>(call("run_check", { name: "Read candidate", command: testCommand }));
      expect(candidate.phase).toBe("candidate");
      const material = await dataOf<{ materialId: string }>(call("register_delivery_material", { path: artifact }));
      const draft = { summary: "Read the verified artifact", usage: `Open ${artifact}`, limitations: [], unverified: [] };
      const run = web ? await captureRun("candidate") : undefined;
      await expect(call("submit_delivery", { ...draft, evidence: [
        { kind: "test", checkRef: source.id, title: "Wrong phase", description: "Should not be accepted" },
        { kind: "test", checkRef: candidate.id, title: "Candidate", description: "Valid evidence" }, ...(run ? [run] : []),
      ] })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE", message: expect.stringContaining("candidate") });
      expect(store.currentDelivery(task.id)?.version).toBeFalsy();
      await call("submit_delivery", { ...draft, evidence: [{ kind: "document", materialRef: material.materialId,
        title: "Verified file", description: "Contents of the actual candidate" }, ...(run ? [run] : [])] });
      return "";
    });
    runtime = new Runtime(config, store, controlled.factory);
  };
  const close = async () => { await runtime.close(); store.close(); };
  open();
  cleanup.push(close);
  const task = await runtime!.engineering.prepare(store!.insertTask(taskFixture(store!, { status: "paused", implementationStarted: false,
    verification: web ? "web" : "non_application", deliveryPolicy: { evidenceRequired: true, approval } })), new AbortController().signal);
  await writeFixturePlan(task.changeRoot!);
  await writeFile(join(task.changeRoot!, ".openspec.yaml"), "schema: spec-driven\n");
  const capability = join(task.changeRoot!, "specs", "artifact");
  await mkdir(capability, { recursive: true });
  await writeFile(join(capability, "spec.md"), "## ADDED Requirements\n\n### Requirement: Provide an artifact\nThe file SHALL exist.\n\n#### Scenario: Open the artifact\n- **WHEN** the user opens the file\n- **THEN** the artifact is available\n");
  await writeFile(join(task.changeRoot!, "tasks.md"), "# Tasks\n\n- [x] Verify the artifact\n");
  await writeFile(join(task.worktree!, artifact), "Verified artifact\n");
  if (web) await writeFile(join(task.worktree!, "app.cjs"), app);
  await runtime!.engineering.refresh(task.id);
  return { task, project, base, get runtime() { return runtime; }, get store() { return store; }, get controlled() { return controlled; },
    restart: async () => { await close(); open(); }, assertPhaseSeparation: () => expect(candidateCheckRejected).toBe(true),
    waitStatus: async (status: string) => waitFor(() => {
      const value = store.task(task.id);
      if (value.status === "failed" && status !== "failed") throw new Error(value.pauseReason ?? value.phase);
      return value.status === status && !runtime.scope(task.id).job;
    }, 20_000),
  };
}

it("completes default automatic delivery only after protected apply, sync and independent checks", async () => {
  const f = await createFixture("auto");
  await f.runtime.resume(f.task.id);
  await f.waitStatus("completed");
  f.assertPhaseSeparation();
  const task = f.store.task(f.task.id), result = task.result!;
  expect(task.implementationStarted).toBe(true);
  expect(f.store.strategy(task.id, task.goalRevision)?.executionStrategy).toBe("single");
  expect(f.store.workItemOutcomes(task.id, task.goalRevision)).toEqual([]);
  expect(result).toMatchObject({ kind: "materials", deliveryRevision: 1 });
  expect(result.mergeSha).not.toBe(f.base);
  expect(await git(f.project, "rev-parse", "HEAD")).toBe(result.mergeSha);
  expect(await readFile(join(f.project, artifact), "utf8")).toBe("Verified artifact\n");
  expect(f.store.checks(f.task.id).map(({ phase, codeSha }) => [phase, codeSha])).toEqual([
    ["source", expect.not.stringMatching(result.mergeSha)], ["candidate", result.mergeSha], ["integrated", result.mergeSha],
  ]);
  expect(f.store.pendingMainActions()).toHaveLength(0);
  expect((await f.runtime.deliveryDetail(f.task.id, 1)).version).toMatchObject({ phase: "completed", evidenceCount: 2,
    decision: { source: "policy" }, synchronization: { syncedAt: expect.any(String) } });
}, 35_000);

it("preserves pending review across SQLite restart; awaits latest checks, originally bound user feedback and only one explicit decision", async () => {
  let cancelled = false;
  const f = await createFixture("human", async (input, text, signal) => {
    const request = JSON.parse(text);
    if (request.userRequest === "Hold this request") {
      await new Promise<void>(resolve => signal.addEventListener("abort", () => { cancelled = true; resolve(); }, { once: true }));
      return "";
    }
    if (request.userRequest === "Verify with a temporary worker") {
      const result = await dataOf<{ accepted: boolean }>(invoke(input, "delegate_worker", {
        objective: "Verify the candidate file", name: "Review helper", assignment: "Read artifact.txt without writing", thinkingLevel: "low",
      }, signal));
      expect(result.accepted).toBe(true);
      return "Review helper inspected the file.";
    }
    if (request.userRequest === "Please change the artifact") {
      await expect(invoke(input, "task_chat_feedback", { userMessageId: "forged" }, signal)).rejects.toMatchObject({ code: "DELIVERY_CHANGED" });
      await invoke(input, "task_chat_feedback", { userMessageId: request.userMessageId }, signal);
      return "";
    }
    const isFailure = request.userRequest === "Fail the latest test";
    const check = await dataOf<{ id: string }>(invoke(input, "run_check", { name: "Requested latest test", command: isFailure ? "exit 1" : testCommand }, signal));
    await invoke(input, "submit_delivery", { evidence: [{ kind: "test", checkRef: check.id,
      title: "Requested result", description: "Executed on this candidate version" }] }, signal);
    return "This answer does not approve anything";
  });
  const { task } = f;
  await f.runtime.resume(task.id);
  await f.waitStatus("pending_review");
  const before = await f.runtime.deliveryDetail(task.id, 1);
  expect(before.review?.canApprove).toBe(true);
  expect(await git(f.project, "rev-parse", "HEAD")).toBe(f.base);
  expect(f.store.task(task.id)).toMatchObject({ mergeSha: null, elapsed: { runningSince: null } });
  expect(f.store.pendingMainActions()).toHaveLength(1);
  const session = f.store.sessions().find(item => item.taskId === task.id)!;
  const initialReviewId = before.version.attentionMessageId;
  await f.restart();
  expect(f.store.sessions().find(item => item.taskId === task.id)?.id).toBe(session.id);
  expect(f.controlled.runs).toHaveLength(0);
  const evidence = await f.runtime.readDeliveryEvidence(task.id, 1, before.version.evidence[0]!.id);
  expect(evidence.bytes.toString()).toBe("Verified artifact\n");
  f.runtime.deliveryRequest(task.id, 1, { kind: "message", content: "Hold this request" });
  await waitFor(() => f.controlled.runs.length === 1);
  await expect(f.runtime.deliveryDecision(task.id, 1, { decision: "approve" }, () => {})).rejects.toMatchObject({ code: "DELIVERY_BUSY" });
  await f.runtime.stopSession(session.id);
  await waitFor(() => !f.runtime.snapshot().busySessionIds.includes(session.id));
  expect(cancelled).toBe(true);
  await f.runtime.send(session.id, "Verify with a temporary worker");
  await waitFor(() => f.controlled.runs.some(run => run.input.role === "worker") && !f.runtime.snapshot().busySessionIds.includes(session.id));
  expect(f.runtime.scope(task.id).workerJobs.size).toBe(0);
  expect(f.store.task(task.id).status).toBe("pending_review");
  await f.runtime.send(session.id, "Fail the latest test");
  await waitFor(() => f.runtime.deliveryList(task.id).versions[0]?.evidenceCount === 2 && !f.runtime.snapshot().busySessionIds.includes(session.id));
  expect((await f.runtime.deliveryDetail(task.id, 1)).review?.canApprove).toBe(false);
  await expect(f.runtime.deliveryDecision(task.id, 1, { decision: "approve" }, () => {})).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
  await f.runtime.send(session.id, "Please change the artifact");
  await waitFor(() => f.runtime.deliveryList(task.id).currentRevision === 2 && f.store.task(task.id).status === "pending_review" && !f.runtime.scope(task.id).job);
  expect(await git(f.project, "rev-parse", "HEAD")).toBe(f.base);
  expect((await f.runtime.deliveryDetail(task.id, 1)).version).toMatchObject({ phase: "changes_requested", attentionMessageId: initialReviewId,
    decision: { source: "task_chat", feedback: "Please change the artifact" } });
  expect(f.store.pendingMainActions()).toHaveLength(1);
  await expect(f.runtime.deliveryDecision(task.id, 1, { decision: "approve" }, () => {})).rejects.toMatchObject({ code: "DELIVERY_CHANGED" });
  await expect(f.runtime.deliveryDecision(task.id, 2, { decision: "approve" }, () => { throw new AppError(403, "INVALID_TOKEN", "expired"); })).rejects.toMatchObject({ code: "INVALID_TOKEN" });
  const decisions = await Promise.allSettled([
    f.runtime.deliveryDecision(task.id, 2, { decision: "approve" }, () => {}),
    f.runtime.deliveryDecision(task.id, 2, { decision: "request_changes", feedback: "conflicting request" }, () => {}),
  ]);
  expect(decisions.map(item => item.status)).toEqual(["fulfilled", "rejected"]);
  await f.waitStatus("completed");
  f.assertPhaseSeparation();
  expect(await readFile(join(f.project, artifact), "utf8")).toBe("Verified artifact — revised\n");
  expect((await f.runtime.deliveryDetail(task.id, 2)).version).toMatchObject({ phase: "completed", decision: { source: "workbench" } });
}, 50_000);

it("keeps candidate and official Web instances separate, with a real runtime and browser behavior after restart", async () => {
  const f = await createFixture("human", async (input, text, signal) => {
    expect(JSON.parse(text)).toMatchObject({ event: "delivery_review_request", kind: "run" });
    const start = await dataOf<{ instanceId: string }>(invoke(input, "start_preview", { command: previewCommand }, signal));
    const report = await dataOf<CheckReceipt>(invoke(input, "browser_check", { name: "Recheck after restart", steps }, signal));
    expect(report).toMatchObject({ phase: "candidate", exitCode: 0, instanceId: start.instanceId });
    await invoke(input, "submit_delivery", { evidence: [
      { kind: "run", instanceId: start.instanceId, checkRef: report.id, title: "Rerun", description: "Verified after restarting" },
      { kind: "screenshot", checkRef: report.id, title: "Actual screenshot", description: "Captured by the browser after restart" },
    ] }, signal);
    return "";
  }, true);
  await f.runtime.resume(f.task.id);
  await f.waitStatus("pending_review");
  const record = await f.runtime.deliveryDetail(f.task.id, 1);
  const run = record.version.evidence.find(item => item.kind === "run");
  if (run?.kind !== "run" || !run.url) throw new Error("Missing real candidate URL");
  expect((await fetch(run.url)).ok).toBe(true);
  await f.restart();
  const stopped = await f.runtime.deliveryDetail(f.task.id, 1);
  expect(stopped.review?.canApprove).toBe(false);
  expect(stopped.version.evidence.find(item => item.kind === "run")).toMatchObject({ instanceId: run.instanceId, url: null });
  f.runtime.deliveryRequest(f.task.id, 1, { kind: "run" });
  const session = f.store.sessions().find(item => item.taskId === f.task.id)!;
  await waitFor(() => f.runtime.deliveryList(f.task.id).versions[0]?.evidenceCount === 4 && !f.runtime.snapshot().busySessionIds.includes(session.id), 20_000);
  const rerun = await f.runtime.deliveryDetail(f.task.id, 1);
  expect(rerun.review?.canApprove).toBe(true);
  const screenshot = rerun.version.evidence.find(item => item.kind === "screenshot")!;
  const file = await f.runtime.readDeliveryEvidence(f.task.id, 1, screenshot.id);
  expect(file.headers["content-type"]).toBe("image/png");
  expect(file.bytes.byteLength).toBeGreaterThan(100);
  expect(await git(f.project, "rev-parse", "HEAD")).toBe(f.base);
  await f.runtime.deliveryDecision(f.task.id, 1, { decision: "approve" }, () => {});
  await f.waitStatus("completed");
  const task = f.store.task(f.task.id);
  expect(task.result).toMatchObject({ kind: "web", previewStatus: "running" });
  expect(await (await fetch(task.result!.url!)).text()).toContain("Delivery check");
  const official = await f.runtime.deliveryDetail(f.task.id, 1);
  expect(official.version.evidence.filter(evidence => evidence.kind === "run").map(run => [run.phase, !!run.url]))
    .toEqual([["candidate", false], ["candidate", false], ["integrated", true]]);
  await f.runtime.previews.stop(f.task.id);
  expect(f.store.task(f.task.id).result?.previewStatus).toBe("stopped");
}, 65_000);

it("invalidates a stale human candidate without inheriting approval when the target advances", async () => {
  const f = await createFixture("human");
  await f.runtime.resume(f.task.id);
  await f.waitStatus("pending_review");
  await writeFile(join(f.project, "independent.txt"), "A later main change\n");
  await git(f.project, "add", "independent.txt");
  await git(f.project, "-c", "user.name=PiDone Test", "-c", "user.email=test@localhost", "commit", "-m", "Advance target");
  const head = await git(f.project, "rev-parse", "HEAD");
  await expect(f.runtime.deliveryDecision(f.task.id, 1, { decision: "approve" }, () => {})).rejects.toMatchObject({ code: "TARGET_CHANGED" });
  expect(f.store.task(f.task.id)).toMatchObject({ status: "paused", mergeSha: null });
  expect((await f.runtime.deliveryDetail(f.task.id, 1)).version).toMatchObject({ phase: "invalidated", decision: null });
  await f.runtime.resume(f.task.id);
  await f.waitStatus("pending_review");
  expect(f.runtime.deliveryList(f.task.id).currentRevision).toBe(2);
  expect((await f.runtime.deliveryDetail(f.task.id, 2)).version.decision).toBeNull();
  expect(await git(f.project, "rev-parse", "HEAD")).toBe(head);
}, 45_000);

it("after a lost Git result, resumes a persisted intent by observing the existing write rather than applying twice", async () => {
  const f = await createFixture("human");
  await f.runtime.resume(f.task.id);
  await f.waitStatus("pending_review");
  const original = f.runtime.engineering.applyPreparedDelivery.bind(f.runtime.engineering);
  const lost = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery").mockImplementation(async (...args) => {
    const observed = await original(...args);
    expect(observed.status).toBe("applied");
    throw new Error("Lost write response");
  });
  await f.runtime.deliveryDecision(f.task.id, 1, { decision: "approve" }, () => {});
  await f.waitStatus("failed");
  expect(lost).toHaveBeenCalledTimes(1);
  const head = await git(f.project, "rev-parse", "HEAD");
  expect(head).not.toBe(f.base);
  expect(f.store.task(f.task.id).mergeSha).toBeNull();
  expect((await f.runtime.deliveryDetail(f.task.id, 1)).version.application).toMatchObject({ status: "unknown" });
  await f.restart();
  const replay = vi.spyOn(f.runtime.engineering, "applyPreparedDelivery");
  await f.runtime.resume(f.task.id);
  await f.waitStatus("completed");
  expect(replay).not.toHaveBeenCalled();
  expect(await git(f.project, "rev-parse", "HEAD")).toBe(head);
  expect((await f.runtime.deliveryDetail(f.task.id, 1)).version).toMatchObject({ application: { status: "applied", mergeSha: head }, phase: "completed" });
}, 45_000);
