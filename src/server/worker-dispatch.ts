import { parseWorkItemResult, type WorkItemResult } from "./work-item-result.js";
import { lstatSync, realpathSync } from "node:fs";
import { lstat, opendir, realpath } from "node:fs/promises";
import { join, relative, resolve, sep, win32 } from "node:path";
import { z } from "zod";
import { thinkingLevelSchema, type Task } from "../shared/contracts.js";
import { within } from "./engineering.js";
import { AppError, errorText, newId, type Store } from "./store.js";

export const DEFAULT_WORKER_SLOTS: 3 | 8 = 3;
const MAX_OWNED_DIRECTORY_ENTRIES = 1_000;

const singleWorker = z.strictObject({
  name: z.string().trim().min(1).max(80),
  objective: z.string().trim().min(1).max(500).refine(value => !/[\r\n]/.test(value), "objective must be one sentence"),
  assignment: z.string().min(1).max(30_000).refine(value => value.trim().length > 0),
  thinkingLevel: thinkingLevelSchema.describe("根据本项分工选择思考档位"),
  skillIds: z.array(z.string().min(1)).optional().describe(
    "本项分工首轮需要的 Worker Skill ID，来自 read_scope.workerSkills",
  ),
});
const textList = z.array(z.string().trim().min(1));
const workItem = singleWorker.extend({
  id: z.string().trim().min(1),
  dependencies: textList.describe("本批或同一 Task 当前目标版本已受理的结构化 WorkItem ID，须全部成功"),
  acceptanceCriteria: textList.min(1),
  ownedPaths: textList.describe("工作区相对文件或目录，范围不确定时传空数组以独占执行"),
  expectedArtifacts: textList.min(1),
});
const group = z.strictObject({ workItems: z.array(workItem).min(1) });
// Keep a top-level object schema for model providers. Validate the two exact
// forms before admission, including required fields on the legacy form.
export const delegationInput = singleWorker.partial().extend({
  workItems: group.shape.workItems.optional().describe("批量请求的唯一顶层字段，每项在数组内填写全部分工参数"),
});

export const delegation = z.union([singleWorker, group]);

// The SDK includes the whole request in JSON Schema errors. Diagnose misplaced
// fields before that boundary without dropping them or echoing their values.
export function prepareDelegation(input: unknown) {
  if (input && typeof input === "object") {
    const batch = Object.hasOwn(input, "workItems");
    const conflicts = Object.keys(workItem.shape).filter(key =>
      Object.hasOwn(input, key) && (batch || !Object.hasOwn(singleWorker.shape, key)));
    if (conflicts.length)
      throw new AppError(400, "MIXED_DELEGATION",
        `MIXED_DELEGATION: 批量请求顶层只传 workItems，请将 ${conflicts.join("、")} 放在对应数组项内`);
  }
  return delegation.parse(input);
}
export type Delegation = z.infer<typeof delegation>;
export type WorkItem = z.infer<typeof workItem>;
type WorkerAssignment = z.infer<typeof singleWorker>;
type WriteRange = "inside" | "outside";
interface WriteReview {
  workItemId: string;
  workerId: string;
  goalRevision: number;
  path: string;
  range: WriteRange;
  waitingForThisItem: string[];
}

type WorkerResult = { workerId: string; result: string; report?: WorkItemResult };
type Outcome = {
  id: string;
  status: "completed" | "failed" | "blocked" | "cancelled";
  workerId?: string;
  result?: string;
  reason?: string;
  reportSource?: "tool" | "text";
};

interface Job {
  id: string;
  goalRevision: number;
  workerId?: string;
  status: "queued" | "starting" | "running";
  dependencies: string[];
  // A consumed category remains present with no pending path until the job settles.
  writes: Map<WriteRange, string | null>;
  controller: AbortController;
  signal: AbortSignal;
  options: Dispatch;
  input: WorkerAssignment;
  item?: WorkItem;
  root: string;
  paths: string[];
  prerequisites: Map<string, Outcome>;
  waiting?: "dependencies" | "path" | "slot";
  schedulingSeq: number;
  settled(outcome: Outcome): void;
}

interface WorkerBlocker {
  status: Job["status"] | "admitting" | "cancelling";
  workItemId?: string;
  workerId?: string;
}

export class WorkersActive extends AppError {
  constructor(readonly blockedBy: WorkerBlocker[]) {
    super(409, "WORKERS_ACTIVE", "还有 Worker 分工未结束");
  }
}

