import { expect, it, vi } from "vitest";
import { join } from "node:path";
import { Store } from "../src/server/store.js";
import { ModelActivityCollector } from "../src/server/model-activity.js";
import { WorkerActivityCollector, safeToolKind } from "../src/server/worker-activity.js";
import { taskFixture, tempDir } from "./helpers.js";

it("projects concurrent calls safely, tolerates reverse and duplicate callbacks, and freezes terminal state", async () => {
  const store = new Store(join(await tempDir(), "activity.sqlite"));
  try {
    const task = store.insertTask(taskFixture(store));
    const session = store.createSession("Task", task.id);
    store.putExecution({ id: "w", role: "worker", sessionId: session.id, taskId: task.id, model: "fixture", thinkingLevel: null,
      name: "w", result: null, status: "running", assignment: "", createdAt: task.createdAt, updatedAt: task.updatedAt });
    const owner = { taskId: task.id, executionId: "w" };
    const changed = vi.fn();
    const activity = new WorkerActivityCollector(store.modelActivity, owner, changed);
    const t = (s: number) => `2026-01-01T00:00:0${s}.000Z`;
    activity.toolStart("a", "read", t(1));
    activity.toolStart("b", "bash", t(2));
    expect(activity.read().current?.kind).toBe("command");
    activity.toolEnd("b", t(3));
    expect(activity.read().current?.kind).toBe("read");
    activity.toolEnd("c", t(4));
    activity.toolStart("c", "write", t(2));
    activity.toolStart("a", "bash", t(2));
    expect(activity.read()).toEqual({ current: { kind: "read", startedAt: t(1) }, lastActivityAt: t(4) });
    activity.finish(t(5));
    activity.toolStart("d", "read", t(6));
    activity.progress(t(6));
    expect(activity.read()).toEqual({ current: null, lastActivityAt: t(5) });
    expect(safeToolKind("secret argument")).toBe("tool");
    expect(changed).toHaveBeenCalledTimes(5);
  } finally { store.close(); }
});

it("projects model waiting, progress, retry and recovery without loading history", async () => {
  const path = join(await tempDir(), "activity.sqlite");
  let store = new Store(path);
  try {
    const task = store.insertTask(taskFixture(store));
    const session = store.createSession("Task", task.id);
    store.putExecution({ id: "w", role: "worker", sessionId: session.id, taskId: task.id, model: "fixture", thinkingLevel: null,
      name: "w", result: null, status: "running", assignment: "", createdAt: task.createdAt, updatedAt: task.updatedAt });
    const owner = { taskId: task.id, executionId: "w" };
    const notify = vi.fn();
    const model = new ModelActivityCollector(store.modelActivity, owner, notify);
    const activity = new WorkerActivityCollector(store.modelActivity, owner);
    const attempt = model.startAttempt("delegation", true);
    expect(activity.read().current?.kind).toBe("model_wait");
    attempt.progress("text");
    expect(activity.read().current?.kind).toBe("generating");
    attempt.transport("wait_503");
    attempt.transport("wait_503");
    expect(store.modelActivity.recent(owner).active.filter(row => row.kind === "http_503")).toHaveLength(1);
    expect(activity.read().current?.kind).toBe("http_503");
    attempt.transport("request");
    expect(activity.read().current?.kind).toBe("generating");
    attempt.finish("error");
    const count = notify.mock.calls.length;
    attempt.progress("text");
    attempt.transport("wait_503");
    expect(notify).toHaveBeenCalledTimes(count);
    model.startCompaction();
    model.startCompaction();
    expect(store.modelActivity.recent(owner).active.filter(row => row.kind === "compaction")).toHaveLength(1);
    model.finishCompaction("completed");
    model.scheduleRetry(false);
    model.scheduleRetry(false);
    expect(store.modelActivity.recent(owner).active.filter(row => row.kind === "sdk_retry")).toHaveLength(1);
    expect(activity.read().current?.kind).toBe("sdk_retry");
    store.close();
    store = new Store(path);
    expect(new WorkerActivityCollector(store.modelActivity, owner).read().current).toBeNull();
    expect(store.modelActivity.recent(owner).latest?.kind).toBe("sdk_retry");
  } finally { store.close(); }
});
