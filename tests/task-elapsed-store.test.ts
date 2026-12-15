import { it, expect } from "vitest";
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { Store, newId, now, type TaskElapsedClock } from "../src/server/store.js";
import type { DeliveryEvidenceTarget } from "../src/server/delivery-evidence.js";
import type { Delivery, TaskElapsed } from "../src/shared/contracts.js";
import { taskFixture, tempDir } from "./helpers.js";

function manualClock(start = Date.parse("2026-01-01T09:00:00.000Z")) {
  let wall = start;
  let mono = 0;
  return {
    clock: {
      wallNow: () => wall,
      monotonicNow: () => mono,
    } satisfies TaskElapsedClock,
    advance(ms: number) {
      wall += ms;
      mono += ms;
    },
    iso() {
      return new Date(wall).toISOString();
    },
  };
}

const delivery: Delivery = {
  summary: "done",
  url: "http://127.0.0.1:4000",
  commitSha: "commit",
  mergeSha: "merge",
  checks: ["test"],
  deliveredAt: now(),
  previewStatus: "stopped",
};

function recorded(elapsed: TaskElapsed | undefined) {
  if (elapsed?.state !== "recorded") throw new Error("Expected a recorded timer");
  return elapsed;
}

it("starts timing only on running and settles pause, resume and completion once", () => {
  const time = manualClock();
  const store = new Store(":memory:", time.clock);
  try {
    const task = store.insertTask(
      taskFixture(store, { elapsed: { state: "not-started", revision: 0 } }),
    );
    expect(store.task(task.id).elapsed).toEqual({ state: "not-started", revision: 0 });

    // Confirmation and queueing are outside the running interval.
    time.advance(30_000);
    expect(store.task(task.id).elapsed).toEqual({ state: "not-started", revision: 0 });

    const start = store.patchTask(task.id, {
      status: "running",
      phase: "正在准备工程工作区",
    });
    expect(recorded(start.elapsed)).toEqual({
      state: "recorded",
      revision: 1,
      accumulatedMs: 0,
      runningSince: time.iso(),
    });

    // Metadata and execution records cannot restart or reset the task interval.
    time.advance(4_000);
    store.setTaskTags(task.id, ["计时"]);
    store.patchTask(task.id, { phase: "TaskLead 正在组织交付" });
    for (const name of ["A", "B"])
      store.putExecution({
        id: `W-${name}`,
        taskId: task.id,
        sessionId: task.originMainSessionId,
        role: "worker",
        name,
        model: "fixture",
        thinkingLevel: null,
        status: "running",
        assignment: "parallel",
        result: null,
        createdAt: now(),
        updatedAt: now(),
      });
    expect(recorded(store.task(task.id).elapsed)).toEqual(recorded(start.elapsed));

    time.advance(6_000);
    const pausing = store.patchTask(task.id, {
      status: "pausing",
      phase: "正在停止 Task 与 Workers",
    });
    expect(pausing.elapsed).toEqual({
      state: "recorded",
      revision: 2,
      accumulatedMs: 10_000,
      runningSince: null,
    });

    // Cleanup, pause and resume queueing never advance the clock.
    time.advance(60_000);
    store.patchTask(task.id, { status: "paused", phase: "已暂停" });
    store.patchTask(task.id, { status: "queued", phase: "等待继续执行" });
    expect(store.task(task.id).elapsed).toEqual(pausing.elapsed);

    time.advance(5_000);
    const resumed = store.patchTask(task.id, { status: "running" });
    expect(recorded(resumed.elapsed)).toMatchObject({
      revision: 3,
      accumulatedMs: 10_000,
      runningSince: time.iso(),
    });
    time.advance(2_500);
    const failed = store.patchTask(task.id, { status: "failed" });
    expect(failed.elapsed).toEqual({
      state: "recorded",
      revision: 4,
      accumulatedMs: 12_500,
      runningSince: null,
    });

    // A stopped record is frozen until an authorized new run starts.
    time.advance(120_000);
    expect(store.task(task.id).elapsed).toEqual(failed.elapsed);
  } finally {
    store.close();
  }
});

it("records a real zero duration and freezes legacy completion without double counting", () => {
  const time = manualClock();
  const store = new Store(":memory:", time.clock);
  try {
    // Inserting without a persisted policy models a row from before versioned delivery.
    const task = store.insertTask(
      taskFixture(store, { deliveryPolicy: undefined, elapsed: { state: "not-started", revision: 0 } }),
    );
    store.patchTask(task.id, { status: "running" });
    const paused = store.patchTask(task.id, { status: "paused" });
    expect(paused.elapsed).toEqual({
      state: "recorded",
      revision: 2,
      accumulatedMs: 0,
      runningSince: null,
    });

    store.patchTask(task.id, { status: "queued" });
    time.advance(1_000);
    store.patchTask(task.id, { status: "running" });
    time.advance(2_500);
    const completed = store.completeTask(task.id, delivery);
    expect(completed.elapsed).toEqual({
      state: "recorded",
      revision: 4,
      accumulatedMs: 2_500,
      runningSince: null,
    });
    time.advance(10_000);
    store.completeTask(task.id, delivery);
    expect(store.task(task.id).elapsed).toEqual(completed.elapsed);
    expect(store.deliveryList(task.id)).toEqual({ currentRevision: null, versions: [] });
  } finally {
    store.close();
  }
});

