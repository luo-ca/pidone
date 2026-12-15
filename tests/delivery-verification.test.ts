import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { BrowserStep } from "../src/shared/contracts.js";
import { DeliveryEvidenceFiles, evidenceFingerprint, type DeliveryEvidenceCheck, type DeliveryEvidenceTarget } from "../src/server/delivery-evidence.js";
import { DeliveryVerifier, projectDeliveryVerification, type DeliveryVerificationContext, type DeliveryVerificationSnapshot } from "../src/server/delivery-verification.js";
import { CommandRunner } from "../src/server/engineering.js";
import { Previews } from "../src/server/preview.js";
import { AppError, Store } from "../src/server/store.js";
import { exec, taskFixture, tempDir } from "./helpers.js";

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
});
const steps: BrowserStep[] = [
  { action: "click", selector: "button" }, { action: "text", selector: "button", value: "Clicked" },
];
const command = "node check.cjs";
const app = "node app.cjs";
const title = "Actual result", description = "Measured in this checkout";

async function setup() {
  const root = await tempDir(), cwd = join(root, "isolated-worktree");
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(cwd);
  const git = async (...args: string[]) => (await exec("git", args, { cwd })).stdout.trim();
  await git("init", "--initial-branch=main");
  await writeFile(join(cwd, "report.txt"), "verified report\n");
  await writeFile(join(cwd, "check.cjs"), `const fs = require('node:fs');
const output = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
const report = fs.readFileSync('report.txt', 'utf8').trim();
require('node:assert/strict').equal(report, 'verified report');
if (output) fs.writeFileSync(require('node:path').join(output, 'actual.txt'), report);
console.log(report);
`);
  await writeFile(join(cwd, "app.cjs"), `let unavailable = false;
require('node:http').createServer((q, r) => {
if (q.url === '/_unavailable') { unavailable = true; return r.end(); }
if (unavailable) { r.statusCode = 503; return r.end(); }
r.setHeader('Content-Type', 'text/html');
r.end("<button onclick=\\"this.textContent='Clicked'\\">Actual product</button>");
}).listen(process.env.PORT, process.env.HOST);
`);
  await git("add", ".");
  await git("-c", "user.name=Verification Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", "commit", "-m", "Fixture");
  const store = new Store(join(root, "project.sqlite"));
  const runner = new CommandRunner(store);
  const previews = new Previews(store, root);
  cleanup.push(async () => { try { await Promise.all([previews.close(), runner.close()]); } finally { store.close(); } });
  const task = store.insertTask(taskFixture(store, { worktree: cwd, baseBranch: "main", status: "running" }));
  const sha = await git("rev-parse", "HEAD");
  const record = store.savePreparedDelivery({ taskId: task.id, baseBranch: "main", sourceWorktree: cwd,
    sourceFingerprint: "fixture-only", repository: { root: cwd, gitDir: join(cwd, ".git"), commonDir: join(cwd, ".git"), fingerprint: "fixture-only" },
    integration: { goalRevision: task.goalRevision, verifiedSha: sha, sourceSha: sha,
      candidate: { targetSha: sha, mergeSha: sha } }, locator: "test-candidate" }, store.deliveryControlRevision(task.id));
  const scope: DeliveryEvidenceTarget = { taskId: task.id, goalRevision: task.goalRevision, codeSha: sha,
    phase: "candidate", candidateId: record.candidateId, deliveryRevision: record.revision };
  const signal = new AbortController().signal;
  const control = store.deliveryControlRevision(task.id);
  const context: DeliveryVerificationContext<DeliveryEvidenceTarget> = { scope, cwd, signal, async guard() {
    if (await git("rev-parse", "HEAD") !== scope.codeSha || await git("status", "--porcelain") ||
        store.task(task.id).goalRevision !== scope.goalRevision || store.deliveryControlRevision(task.id) !== control ||
        store.currentDelivery(task.id)?.candidateId !== scope.candidateId)
      throw new AppError(409, "CHECK_INPUT_CHANGED", "Worktree or operation changed");
  } };
  const files = new DeliveryEvidenceFiles(root, { check: (id, ref) => store.deliveryCheck(id, ref),
    material: (scope, ref) => store.deliveryMaterial(scope, ref), reachable: (...args) => previews.reachable(...args) });
  const verifier = new DeliveryVerifier(runner, previews, files);
  const callbacks = { writeCheck: (check: DeliveryEvidenceCheck) => store.check(check, control),
    writeMaterial: (material: Parameters<Store["registerDeliveryMaterial"]>[0]) => store.registerDeliveryMaterial(material, control) };
  function read(batch: Pick<DeliveryVerificationSnapshot, "evidence" | "provenance">): DeliveryVerificationSnapshot {
    return { ...batch, checks: store.checks(task.id).map(check => store.deliveryCheck(task.id, check.id)!) };
  }
  return { root, cwd, git, store, runner, previews, task, scope, context, files, verifier, callbacks, read };
}

