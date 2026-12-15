import { afterEach, expect, it, vi } from "vitest";
import type { ChatSession, Message, TaskEvent } from "../src/shared/contracts";
import type { ReviewAttention } from "../src/shared/delivery";
import { disableAlerts, enableAlerts, handleAlertEvent, setAlertCursor } from "../src/web/alert-runtime";
import { alertTitle, reviewAlertVersion } from "../src/web/alerts";
import { openMessageTarget, openReviewAttention, openSource, registerMessageNavigation, registerReviewNavigation } from "../src/web/message-navigation";

const project = vi.hoisted(() => ({ currentProjectId: "P-000000000001" as string | null, isProjectPreview: false }));
vi.mock("../src/web/project-context", () => project);

const attention = {
  taskId: "T-000000000001", revision: 1, taskTitle: "Exports", summary: "CSV export verified",
  evidenceCount: 1, keyEvidence: [{ id: "E-1", kind: "test", title: "Export tests" }],
} satisfies ReviewAttention;
const target = { sessionId: "S-main", id: "msg-review", reviewAttention: attention };
const cleanups: (() => void)[] = [];

afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup());
  vi.unstubAllGlobals();
  project.currentProjectId = "P-000000000001";
  project.isProjectPreview = false;
});

it("routes a message-center record to exactly its bound task and revision, with no presentation or control fields", async () => {
  const open = vi.fn(async (_destination: Pick<ReviewAttention, "taskId" | "revision">) => true);
  const source = vi.fn(async () => true);
  cleanups.push(registerReviewNavigation(open), registerMessageNavigation(source));
  const newer = { ...attention, revision: 2 };
  await expect(openMessageTarget(target)).resolves.toBe(true);
  await expect(openMessageTarget({ ...target, reviewAttention: newer })).resolves.toBe(true);
  await expect(openMessageTarget(target)).resolves.toBe(true);
  expect(open.mock.calls.map(([destination]) => destination)).toEqual([1, 2, 1].map(revision => ({ taskId: attention.taskId, revision })));
  expect(source).not.toHaveBeenCalled();
  await expect(openMessageTarget({ ...target, reviewAttention: null })).resolves.toBe(true);
  expect(source).toHaveBeenCalledWith(target.sessionId, target.id, expect.any(AbortSignal));
});

it("does not reinterpret an unavailable review as a Main message or a newer version", async () => {
  const source = vi.fn(async () => true);
  cleanups.push(registerMessageNavigation(source));
  await expect(openMessageTarget(target)).resolves.toBe(false);
  const open = vi.fn(async () => false);
  cleanups.push(registerReviewNavigation(open));
  await expect(openMessageTarget(target)).resolves.toBe(false);
  await expect(openReviewAttention({ taskId: "../T-000000000002", revision: 1 })).resolves.toBe(false);
  await expect(openReviewAttention({ ...attention, revision: 0 })).resolves.toBe(false);
  project.isProjectPreview = true;
  await expect(openMessageTarget(target)).resolves.toBe(false);
  project.isProjectPreview = false;
  project.currentProjectId = null;
  await expect(openMessageTarget(target)).resolves.toBe(false);
  expect(open).toHaveBeenCalledExactlyOnceWith({ taskId: attention.taskId, revision: 1 }, expect.any(AbortSignal));
  expect(source).not.toHaveBeenCalled();
});

it("cancels in-flight location between navigation kinds and on owner cleanup", async () => {
  const pending: { signal: AbortSignal; finish: (found: boolean) => void }[] = [];
  const wait = (signal: AbortSignal) => new Promise<boolean>(finish => pending.push({ signal, finish }));
  const disposeReview = registerReviewNavigation((_, signal) => wait(signal));
  cleanups.push(disposeReview, registerMessageNavigation((_, __, signal) => wait(signal)));
  const review = openReviewAttention(attention);
  const source = openSource(target.sessionId, "msg-question");
  const nextReview = openReviewAttention({ ...attention, revision: 2 });
  disposeReview();
  expect(pending.every(request => request.signal.aborted)).toBe(true);
  pending.forEach(request => request.finish(true));
  for (const request of [review, source, nextReview]) await expect(request).rejects.toMatchObject({ name: "AbortError" });
});

it("delivers trusted review notifications once, and a stale notification keeps its original version", async () => {
  class NotificationFixture {
    static permission = "granted";
    static sent: NotificationFixture[] = [];
    onclick: (() => void) | null = null;
    close = vi.fn();
    constructor(readonly title: string, readonly options: NotificationOptions) { NotificationFixture.sent.push(this); }
  }
  const windowFixture = Object.assign(new EventTarget(), { focus: vi.fn(), localStorage: { setItem: vi.fn() } });
  const unavailable = vi.fn();
  windowFixture.addEventListener("message-source-unavailable", unavailable);
  vi.stubGlobal("window", windowFixture);
  vi.stubGlobal("Notification", NotificationFixture);
  const open = vi.fn(async ({ revision }: Pick<ReviewAttention, "taskId" | "revision">) => revision === 2);
  const source = vi.fn(async () => true);
  cleanups.push(registerReviewNavigation(open), registerMessageNavigation(source), disableAlerts);
  const createdAt = "2026-01-01T00:00:00.000Z";
  const session = { id: target.sessionId, target: "main", name: "Main A" } as ChatSession;
  const makeEvent = (seq: number, revision: number): TaskEvent => ({
    seq, taskId: attention.taskId, sessionId: target.sessionId, actorId: null, role: "main", kind: "message",
    summary: attention.summary, model: null, createdAt,
    data: { message: {
      id: `msg-review-${revision}`, sessionId: target.sessionId, role: "assistant", type: "attention",
      content: "Review notification", taskId: attention.taskId, reviewAttention: { ...attention, revision },
      attachments: [], proposal: null, question: null, replyToQuestionId: null, delivery: null, createdAt,
    } satisfies Message },
  });
  setAlertCursor(10, "test-runtime");
  handleAlertEvent(makeEvent(11, 3), [session]); // preference off, not backfilled
  await enableAlerts();
  handleAlertEvent(makeEvent(11, 3), [session]);
  handleAlertEvent({ ...makeEvent(12, 4), taskId: "T-000000000002" }, [session]);
  handleAlertEvent({ ...makeEvent(13, 5), role: "taskLead" }, [session]);
  const old = makeEvent(14, 1);
  handleAlertEvent(old, [session], "Demo project");
  handleAlertEvent(old, [session]);
  handleAlertEvent(makeEvent(15, 2), [session]);
  expect(NotificationFixture.sent).toHaveLength(2);
  const [first, second] = NotificationFixture.sent;
  if (!first || !second) throw new Error("Expected both review notifications");
  expect(first.title).toBe("PiDone · Demo project · Review v1 · Exports");
  expect(first.options.body).toContain("CSV export verified · Export tests");
  expect(first.options.tag).toBe("P-000000000001:msg-review-1");
  expect(reviewAlertVersion(1, "zh-CN")).toBe("验收 v1");
  expect(alertTitle(old.data.message as Message, session.name)).toContain("Review v1");
  first.onclick?.();
  await vi.waitFor(() => expect(unavailable).toHaveBeenCalledOnce());
  expect(unavailable).toHaveBeenCalledWith(expect.objectContaining({ detail: "msg-review-1" }));
  second.onclick?.();
  await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
  expect(open.mock.calls.map(([destination]) => destination)).toEqual([1, 2].map(revision => ({ taskId: attention.taskId, revision })));
  expect(source).not.toHaveBeenCalled();
  expect(first.close).toHaveBeenCalledOnce();
  expect(second.close).toHaveBeenCalledOnce();
});