it("checkpoints continuously without revision, updatedAt or event side effects", () => {
  const time = manualClock();
  const store = new Store(":memory:", time.clock);
  try {
    const task = store.insertTask(
      taskFixture(store, { elapsed: { state: "not-started", revision: 0 } }),
    );
    const running = store.patchTask(task.id, { status: "running" });
    const updatedAt = store.task(task.id).updatedAt;
    const seq = store.lastSeq;

    time.advance(15_000);
    store.checkpointElapsed();
    const first = recorded(store.task(task.id).elapsed);
    expect(first).toMatchObject({
      revision: 1,
      accumulatedMs: 15_000,
      runningSince: time.iso(),
    });
    expect(store.task(task.id).updatedAt).toBe(updatedAt);
    expect(store.lastSeq).toBe(seq);

    time.advance(5_000);
    store.checkpointElapsed();
    const second = recorded(store.task(task.id).elapsed);
    expect(second).toMatchObject({
      revision: 1,
      accumulatedMs: 20_000,
      runningSince: time.iso(),
    });
    expect(second.runningSince).not.toBe(first.runningSince);

    // Base and anchor moved together: settling at the new anchor adds nothing twice.
    store.patchTask(task.id, { status: "pausing" });
    expect(store.task(task.id).elapsed).toEqual({
      state: "recorded",
      revision: 2,
      accumulatedMs: 20_000,
      runningSince: null,
    });
    expect(recorded(running.elapsed).runningSince).not.toBe(second.runningSince);
  } finally {
    store.close();
  }
});

it("keeps only confirmed time across a crash and continues when explicitly resumed", async () => {
  const path = join(await tempDir(), "elapsed.sqlite");
  const first = manualClock();
  const task = (() => {
    const store = new Store(path, first.clock);
    try {
      const task = store.insertTask(
        taskFixture(store, { elapsed: { state: "not-started", revision: 0 } }),
      );
      store.patchTask(task.id, { status: "running" });
      first.advance(15_000);
      store.checkpointElapsed();
      first.advance(10_000);
      return task;
    } finally {
      // Simulate an abnormal exit: no shutdown settlement is called.
      store.close();
    }
  })();

  const downtime = manualClock(Date.parse(first.iso()) + 3_600_000);
  const store = new Store(path, downtime.clock);
  try {
    expect(store.task(task.id).elapsed).toMatchObject({
      state: "recorded",
      accumulatedMs: 15_000,
      runningSince: expect.any(String),
    });
    store.markInterrupted();
    const interrupted = store.task(task.id);
    expect(interrupted.status).toBe("paused");
    expect(interrupted.elapsed).toEqual({
      state: "recorded",
      revision: 2,
      accumulatedMs: 15_000,
      runningSince: null,
    });

    // Restart time and repeated startup handling do not add anything.
    downtime.advance(3_600_000);
    store.markInterrupted();
    expect(store.task(task.id).elapsed).toEqual(interrupted.elapsed);

    store.patchTask(task.id, { status: "queued" });
    downtime.advance(60_000);
    const resumed = store.patchTask(task.id, { status: "running" });
    expect(recorded(resumed.elapsed)).toMatchObject({
      revision: 3,
      accumulatedMs: 15_000,
      runningSince: downtime.iso(),
    });
    downtime.advance(5_000);
    const failed = store.patchTask(task.id, { status: "failed" });
    expect(failed.elapsed).toEqual({
      state: "recorded",
      revision: 4,
      accumulatedMs: 20_000,
      runningSince: null,
    });
  } finally {
    store.close();
  }
});

