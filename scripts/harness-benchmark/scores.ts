import type { RunRecord, Sample, Variant } from "./records.js";

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : average([sorted[middle - 1]!, sorted[middle]!]);
}

const valid = (value: number | null, baseline = false): value is number =>
  value !== null && Number.isFinite(value) && (baseline ? value > 0 : value >= 0);

function savings(reference: number, sample: number) {
  return (reference - sample) / reference * 100;
}

const seconds = (run: Sample) => run.elapsedMs;
const tokens = (run: Sample) => run.tokens?.complete ? run.tokens.total : null;

function metric(before: Sample[], after: Sample[], value: (run: Sample) => number | null, paired: boolean) {
  const refs = before.map(value);
  const measurements = after.map(value);
  if (!before.length || !after.length || [...before, ...after].some(s => s.status !== "passed") ||
      !refs.every(v => valid(v, true)) || !measurements.every(v => valid(v))) return null;
  if (!paired) return savings(median(refs), median(measurements));
  if (before.length !== after.length || !before.every((row, i) => row.repeat === after[i]?.repeat)) return null;
  return median(measurements.map((value, i) => savings(refs[i]!, value)));
}

export function samples(batch: RunRecord, variant: Variant) {
  return batch.runs.filter(sample => sample.variant === variant);
}

export function counts(records: Sample[]) {
  return `${records.filter(record => record.status === "passed").length}/${records.length}`;
}

export function modeTotals(batch: RunRecord, mode: Variant) {
  const rows = samples(batch, mode);
  const total = (metric: (s: Sample) => number | null) => {
    if (!rows.length || rows.some(s => s.status !== "passed")) return null;
    const values = batch.tasks.map(task => rows.filter(s => s.task === task).map(metric));
    if (values.some(group => !group.length || group.some(v => !valid(v)))) return null;
    return values.reduce((sum, group) => sum + median(group as number[]), 0);
  };
  return { ms: total(seconds), tokens: total(tokens) };
}

export function compare(reference: RunRecord, refMode: Variant, current: RunRecord, mode: Variant, paired: boolean) {
  if (reference.suiteDigest !== current.suiteDigest || reference.suite !== current.suite || reference.format !== current.format)
    return null;
  if (!paired && groupKey(reference, refMode) !== groupKey(current, mode)) return null;
  const cases = current.tasks.map(task => {
    const ref = samples(reference, refMode).filter(s => s.task === task).sort((a, b) => a.repeat - b.repeat);
    const measured = samples(current, mode).filter(s => s.task === task).sort((a, b) => a.repeat - b.repeat);
    return { task, time: metric(ref, measured, seconds, paired), tokens: metric(ref, measured, tokens, paired) };
  });
  const time = cases.map(r => r.time);
  const usage = cases.map(r => r.tokens);
  return {
    cases,
    time: time.every(v => v !== null) ? average(time) : null,
    tokens: usage.every(v => v !== null) ? average(usage) : null,
  };
}

// Tests against another model use the same suite, Runtime, role package,
// execution environment and configured policy. Effective settings remain visible.
export function groupKey(batch: RunRecord, mode: Variant) {
  const harness = mode === "solo" ? batch.soloHarness : mode === "team" ? batch.teamHarness : mode === "auto" ? batch.routing?.autoHarness : batch.baselineHarness;
  const runtime = mode === "baseline" ? batch.baselineRuntime ?? batch.runtime : batch.runtime;
  return JSON.stringify([batch.format, batch.suite, batch.suiteDigest, mode, harness, runtime,
    batch.environment, batch.settings, ...(batch.routing ? [batch.routing.commonHarness, batch.routing.checker] : [])]);
}

export const percent = (value: number | null | undefined) =>
  value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;

export const duration = (ms: number | null) => ms == null ? "—" : (ms / 1000).toFixed(3);
export const modelName = (model: RunRecord["model"]) => model.id + (model.label ? ` (${model.label})` : "");

export function routingRegret(batch: RunRecord) {
  const cases = batch.tasks.flatMap(task => {
    const rows = batch.runs.filter(r => r.task === task);
    if (!batch.routing || rows.length !== batch.repeats * 3 ||
        rows.some(r => r.status !== "passed" || !valid(r.elapsedMs) || !r.formal || !r.independent || !r.strategyValid) ||
        new Set(rows.map(r => r.base)).size !== 1 || new Set(rows.map(r => r.window)).size !== 1) return [];
    const time = (mode: Variant) => median(rows.filter(r => r.variant === mode).map(r => r.elapsedMs!));
    const solo = time("solo"), team = time("team"), auto = time("auto");
    const best = Math.min(solo, team);
    return best > 0 ? [{ task, solo, team, auto, best }] : [];
  });
  const reference = cases.reduce((sum, r) => sum + r.best, 0);
  const regret = reference ? (cases.reduce((sum, r) => sum + r.auto, 0) / reference - 1) * 100 : null;
  return { cases, full: cases.length === batch.tasks.length ? regret : null, regret };
}