interface Dispatch {
  task: Task & { worktree: string };
  args: Delegation;
  store: Store;
  taskSignal: AbortSignal;
  serializeAdmission<T>(accept: () => Promise<T>): Promise<T>;
  prepare(signal: AbortSignal): Promise<void>;
  checkCurrent(): void;
  execute(
    assignment: WorkerAssignment,
    signal: AbortSignal,
    bind: (id: string) => () => void,
    work?: { item: WorkItem; prerequisites: Outcome[]; onWrite(path: string): void },
  ): Promise<WorkerResult>;
  onChange(continues?: boolean, outcome?: Outcome): void;
  onSettled?(assignment: WorkerAssignment): void;
}

function invalid(message: string): never {
  throw new AppError(400, "INVALID_WORK_ITEM", message);
}

function validateDependencies(items: WorkItem[], previous: Map<string, boolean>) {
  const byId = new Map<string, WorkItem>();
  for (const item of items) {
    if (byId.has(item.id)) invalid(`WorkItem ID 重复：${item.id}`);
    byId.set(item.id, item);
  }
  const visiting = new Set<string>(), visited = new Set<string>();
  function visit(item: WorkItem) {
    if (visited.has(item.id)) return;
    if (visiting.has(item.id)) invalid(`WorkItem 依赖成环：${[...visiting, item.id].join(" → ")}`);
    visiting.add(item.id);
    for (const id of item.dependencies) {
      const dependency = byId.get(id);
      if (dependency) visit(dependency);
      else if (!previous.get(id)) invalid(`${item.id} 缺少前置 WorkItem：${id}（须为当前目标已受理的结构化分工）`);
    }
    visiting.delete(item.id);
    visited.add(item.id);
  }
  for (const item of items) visit(item);
}

// Verify only the declared directory trees, without following links.
async function hasOrdinaryContents(directories: string[], signal: AbortSignal) {
  let remaining = MAX_OWNED_DIRECTORY_ENTRIES;
  try {
    while (directories.length) {
      signal.throwIfAborted();
      const directory = directories.pop()!;
      for await (const entry of await opendir(directory)) {
        signal.throwIfAborted();
        if (--remaining < 0) return false;
        const path = join(directory, entry.name);
        const stat = await lstat(path);
        if (stat.isDirectory()) directories.push(path);
        else if (!stat.isFile() || stat.nlink > 1) return false;
      }
    }
  } catch {
    signal.throwIfAborted();
    return false;
  }
  return true;
}

// An empty footprint is exclusive. Links and patterns have an uncertain
// footprint, even if their current target is inside the shared worktree.
async function ownedPaths(root: string, paths: string[], recheckSignal?: AbortSignal) {
  const pathsWithinWorktree: string[] = [];
  const directories: string[] = [];
  let exclusive = false;
  for (const path of paths) {
    if (win32.isAbsolute(path) || /^[a-z]:/i.test(path) || path.includes("\0"))
      invalid(`需要工作区内的相对路径：${path}`);
    const parts = path.replaceAll("\\", "/").split("/").filter(p => p && p !== ".");
    if (parts.includes("..")) invalid(`路径不能包含上级目录：${path}`);
    const target = join(root, ...parts);
    let current = root;
    if (!parts.length || /[*?{}\[\]]/.test(path)) exclusive = true;
    // Backslashes are literal filename characters on POSIX. Windows also
    // accepts streams and aliases such as a trailing dot or an 8.3 name.
    if ((sep === "/" && path.includes("\\")) ||
        (sep === "\\" && parts.some(part => /[:~]|[ .]$/.test(part)))) exclusive = true;
    for (const part of parts) {
      current = join(current, part);
      try {
        const stat = await lstat(current);
        if (stat.isSymbolicLink()) {
          exclusive = true;
          within(root, await realpath(current));
        }
        if (stat.isFile() && stat.nlink > 1) exclusive = true;
        if (recheckSignal && current === target && stat.isDirectory()) directories.push(current);
      } catch (error) {
        if (error instanceof AppError) throw error;
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") exclusive = true;
        break;
      }
    }
    pathsWithinWorktree.push(relative(root, target));
  }
  if (exclusive || (recheckSignal && !await hasOrdinaryContents(directories, recheckSignal))) return [];
  return pathsWithinWorktree;
}

