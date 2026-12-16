import type { Sample } from "./records.js";
import { tasks, type TaskId } from "../../benchmarks/harness/tasks.js";
import type { TaskElapsed, TaskEvent, TaskMonitorView } from "../../src/shared/contracts.js";
import type { Store } from "../../src/server/store.js";

export function runningElapsed(elapsed: TaskElapsed | undefined, now: number) {
  if (elapsed?.state !== "recorded") return null;
  const since = elapsed.runningSince === null ? NaN : Date.parse(elapsed.runningSince);
  return elapsed.accumulatedMs + (Number.isFinite(since) ? Math.max(0, now - since) : 0);
}

export function completeTokenCoverage(
  view: {
    coverage: Pick<TaskMonitorView["coverage"], "complete">;
    executions: Pick<TaskMonitorView["executions"][number], "id" | "modelActivity">[];
  },
  snapshots: Pick<ReturnType<Store["monitorSnapshots"]>[number], "executionId" | "sources">[],
) {
  if (!view.coverage.complete) return false;
  const sources = new Map(snapshots.map(s => [s.executionId, s.sources]));
  return view.executions.every(execution => {
    const activity = execution.modelActivity;
    if (activity?.collection !== "recorded") return false;
    const responded = activity.attempts.filter(attempt => attempt.responseHeadersAt !== null ||
      attempt.firstProgressAt !== null || attempt.outcome === "stop" || attempt.outcome === "tool_use" || attempt.outcome === "length");
    // Snapshots give a count of usage records, not per-request attribution.
    // A failed response can leave a gap even if another attempt recorded usage.
    return responded.length > 0 && activity.attempts.every(attempt => attempt.state === "ended") &&
      (sources.get(execution.id) ?? 0) >= responded.length &&
      responded.every(attempt => attempt.outcome === "stop" || attempt.outcome === "tool_use" || attempt.outcome === "length");
  });
}

export interface MemberEvidence {
  item: string;
  paths: string[];
  after: string[];
  start: number | null;
  end: number | null;
  startSeq: number | null;
  settledSeq: number | null;
  settledAt: number | null;
  status: string;
}

export function readMembers(store: Store, taskId: string, revision: number, events: TaskEvent[]): MemberEvidence[] {
  return store.workItemOutcomes(taskId, revision).map(work => {
    const actorEvents = work.workerId ? events.filter(e => e.actorId === work.workerId) : [];
    const assignment = work.workerId ? store.workerAssignment(taskId, work.workerId) : null;
    const start = actorEvents.find(e => {
      const execution = e.data.execution as { status?: string; assignment?: string } | undefined;
      return e.kind === "agent" && execution?.status === "running" && !!execution.assignment;
    });
    const end = start && actorEvents.find(e => {
      const execution = e.data.execution as { status?: string } | undefined;
      return e.seq > start.seq && e.kind === "agent" && execution?.status && execution.status !== "running";
    });
    const settled = events.findLast(e => e.kind === "task" && e.data.workItemId === work.id &&
      e.data.goalRevision === revision && ["completed", "failed", "blocked", "cancelled"].includes(String(e.data.workItemStatus)));
    return {
      item: work.id, paths: assignment?.ownedPaths ?? [], after: assignment?.dependencies ?? [],
      start: start ? Date.parse(start.createdAt) : null, end: end ? Date.parse(end.createdAt) : null,
      startSeq: start?.seq ?? null, settledSeq: settled?.seq ?? null,
      settledAt: settled ? Date.parse(settled.createdAt) : null, status: work.status,
    };
  });
}

const overlap = (a: MemberEvidence, b: MemberEvidence) =>
  a.start !== null && a.end !== null && b.start !== null && b.end !== null &&
  Math.min(a.end, b.end) > Math.max(a.start, b.start);

export function concurrency(members: MemberEvidence[]) {
  return Math.max(0, ...members.map(({ start }) => start === null ? 0 :
    members.filter(other => other.start !== null && other.end !== null &&
      other.start <= start && start < other.end).length));
}

const matching = (actual: string[], expected: string[]) =>
  actual.length === expected.length && expected.every(value => actual.includes(value));

export function coordination(task: TaskId, solo: boolean, workers: number, members: MemberEvidence[], batches: string[][], delegateCalls: number) {
  const peak = concurrency(members);
  const expected = tasks[task].work;
  const selected = (expected ?? []).flatMap(item => members.filter(m => m.item === item.id));
  const handoffs = selected.filter(m => m.after.length > 0).map(m => {
    const ends = m.after.map(id => members.find(other => other.item === id)?.settledAt ?? null);
    return { item: m.item, gapMs: m.start !== null && ends.every(e => e !== null) ? m.start - Math.max(...ends) : null };
  });
  const result = (passed: boolean, reason: string | null = null) => ({ passed, reason, peak, handoffs });
  if (solo) return workers === 0 && members.length === 0 && delegateCalls === 0 ? result(true) : result(false, "solo_delegated");
  if (workers === 0 || !members.some(m => m.status === "completed" && m.startSeq !== null))
    return result(false, "missing_worker");
  if (!expected) return result(true);
  const valid = expected.every(item => {
    const observed = selected.find(m => m.item === item.id);
    return observed?.status === "completed" && observed.startSeq !== null && observed.end !== null &&
      matching(observed.paths, item.paths) && matching(observed.after, item.after ?? []);
  });
  if (!valid) return result(false, "work_items_mismatch");
  if (task === "T05") {
    const correctOrder = selected.every(m => m.after.every(id => {
      const prerequisite = selected.find(p => p.item === id);
      return prerequisite?.status === "completed" && prerequisite.settledSeq !== null &&
        m.startSeq !== null && prerequisite.settledSeq < m.startSeq;
    }));
    return correctOrder ? result(true) : result(false, "dependency_order");
  }
  if (!batches.some(batch => expected.every(item => batch.includes(item.id)))) return result(false, "missing_common_batch");
  if (task === "T06") {
    const [a, b, c] = expected.map(item => selected.find(m => m.item === item.id)!);
    return !overlap(a!, b!) && (overlap(a!, c!) || overlap(b!, c!)) ? result(true) : result(false, "write_contention");
  }
  if (task === "T08") {
    const firstEnd = Math.min(...selected.map(m => m.end!));
    return peak === 3 && selected.some(m => m.start! >= firstEnd) ? result(true) : result(false, "queue_refill");
  }
  return concurrency(selected) >= 2 ? result(true) : result(false, "parallelism_missing");
}

// Keep outcome verification independent of the routing protocol.
export function strategyFailure(sample: Pick<Sample, "variant" | "executionStrategy" | "sameResponse" | "delegateCalls" | "workers" | "members">): Sample["strategyFailure"] {
  const route = sample.executionStrategy;
  if (!route) return "missing_strategy";
  if (sample.variant === "solo" && route !== "single" || sample.variant === "team" && route !== "multi") return "strategy_mismatch";
  if (route === "single" && (sample.delegateCalls !== 0 || sample.workers !== 0 || sample.members.length)) return "solo_delegated";
  if (route === "multi" && (!sample.workers || !sample.members.some(m => m.started !== null && m.phase === "completed"))) return "missing_worker";
  if (!sample.sameResponse) return "unpaired_action";
}
