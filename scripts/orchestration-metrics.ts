import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { z } from "zod";
import { orchestrationFixture } from "./orchestration-fixture.js";
import { assertSchedulingPair, type SchedulingIdentity } from "./harness-comparison.js";

// Optional, reviewed classifications. A repeated command alone proves neither
// identical inputs nor duplicated work. Missing reviews stay unknown.
const ms = z.number().nonnegative();
const span = z.tuple([ms, ms]).refine(([start, end]) => end >= start);
const reviewSchema = z.strictObject({
  taskId: z.string(),
  checks: z.array(z.enum(["necessary", "duplicate", "unknown"])).optional(),
  firstPass: z.enum(["passed", "failed", "not-entered"]).optional(),
  // A reviewer verified the actual click and assertion in this earlier
  // development command. Never infer coverage from the command's name.
  e2eEvent: z.number().int().positive().optional(),
  rework: z.array(z.strictObject({ interval: span, tokens: ms.nullable() })).optional(),
  interventions: z.array(span).optional(),
  recovery: z.array(z.strictObject({ failed: ms, authorized: ms.nullable(), progress: ms.nullable() })).optional(),
});
type Review = z.infer<typeof reviewSchema>;
type Run = {
  identity: SchedulingIdentity; matched: boolean; taskId: string; goalRevision: number; status: string;
  confirmationAt: number; elapsedMs: number | null; tokens: { total: number } | null;
  coverage: { complete: boolean }; peak: number;
  workers: { id: string; start?: string }[];
};

function duration(intervals: [number, number][]) {
  let end = 0, sum = 0;
  for (const [from, to] of intervals.slice().sort(([a], [b]) => a - b)) {
    sum += Math.max(0, to - Math.max(from, end));
    end = Math.max(end, to);
  }
  return sum;
}
function difference(start: number | null, end: number | null) {
  return start != null && end != null && end >= start ? end - start : null;
}

export function reviewMetrics(review?: Review) {
  const known = review?.checks?.filter(c => c !== "unknown");
  return {
    duplicate: known?.filter(c => c === "duplicate").length ?? null,
    classified: known?.length ?? null,
    unknown: review?.checks?.filter(c => c === "unknown").length ?? null,
    firstPass: review?.firstPass ?? null,
    reworkMs: review?.rework ? duration(review.rework.map(r => r.interval)) : null,
    reworkTokens: review?.rework?.every(r => r.tokens != null)
      ? review.rework.reduce((sum, r) => sum + r.tokens!, 0) : null,
    interventions: review?.interventions?.length ?? null,
    interventionMs: review?.interventions ? duration(review.interventions) : null,
    recovery: review?.recovery?.map(r => ({
      totalMs: difference(r.failed, r.progress), externalMs: difference(r.failed, r.authorized),
      afterAuthorizationMs: difference(r.authorized, r.progress),
    })) ?? null,
  };
}

export type Boundary = { id: string; stage: string; time: number; schedulingSeq?: number | null };

export function workItemBoundaries(db: Database.Database, taskId: string, goalRevision: number): Boundary[] {
  const rows = db.prepare(`SELECT json_extract(data,'$.workItemId') AS id, createdAt,
    coalesce(json_extract(data,'$.scheduling'),json_extract(data,'$.workItemStatus')) AS stage,
    json_extract(data,'$.schedulingSeq') AS schedulingSeq
    FROM events WHERE taskId=? AND json_extract(data,'$.goalRevision')=?
    AND json_type(data,'$.workItemId')='text'
    AND ((kind='task' AND json_type(data,'$.workItemStatus')='text')
      OR (kind='agent' AND json_type(data,'$.scheduling')='text'))
    ORDER BY seq`).all(taskId, goalRevision) as
    { id: string; createdAt: string; stage: string; schedulingSeq: number | null }[];
  return rows.map(({ id, stage, createdAt, schedulingSeq }) => ({ id, stage, time: Date.parse(createdAt), schedulingSeq }));
}

function readyTime(events: Boundary[], id: string, dependencies: string[]) {
  const admitted = events.find(e => e.id === id && e.stage === "queued");
  const ends = dependencies.map(dep => events.find(e => e.id === dep && e.stage === "completed"));
  if (!admitted || ends.some(e => !e)) return null;
  return Math.max(admitted.time, ...ends.map(e => e!.time));
}

const schedulingStages = new Set(["dependencies", "path", "slot", "reserved", "returned", "started"]);

