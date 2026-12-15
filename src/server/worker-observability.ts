import type { Execution, MonitorExecution, TaskEvent } from "../shared/contracts.js";
import type { TaskTeamSummary, WorkerActivity, WorkerExecutionDetail } from "../shared/worker-observability.js";
import { AppError, now, type ExecutionMonitorSnapshot, type Store } from "./store.js";
import { executionMonitorUsage } from "./monitor.js";
import { modelDiagnostic } from "./model-credentials.js";

function monitor(execution: Omit<Execution, 'assignment' | 'result'>, snapshot?: ExecutionMonitorSnapshot): MonitorExecution {
  const usage = snapshot ? executionMonitorUsage(snapshot) : null;
  const end = snapshot?.finishedAt ?? (execution.status === "running" ? null : execution.updatedAt);
  return {
    id: execution.id, taskId: execution.taskId, sessionId: execution.sessionId, role: execution.role,
    name: execution.name, model: execution.model, thinkingLevel: execution.thinkingLevel, status: execution.status,
    usageStatus: usage ? "recorded" : execution.status === "running" ? "waiting" : "unrecorded", usage,
    context: snapshot?.contextSampledAt && snapshot.contextWindow != null ? {
      tokens: snapshot.contextTokens, window: snapshot.contextWindow,
      percent: snapshot.contextTokens == null || snapshot.contextWindow <= 0 ? null : snapshot.contextTokens / snapshot.contextWindow * 100,
      sampledAt: snapshot.contextSampledAt,
    } : null,
    compactions: snapshot?.compactions ?? null, currentStep: null,
    elapsedMs: Math.max(0, Date.parse(end ?? now()) - Date.parse(execution.createdAt)),
    finishedAt: end, incomplete: snapshot?.incomplete ?? false,
  };
}

function activity(recorded: WorkerActivity | null | undefined, execution: Pick<Execution, 'status'>): WorkerActivity {
  // Legacy executions have no reliable live projection; logs cannot reconstruct
  // outstanding concurrent calls, so do not invent a current action.
  if (!recorded) return { current: null, lastActivityAt: null };
  return execution.status === 'running' ? recorded : { ...recorded, current: null };
}

export function teamSummary(store: Store, taskId: string, unstarted: TaskTeamSummary['unstarted']): TaskTeamSummary {
  store.task(taskId);
  const snapshots = new Map(store.monitorSnapshots(taskId).map(s => [s.executionId, s]));
  const assignments = new Map(store.workerAssignmentSummaries(taskId).filter(a => a.executionId).map(a => [a.executionId!, a]));
  const activities = store.workerActivities(taskId);
  const members = store.teamExecutions(taskId).filter(e => e.role === 'taskLead' || e.role === 'worker').map(e => {
    const m = monitor(e, snapshots.get(e.id));
    return { id: e.id, name: e.name, role: e.role as 'taskLead' | 'worker', thinkingLevel: e.thinkingLevel,
      status: e.status, startedAt: e.createdAt, finishedAt: m.finishedAt, objective: assignments.get(e.id)?.objective ?? null,
      context: m.context, compactions: m.compactions, hitRate: m.usage?.hitRate ?? null, ...activity(activities.get(e.id), e) };
  });
  members.sort((a, b) => Number(b.role === 'taskLead') - Number(a.role === 'taskLead') || Number(b.status === 'running') - Number(a.status === 'running'));
  return { taskId, seq: store.lastSeq, members, unstarted };
}