// Reservations conservatively treat case and Unicode variants as overlapping.
function reservationKey(path: string) {
  return path.normalize("NFC").toLowerCase();
}

function writeRange(root: string, owners: string[], path: string): WriteRange | undefined {
  const key = reservationKey(path);
  let range: WriteRange | undefined = "outside";
  for (const owner of owners) {
    if (path === owner || path.startsWith(owner + sep)) return "inside";
    const ownerKey = reservationKey(owner);
    if (key !== ownerKey && !key.startsWith(ownerKey + sep)) continue;

    // An equivalent reservation key says nothing about whether these names
    // resolve to the same file or directory on this filesystem.
    const ancestor = path.split(sep).slice(0, owner.split(sep).length).join(sep);
    try {
      const declared = lstatSync(join(root, owner), { bigint: true });
      const written = lstatSync(join(root, ancestor), { bigint: true });
      if (declared.isSymbolicLink() || written.isSymbolicLink() || !declared.ino || !written.ino) {
        range = undefined;
      } else if (declared.dev === written.dev && declared.ino === written.ino) {
        return "inside";
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") range = undefined;
    }
  }
  return range;
}

function overlap(left: string[], right: string[]) {
  return !left.length || !right.length || left.some(a => right.some(b =>
    a === b || a.startsWith(b + sep) || b.startsWith(a + sep)));
}

export class WorkerPool {
  // Map insertion order is admission order, independent of graph traversal
  // and the order in which file checks or model calls resolve.
  private jobs = new Map<string, Job>();
  private active = new Set<Job>();
  private scheduled = false;
  private admissions = new Set<Promise<unknown>>();
  private admissionStop = new AbortController();
  private drains = new Set<() => void>();
  private worktreeOperation = false;

  constructor(readonly slots: 3 | 8 = DEFAULT_WORKER_SLOTS) {
    if (slots !== 3 && slots !== 8) throw new RangeError("Invalid Worker slot count");
  }

  get size() { return this.admissions.size + this.jobs.size; }
  get closing() { return this.admissionStop.signal.aborted; }
  get hasWorktreeOperation() { return this.worktreeOperation; }

  // Close this run before yielding. Jobs which crossed SDK preflight retain
  // their original Task signal, including the ability to stop them later.
  closeAdmissions() {
    const reason = new DOMException("TaskLead 调用失败，分工尚未开工", "AbortError");
    this.admissionStop.abort(reason);
    for (const job of this.jobs.values()) {
      if (job.status !== "running") job.controller.abort(reason);
    }
  }

  private dependents(job: Job) {
    return Array.from(this.jobs.values()).filter(other => other.goalRevision === job.goalRevision &&
      other.status === "queued" && !other.controller.signal.aborted && other.dependencies.includes(job.id));
  }

  pendingWriteReviews(consume = false): WriteReview[] {
    const pending: WriteReview[] = [];
    for (const job of this.jobs.values()) {
      if (!job.workerId || job.controller.signal.aborted || !job.writes.size) continue;
      const waitingForThisItem = this.dependents(job).map(other => other.id);
      if (!waitingForThisItem.length) continue;
      for (const [range, path] of job.writes) {
        if (!path) continue;
        pending.push({ workItemId: job.id, goalRevision: job.goalRevision, workerId: job.workerId,
          path, range, waitingForThisItem });
        if (consume) job.writes.set(range, null);
      }
    }
    return pending;
  }

  acknowledgeReviews(reviews: WriteReview[]) {
    for (const review of reviews) {
      const job = this.jobs.get(review.workItemId);
      if (job?.workerId === review.workerId && job.goalRevision === review.goalRevision &&
          job.writes.get(review.range) === review.path) job.writes.set(review.range, null);
    }
  }

  private reviewWrite(job: Job, root: string, footprint: string[], path: string) {
    if (!footprint.length || this.jobs.get(job.id) !== job || job.status !== "running" ||
        job.controller.signal.aborted || job.writes.size === 2) return false;
    const target = resolve(root, path);
    const local = relative(root, target);
    if (!local || !this.dependents(job).length) return false;
    try {
      // Reject aliases and targets that disappeared between the tool result and this observation.
      if (relative(target, realpathSync.native(target)) !== "") return false;
      const stat = lstatSync(target);
      if (!stat.isFile() || stat.nlink !== 1) return false;
    } catch { return false; }
    const range = writeRange(root, footprint, local);
    if (!range || job.writes.has(range)) return false;
    job.writes.set(range, local.split(sep).join("/"));
    return true;
  }

  async drain() {
    if (this.size) await new Promise<void>(resolve => this.drains.add(resolve));
  }

  private notifyIdle() {
    if (this.size) return;
    for (const resolve of this.drains) resolve();
    this.drains.clear();
  }

  requireAvailableWorktree() {
    if (this.worktreeOperation)
      throw new AppError(409, "WORKTREE_BUSY", "此 Task 的工作区正在执行正式检查或交付操作");
  }

  async exclusive<T>(action: () => Promise<T>) {
    this.requireAvailableWorktree();
    if (this.size) {
      const blockedBy: WorkerBlocker[] = Array.from(this.jobs.values(), job => ({
        workItemId: job.id, workerId: job.workerId,
        status: job.controller.signal.aborted ? "cancelling" : job.status,
      }));
      if (this.admissions.size) blockedBy.push({ status: "admitting" });
      throw new WorkersActive(blockedBy);
    }
    this.worktreeOperation = true;
    try { return await action(); }
    finally { this.worktreeOperation = false; }
  }

  private schedule = () => {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      for (const job of this.jobs.values()) {
        if (job.status !== "queued") continue;
        if (job.signal.aborted) {
          this.settle(job, this.failure(job, job.signal.reason));
          continue;
        }
        const failed = job.dependencies.filter(id => {
          const prerequisite = job.prerequisites.get(id);
          return prerequisite && prerequisite.status !== "completed";
        });
        if (failed.length) {
          this.settle(job, { id: job.id, status: "blocked", reason: `前置项未成功：${failed.join(", ")}` });
          continue;
        }
        const waiting = job.dependencies.some(id => !job.prerequisites.has(id)) ? "dependencies"
          : [...this.active].some(other => overlap(other.paths, job.paths)) ? "path"
          : this.active.size >= this.slots ? "slot" : undefined;
        if (waiting) {
          if (job.waiting !== waiting) this.timing(job, waiting);
          job.waiting = waiting;
          continue;
        }

        job.waiting = undefined;
        job.status = "starting";
        this.active.add(job);
        this.timing(job, "reserved");
        void this.runJob(job).then(outcome => {
          if (outcome) this.settle(job, outcome);
          else {
            // A preceding writer widened the footprint. Requeue exclusively
            // without moving the job to the end of the map.
            job.paths = [];
            job.status = "queued";
            this.active.delete(job);
            this.timing(job, "returned");
            this.schedule();
          }
        });
      }
    });
  };

  private timing(job: Job, stage: NonNullable<Job["waiting"]> | "reserved" | "returned" | "started") {
    const schedulingSeq = ++job.schedulingSeq;
    try {
      job.options.store.event({
        taskId: job.options.task.id, actorId: job.workerId, kind: "agent", summary: "Worker 调度",
        data: { hideFromLog: true, workItemId: job.id, goalRevision: job.goalRevision, scheduling: stage, schedulingSeq },
      });
    } catch (error) {
      console.error("Worker timing unavailable:", errorText(error));
    }
  }

  private failure(job: Job, error: unknown): Outcome {
    return { id: job.id, workerId: job.workerId, status: job.signal.aborted ? "cancelled" : "failed",
      reason: errorText(error).slice(0, 16_000) };
  }

  private settle(job: Job, outcome: Outcome) {
    const { store, task, checkCurrent } = job.options;
    job.signal.removeEventListener("abort", this.schedule);
    this.jobs.delete(job.id);
    try {
      if (outcome.reportSource) {
        job.signal.throwIfAborted();
        checkCurrent();
      }
      this.record(store, task, job, outcome.status, outcome);
    } catch (error) {
      outcome = this.failure(job, error);
      try { this.record(store, task, job, outcome.status, outcome); }
      catch (failure) { console.error("Worker settlement failed:", errorText(failure)); }
    }
    // No await or admission between committing the outcome and making all
    // affected jobs eligible for the same vacancy.
    for (const dependent of this.dependents(job)) dependent.prerequisites.set(job.id, outcome);
    this.active.delete(job);
    this.schedule();
    this.notifyIdle();
    try { job.settled(outcome); }
    catch (error) { console.error("Worker settlement notification failed:", errorText(error)); }
  }

  dispatch(options: Dispatch, inputSignal?: AbortSignal) {
    this.requireAvailableWorktree();
    const signal = AbortSignal.any([options.taskSignal, this.admissionStop.signal, ...(inputSignal ? [inputSignal] : [])]);
    const admission = this.admit(options, signal);
    this.admissions.add(admission);
    const release = () => {
      this.admissions.delete(admission);
      this.notifyIdle();
      options.onChange();
    };
    void admission.then(release, release);
    return admission;
  }

  private async admit(options: Dispatch, signal: AbortSignal) {
    const { task } = options;
    const args = delegation.parse(options.args);
    signal.throwIfAborted();
    const assignments: { id: string; input: WorkerAssignment; item?: WorkItem }[] = "workItems" in args
      ? args.workItems.map(item => ({ id: item.id, input: item, item }))
      : [{ id: newId("WI"), input: args }];
    const root = "workItems" in args ? await realpath(task.worktree) : task.worktree;
    const paths = new Map(await Promise.all(assignments.map(async ({ id, item }) =>
      [id, item ? await ownedPaths(root, item.ownedPaths) : []] as const)));
    return options.serializeAdmission(() => this.accept(options, signal, args, assignments, root, paths));
  }

  private async accept(options: Dispatch, signal: AbortSignal, args: Delegation,
    assignments: { id: string; input: WorkerAssignment; item?: WorkItem }[], root: string, paths: Map<string, string[]>) {
    const { store, task } = options;
    signal.throwIfAborted();
    await options.prepare(signal);
    signal.throwIfAborted();
    options.checkCurrent();

    const kinds = store.workerAssignmentKinds(task.id, task.goalRevision);
    const known = new Map(store.workItemOutcomes(task.id, task.goalRevision).map(row => [row.id, row]));
    if ("workItems" in args) validateDependencies(args.workItems, kinds);
    for (const { id } of assignments) {
      if (kinds.has(id) || known.has(id) || this.jobs.has(id))
        throw new AppError(409, "WORK_ITEM_CLAIMED", `分工 ID 已受理：${id}`);
    }

    let remaining = assignments.length;
    const batch = assignments.map(({ id, input, item }): Job => {
      const controller = new AbortController();
      const jobSignal = AbortSignal.any([options.taskSignal, controller.signal]);
      const dependencies = item?.dependencies ?? [];
      const prerequisites = new Map<string, Outcome>();
      for (const key of dependencies) {
        if (!kinds.has(key) || this.jobs.has(key)) continue;
        const row = known.get(key);
        // Durable success must have an attributable structured report.
        prerequisites.set(key, row?.status === "completed" && row.workerId && row.result
          ? { id: key, status: "completed", workerId: row.workerId, result: row.result }
          : { id: key, status: "blocked" });
      }
      return { id, goalRevision: task.goalRevision, status: "queued", controller,
        dependencies, writes: new Map(), signal: jobSignal, options, input, item, root,
        paths: paths.get(id)!.map(reservationKey), prerequisites, schedulingSeq: 0,
        settled: outcome => {
          options.onSettled?.(input);
          options.onChange(--remaining === 0 || controller.signal.aborted, outcome);
        },
      };
    });
    store.admitWorkerAssignments(assignments.map(({ id, input, item }) => ({
      taskId: task.id, goalRevision: task.goalRevision, workItemId: id,
      name: input.name, objective: input.objective, assignment: input.assignment,
      ownedPaths: item?.ownedPaths ?? [], dependencies: item?.dependencies ?? [],
      acceptanceCriteria: item?.acceptanceCriteria ?? [], expectedArtifacts: item?.expectedArtifacts ?? [],
    })), () => {
      for (const job of batch) {
        this.jobs.set(job.id, job);
        job.signal.addEventListener("abort", this.schedule, { once: true });
      }
    });
    this.schedule();
    return { accepted: true as const, assignmentIds: assignments.map(item => item.id), goalRevision: task.goalRevision };
  }

  private record(store: Store, task: Task, job: Job, status: string, outcome?: Outcome) {
    const event = {
      taskId: task.id, actorId: job.workerId, kind: "task" as const,
      summary: `WorkItem ${job.id} · ${status}`,
      data: {
        workItemId: job.id, workItemName: job.input.name, goalRevision: job.goalRevision,
        workItemStatus: status, reason: outcome?.reason, result: outcome?.result, reportSource: outcome?.reportSource,
      },
    };
    if (outcome?.reportSource) store.settleWorkItem(event, outcome.result ?? outcome.reason!);
    else store.event(event);
  }

  private async runJob(job: Job): Promise<Outcome | undefined> {
    const { id, signal, root, item, options } = job;
    try {
      signal.throwIfAborted();
      const current = item ? await ownedPaths(root, item.ownedPaths, job.paths.length ? signal : undefined) : [];
      if (job.paths.length && !current.length) return undefined;
      const reservation = job.paths.length ? current : [];
      signal.throwIfAborted();
      options.checkCurrent();
      this.record(options.store, options.task, job, "claimed");
      const result = await options.execute(job.input, signal, workerId => {
        // The SDK creates an execution before the assignment has passed
        // preflight. Preserve its identity even when startup is cancelled.
        options.store.bindWorkerAssignment(options.task.id, job.goalRevision, job.id, workerId);
        job.workerId = workerId;
        return () => {
          signal.throwIfAborted();
          options.checkCurrent();
          job.status = "running";
          this.timing(job, "started");
        };
      }, item && { item, prerequisites: job.dependencies.map(key => job.prerequisites.get(key)!), onWrite: path => {
        if (!signal.aborted && this.reviewWrite(job, root, reservation, path)) options.onChange();
      } });
      signal.throwIfAborted();
      options.checkCurrent();
      if (job.status !== "running" || !job.workerId || job.workerId !== result.workerId)
        throw new AppError(409, "INVALID_WORKER", "分工执行身份不匹配");
      const outcome = item ? result.report ?? parseWorkItemResult(result.result) : { status: "completed" as const, summary: result.result };
      const summary = outcome.summary.slice(0, 16_000);
      return { id, status: outcome.status, workerId: result.workerId,
        reportSource: !item ? undefined : result.report ? "tool" : "text",
        ...(outcome.status === "completed" ? { result: summary } : { reason: summary }) };
    } catch (error) {
      return this.failure(job, error);
    }
  }

  outcomes(task: Task, store: Store) {
    return store.workItemOutcomes(task.id, task.goalRevision).map(item => {
      const job = this.jobs.get(item.id);
      if (job?.goalRevision === task.goalRevision) {
        return { ...item, workerId: job.workerId ?? item.workerId,
          status: job.controller.signal.aborted ? "cancelling" : job.status };
      }
      const status = ["claimed", "queued", "cancelling"].includes(item.status) ? "interrupted" : item.status;
      return { ...item, status };
    });
  }

  unstarted(task: Task, store: Store): import('../shared/worker-observability.js').UnstartedWorker[] {
    const summaries = store.workerAssignmentSummaries(task.id).filter(row => row.goalRevision === task.goalRevision && !row.executionId);
    const outcomes = this.outcomes(task, store);
    return summaries.flatMap(row => {
      const outcome = outcomes.find(item => item.id === row.workItemId);
      if (!outcome || outcome.workerId) return [];
      const dependencies = JSON.parse(row.dependencies) as string[];
      const waiting = outcome.status === 'queued' && dependencies.some(id => outcomes.find(item => item.id === id)?.status !== 'completed');
      const state = waiting ? 'dependencies' : outcome.status === 'running' ? 'starting' : outcome.status;
      if (!['dependencies', 'queued', 'starting', 'blocked', 'failed', 'cancelling', 'cancelled', 'interrupted'].includes(state)) return [];
      return [{ goalRevision: row.goalRevision, workItemId: row.workItemId, name: row.name, objective: row.objective,
        dependencies, state: state as import('../shared/worker-observability.js').UnstartedWorker['state'], reason: outcome.reason }];
    });
  }

  cancel(task: Task, store: Store, id: string, goalRevision: number) {
    if (task.goalRevision !== goalRevision)
      throw new AppError(409, "STALE_GOAL", "撤销请求的目标版本已变化");
    const job = this.jobs.get(id);
    if (!job || job.goalRevision !== goalRevision) {
      const settled = this.outcomes(task, store).find(item => item.id === id);
      if (!settled)
        throw new AppError(404, "WORK_ITEM_NOT_FOUND", "当前 Task 和目标版本找不到这个分工");
      return settled;
    }
    if (!job.controller.signal.aborted) {
      job.controller.abort(new DOMException("TaskLead 已请求撤销分工", "AbortError"));
      this.record(store, task, job, "cancelling");
    }
    return { id, status: "cancelling", goalRevision };
  }
}