export function readyWait(events: Boundary[], id: string, dependencies: string[]) {
  const ready = readyTime(events, id, dependencies);
  if (ready === null || !Number.isFinite(ready)) return null;
  const own = events.filter(e => e.id === id && schedulingStages.has(e.stage));
  const startIndex = own.findIndex(e => e.stage === "started");
  const started = own[startIndex];
  const reserved = own[startIndex - 1];
  if (!started || reserved?.stage !== "reserved" ||
      !Number.isFinite(reserved.time) || !Number.isFinite(started.time) ||
      ready > reserved.time || reserved.time > started.time) return null;

  const recorded = own.slice(0, startIndex + 1);
  const hasSequence = recorded.some(e => e.schedulingSeq != null);
  if (hasSequence && (reserved.schedulingSeq == null || started.schedulingSeq !== reserved.schedulingSeq + 1))
    return null;

  const bounds = { totalMs: reserved.time - ready, initializationMs: started.time - reserved.time };
  // A missing transition can look like an uninterrupted wait in older traces.
  if (!recorded.every((e, index) => e.schedulingSeq === index + 1)) return { ...bounds, waits: null };

  const waits = { path: 0, slot: 0, recheck: 0 };
  for (const [index, event] of recorded.slice(0, -2).entries()) {
    const next = recorded[index + 1]!;
    if (!Number.isFinite(event.time) || next.time < event.time ||
        (event.stage === "reserved" && next.stage !== "returned") ||
        (next.stage === "returned" && event.stage !== "reserved"))
      return { ...bounds, waits: null };
    const bucket = event.stage === "reserved" ? "recheck" : event.stage;
    if (bucket === "path" || bucket === "slot" || bucket === "recheck") {
      if (event.time < ready) return { ...bounds, waits: null };
      waits[bucket] += next.time - event.time;
    }
  }
  return { ...bounds, waits };
}

const terminalStages = new Set(["completed", "failed", "blocked", "cancelled"]);

export function lastWorkItemSettlement(events: Boundary[]) {
  const pending = new Set<string>();
  let last: number | null = null;
  for (const { id, stage, time } of events) {
    if (stage === "queued") pending.add(id);
    if (!terminalStages.has(stage)) continue;
    if (!pending.delete(id) || !Number.isFinite(time) || (last !== null && time < last)) return null;
    last = time;
  }
  return pending.size ? null : last;
}

export function modelRequests(attempts: { requests: number | null }[]) {
  const known = attempts.filter(a => a.requests != null);
  return { attempts: attempts.length, unknownRequests: attempts.length - known.length,
    requests: known.length ? known.reduce((sum, a) => sum + a.requests!, 0) : null };
}

export function leadPhases(confirmation: number, delivered: number | null,
  workers: { start?: string }[], last: number | null,
  attempts: { startedAt: string; requests: number | null }[]) {
  const first = Math.min(...workers.flatMap(w => w.start ? [Date.parse(w.start)] : []));
  const count = (from: number, until: number) => {
    const calls = attempts.filter(a => from <= Date.parse(a.startedAt) && Date.parse(a.startedAt) < until);
    return calls.some(a => a.requests === null) ? null : calls.reduce((s, a) => s + a.requests!, 0);
  };
  const knownStart = Number.isFinite(first) && confirmation <= first && (delivered === null || first <= delivered);
  const ordered = knownStart && last !== null && first <= last && (delivered === null || last <= delivered);
  return {
    beforeMs: knownStart ? first - confirmation : null,
    workerMs: ordered ? last - first : null,
    closingMs: ordered ? difference(last, delivered) : null,
    beforeRequests: knownStart ? count(confirmation, first) : null,
    duringRequests: ordered ? count(first, last) : null,
    closingRequests: ordered && delivered !== null ? count(last, delivered) : null,
    afterDeliveryRequests: delivered === null ? null : count(delivered, Infinity),
  };
}

export function withoutModelErrors<T extends { failed: number; retries: number; http503: number }>(groups: T[][]) {
  return groups.filter(group => group.every(r => !r.failed && !r.retries && !r.http503));
}