export function executionDetail(store: Store, taskId: string, executionId: string, keys: string[] = []): WorkerExecutionDetail {
  store.task(taskId);
  const e = store.executions(taskId).find(row => row.id === executionId && (row.role === 'worker' || row.role === 'taskLead'));
  if (!e) throw new AppError(404, 'EXECUTION_NOT_FOUND', '找不到该执行');
  const rows = store.raw.prepare(`SELECT seq, taskId, sessionId, actorId, role, kind, summary, model, data, createdAt FROM events WHERE taskId = ? AND actorId = ? AND kind IN ('message','tool','error','agent','task','test','system') ORDER BY seq`).all(taskId, executionId) as (Omit<TaskEvent, 'data'> & { data: string })[];
  const redact = (text: string) => modelDiagnostic(text, ...keys);
  const events: TaskEvent[] = rows.flatMap(row => {
    const source = JSON.parse(row.data) as Record<string, unknown>;
    const messageSettlement = row.kind === 'message' && source.phase === 'settled' &&
      typeof source.activityId === 'string' && (source.messageSettled === 'narration' || source.messageSettled === 'public');
    if (source.hideFromLog && !messageSettlement) return [];
    const data: TaskEvent['data'] = messageSettlement ? { hideFromLog: true } : {};
    for (const key of ['activityId', 'phase', 'toolName', 'streamed', 'logOnly', 'messageSettled', 'messageStreaming', 'textLength', 'oversized', 'modelAvailability', 'compaction'])
      if (source[key] !== undefined && (typeof source[key] !== 'object' || source[key] === null)) data[key] = source[key];
    // Tool output may contain file contents, skill instructions or credentials.
    if (row.kind === 'message' && !messageSettlement) {
      if (typeof source.output === 'string') data.output = redact(source.output);
      else if (typeof source.message === 'object' && source.message !== null && 'role' in source.message &&
        source.message.role === 'assistant' && 'content' in source.message && typeof source.message.content === 'string')
        data.output = redact(source.message.content);
    }
    const isTool = row.kind === 'tool' || (row.kind === 'error' && typeof source.toolName === 'string');
    const tool = typeof source.toolName === 'string' ? redact(source.toolName) : 'tool';
    if (source.toolName != null) data.toolName = tool;
    const summary = isTool ? tool : redact(row.summary);
    return [{ seq: row.seq, taskId: row.taskId, sessionId: row.sessionId, actorId: row.actorId, role: row.role,
      kind: row.kind, summary, model: row.model, data, createdAt: row.createdAt }];
  });
  const execution = monitor(e, store.monitorSnapshot(e.id));
  // The detail may read this execution's full model history, never other members'.
  const modelRows = store.raw.prepare('SELECT * FROM model_activity_intervals WHERE taskId = ? AND executionId = ? ORDER BY id').all(taskId, e.id) as import('./model-activity-store.js').ModelActivityRecord[];
  const registered = store.raw.prepare('SELECT 1 FROM model_activity_executions WHERE taskId = ? AND executionId = ?').get(taskId, e.id);
  const activeIds = new Set(store.modelActivity.recent({ taskId, executionId }).active.map(row => row.id));
  execution.modelActivity = { collection: registered ? 'recorded' : 'unrecorded', attempts: [], phases: [] };
  for (const row of modelRows) {
    const interval = { id: row.id, startedAt: row.startedAt, sampledAt: row.sampledAt, endedAt: row.endedAt, elapsedMs: row.elapsedMs,
      state: row.endedAt ? 'ended' as const : activeIds.has(row.id) ? 'active' as const : 'incomplete' as const };
    if (row.kind === 'attempt') execution.modelActivity.attempts.push({ ...interval, purpose: row.purpose ?? 'unknown', parentId: row.parentId, retryOf: row.retryOf,
      requests: row.requests, responseHeadersAt: row.responseHeadersAt, firstProgressAt: row.firstProgressAt, firstProgressKind: row.firstProgressKind,
      lastProgressAt: row.lastProgressAt, lastProgressKind: row.lastProgressKind, outcome: row.outcome as import('../shared/contracts.js').ModelAttemptOutcome | null });
    else execution.modelActivity.phases.push({ ...interval, kind: row.kind, parentId: row.parentId, outcome: row.outcome as import('../shared/contracts.js').MonitorModelPhase['outcome'] });
  }
  const settlement = store.workerSettlement(taskId, e.id);
  return {
    execution,
    activity: activity(store.workerActivity(e.id), e),
    work: store.workerAssignment(taskId, e.id),
    settlement: settlement && {
      ...settlement,
      result: settlement.result == null ? null : redact(settlement.result),
      reason: settlement.reason == null ? null : redact(settlement.reason),
    },
    result: e.result == null ? null : redact(e.result),
    events,
  };
}