function routingReport(batch: RunRecord) {
  if (!batch.routing) return [];
  const { cases, full, regret } = routingRegret(batch);
  const auto = samples(batch, "auto");
  const choices = (s: Sample["executionStrategy"]) => auto.filter(r => r.executionStrategy === s).length;
  const flag = (value?: boolean) => value === undefined ? "—" : value ? "yes" : "no";
  return [
    `- Auto Harness \`${batch.routing.autoHarness}\` · common instructions \`${batch.routing.commonHarness}\` · checker \`${batch.routing.checker}\``, "",
    "## Delivery and strategy", "",
    "| Mode | Delivered | Independently verified | Passed | Median seconds summed | Median Tokens summed | Actual cost |",
    "| --- | ---: | ---: | ---: | ---: | ---: | --- |",
    ...(["solo", "team", "auto"] as const).map(mode => {
      const rows = samples(batch, mode);
      const totals = modeTotals(batch, mode);
      return `| ${mode} | ${rows.filter(r => r.formal).length}/${rows.length} | ${rows.filter(r => r.independent).length}/${rows.length} | ${counts(rows)} | ${duration(totals.ms)} | ${totals.tokens ?? "—"} | unavailable |`;
    }), "",
    `Auto decisions · Single ${choices("single")} · Multi ${choices("multi")} · unknown ${choices(undefined)}`, "",
    "| Task | Round | Mode | Delivered | Independent | Strategy | Same reply | Route check | Delegations | SDK attempts | Retries | Reason |",
    "| --- | ---: | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |",
    ...batch.runs.map(r => `| ${r.task} | ${r.repeat} | ${r.variant} | ${flag(r.formal)} | ${flag(r.independent)} | ${r.executionStrategy ?? "—"} | ${flag(r.sameResponse)} | ${r.strategyFailure ?? flag(r.strategyValid)} | ${r.delegateCalls ?? "—"} | ${r.calls ?? "—"} | ${r.retries ?? "—"} | ${r.strategyReason?.replace(/[|\r\n<>]/g, " ") ?? "—"} |`), "",
    "## Routing Regret", "",
    `Full suite · ${percent(full)} · coverage ${cases.length}/${batch.tasks.length}`,
    ...(full === null && regret !== null ? [`Comparable subset only · ${percent(regret)}`] : []), "",
    "| Comparable task | Solo median (s) | Team median (s) | Auto median (s) | Faster reference (s) |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...cases.map(c => `| ${c.task} | ${duration(c.solo)} | ${duration(c.team)} | ${duration(c.auto)} | ${duration(c.best)} |`), "",
    "## Samples", "",
  ];
}

export function renderReport(batch: RunRecord) {
  const rows = batch.runs.map(s => {
    const levels = [...new Set(s.thinking.map(item => `${item.role} ${item.level ?? "—"}`))].join(", ");
    return `| ${s.task} | ${s.repeat} | ${s.variant} | ${s.status}${s.reason ? ` / ${s.reason}` : ""} | ${duration(s.elapsedMs)} | ${s.tokens?.total ?? "—"}${s.tokens && !s.tokens.complete ? " (partial)" : ""} | ${s.workers ?? "—"} | ${s.peak ?? "—"} | ${s.handoffsMs.map(gap => gap ?? "—").join(", ") || "—"} | ${levels || "—"} | ${s.window ?? "—"} |`;
  });
  const comparisons = [comparisonTable(batch, "solo", "team", "Team vs single Agent")];
  if (batch.routing) comparisons.push(comparisonTable(batch, "solo", "auto", "Auto vs Solo"), comparisonTable(batch, "team", "auto", "Auto vs Team"));
  if (batch.baseline) comparisons.push(comparisonTable(batch, "baseline", "team", batch.baselineRuntime ? "Current vs baseline Runtime and Harness" : "Current vs baseline Harness"));
  return [
    `# PiDone Harness Benchmark · ${batch.id}`, "",
    `- Model \`${modelName(batch.model)}\` · ${batch.model.protocol}`,
    `- Suite \`${batch.suite}\` · n=${batch.repeats} · ${batch.state} · ${batch.origin}`,
    `- Run started ${batch.startedAt}`,
    `- Candidate \`${batch.candidate}\`${batch.baseline ? ` · baseline \`${batch.baseline}\`` : ""}`,
    `- Runtime \`${batch.runtime}\` · team Harness \`${batch.teamHarness}\` · solo Harness \`${batch.soloHarness}\``,
    ...(batch.baselineRuntime ? [`- Baseline Runtime \`${batch.baselineRuntime}\``] : []),
    ...(batch.baselineHarness ? [`- Baseline Harness \`${batch.baselineHarness}\``] : []),
    `- Passes · single ${counts(samples(batch, "solo"))} · team ${counts(samples(batch, "team"))}${batch.routing ? ` · auto ${counts(samples(batch, "auto"))}` : ""}${batch.baseline ? ` · baseline ${counts(samples(batch, "baseline"))}` : ""}`,
    "", ...routingReport(batch), "| Task | Repeat | Mode | Outcome | Seconds | Reported Tokens | Workers | Peak | Handoffs (ms) | Thinking | Window |",
    "| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | --- | --- | ---: |", ...rows, "",
    ...comparisons, "",
  ].join("\n");
}

function comparisonTable(batch: RunRecord, before: Variant, after: Variant, title: string) {
  const result = compare(batch, before, batch, after, true);
  return [
    `## ${title}`, "",
    "| Task | Time saved | Tokens saved |", "| --- | ---: | ---: |",
    ...(result?.cases.map(row => `| ${row.task} | ${percent(row.time)} | ${percent(row.tokens)} |`) ?? []),
    `| **Suite** | **${percent(result?.time)}** | **${percent(result?.tokens)}** |`, "",
  ].join("\n");
}
