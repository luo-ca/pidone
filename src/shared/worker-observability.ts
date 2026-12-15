import type { Execution, MonitorExecution, TaskEvent } from "./contracts.js";

/** Accepted, public delegation, kept apart from the Worker input prompt. */
export interface PublicWorkerAssignment {
  taskId: string;
  goalRevision: number;
  workItemId: string;
  name: string;
  objective: string;
  assignment: string;
  ownedPaths: string[];
  dependencies: string[];
  acceptanceCriteria: string[];
  expectedArtifacts: string[];
}

export interface WorkerSettlement {
  status: "completed" | "failed" | "blocked" | "cancelled";
  at: string;
  result: string | null;
  reason: string | null;
}

/** A work item without an execution is not a team member. */
export interface UnstartedWorker {
  goalRevision: number;
  workItemId: string;
  name: string;
  objective: string | null;
  state: "dependencies" | "queued" | "starting" | "blocked" | "failed" | "cancelling" | "cancelled" | "interrupted";
  dependencies: string[];
  reason: string | null;
}

export interface WorkerCurrentActivity {
  kind: "read" | "write" | "search" | "command" | "tool" | "model_wait" | "generating" | "sdk_retry" | "http_503" | "compaction";
  startedAt: string;
  target?: string;
}

export interface WorkerActivity {
  current: WorkerCurrentActivity | null;
  lastActivityAt: string | null;
}

export interface TeamMemberSummary extends WorkerActivity {
  id: string;
  name: string;
  role: "taskLead" | "worker";
  thinkingLevel: Execution["thinkingLevel"];
  status: Execution["status"];
  startedAt: string;
  finishedAt: string | null;
  objective: string | null;
  context: MonitorExecution["context"];
  compactions: number | null;
  hitRate: number | null;
}

/** Complete lightweight task view at an existing project event cursor. */
export interface TaskTeamSummary {
  taskId: string;
  seq: number;
  members: TeamMemberSummary[];
  unstarted: UnstartedWorker[];
}

/** Read only for the requested execution; no Worker prompt or tool arguments. */
export interface WorkerExecutionDetail {
  execution: MonitorExecution;
  activity: WorkerActivity;
  work: PublicWorkerAssignment | null;
  settlement: WorkerSettlement | null;
  result: string | null;
  events: TaskEvent[];
}