it("runs the formal command with actor and cwd, registers actual command output, and requires readable materials", async () => {
  const { cwd, context, scope, task, store, callbacks, verifier, files, read } = await setup();
  const actor = { id: "lead-1", sessionId: task.originMainSessionId, role: "taskLead", model: "fixture" } as const;
  const source: DeliveryVerificationContext = { ...context, scope: { ...scope, phase: "source", candidateId: null, deliveryRevision: null } };
  const sourceResult = await verifier.runCheck(source, { name: "source", command }, callbacks);
  expect(sourceResult.check).toMatchObject({ codeSha: scope.codeSha, phase: "source", exitCode: 0 });
  expect(sourceResult.check.candidateId).toBeUndefined();
  expect(projectDeliveryVerification(scope, "non_application", read({ evidence: [], provenance: {} }))).toMatchObject({ missing: "test" });
  await expect(verifier.runCheck(source, { name: "bad source output", command, outputs: ["actual.txt"] }, callbacks))
    .rejects.toMatchObject({ code: "DELIVERY_OUTPUT_PHASE" });

  const { check, materials } = await verifier.runCheck({ ...context, actor }, { name: "verify report", command, outputs: ["actual.txt"] }, callbacks);
  expect(check).toMatchObject({ ...scope, kind: "test", output: "verified report", exitCode: 0 });
  expect(store.eventList(task.id)).toEqual(expect.arrayContaining([expect.objectContaining({ actorId: actor.id, summary: `$ ${command}` })]));
  expect(materials).toMatchObject([{ scope, source: { kind: "command", checkRef: check.id } }]);
  await expect(access(join(cwd, "actual.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  const batch = await files.freeze(scope, [{ kind: "document", title, description, materialRef: materials[0]!.id }], { signal: context.signal });
  expect(batch.evidence[0]).toMatchObject({ kind: "document", material: { view: "document", available: true } });
  await expect(verifier.requirePassed(context, "non_application", () => read(batch))).resolves.toEqual({ ready: true, kind: "materials", checks: [check.id] });
  await expect(verifier.requirePassed(context, undefined, () => read(batch))).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
  expect(projectDeliveryVerification(scope, "non_application", read({ evidence: batch.evidence, provenance: {} }))).toMatchObject({ missing: "materials" });

  const commandBatch = await files.freeze(scope, [{ kind: "command", title, description, checkRef: check.id }], { signal: context.signal });
  await expect(verifier.requirePassed(context, "non_application", () => read(commandBatch))).resolves.toMatchObject({ kind: "materials" });
  const failure = await verifier.runCheck(context, { name: "new failure", command: 'node -e "process.exit(1)"' }, callbacks);
  expect(failure.check.exitCode).toBe(1);
  expect(projectDeliveryVerification(scope, "non_application", read(commandBatch))).toMatchObject({ missing: "test" });
  const retest = await verifier.runCheck(context, { name: "retest", command }, callbacks);
  await expect(verifier.requirePassed(context, "non_application", () => read(batch))).resolves.toMatchObject({ checks: [retest.check.id] });
  await batch.discard();
  await expect(verifier.requirePassed(context, "non_application", () => read(batch))).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
});

it("refuses dirty or late formal results and does not checkpoint phase worktrees", async () => {
  const { cwd, git, scope, store, task, runner, context, callbacks, verifier } = await setup();
  const run = vi.spyOn(runner, "run");
  await writeFile(join(cwd, "untracked.txt"), "already dirty");
  await expect(verifier.runCheck(context, { name: "must not run", command }, callbacks)).rejects.toMatchObject({ code: "CHECK_INPUT_CHANGED" });
  expect(run).not.toHaveBeenCalled();
  await rm(join(cwd, "untracked.txt"));

  await expect(verifier.runCheck(context, { name: "dirties", command: `node -e "require('fs').writeFileSync('report.txt','changed')"` }, callbacks))
    .rejects.toMatchObject({ code: "CHECK_INPUT_CHANGED" });
  expect(await git("rev-parse", "HEAD")).toBe(scope.codeSha);
  expect(await git("status", "--porcelain")).toContain("report.txt");
  await git("restore", "report.txt");
  const abort = new AbortController();
  const realRun = runner.run.bind(runner);
  run.mockImplementationOnce(async (...args) => {
    const result = await realRun(...args);
    abort.abort();
    return result;
  });
  await expect(verifier.runCheck({ ...context, signal: abort.signal }, { name: "late", command }, callbacks)).rejects.toMatchObject({ name: "AbortError" });
  expect(store.checks(task.id)).toEqual([]);
});

it("probes an actual preview and binds real browser results to the current instance; a new failure wins", async () => {
  const { root, task, previews, scope, context, verifier, files, callbacks, read } = await setup();
  const { check: test } = await verifier.runCheck(context, { name: "test", command }, callbacks);
  const first = await verifier.startPreview(context, task, app);
  const browser = await verifier.browserCheck(context, { name: "first", steps, instanceId: first.instanceId }, callbacks);
  const png = await readFile(join(root, "reports", task.id, `${browser.id}.png`));
  expect(browser).toMatchObject({ ...scope, instanceId: first.instanceId, exitCode: 0, browserReport: {
    screenshot: evidenceFingerprint(png), results: ["click: button ✓", "text: button ✓"],
  } });
  const batch = await files.freeze(scope, [{ kind: "screenshot", title, description, checkRef: browser.id }], { signal: context.signal });
  const snapshot = () => read(batch);
  await expect(verifier.requirePassed(context, "web", snapshot)).resolves.toEqual({ ready: true, kind: "web", url: first.url, checks: [test.id, browser.id], instanceId: first.instanceId });
  await previews.stop(task.id, first.instanceId);
  await expect(verifier.requirePassed(context, "web", snapshot)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
  const second = await verifier.startPreview(context, task, app);
  expect(projectDeliveryVerification(scope, "web", snapshot(), previews.get(task.id))).toMatchObject({ missing: "preview" });
  await expect(verifier.browserCheck(context, { name: "late", steps, instanceId: first.instanceId }, callbacks))
    .rejects.toMatchObject({ code: "PREVIEW_STALE" });
  const failed = await verifier.browserCheck(context, { name: "new failure", steps: [{ action: "visible", selector: "not[valid" }], instanceId: second.instanceId }, callbacks);
  expect(failed).toMatchObject({ exitCode: 1, instanceId: second.instanceId });
  expect(failed.browserReport).toBeUndefined();
  expect(projectDeliveryVerification(scope, "web", snapshot(), previews.get(task.id))).toMatchObject({ missing: "browser" });
  const retest = await verifier.browserCheck(context, { name: "retest", steps, instanceId: second.instanceId }, callbacks);
  await expect(verifier.requirePassed(context, "web", snapshot)).resolves.toMatchObject({ checks: [test.id, retest.id], url: second.url });

  // A newer record from a different version never invalidates or substitutes for this version.
  const wrongVersion = { ...failed, candidateId: "different", deliveryRevision: scope.deliveryRevision + 1 };
  expect(projectDeliveryVerification(scope, "web", { ...snapshot(), checks: [...snapshot().checks, wrongVersion] }, previews.get(task.id)))
    .toMatchObject({ ready: true, checks: [test.id, retest.id] });
  await fetch(`${second.url}/_unavailable`).then(response => response.body?.cancel());
  expect(projectDeliveryVerification(scope, "web", snapshot(), previews.get(task.id))).toMatchObject({ ready: true });
  await expect(verifier.requirePassed(context, "web", snapshot)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
}, 25_000);

it("requires a separate real browser run and test after integration of the identical SHA", async () => {
  const { task, store, previews, scope, context, verifier, files, callbacks, read } = await setup();
  const { check: test } = await verifier.runCheck(context, { name: "candidate test", command }, callbacks);
  const candidateRun = await verifier.startPreview(context, task, app);
  await verifier.browserCheck(context, { name: "candidate browser", steps, instanceId: candidateRun.instanceId }, callbacks);
  const batch = await files.freeze(scope, [{ kind: "test", title, description, checkRef: test.id }], { signal: context.signal });
  const snapshot = () => read(batch);
  await expect(verifier.requirePassed(context, "web", snapshot)).resolves.toMatchObject({ kind: "web" });
  // Store-only transition fixture: exercising protected Git application is a downstream check.
  const control = store.deliveryControlRevision(task.id);
  store.submitDelivery(task.id, scope.deliveryRevision, control, { ...batch, summary: title, usage: description, limitations: [], unverified: [] });
  const intent = store.beginDeliveryApplication(task.id, scope.deliveryRevision, control);
  store.recordDeliveryApplied(task.id, scope.deliveryRevision, control, intent.id, scope.codeSha);
  store.recordDeliverySynchronized(task.id, scope.deliveryRevision, control, scope.codeSha);
  const integrated: DeliveryVerificationContext<DeliveryEvidenceTarget> = { ...context, scope: { ...scope, phase: "integrated" } };
  const formalRun = await verifier.startPreview(integrated, store.task(task.id), app);
  expect(formalRun).toMatchObject({ codeSha: candidateRun.codeSha, phase: "integrated" });
  expect(formalRun.instanceId).not.toBe(candidateRun.instanceId);
  expect(projectDeliveryVerification(integrated.scope, "web", snapshot(), previews.get(task.id))).toMatchObject({ missing: "test" });
  const { check: formalTest } = await verifier.runCheck(integrated, { name: "formal test", command }, callbacks);
  expect(projectDeliveryVerification(integrated.scope, "web", snapshot(), previews.get(task.id))).toMatchObject({ missing: "browser" });
  const formalBrowser = await verifier.browserCheck(integrated, { name: "formal browser", steps, instanceId: formalRun.instanceId }, callbacks);
  await expect(verifier.requirePassed(integrated, "web", snapshot)).resolves.toMatchObject({ checks: [formalTest.id, formalBrowser.id], url: formalRun.url });
  await expect(verifier.requirePassed(integrated, "non_application", snapshot)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
}, 25_000);

it("re-reads required checks after asynchronous liveness, rejecting a late failure or changed workspace", async () => {
  const { cwd, task, previews, context, verifier, files, callbacks, read } = await setup();
  const { check: test } = await verifier.runCheck(context, { name: "test", command }, callbacks);
  const run = await verifier.startPreview(context, task, app);
  const good = await verifier.browserCheck(context, { name: "browser", steps, instanceId: run.instanceId }, callbacks);
  const batch = await files.freeze(context.scope, [{ kind: "test", title, description, checkRef: test.id }], { signal: context.signal });
  const readLatest = () => read(batch);
  const probe = previews.reachable.bind(previews);
  const mocked = vi.spyOn(previews, "reachable").mockImplementationOnce(async (...args) => {
    const online = await probe(...args);
    callbacks.writeCheck({ ...good, id: "late-failed", exitCode: 1, browserReport: undefined });
    return online;
  });
  const commit = vi.fn();
  await expect(verifier.withPassed(context, "web", readLatest, commit)).rejects.toMatchObject({ code: "DELIVERY_NOT_READY" });
  expect(commit).not.toHaveBeenCalled();
  expect(mocked).toHaveBeenCalledOnce();

  await verifier.browserCheck(context, { name: "try again", steps, instanceId: run.instanceId }, callbacks);
  mocked.mockImplementationOnce(async (...args) => {
    const online = await probe(...args);
    await writeFile(join(cwd, "report.txt"), "new contents");
    return online;
  });
  await expect(verifier.requirePassed(context, "web", readLatest)).rejects.toMatchObject({ code: "CHECK_INPUT_CHANGED" });
}, 25_000);

it("does not record a successful late browser report after the real instance has been replaced", async () => {
  const { task, store, previews, context, verifier, callbacks } = await setup();
  const run = await verifier.startPreview(context, task, app);
  const actualVerify = previews.verify.bind(previews);
  vi.spyOn(previews, "verify").mockImplementationOnce(async (...args) => {
    const result = await actualVerify(...args);
    await verifier.startPreview(context, task, app);
    return result;
  });
  await expect(verifier.browserCheck(context, { name: "late result", steps, instanceId: run.instanceId }, callbacks))
    .rejects.toMatchObject({ code: "PREVIEW_STALE" });
  expect(store.checks(task.id)).toEqual([]);
}, 15_000);
