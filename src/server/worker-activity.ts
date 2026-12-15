import type { WorkerActivity, WorkerCurrentActivity } from "../shared/worker-observability.js";
import type { ModelActivityRecord, ModelActivityStore } from "./model-activity-store.js";

type ToolKind = Extract<WorkerCurrentActivity["kind"], "read" | "write" | "search" | "command" | "tool">;
type Owner = { taskId: string; executionId: string };

/** Tool names are classified by an allowlist. Arguments and results must never be passed here. */
export function safeToolKind(name: string): ToolKind {
  switch (name) {
    case "read": return "read";
    case "write": case "edit": return "write";
    case "grep": case "find": case "ls": return "search";
    case "bash": return "command";
    default: return "tool";
  }
}

/** Ephemeral tool projection. Replay only trusted, already-public tool start/end events on recovery. */
export class WorkerActivityCollector {
  private readonly tools = new Map<string, WorkerCurrentActivity>();
  private readonly ended = new Set<string>();
  private last: string | null = null;
  private terminal = false;

  constructor(private readonly models: ModelActivityStore, private readonly owner: Owner,
    private readonly changed: () => void = () => {}) {}

  private advance(at: string) {
    if (!Number.isFinite(Date.parse(at))) return false;
    if (!this.last || Date.parse(at) > Date.parse(this.last)) this.last = at;
    return true;
  }

  start() {
    this.terminal = false;
    this.tools.clear();
    this.ended.clear();
    this.progress();
  }

  toolStart(id: string, name: string, at = new Date().toISOString()) {
    if (this.terminal || this.ended.has(id) || this.tools.has(id) || !this.advance(at)) return;
    this.tools.set(id, { kind: safeToolKind(name), startedAt: at });
    this.changed();
  }

  toolEnd(id: string, at = new Date().toISOString()) {
    if (this.terminal || this.ended.has(id) || !this.advance(at)) return;
    this.ended.add(id);
    this.tools.delete(id);
    this.changed();
  }

  /** Use for validated lifecycle/submission events, never for individual token deltas. */
  progress(at = new Date().toISOString()) {
    if (this.terminal || !this.advance(at)) return;
    this.changed();
  }

  finish(at = new Date().toISOString()) {
    if (this.terminal || !this.advance(at)) return;
    this.terminal = true;
    this.tools.clear();
    this.changed();
  }

  read(): WorkerActivity {
    const { latest, active } = this.models.recent(this.owner);
    const modelTime = latest && [latest.startedAt, latest.lastProgressAt, latest.endedAt].filter((at): at is string => !!at).sort().at(-1);
    const lastActivityAt = modelTime && (!this.last || Date.parse(modelTime) > Date.parse(this.last)) ? modelTime : this.last;
    if (this.terminal) return { current: null, lastActivityAt: this.last };
    const tool = [...this.tools.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
    if (tool) return { current: tool, lastActivityAt };
    const priority = (row: ModelActivityRecord) => row.kind === "http_503" ? 4 : row.kind === "sdk_retry" ? 3 : row.kind === "attempt" ? 2 : 1;
    const model = active.sort((a, b) => priority(b) - priority(a) || b.id - a.id)[0];
    if (!model) return { current: null, lastActivityAt };
    const kind: WorkerCurrentActivity["kind"] = model.kind === "attempt"
      ? model.firstProgressAt ? "generating" : "model_wait" : model.kind;
    return { current: { kind, startedAt: model.startedAt }, lastActivityAt };
  }
}
