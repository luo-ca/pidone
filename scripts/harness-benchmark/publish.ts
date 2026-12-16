import { mkdir, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { writeJson, hash } from "./checkout.js";
import { compare, counts, duration, groupKey, modelName, modeTotals, percent, renderReport, samples } from "./scores.js";
import { runId, runRecord, type RunRecord, type Variant } from "./records.js";

const references = z.record(z.string().regex(/^(solo|team|auto):[0-9a-f]{64}$/), runId);
const cohort = (batch: RunRecord, mode: Variant) => `${mode}:${hash(groupKey(batch, mode))}`;

async function readOptional<T>(read: () => Promise<T>, fallback: T) {
  try { return await read(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

async function readBatch(path: string) {
  const batch = runRecord.parse(JSON.parse(await readFile(path, "utf8")));
  if (batch.origin !== "live" || batch.state === "running" || batch.runs.every(row => row.taskId === null))
    throw new Error("只能导出有正式 Task 记录的真实模型批次。");
  // Public exports never include the lead's free-form local explanation.
  for (const row of batch.runs) delete row.strategyReason;
  return batch;
}

function assignment(batch: RunRecord) {
  return modelName(batch.model) + (batch.roles ? " / Worker " + batch.roles.worker.id + " (" + batch.roles.worker.protocol + ")" : "");
}

function csv(batch: RunRecord) {
  const records = batch.runs;
  const keys = ["task", "repeat", "variant", "status", "reason", "taskId", "base", "delivered", "elapsedMs",
    "input", "output", "cacheRead", "cacheWrite", "tokens", "tokenCoverage", "calls", "retries", "workers", "peak", "window",
    "formal", "independent", "executionStrategy", "sameResponse", "strategyValid", "strategyFailure", "delegateCalls"] as const;
  const values = records.map(s => {
    const t = s.tokens;
    const fields = { ...s, input: t?.input, output: t?.output, cacheRead: t?.cacheRead, cacheWrite: t?.cacheWrite,
      tokens: t?.total, tokenCoverage: t ? (t.complete ? "complete" : "partial") : "unknown" };
    const cells = keys.map(key => fields[key] ?? "");
    if (batch.suite==="efficiency") {
      const t=s.timing;
      cells.push(...[t?.investigation,t?.workerUnion,t?.overlap,t?.review,t?.delivery,t?.submissions,t?.rejections.length,t?.sourceRejections,
        t?.rejections.map(ms=>ms??"-").join(" "),t?.requests,t?.firstProgress,t?.progressSamples,t?.pauses,t?.attempts].map(v=>v??""));
    }
    if (batch.schedule) cells.push(records.indexOf(s) + 1 < batch.schedule.parallelFrom ? "serial" : "parallel");
    if (batch.roles) {
      const observed = [...new Set(s.thinking.map(a =>
        [a.role, a.model?.id, a.model?.protocol, a.level, a.model?.window].join(":")))].join(" ");
      cells.push(batch.roles.taskLead.id, batch.roles.taskLead.protocol, batch.roles.worker.id, batch.roles.worker.protocol, observed);
    }
    return cells.join(",");
  });
  const suffix = batch.roles ? ",leadModel,leadProtocol,workerModel,workerProtocol,observedRoles" : "";
  return [keys.join(",") + (batch.suite==="efficiency" ? ",investigationMs,workerUnionMs,overlapMs,reviewMs,deliveryMs,submissions,rejections,sourceRejections,resubmitMs,requests,firstProgressMedianMs,progressSamples,pauses,formalCalls":"") + (batch.schedule ? ",schedule" : "") + suffix, ...values, ""].join("\n");
}

export async function publish(localRoot: string, publicRoot: string, id: string, referenceId?: string) {
  runId.parse(id);
  if (referenceId) runId.parse(referenceId);
  await mkdir(localRoot, { recursive: true });
  const lockPath = join(localRoot, "export.lock");
  const lock = await open(lockPath, "wx", 0o600).catch(error => {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error("已有导出正在进行，请稍后重试。");
    throw error;
  });
  try {
    await lock.writeFile(String(process.pid));
    return await exportRun(localRoot, publicRoot, id, referenceId);
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

async function exportRun(localRoot: string, publicRoot: string, id: string, referenceId?: string) {
  const resultRoot = join(publicRoot, "results");
  await mkdir(resultRoot, { recursive: true });
  const referencePath = join(resultRoot, "references.json");
  const pinned = await readOptional(async () => references.parse(JSON.parse(await readFile(referencePath, "utf8"))), {});
  const batches = await Promise.all((await readdir(resultRoot, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && runId.safeParse(entry.name).success)
    .map(async entry => {
      const batch = await readBatch(join(resultRoot, entry.name, "summary.json"));
      if (batch.id !== entry.name) throw new Error("公开批次与目录归属不一致。");
      return batch;
    }));
  const previous = batches.find(batch => batch.id === id);
  const record = await readOptional(() => readBatch(join(localRoot, id, "run.json")), previous);
  if (!record || record.id !== id) throw new Error("没有找到选定的真实批次。");
  if (previous && JSON.stringify(previous) !== JSON.stringify(record)) throw new Error("这个运行 ID 已导出且内容不同，原记录已保留。");
  if (!previous) batches.push(record);

  if (referenceId) {
    const ref = batches.find(batch => batch.id === referenceId);
    if (!ref) throw new Error("参照批次需要在本次选择中或已公开。");
    const modes = (["solo", "team", "auto"] as const).filter(mode =>
      (mode !== "auto" || record.routing && ref.routing) && cohort(record, mode) === cohort(ref, mode));
    if (!modes.length) throw new Error("所选参照与该批次的题库、Harness 或运行条件不匹配。");
    let applied = false;
    for (const mode of modes) {
      const key = cohort(record, mode);
      if (pinned[key] === ref.id) applied = true;
      if (pinned[key] || compare(ref, mode, ref, mode, false)?.time == null) continue;
      pinned[key] = ref.id;
      applied = true;
    }
    if (!applied) throw new Error("各匹配模式已有固定参照，或选定的参照未通过整套验收。");
  }

  if (!previous) {
    const staging = join(resultRoot, "." + randomUUID());
    await mkdir(staging);
    try {
      await Promise.all([
        writeFile(join(staging, "report.md"), renderReport(record)),
        writeFile(join(staging, "runs.csv"), csv(record)),
        writeJson(join(staging, "summary.json"), record),
      ]);
      await rename(staging, join(resultRoot, id));
    } finally { await rm(staging, { recursive: true, force: true }); }
  }
  await writeJson(referencePath, pinned);
  const staging = join(publicRoot, ".leaderboard-" + randomUUID() + ".tmp");
  try {
    await writeFile(staging, renderLeaderboard(batches, pinned));
    await rename(staging, join(publicRoot, "LEADERBOARD.md"));
  } finally { await rm(staging, { force: true }); }
  return join(resultRoot, id);
}

const reportLink = (batch: RunRecord) => `[${batch.id}](results/${batch.id}/report.md)`;

export function renderLeaderboard(batches: RunRecord[], pinned: Record<string, string>) {
  const ordered = batches.filter(b=>b.suite!=="efficiency").sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id));
  const lines = ["# PiDone Harness Benchmark results", "", "Time saved is the primary score. Token savings are shown separately. [Run and scoring guide](README.md).", ""];
  const efficiency = batches.filter(b=>b.suite==="efficiency");
  if (efficiency.length) lines.push("## Auto / Solo efficiency", "",
    ...efficiency.map(b=>"- "+modelName(b.model)+" · "+(b.tasks.length===1?"diagnostic":b.schedule?"observations":"paired")+" · "+reportLink(b)), "");
  for (const mode of ["solo", "team", "auto"] as const) {
    const eligible = ordered.filter(batch => mode !== "auto" || batch.routing);
    if (mode === "auto" && !eligible.length) continue;
    lines.push(mode === "solo" ? "## Single Agent" : mode === "auto" ? "## Auto" : "## Multi Agent", "");
    for (const key of new Set(eligible.map(batch => cohort(batch, mode)))) {
      const ref = ordered.find(batch => batch.id === pinned[key] && cohort(batch, mode) === key);
      const group = ordered.filter(batch => cohort(batch, mode) === key);
      const example = group[0]!;
      lines.push(`### ${example.suite.toUpperCase()} · ${key.split(":")[1]!.slice(0, 10)}`, "",
        ref ? `Reference · \`${assignment(ref)}\` · ${reportLink(ref)}` : "Reference pending. Results remain available by run.", "",
        "| Model | Protocol | Run | n | Passes | Seconds | Tokens | Time saved | Tokens saved |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
      const rows = group.map(batch => ({ batch, score: ref ? compare(ref, mode, batch, mode, false) : null }));
      rows.sort((a, b) => (b.score?.time ?? -Infinity) - (a.score?.time ?? -Infinity));
      for (const { batch, score } of rows) {
        const total = modeTotals(batch, mode);
        lines.push(`| \`${assignment(batch)}\` | ${batch.model.protocol} | ${reportLink(batch)} | ${batch.repeats} | ${counts(samples(batch, mode))} | ${duration(total.ms)} | ${total.tokens ?? "—"} | ${percent(score?.time)} | ${percent(score?.tokens)} |`);
      }
      lines.push("");
    }
    if (!ordered.length) lines.push("No published runs yet.", "");
  }
  lines.push("## Collaboration and Harness history", "",
    "| Model | Suite | Run | Candidate | Baseline | Team vs solo time | Team vs solo Tokens | Current vs baseline time | Current vs baseline Tokens |",
    "| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |");
  for (const batch of ordered) {
    const team = compare(batch, "solo", batch, "team", true);
    const baselineLabel = batch.baseline
      ? `\`${batch.baseline.slice(0, 12)}\` (${batch.baselineRuntime ? "Runtime + Harness" : "Harness only"})`
      : "—";
    const baseline = batch.baseline ? compare(batch, "baseline", batch, "team", true) : null;
    lines.push(`| \`${assignment(batch)}\` | ${batch.suite} | ${reportLink(batch)} | \`${batch.candidate.slice(0, 12)}\` | ${baselineLabel} | ${percent(team?.time)} | ${percent(team?.tokens)} | ${percent(baseline?.time)} | ${percent(baseline?.tokens)} |`);
  }
  return [...lines, ""].join("\n");
}