it.each(["approve", "request_changes"] as const)("freezes elapsed in review across reopen and resumes on %s", async (decision) => {
  const directory = await tempDir();
  const path = join(directory, "review.sqlite");
  const time = manualClock();
  let store = new Store(path, time.clock);
  try {
    const task = store.insertTask(taskFixture(store, {
      verification: "non_application", deliveryPolicy: { evidenceRequired: true, approval: "human" },
      worktree: join(directory, "source"), baseBranch: "main", elapsed: { state: "not-started", revision: 0 },
    }));
    store.patchTask(task.id, { status: "running" });
    const sha = "a".repeat(40);
    const control = () => store.deliveryControlRevision(task.id);
    // This is a Store lifecycle test: supply scoped records that Engineering would produce.
    const record = store.savePreparedDelivery({
      taskId: task.id, sourceWorktree: task.worktree!, baseBranch: task.baseBranch!,
      sourceFingerprint: "source", locator: "candidate",
      repository: { root: directory, gitDir: join(directory, ".git"), commonDir: join(directory, ".git"), fingerprint: "repo" },
      integration: { goalRevision: task.goalRevision, verifiedSha: "b".repeat(40), sourceSha: "c".repeat(40),
        candidate: { targetSha: "d".repeat(40), mergeSha: sha, archiveName: "elapsed-review" } },
    }, control());
    const scope: DeliveryEvidenceTarget = {
      taskId: task.id, goalRevision: task.goalRevision, codeSha: sha, phase: "candidate",
      candidateId: record.candidateId, deliveryRevision: record.revision,
    };
    time.advance(2_500);
    const check = store.check({ ...scope, id: newId("check"), kind: "test", name: "Report check",
      command: "check report", exitCode: 0, output: "ok", createdAt: time.iso() }, control());
    const evidenceId = newId("evidence");
    const version = store.submitDelivery(task.id, record.revision, control(), {
      summary: "Report", usage: "Open the report", limitations: [], unverified: [],
      evidence: [{ id: evidenceId, phase: scope.phase, kind: "test", title: check.name, description: "Checks the report",
        createdAt: check.createdAt, check: { checkRef: check.id, command: check.command, exitCode: check.exitCode, output: check.output, truncated: false } }],
      provenance: { [evidenceId]: { scope, checkRef: check.id } },
    });
    const frozen = { state: "recorded", revision: 2, accumulatedMs: 2_500, runningSince: null };
    expect(store.task(task.id)).toMatchObject({ status: "pending_review", elapsed: frozen });
    store.close();
    const restarted = manualClock(Date.parse(time.iso()) + 3_600_000);
    store = new Store(path, restarted.clock);
    store.markInterrupted();
    restarted.advance(60_000);
    store.checkpointElapsed();
    expect(store.task(task.id)).toMatchObject({ status: "pending_review", elapsed: frozen });
    expect(store.deliveryVersion(task.id, version.revision)).toEqual(version);

    const next = store.decideDelivery(task.id, version.revision, control(), decision === "approve"
      ? { decision, source: "workbench" }
      : { decision, source: "workbench", feedback: "Correct the report" });
    expect(next.phase).toBe(decision === "approve" ? "authorized" : "changes_requested");
    expect(store.task(task.id)).toMatchObject({ status: "running", elapsed: {
      ...frozen, revision: 3, runningSince: restarted.iso(),
    } });
    restarted.advance(1_500);
    store.checkpointElapsed();
    expect(store.task(task.id).elapsed).toEqual({ ...frozen, revision: 3, accumulatedMs: 4_000, runningSince: restarted.iso() });
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("distinguishes legacy tasks from new not-started tasks and only times future runs", async () => {
  const path = join(await tempDir(), "legacy.sqlite");
  const time = manualClock();
  const open = new Store(path, time.clock);
  const legacy = open.insertTask(taskFixture(open, { status: "paused" }));
  const legacyRunning = open.insertTask(taskFixture(open, { status: "running" }));
  const fresh = open.insertTask(
    taskFixture(open, { elapsed: { state: "not-started", revision: 0 } }),
  );
  expect(open.task(legacy.id).elapsed).toBeUndefined();
  expect(open.task(fresh.id).elapsed).toEqual({ state: "not-started", revision: 0 });

  // Reopen an old database that never had the timer column.
  open.raw.exec("ALTER TABLE tasks DROP COLUMN elapsed");
  open.close();

  let created: string | undefined;
  for (let round = 0; round < 2; round++) {
    const store = new Store(path, time.clock);
    try {
      const columns = store.raw.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
      expect(columns.filter((column) => column.name === "elapsed")).toHaveLength(1);
      expect(store.task(legacy.id).elapsed).toBeUndefined();
      expect(store.task(legacyRunning.id).elapsed).toBeUndefined();
      expect(store.raw.prepare("SELECT elapsed FROM tasks WHERE id=?").get(legacy.id))
        .toEqual({ elapsed: null });

      if (round === 0) {
        // A running row from the old schema is interrupted without inventing a zero record.
        store.markInterrupted();
        expect(store.task(legacyRunning.id)).toMatchObject({
          status: "paused",
          elapsed: undefined,
        });
      }
      if (!created) {
        created = store.insertTask(
          taskFixture(store, { elapsed: { state: "not-started", revision: 0 } }),
        ).id;
      } else {
        expect(store.task(created).elapsed).toEqual({ state: "not-started", revision: 0 });
      }

      if (round === 1) {
        time.advance(1_000);
        const running = store.patchTask(legacy.id, { status: "running" });
        expect(recorded(running.elapsed)).toEqual({
          state: "recorded",
          revision: 1,
          accumulatedMs: 0,
          runningSince: time.iso(),
        });
        time.advance(2_000);
        expect(store.patchTask(legacy.id, { status: "paused" }).elapsed).toEqual({
          state: "recorded",
          revision: 2,
          accumulatedMs: 2_000,
          runningSince: null,
        });
      }
    } finally {
      store.close();
    }
  }
});
