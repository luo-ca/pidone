import { z } from "zod";
import { suites, tasks, type Suite, type TaskId } from "../../benchmarks/harness/tasks.js";

const sha = z.string().regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
export const runId = z.string().regex(/^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$/);
const publicID = z.string().regex(/^[\w.-]+$/).max(100);
const taskId = z.enum(Object.keys(tasks) as TaskId[]);
export const suiteName = z.enum(Object.keys(suites) as Suite[]);
const count = z.number().int().nonnegative();
const variant = z.enum(["solo", "team", "auto", "baseline"]);
const timestamp = z.iso.datetime();
export const fixedThinking = z.enum(["medium", "high", "xhigh"]);
export type FixedThinking = z.infer<typeof fixedThinking>;
const settings = z.object({ thinking: z.union([z.literal("low"), fixedThinking]), autoCompact: z.boolean(), thresholdPercent: count, defaultWindow: count });
const status = z.enum(["pending", "passed", "failed", "timed_out", "cancelled", "awaiting_input", "not_run"]);
const label = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 ._+()-]{0,59}$/);
export const modelLabel = label;
const modelId = z.string().max(150).regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/)
  .refine(id => !id.includes("://") && !id.includes("..") && !/^[A-Za-z]:\//.test(id));
const protocol = z.enum(["anthropic", "openai"]);
const identity = z.object({ id: modelId, protocol, window: count.positive() });
export type RoleIdentity = z.infer<typeof identity>;
export function sameModel(actual: RoleIdentity | undefined, expected: RoleIdentity) {
  return actual?.id === expected.id && actual.protocol === expected.protocol && actual.window === expected.window;
}

const scope = z.object({
  started: count.nullable(), ended: count.nullable(), settled: count.nullable(),
  member: count, phase: z.enum(["completed", "failed", "blocked", "cancelled", "queued", "claimed", "interrupted", "running", "cancelling"]),
});
const ms = z.number().nonnegative().nullable();
const timing = z.object({
  start: count.nullable(), end: count.nullable(), investigation: ms, workerUnion: ms, overlap: ms,
  review: ms, delivery: ms, submissions: count, rejections: z.array(ms), sourceRejections: count,
  requests: count.nullable(), firstProgress: ms, progressSamples: count, pauses: count, attempts: count,
});
const row = z.object({
  timing: timing.optional(),
  task: taskId, variant, repeat: count.positive(), status,
  reason: z.enum(["formal_delivery", "independent_check", "model_mismatch", "thinking_mismatch", "solo_delegated", "missing_worker",
    "work_items_mismatch", "dependency_order", "missing_common_batch", "write_contention",
    "queue_refill", "parallelism_missing", "driver_error", "recovery_missing", "missing_strategy", "strategy_mismatch", "unpaired_action"]).nullable(),
  executionStrategy: z.enum(["single", "multi"]).optional(),
  strategyReason: z.string().max(1000).optional(),
  formal: z.boolean().optional(), independent: z.boolean().optional(),
  strategyValid: z.boolean().optional(), sameResponse: z.boolean().optional(), delegateCalls: count.optional(),
  strategyFailure: z.enum(["solo_delegated", "missing_worker", "missing_strategy", "strategy_mismatch", "unpaired_action"]).optional(),
  taskId: publicID.nullable(), base: sha.nullable(), delivered: sha.nullable(), elapsedMs: z.number().nonnegative().nullable(),
  tokens: z.object({ input: count, output: count, cacheRead: count, cacheWrite: count, total: count, complete: z.boolean() }).nullable(),
  calls: count.nullable(), retries: count.nullable(), workers: count.nullable(), peak: count.nullable(),
  handoffsMs: z.array(z.number().int().nullable()),
  members: z.array(scope),
  phases: z.array(z.object({ id: publicID, kind: z.enum(["test", "spec", "browser"]), phase: z.enum(["source", "candidate", "integrated"]),
    code: sha, exitCode: z.number().int() })),
  thinking: z.array(z.object({ model: identity.optional(), role: z.enum(["taskLead", "worker"]), level: z.enum(["off", "minimal", "low", "medium", "high", "xhigh", "max"]).nullable() })),
  window: count.nullable(),
});
export const runRecord = z.object({
  format: z.literal(1), id: runId, origin: z.enum(["live", "controlled"]), state: z.enum(["running", "finished", "interrupted"]),
  suite: suiteName, suiteDigest: digest, tasks: z.array(taskId).min(1),
  startedAt: timestamp, finishedAt: timestamp.nullable(), repeats: count.positive(),
  model: z.object({ id: modelId, protocol, label: label.nullable() }),
  roles: z.object({ taskLead: identity, worker: identity }).optional(),
  locks: z.object({ source: sha, dependency: digest, timeout: count.positive(), slots: z.literal(3),
    seeds:z.array(z.object({task:taskId, sha, checker:digest})) }).optional(),
  // From this position on, the run can share the upstream with another Task.
  schedule: z.object({ parallelFrom: count.positive(), maxConcurrent: count.min(2) }).optional(),
  environment: z.object({ node: z.string().regex(/^v[0-9.]+$/), platform: publicID, arch: publicID,
    git: z.string().regex(/^[0-9.]+(?:[A-Za-z0-9.-]+)?$/), browser: z.string().regex(/^[0-9.]+$/) }),
  settings, candidate: sha, baseline: sha.nullable(), runtime: digest, teamHarness: digest, soloHarness: digest, baselineHarness: digest.nullable(),
  baselineRuntime: digest.optional(),
  routing: z.object({ autoHarness: digest, commonHarness: digest, checker: digest }).optional(),
  runs: z.array(row),
}).superRefine((batch, ctx) => {
  const efficiency = batch.suite === "efficiency";
  const strategy = batch.suite === "strategy" || efficiency;
  const diagnostic = efficiency && batch.tasks.length === 1 && suites.efficiency.some(id=>id===batch.tasks[0]);
  if (efficiency && (!batch.locks || !batch.roles || !sameModel(batch.roles.worker,batch.roles.taskLead) ||
      batch.settings.thinking !== "high" || (!diagnostic && batch.repeats !== 2) ||
      batch.locks.seeds.map(s=>s.task).join() !== batch.tasks.join() ||
      batch.runs.some(r=>r.status==="passed" && (r.base !== batch.locks?.seeds.find(s=>s.task===r.task)?.sha ||
        !r.delivered || !r.formal || !r.independent || !r.sameResponse || !r.strategyValid || !r.timing))))
    ctx.addIssue({code:"custom",message:"效率套件的锁定版本、完整交付或 High 角色配置不符"});
  if (strategy !== !!batch.roles || strategy && !batch.routing ||
      batch.routing && (!strategy && batch.suite !== "modules" || batch.baseline || batch.settings.thinking === "low"))
    ctx.addIssue({ code: "custom", message: "自动策略对照要求固定档位、对应的角色配置与题库且无旧版基线" });
  if (batch.schedule && (!strategy || batch.schedule.parallelFrom > batch.runs.length))
    ctx.addIssue({ code: "custom", message: "并行执行范围与策略题库不匹配" });
  const roles = batch.roles;
  if (roles && (batch.model.id !== roles.taskLead.id || batch.model.protocol !== roles.taskLead.protocol ||
      batch.runs.some(r => r.status === "passed" && (
        !r.thinking.some(a => a.role === "taskLead") || (r.workers && !r.thinking.some(a => a.role === "worker")) ||
        r.thinking.some(a => a.level !== batch.settings.thinking || !sameModel(a.model, roles[a.role]))))))
    ctx.addIssue({ code: "custom", message: "通过样本的角色模型、档位或窗口与配置不一致" });
  const expected = planRuns(batch.tasks, batch.repeats, batch.baseline !== null, !!batch.routing, efficiency);
  if ((!diagnostic && batch.tasks.join() !== suites[batch.suite].join()) || batch.runs.length !== expected.length ||
      batch.runs.some((sample, i) => {
        const plan = expected[i]!;
        return sample.task !== plan.task || sample.repeat !== plan.repeat || sample.variant !== plan.variant;
      })) ctx.addIssue({ code: "custom", message: "成绩记录和预定套件不匹配" });
  if (batch.baselineRuntime && !batch.baseline)
    ctx.addIssue({ code: "custom", message: "基线 Runtime 缺少对应的基线引用" });
  if ((batch.baseline === null) !== (batch.baselineHarness === null) || (batch.state === "running") !== (batch.finishedAt === null))
    ctx.addIssue({ code: "custom", message: "成绩批次状态或基线不完整" });
});
export type RunRecord = z.infer<typeof runRecord>;
export type Sample = z.infer<typeof row>;
export type Variant = z.infer<typeof variant>;
export type SampleKey = Pick<Sample, "task" | "variant" | "repeat">;

export function validateModes(options: { task?:string; alongside?:string; repeats?:number; auto?: boolean; workerModel?: string; suite: string; baseline?: string; baselineRuntime?: boolean; fixedThinking?: FixedThinking }) {
  if (options.suite === "efficiency") {
    if (options.auto || options.baseline !== undefined || options.baselineRuntime || options.workerModel ||
        options.fixedThinking !== "high" || (options.task ? !suites.efficiency.some(id=>id===options.task) : options.repeats !== 2))
      throw Error("efficiency requires --fixed-thinking high and --repeats 2 or --task <D-ID>, without --auto, --worker-model or a baseline");
  } else if (options.task || options.alongside) throw Error("--task and --alongside require --suite efficiency");
  if (options.workerModel !== undefined && options.suite !== "strategy")
    throw new Error("--worker-model requires --suite strategy");
  if (options.suite === "strategy" && !options.auto) throw new Error("--suite strategy requires --auto");
  if (options.auto && (!["modules", "strategy"].includes(options.suite) || !options.fixedThinking ||
      options.baseline !== undefined || options.baselineRuntime))
    throw new Error("--auto requires --suite modules or strategy and --fixed-thinking, without --baseline or --baseline-runtime");
}

export function planRuns(tasks: readonly TaskId[], repeats: number, baseline: boolean, auto = false, efficiency = false): SampleKey[] {
  return Array.from({ length: repeats }, (_, index) => {
    const soloFirst = index % 2 === 0;
    const modes: Variant[] = ["solo", "team", "auto"];
    const variants: Variant[] = efficiency ? (soloFirst ? ["auto","solo"] : ["solo","auto"]) : auto ? [...modes.slice(index % 3), ...modes.slice(0, index % 3)] : baseline
      ? (soloFirst ? ["solo", "baseline", "team"] : ["team", "baseline", "solo"])
      : (soloFirst ? ["solo", "team"] : ["team", "solo"]);
    return tasks.flatMap(task => variants.map(variant => ({ task, variant, repeat: index + 1 })));
  }).flat();
}

export function emptySample(key: SampleKey): Sample {
  return {
    ...key, status: "pending", reason: null, taskId: null, base: null, delivered: null, elapsedMs: null, tokens: null,
    calls: null, retries: null, workers: null, peak: null, handoffsMs: [], members: [], phases: [], thinking: [], window: null,
  };
}
