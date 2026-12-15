import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Store, newId, now } from "../src/server/store.js";
import type { DeliveryEvidenceBatch } from "../src/server/delivery-store.js";
import type { DeliveryEvidenceCheck, DeliveryEvidenceTarget, RegisteredDeliveryMaterial } from "../src/server/delivery-evidence.js";
import type { PreparedDelivery } from "../src/server/engineering.js";
import type { Delivery } from "../src/shared/delivery.js";
import { taskFixture } from "./helpers.js";

const mergeSha = "a".repeat(40);
const verifiedSha = "b".repeat(40);
const sourceSha = "c".repeat(40);
const targetSha = "d".repeat(40);
const stores = new Set<Store>();
const directories: string[] = [];
function open(path = ":memory:", clock?: ConstructorParameters<typeof Store>[1]) {
  const store = new Store(path, clock);
  stores.add(store);
  return store;
}
function close(store: Store) { stores.delete(store); store.close(); }
function databasePath() {
  const dir = mkdtempSync(join(tmpdir(), "pidone-delivery-store-"));
  directories.push(dir);
  return join(dir, "project.sqlite");
}
afterEach(() => {
  for (const store of stores) close(store);
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function taskWithDelivery(store: Store, approval: "human" | "auto" = "human", verification: "non_application" | "web" = "non_application") {
  const task = store.insertTask(taskFixture(store, {
    status: "queued", verification, deliveryPolicy: { evidenceRequired: true, approval },
    worktree: "/private/source", baseBranch: "main", elapsed: { state: "not-started", revision: 0 },
  }));
  store.createSession(task.title, task.id);
  store.patchTask(task.id, { status: "running" });
  return task;
}
function prepare(store: Store, taskId: string, locator = newId("internal")) {
  const task = store.task(taskId);
  const prepared: PreparedDelivery = {
    taskId, baseBranch: task.baseBranch!, sourceWorktree: task.worktree!, sourceFingerprint: "private-source-fingerprint",
    repository: { root: "/private/project", gitDir: "/private/worktree/.git", commonDir: "/private/git", fingerprint: "private-fingerprint" },
    integration: { goalRevision: task.goalRevision, verifiedSha, sourceSha, candidate: { targetSha, mergeSha, archiveName: "archive" } }, locator,
  };
  const record = store.savePreparedDelivery(prepared, store.deliveryControlRevision(taskId));
  return record;
}
function evidenceScope(record: ReturnType<typeof prepare>, phase: "candidate" | "integrated" = "candidate"): DeliveryEvidenceTarget {
  return { taskId: record.prepared.taskId, goalRevision: record.prepared.integration.goalRevision,
    codeSha: record.prepared.integration.candidate.mergeSha, phase, candidateId: record.candidateId, deliveryRevision: record.revision };
}
function recordCheck(store: Store, scope: DeliveryEvidenceTarget, name = "formal-test", overrides: Partial<DeliveryEvidenceCheck> = {}) {
  const check = { ...scope, id: newId("check"), name, kind: "test" as const, command: "pnpm test",
    exitCode: 0, output: "private body marker", createdAt: "2026-12-01T00:00:00Z", ...overrides };
  return store.check(check, store.deliveryControlRevision(scope.taskId));
}
function batch(check: DeliveryEvidenceCheck, scope: DeliveryEvidenceTarget): DeliveryEvidenceBatch {
  const id = newId("evidence");
  return { evidence: [{ id, kind: "test", title: "Test", description: "Verifies report", phase: scope.phase,
    createdAt: check.createdAt, check: { checkRef: check.id, command: check.command, exitCode: check.exitCode, output: check.output, truncated: false } }],
    provenance: { [id]: { scope, checkRef: check.id } } };
}
const contents = { summary: "A real report", usage: "Open the report", limitations: ["Limited to English"], unverified: ["Large files"] };
function submit(store: Store, record: ReturnType<typeof prepare>) {
  const scope = evidenceScope(record);
  const check = recordCheck(store, scope);
  return store.submitDelivery(scope.taskId, record.revision, store.deliveryControlRevision(scope.taskId), { ...contents, ...batch(check, scope) });
}
const approve = { decision: "approve", source: "workbench" } as const;
const changes = { decision: "request_changes", source: "workbench", feedback: "  Correct the report. " } as const;
const legacyResult: Delivery = { summary: "legacy", commitSha: "old", mergeSha: "old", checks: ["old-test"],
  url: "http://127.0.0.1:4242", previewStatus: "stopped", deliveredAt: now() };

it("reopens and idempotently upgrades legacy and current SQLite databases without creating historical reviews", () => {
  const path = databasePath();
  const old = open(path);
  const legacy = old.insertTask(taskFixture(old, { status: "completed", result: legacyResult }));
  old.raw.exec(`DROP TABLE delivery_materials; DROP TABLE task_deliveries;
    ALTER TABLE tasks DROP COLUMN deliveryPolicy; ALTER TABLE tasks DROP COLUMN verification;
    ALTER TABLE tasks DROP COLUMN deliveryControlRevision; ALTER TABLE messages DROP COLUMN reviewAttention;
    ALTER TABLE checks DROP COLUMN phase; ALTER TABLE checks DROP COLUMN candidateId; ALTER TABLE checks DROP COLUMN deliveryRevision;
    ALTER TABLE checks DROP COLUMN instanceId; ALTER TABLE checks DROP COLUMN browserReport; ALTER TABLE checks DROP COLUMN outputTruncated;`);
  close(old);
  const store = open(path);
  expect(store.task(legacy.id)).toMatchObject({ result: legacyResult, deliveryPolicy: { evidenceRequired: true, approval: "auto" }, verification: "web" });
  expect(store.deliveryList(legacy.id)).toEqual({ currentRevision: null, versions: [] });
  expect(store.pendingMainActions()).toEqual([]);
  const task = taskWithDelivery(store);
  const record = prepare(store, task.id);
  const session = store.sessions().find(session => session.taskId === task.id)!;
  const message = store.message(session.id, "user", "Original Task conversation");
  const submitted = submit(store, record);
  expect(store.eventList(task.id)).toContainEqual(expect.objectContaining({
    kind: "message", role: "main", sessionId: task.originMainSessionId,
    data: expect.objectContaining({ message: expect.objectContaining({ id: submitted.attentionMessageId,
      reviewAttention: expect.objectContaining({ taskId: task.id, revision: submitted.revision }) }) }),
  }));
  close(store);
  for (let instance = 0; instance < 2; instance++) {
    const reopened = open(path);
    const before = reopened.lastSeq;
    reopened.markInterrupted();
    expect(reopened.lastSeq).toBe(before);
    expect(reopened.task(task.id).status).toBe("pending_review");
    expect(reopened.session(session.id).id).toBe(session.id);
    expect(reopened.messages(session.id)).toContainEqual(expect.objectContaining({ id: message.id }));
    expect(reopened.currentDelivery(task.id)).toMatchObject({ ...record, version: submitted, provenance: expect.any(Object) });
    expect(reopened.deliveryVersion(task.id, record.revision)).toEqual(submitted);
    expect(reopened.deliveryList(legacy.id).versions).toEqual([]);
    expect(reopened.pendingMainActions()).toEqual([expect.objectContaining({ id: submitted.attentionMessageId })]);
    close(reopened);
  }
});

it("rolls back the candidate submission, Main message, task event and in-memory timer anchor together", () => {
  let mono = 0;
  const store = open(":memory:", { wallNow: () => Date.parse("2026-12-01T12:00:00Z") + mono, monotonicNow: () => mono });
  const task = taskWithDelivery(store);
  const record = prepare(store, task.id);
  const scope = evidenceScope(record);
  const check = recordCheck(store, scope);
  const input = { ...contents, ...batch(check, scope) };
  const control = store.deliveryControlRevision(task.id);
  const before = store.lastSeq;
  const emitted: number[] = [];
  store.onEvent(event => emitted.push(event.seq));
  // Fail after the attention insert and the elapsed transition have run.
  store.raw.exec(`CREATE TRIGGER fail_submission BEFORE INSERT ON events
    WHEN NEW.kind = 'task' AND json_extract(NEW.data, '$.task.status') = 'pending_review'
    BEGIN SELECT RAISE(ABORT, 'submission fault'); END;`);
  mono += 1000;
  expect(() => store.submitDelivery(task.id, record.revision, control, input)).toThrow("submission fault");
  expect(store.lastSeq).toBe(before);
  expect(emitted).toEqual([]);
  expect(store.deliveryControlRevision(task.id)).toBe(control);
  expect(store.currentDelivery(task.id)?.version).toBeNull();
  expect(store.task(task.id).status).toBe("running");
  expect(store.messages(task.originMainSessionId)).toEqual([]);
  expect(store.pendingMainActions()).toEqual([]);
  store.raw.exec("DROP TRIGGER fail_submission");
  mono += 1500;
  store.submitDelivery(task.id, record.revision, control, input);
  expect(store.task(task.id).elapsed).toMatchObject({ accumulatedMs: 2500, runningSince: null, revision: 2 });
  expect(emitted).toHaveLength(2);
});

it("keeps a review and appended evidence separate from running time, pointers and public bodies", () => {
  let mono = 0;
  const store = open(":memory:", { wallNow: () => Date.parse("2026-12-01T12:00:00Z") + mono, monotonicNow: () => mono });
  const a = taskWithDelivery(store), b = taskWithDelivery(store), auto = taskWithDelivery(store, "auto");
  const question = store.askQuestion(a.originMainSessionId, "Still waiting for an answer", { kind: "text" }, { type: "attention", taskId: null });
  const proposal = { id: "PR-separate", taskId: auto.id, baseRevision: auto.goalRevision, title: "Separate scope", goal: "Read another report", criteria: ["Ok"] };
  store.publishProposal(a.originMainSessionId, "Another proposal", proposal);
  const other = store.createSession("Unrelated Main");
  const first = prepare(store, a.id), second = prepare(store, b.id), automatic = prepare(store, auto.id);
  mono += 1200;
  const one = submit(store, first), two = submit(store, second), three = submit(store, automatic);
  const stamp = store.task(a.id).elapsed;
  expect(three).toMatchObject({ phase: "authorized", decision: { source: "policy" }, attentionMessageId: null });
  expect(store.task(auto.id).status).toBe("running");
  expect(stamp).toMatchObject({ accumulatedMs: 1200, runningSince: null });
  const pending = store.pendingMainActions();
  expect(pending).toHaveLength(4);
  expect(pending.filter(item => item.reviewAttention).map(item => item.reviewAttention?.taskId).sort()).toEqual([a.id, b.id].sort());
  expect(store.session(a.originMainSessionId)).toMatchObject({ pendingQuestionId: question.id, pendingProposal: proposal });
  expect(store.messages(other.id)).toEqual([]);
  expect(store.messageCenter().history).toEqual([]);
  const control = store.deliveryControlRevision(a.id);
  mono += 60_000;
  store.checkpointElapsed();
  const scope = evidenceScope(first);
  const more = batch(recordCheck(store, scope), scope);
  const after = store.appendDeliveryEvidence(a.id, one.revision, control, more);
  expect(after.evidence).toEqual([...one.evidence, ...more.evidence]);
  expect(after.attentionMessageId).toBe(one.attentionMessageId);
  expect(store.task(a.id).elapsed).toEqual(stamp);
  expect(store.task(a.id).deliverySummary?.evidenceCount).toBe(2);
  expect(store.messageCenter().pending.find(item => item.id === one.attentionMessageId)?.reviewAttention?.evidenceCount).toBe(2);
  expect(() => store.appendDeliveryEvidence(a.id, one.revision, control, more)).toThrow();
  const snapshots = store.listTasks();
  const list = store.deliveryList(a.id);
  const events = store.eventList(a.id).filter(event => event.kind === "task" || event.kind === "message");
  const projections = JSON.stringify({ snapshots, list, pending, events });
  for (const privateValue of ["private-fingerprint", first.prepared.locator, "decisionToken", "private body marker", "applicationIntent"])
    expect(projections).not.toContain(privateValue);
  expect(JSON.stringify(store.deliveryVersion(a.id, one.revision))).not.toContain(first.prepared.locator);
  store.decideDelivery(a.id, one.revision, control, changes);
  expect(store.task(a.id)).toMatchObject({ status: "running", elapsed: { accumulatedMs: 1200, runningSince: expect.any(String) } });
  expect(store.messageCenter().pending.some(item => item.id === two.attentionMessageId)).toBe(true);
  expect(store.messageCenter().history).toContainEqual(expect.objectContaining({ id: one.attentionMessageId, pending: false,
    reviewAttention: expect.objectContaining({ revision: one.revision }) }));
  expect(store.session(a.originMainSessionId)).toMatchObject({ pendingQuestionId: question.id, pendingProposal: proposal });
  expect(store.deliveryVersion(a.id, one.revision)).toMatchObject({ phase: "changes_requested", decision: { feedback: "Correct the report." } });
  expect(store.deliveryList(a.id).currentRevision).toBeNull();
  expect(prepare(store, a.id).revision).toBeGreaterThan(one.revision);
});

it("serializes decisions across SQLite connections and rejects late work even after pause, restore and resume", () => {
  const path = databasePath();
  const a = open(path);
  const task = taskWithDelivery(a);
  const record = prepare(a, task.id);
  const version = submit(a, record);
  const secondConnection = open(path);
  const oldControl = a.deliveryControlRevision(task.id);
  const scope = evidenceScope(record);
  const check = a.deliveryCheck(task.id, (version.evidence[0] as { check: { checkRef: string } }).check.checkRef)!;
  a.patchTask(task.id, { status: "paused" });
  a.setTaskDeleted(task.id, now());
  expect(a.pendingMainActions()).toEqual([]);
  expect(() => a.resumeDeliveryReview(task.id, record.revision, a.deliveryControlRevision(task.id))).toThrow();
  a.setTaskDeleted(task.id, null);
  expect(() => a.patchTask(task.id, { status: "running" })).toThrow("待审版本");
  a.resumeDeliveryReview(task.id, record.revision, a.deliveryControlRevision(task.id));
  expect(() => a.appendDeliveryEvidence(task.id, record.revision, oldControl, batch(check, scope))).toThrow();
  expect(() => a.check({ ...check, id: newId("old-check") }, oldControl)).toThrow();
  const resumedReview = a.deliveryControlRevision(task.id);
  const control = a.cancelDeliveryReviewRequest(task.id, record.revision, resumedReview);
  expect(a.task(task.id).status).toBe("pending_review");
  expect(a.pendingMainActions()[0]?.id).toBe(version.attentionMessageId);
  expect(() => a.appendDeliveryEvidence(task.id, record.revision, resumedReview, batch(check, scope))).toThrow();
  expect(secondConnection.deliveryControlRevision(task.id)).toBe(control);
  // Both clients loaded the same decideable version before any write.
  const ticket = secondConnection.deliveryObservation(task.id, record.revision);
  expect(a.decideDelivery(task.id, record.revision, control, approve, ticket)).toMatchObject({ phase: "authorized" });
  const after = a.lastSeq;
  expect(() => secondConnection.decideDelivery(task.id, record.revision, control, changes)).toThrow();
  expect(() => secondConnection.decideDelivery(task.id, record.revision, control, approve, ticket)).toThrow();
  expect(secondConnection.lastSeq).toBe(after);
  expect(secondConnection.pendingMainActions()).toEqual([]);
  expect(secondConnection.deliveryVersion(task.id, record.revision).decision).toMatchObject({ kind: "approved", source: "workbench" });
  const runningControl = a.deliveryControlRevision(task.id);
  a.invalidateDelivery(task.id, record.revision, runningControl, "Target tip drifted");
  const replacement = prepare(a, task.id);
  const next = submit(a, replacement);
  expect(next.revision).toBeGreaterThan(version.revision);
  expect(next.decision).toBeNull();
  expect(next.attentionMessageId).not.toBe(version.attentionMessageId);
  expect(() => secondConnection.decideDelivery(task.id, record.revision, a.deliveryControlRevision(task.id), approve)).toThrow();
  expect(a.deliveryVersion(task.id, record.revision)).toMatchObject({ phase: "invalidated", invalidation: { reason: "Target tip drifted" } });
});

it("keeps application intent and actual apply/sync facts through restarts, and needs independent latest final checks", () => {
  const path = databasePath();
  let store = open(path);
  const task = taskWithDelivery(store, "auto");
  const { revision, prepared, candidateId } = prepare(store, task.id);
  const record = store.currentDelivery(task.id)!;
  const control = store.deliveryControlRevision(task.id);
  expect(() => store.beginDeliveryApplication(task.id, revision, control)).toThrow();
  expect(() => store.completeTask(task.id, legacyResult)).toThrow();
  submit(store, record);
  const intent = store.beginDeliveryApplication(task.id, revision, control);
  expect(store.requireDeliveryApplication(task.id, revision, control, intent.id)).toEqual(prepared);
  expect(() => store.beginDeliveryApplication(task.id, revision, control)).toThrow();
  expect(() => store.invalidateDelivery(task.id, revision, control, "Don't forget history")).toThrow();
  close(store);
  store = open(path);
  store.markInterrupted();
  expect(store.task(task.id)).toMatchObject({ status: "paused", mergeSha: null, result: null });
  expect(store.currentDelivery(task.id)?.applicationIntent).toEqual(intent);
  store.patchTask(task.id, { status: "running" });
  const resumed = store.deliveryControlRevision(task.id);
  expect(() => store.requireDeliveryApplication(task.id, revision, resumed, intent.id)).toThrow();
  expect(() => store.recordDeliveryApplied(task.id, revision, resumed, intent.id, targetSha)).toThrow();
  store.recordDeliveryBlocked(task.id, revision, resumed, "Read target manually", true);
  expect(store.deliveryVersion(task.id, revision)).toMatchObject({ application: { status: "unknown" }, phase: "blocked" });
  store.recordDeliveryApplied(task.id, revision, resumed, intent.id, mergeSha);
  store.recordDeliveryBlocked(task.id, revision, resumed, "Index locked");
  expect(store.deliveryVersion(task.id, revision)).toMatchObject({ application: { status: "applied", mergeSha }, synchronization: null, blockedReason: "Index locked" });
  expect(store.task(task.id)).toMatchObject({ status: "running", mergeSha, commitSha: null, result: null });
  close(store);
  store = open(path);
  store.markInterrupted();
  store.patchTask(task.id, { status: "running" });
  const lastControl = store.deliveryControlRevision(task.id);
  expect(() => store.beginDeliveryApplication(task.id, revision, lastControl)).toThrow();
  store.recordDeliverySynchronized(task.id, revision, lastControl, mergeSha);
  const candidateCheck = store.checks(task.id).find(check => check.phase === "candidate")!;
  const result = { kind: "materials", deliveryRevision: revision, summary: contents.summary, commitSha: mergeSha, mergeSha,
    checks: [candidateCheck.id], deliveredAt: now() } satisfies Delivery;
  expect(() => store.completeTask(task.id, result, lastControl)).toThrow();
  const scope = evidenceScope(record, "integrated");
  const final = recordCheck(store, scope);
  expect(final).toMatchObject({ candidateId, deliveryRevision: revision });
  const ticket = store.deliveryObservation(task.id, revision, "integrated");
  recordCheck(store, scope, "latest failure", { exitCode: 1 });
  store.recordDeliveryBlocked(task.id, revision, lastControl, "Final verification failed");
  expect(store.deliveryVersion(task.id, revision)).toMatchObject({ phase: "blocked", synchronization: expect.any(Object) });
  expect(() => store.completeTask(task.id, { ...result, checks: [final.id] }, lastControl, ticket)).toThrow();
  expect(() => store.completeTask(task.id, { ...result, checks: [final.id] }, lastControl)).toThrow();
  const passed = recordCheck(store, scope, "latest successful recheck");
  const actual = { ...result, checks: [passed.id] };
  expect(store.completeTask(task.id, actual, lastControl)).toMatchObject({ status: "completed", result: actual, deliverySummary: { phase: "completed" } });
  expect(store.deliveryVersion(task.id, revision).blockedReason).toBeNull();
  store.completeTask(task.id, actual, lastControl);
  expect(store.messages(task.originMainSessionId).filter(message => message.delivery)).toHaveLength(1);
  expect(store.eventList(task.id).filter(event => event.kind === "delivery")).toHaveLength(1);
  expect(store.taskIntegrationIds(task.id)).toEqual([mergeSha]);
});

it("allows another apply attempt only after checking the old intent did not write", () => {
  const store = open();
  const task = taskWithDelivery(store, "auto");
  const record = prepare(store, task.id);
  submit(store, record);
  const control = store.deliveryControlRevision(task.id);
  const first = store.beginDeliveryApplication(task.id, record.revision, control);
  expect(() => store.recordDeliverySynchronized(task.id, record.revision, control, mergeSha)).toThrow();
  store.recordDeliveryNotApplied(task.id, record.revision, control, first.id);
  const { intents } = store.raw.prepare("SELECT intents FROM task_deliveries WHERE taskId = ?").get(task.id) as { intents: string };
  expect(JSON.parse(intents)).toEqual([expect.objectContaining({ id: first.id, state: "not_applied" })]);
  const second = store.beginDeliveryApplication(task.id, record.revision, control);
  expect(second.id).not.toBe(first.id);
  expect(() => store.recordDeliveryApplied(task.id, record.revision, control, first.id, mergeSha)).toThrow();
  store.recordDeliveryApplied(task.id, record.revision, control, second.id, mergeSha);
  expect(store.deliveryVersion(task.id, record.revision)).toMatchObject({ phase: "syncing", application: { status: "applied" } });
});

describe("version identity", () => {
  it("rejects missing/mismatched provenance and approval after the latest required web check fails", () => {
    const store = open();
    const task = taskWithDelivery(store, "human", "web");
    const record = prepare(store, task.id);
    const scope = evidenceScope(record);
    const check = recordCheck(store, scope);
    const control = store.deliveryControlRevision(task.id);
    const submitBatch = batch(check, scope);
    const submitWith = (input: DeliveryEvidenceBatch) => store.submitDelivery(task.id, record.revision, control, { ...contents, ...input });
    expect(() => submitWith(submitBatch)).toThrow("正式检查");
    recordCheck(store, scope, "browser", { kind: "browser" });
    expect(() => submitWith({ evidence: [], provenance: {} })).toThrow();
    expect(() => submitWith({ ...submitBatch, provenance: {} })).toThrow();
    expect(() => submitWith(batch({ ...check, id: "fabricated-check" }, scope))).toThrow();
    expect(() => submitWith(batch(check, { ...scope, candidateId: "wrong" }))).toThrow();
    const version = submitWith(submitBatch);
    const ticket = store.deliveryObservation(task.id, version.revision);
    const reviewControl = store.deliveryControlRevision(task.id);
    recordCheck(store, scope, "browser failed", { kind: "browser", exitCode: 1 });
    expect(() => store.decideDelivery(task.id, version.revision, reviewControl, approve)).toThrow("正式检查");
    recordCheck(store, scope, "browser passed on retest", { kind: "browser" });
    expect(() => store.decideDelivery(task.id, version.revision, reviewControl, approve, ticket)).toThrow("期间改变");
    expect(store.task(task.id).status).toBe("pending_review");
    expect(store.decideDelivery(task.id, version.revision, reviewControl, approve)).toMatchObject({ phase: "authorized" });
  });

  it("keeps policy fixed, retires old target authorization, and removes owned records on permanent deletion", () => {
    const store = open();
    const task = taskWithDelivery(store);
    const record = prepare(store, task.id);
    const version = submit(store, record);
    const scope = evidenceScope(record);
    const control = store.deliveryControlRevision(task.id);
    const privateMaterial: RegisteredDeliveryMaterial = { id: "artifact", scope, name: "report.txt", createdAt: now(),
      fingerprint: { size: 100, digest: mergeSha }, source: { kind: "tracked", blobSha: verifiedSha } };
    store.registerDeliveryMaterial(privateMaterial, control);
    expect(store.deliveryMaterial(scope, privateMaterial.id)).toEqual(privateMaterial);
    expect(store.deliveryMaterial({ ...scope, deliveryRevision: scope.deliveryRevision + 1 }, privateMaterial.id)).toBeUndefined();
    expect(() => store.patchTask(task.id, { deliveryPolicy: { evidenceRequired: true, approval: "auto" } })).toThrow();
    expect(() => store.patchTask(task.id, { verification: "web" })).toThrow();
    expect(() => store.completeTask(task.id, legacyResult)).toThrow();
    expect(() => store.patchTask(task.id, { mergeSha, status: "completed" })).toThrow();
    store.patchTask(task.id, { goalRevision: task.goalRevision + 1, verification: "web" });
    expect(store.task(task.id)).toMatchObject({ status: "paused", verification: "web", deliveryPolicy: { approval: "human" } });
    expect(store.deliveryVersion(task.id, version.revision)).toMatchObject({ phase: "invalidated", verification: "non_application" });
    expect(store.pendingMainActions()).toEqual([]);
    store.setTaskDeleted(task.id, now());
    store.purgeTaskRecords(task.id);
    expect(store.deliveryRecord(task.id, record.revision)).toBeUndefined();
    expect(store.deliveryPreparedCandidates(task.id)).toEqual([]);
    expect(store.deliveryMaterial(scope, privateMaterial.id)).toBeUndefined();
    expect(() => store.deliveryVersion(task.id, record.revision)).toThrow();
    expect(store.messageCenter().history[0]).toMatchObject({ reviewAttention: { taskId: task.id, revision: version.revision }, pending: false });
  });
});