async function readRun(folder: string, critical: string) {
  const run: Run = JSON.parse(await readFile(join(folder, "evidence.json"), "utf8"));
  const { taskId: id, goalRevision: revision, identity } = run;
  if (!run.matched) throw Error("Unmatched runtime " + id);
  let review: Review | undefined;
  try {
    review = reviewSchema.parse(JSON.parse(await readFile(join(folder, "review.json"), "utf8")));
    if (review.taskId !== id) throw Error("Wrong task in review");
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
  const db = new Database(join(folder, "data/pidone.sqlite"), { readonly: true, fileMustExist: true });
  try {
    const attempts = db.prepare("SELECT requests FROM model_activity_intervals WHERE taskId=? AND kind='attempt'")
      .all(id) as { requests: number | null }[];
    const stages = workItemBoundaries(db, id, revision);
    const work = db.prepare(`SELECT workItemId,executionId,dependencies FROM worker_assignments WHERE taskId=? AND goalRevision=?
      AND EXISTS(SELECT 1 FROM json_each(ownedPaths) WHERE value=?) ORDER BY rowid LIMIT 1`)
      .get(id, revision, critical) as {workItemId: string; executionId: string | null; dependencies: string} | undefined;
    const dependencies: string[] = work ? JSON.parse(work.dependencies) : [];
    const start = run.workers.find(w => w.id === work?.executionId)?.start;
    const task = db.prepare("SELECT json_extract(result,'$.deliveredAt') AS delivered FROM tasks WHERE id=? AND goalRevision=?")
      .get(id, revision) as { delivered: string | null };
    const checks = db.prepare("SELECT id,createdAt,codeSha,command FROM checks WHERE taskId=? AND goalRevision=? AND kind='browser' AND exitCode=0 ORDER BY rowid")
      .all(id, revision) as { id: string; createdAt: string; codeSha: string; command: string }[];
    const first = checks.find(check => {
      const steps = JSON.parse(check.command) as {action:string; selector:string; value:string}[];
      const click = steps.findIndex(s => s.action === "click" && s.selector === "#go");
      return click >= 0 && steps.slice(click + 1).some(s => s.action === "text" && s.selector === "#out" && s.value === "Ready");
    });
    const earlier = review?.e2eEvent && db.prepare(`SELECT seq,createdAt FROM events
      WHERE seq=? AND taskId=? AND kind='tool' AND json_extract(data,'$.toolName')='bash'
      AND json_extract(data,'$.phase')='end'`).get(review.e2eEvent, id) as
      {seq:number;createdAt:string} | undefined;
    if (review?.e2eEvent && (!earlier || revision !== 1)) throw Error("Unconfirmed E2E event " + id);
    const e2e = earlier && (!first || earlier.createdAt < first.createdAt)
      ? { event: earlier.seq, codeSha: null, goalRevision: revision, createdAt: earlier.createdAt }
      : first ? { id: first.id, codeSha: first.codeSha, goalRevision: revision, createdAt: first.createdAt } : null;
    return {
      id, identity, status: run.status, peak: run.peak, activeMs: run.elapsedMs,
      deliveryMs: difference(run.confirmationAt, task.delivered ? Date.parse(task.delivered) : null),
      firstE2EMs: difference(run.confirmationAt, e2e ? Date.parse(e2e.createdAt) : null),
      e2e,
      criticalId: work?.workItemId ?? null,
      readyToStartMs: work && start ? difference(readyTime(stages, work.workItemId, dependencies), Date.parse(start)) : null,
      criticalWait: work ? readyWait(stages, work.workItemId, dependencies) : null,
      tokens: run.tokens?.total ?? null, coverage: run.coverage,
      ...modelRequests(attempts), ...reviewMetrics(review),
    };
  } finally { db.close(); }
}

function median(input: (number | null)[]) {
  const values = input.filter(v => v != null).sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length ? (values[mid]! + values[values.length - 1 - mid]!) / 2 : null;
}

type Sample = Pick<Awaited<ReturnType<typeof readRun>>, "status" | "tokens" | "firstPass" | "classified" |
  "duplicate" | "deliveryMs" | "activeMs" | "firstE2EMs" | "criticalWait">;
export function summarize(rows: Sample[]) {
  const delivered = rows.filter(r => r.status === "completed").length;
  const entered = rows.filter(r => r.firstPass === "passed" || r.firstPass === "failed");
  const classified = rows.reduce((sum, r) => sum + (r.classified ?? 0), 0);
  return {
    samples: rows.length, delivered, deliveryRate: rows.length ? delivered / rows.length : null,
    recordedTokensPerAcceptedTask: delivered && rows.every(r => r.tokens != null)
      ? rows.reduce((sum, r) => sum + r.tokens!, 0) / delivered : null,
    firstPassRate: entered.length ? entered.filter(r => r.firstPass === "passed").length / entered.length : null,
    notEntered: rows.filter(r => r.firstPass === "not-entered").length,
    duplicateRate: classified ? rows.reduce((sum,r) => sum + (r.duplicate ?? 0), 0) / classified : null,
    medianDeliveryMs: median(rows.map(r => r.deliveryMs)), medianActiveMs: median(rows.map(r => r.activeMs)),
    medianFirstE2EMs: median(rows.map(r => r.firstE2EMs)), medianReadyWaitMs: median(rows.map(r => r.criticalWait?.totalMs ?? null)),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) throw Error("Expected one or more sample directories");
  for (const scenario of ["local", "parallel", "chain"] as const) {
    const groups = ["A","B","C"] as const;
    const samples = [];
    for (const dir of dirs) {
      const runs = await Promise.all(groups.map(g => readRun(join(dir, scenario, g), orchestrationFixture(scenario).critical)));
      runs.forEach((r,i) => {
        if (r.identity.variant !== groups[i]) throw Error("Unexpected variant");
        assertSchedulingPair(runs[0]!.identity, r.identity);
        assertSchedulingPair(runs[1]!.identity, r.identity);
      });
      samples.push(...runs);
    }
    for (const variant of groups) {
      const rows = samples.filter(row => row.identity.variant === variant);
      console.log(JSON.stringify({scenario, variant, ...summarize(rows), rows}));
    }
  }
}
