import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import * as api from "../scripts/comparison-runtime.js";
import { suites, tasks } from "../benchmarks/harness/tasks.js";
import { taskGoal } from "../benchmarks/harness/goal.js";
import type { MonitorModelAttempt, TaskMonitorView } from "../src/shared/contracts.js";
import { checkout, hash as computeDigest, node, git, pinCheck, readPinnedCheck, prepareBuild, runtimeForSample, strategyPackages, writeJson } from "../scripts/harness-benchmark/checkout.js";
import { type MemberEvidence, completeTokenCoverage, coordination, runningElapsed, strategyFailure } from "../scripts/harness-benchmark/evidence.js";
import { configureModel, modelCatalog, selectModel, selectRoles } from "../scripts/harness-benchmark/models.js";
import { publish, renderLeaderboard } from "../scripts/harness-benchmark/publish.js";
import { emptySample, planRuns, runRecord, validateModes, type RunRecord } from "../scripts/harness-benchmark/records.js";
import { redactError, runSample, seedTask, verifyHarnessLoads } from "../scripts/harness-benchmark/sample.js";
import { efficiencyPairs } from "../scripts/harness-benchmark/efficiency.js";
import { compare, groupKey, renderReport, routingRegret, strategyOverview } from "../scripts/harness-benchmark/scores.js";
import { controlledFactory, invoke, toolData } from "./fakes.js";
import { tempDir } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

const checker = resolve("benchmarks/harness/check.mjs");
const pinnedChecker = { path: checker, digest: computeDigest(readFileSync(checker)) };
const regressionPath = resolve("benchmarks/harness/check-regression.mjs");
const regressionChecker = { path: regressionPath, digest: computeDigest(readFileSync(regressionPath)) };
const soloHarness = resolve("benchmarks/harness/solo");
const secret = "model-secret-fixture";
const model = { id: "MC-000000000001", modelId: "fixture-model", protocol: "anthropic" as const,
  baseUrl: "http://127.0.0.1:9/private", apiKey: secret };

const cleanup: string[] = [];
afterEach(async () => { for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true }); });
async function directory() {
  const path = await tempDir();
  cleanup.push(path);
  return path;
}

it("lists the saved identities without selecting credentials for display and resolves explicit connections", async () => {
  const root = await directory();
  const path = join(root, "models.sqlite");
  const db = new Database(path);
  db.exec("CREATE TABLE settings (id INTEGER PRIMARY KEY, value TEXT)");
  db.prepare("INSERT INTO settings VALUES (1, ?)").run(JSON.stringify({ models: [
    model, { ...model, id: "MC-000000000002" }, { ...model, id: "MC-000000000003", modelId: "gpt-6.2-sol" },
  ] }));
  db.close();
  const before = await readFile(path);
  expect(modelCatalog(path)).toEqual([
    { id: model.id, modelId: model.modelId, protocol: model.protocol },
    { id: "MC-000000000002", modelId: model.modelId, protocol: model.protocol },
    { id: "MC-000000000003", modelId: "gpt-6.2-sol", protocol: model.protocol },
  ]);
  expect(selectModel(model.id, path)).toEqual(model);
  expect(selectModel("gpt-6.2-sol", path).id).toBe("MC-000000000003");
  expect(() => selectModel(model.modelId, path)).toThrow(/多个连接/);
  expect(() => selectModel("unknown", path)).toThrow(/没有找到/);
  const pair = selectRoles("gpt-6.2-sol", model.id, path);
  expect(pair.lead.id).toBe("MC-000000000003");
  expect(pair.worker).toEqual(model);
  expect(() => selectRoles(model.id, model.modelId, path)).toThrow(/Worker.*多个连接/);
  expect(() => selectRoles("missing", model.id, path)).toThrow(/TaskLead/);
  expect(() => selectRoles(model.id, "missing", path)).toThrow(/Worker/);
  expect(selectRoles(model.id, undefined, path)).toEqual({ lead: model, worker: model });
  for (const worker of [pair.lead, pair.worker]) {
    const isolated = join(root, worker.id + ".sqlite");
    await configureModel(isolated, pair.lead, worker);
    const reader = new Database(isolated, { readonly: true });
    const config = JSON.parse(reader.prepare("SELECT value FROM settings").pluck().get() as string);
    reader.close();
    expect(config.roles).toEqual({ main: "MC-000000000003", taskLead: "MC-000000000003", worker: worker.id });
    expect(config.models).toHaveLength(worker === pair.lead ? 1 : 2);
  }
  expect(await readFile(path)).toEqual(before);
});

it("keeps the original MVP fixtures in both modes and expands baseline, repeat, and full plans", () => {
  expect(suites.mvp).toEqual(["T01", "T04", "T05", "T06"]);
  expect(planRuns(suites.mvp, 1, false)).toHaveLength(8);
  expect(planRuns(suites.full, 1, false)).toHaveLength(16);
  expect(suites.modules).toEqual(["T09", "T10", "T11", "T12"]);
  expect(planRuns(suites.modules, 1, true)).toHaveLength(12);
  const paired = planRuns(suites.mvp, 2, true);
  expect(paired).toHaveLength(24);
  expect(paired.filter(row => row.task === "T01").map(row => row.variant))
    .toEqual(["solo", "baseline", "team", "team", "baseline", "solo"]);
  for (const task of [...suites.full, ...suites.modules]) {
    expect(taskGoal(task).goal).toContain(`node check.mjs ${task}`);
    expect(Object.keys(tasks[task].files).length).toBeGreaterThan(0);
  }
});

const fixes: Record<typeof suites.full[number], Record<string, string>> = {
  T01: { "index.html": tasks.T01.files["index.html"]!.replace("position: fixed; left: 300px; top: 12px", "position: absolute; left: 0; top: 100%") },
  T02: {
    "cli.mjs": "import {report} from './report.mjs';\nconsole.log(report(JSON.parse(process.argv[2]), process.argv.includes('--active')));",
    "report.mjs": "import {select} from './select.mjs';\nexport function report(rows, active) {return select(rows, active).map(row => row.name).join('\\n');}",
    "select.mjs": "export function select(rows, active) {return active ? rows.filter(row => row.active === true) : rows;}",
  },
  T03: {
    "controller.mjs": "import {display} from './render.mjs';\nexport function createController(fetchDetail,onDetail) {let revision=0;return async value=>{const id=++revision;await display(fetchDetail(value),result=>{if(id===revision)onDetail(result);});};}",
    "regression.test.mjs": `import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from './controller.mjs';
test('a slow older selection cannot overwrite the later one', async () => {
  const old = Promise.withResolvers(), latest = Promise.withResolvers();
  let current;
  const select = createController(value => value === 'A' ? old.promise : latest.promise, value => { current = value; });
  const a = select('A'), b = select('B');
  latest.resolve('B'); await b;
  old.resolve('A'); await a;
  assert.equal(current, 'B');
});
`,
  },
  T04: {
    "units.mjs": "export function formatBytes(v) { if (!Number.isInteger(v) || v < 0) throw new RangeError(); return v < 1024 ? v+' B' : v < 1048576 ? (v/1024).toFixed(1)+' KiB' : (v/1048576).toFixed(1)+' MiB'; }",
    "slug.mjs": String.raw`export function slug(v) { return v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }`,
    "labels.mjs": "export function formatLabels(values) { const seen=new Set(); return values.map(v=>v.trim()).filter(v=>{const k=v.toLowerCase();if(!k||seen.has(k))return false;seen.add(k);return true;}).join(', '); }",
  },
  T05: {
    "contract.mjs": "export function normalize(row) {const name=row.name.trim();if(!name||!Number.isInteger(row.cents)||row.cents<0)throw new RangeError();return {name,cents:row.cents};}",
    "summary.mjs": "import {normalize} from './contract.mjs';export function summary(rows){return {count:rows.length,totalCents:rows.map(normalize).reduce((a,b)=>a+b.cents,0)};}",
    "detail.mjs": "import {normalize} from './contract.mjs';export function detail(rows){return rows.map(normalize);}",
    "index.mjs": "import {summary} from './summary.mjs';import {detail} from './detail.mjs';export function buildReport(rows){return {summary:summary(rows),detail:detail(rows)};}",
  },
  T06: {
    "config.json": JSON.stringify({ timeoutSeconds: 45, maxRetries: 4, mode: "safe",
      help: { timeout: "After 45 seconds", retries: "At most 4 retries", status: "Read-only" } }),
    "docs/usage.md": "Set timeoutSeconds to 45 and maxRetries to 4, for example in config.json.",
  },
  T07: {
    "parser.mjs": `export function parseRecord(line) {
  const fields=[]; let current="", quoted=false;
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='"'){if(quoted&&line[i+1]==='"'){current+='"';i++;}else quoted=!quoted;}
    else if(c===","&&!quoted){fields.push(current);current="";}
    else current+=c;
  }
  return [...fields,current];
}`,
  },
  T08: Object.fromEntries(tasks.T08.work!.map(({ id }) => [`${id}.json`, JSON.stringify({
    label: id[0]!.toUpperCase() + id.slice(1), enabled: true, source: id,
  })])),
};

async function populate(dir: string, files: Record<string, string>) {
  for (const [path, value] of Object.entries(files)) {
    await mkdir(join(dir, path, ".."), { recursive: true });
    await writeFile(join(dir, path), value);
  }
}

it.each(suites.full)("independent verification rejects the seed and accepts the repaired %s", async task => {
  const dir = await directory();
  const args = [checker, task, ...(task === "T01" ? ["--browser"] : [])];
  await populate(dir, tasks[task].files);
  await expect(node(process.execPath, args, { cwd: dir })).rejects.toThrow(task === "T01" ? "Tooltip must follow" : "AssertionError");
  await populate(dir, fixes[task]);
  await expect(node(process.execPath, args, { cwd: dir })).resolves.toMatchObject({ stdout: expect.stringContaining("passed") });
  if (task === "T06") {
    await writeFile(join(dir, "config.json"), fixes.T06["config.json"]!.replace('"maxRetries":4', '"maxRetries":2'));
    await expect(node(process.execPath, args, { cwd: dir })).rejects.toThrow("AssertionError");
  }
});

it.each(suites.modules)("rejects the broken %s seed and a partial repair before accepting a full delivery", async task => {
  const dir = await directory();
  const checkerPath = resolve("benchmarks/harness/check-modules.mjs");
  const reference = resolve("tests/fixtures/harness-modules");
  const seed = tasks[task].files;
  const focused = task === "T09" || task === "T10" ? "T09" : "T11";
  const verify = (id: string) => node(process.execPath, [checkerPath, id], { cwd: dir });
  await populate(dir, seed);
  await expect(verify(task)).rejects.toThrow("AssertionError");
  if (task !== focused) {
    // A correct common core still leaves the integration task unfinished.
    for (const file of Object.keys(tasks[focused].files)) await cp(join(reference, file), join(dir, file));
    await expect(verify(focused)).resolves.toMatchObject({ stdout: `${focused} passed\n` });
    await expect(verify(task)).rejects.toThrow("AssertionError");
  }
  for (const file of Object.keys(seed)) await cp(join(reference, file), join(dir, file));
  await expect(verify(task)).resolves.toMatchObject({ stdout: `${task} passed\n` });

  // Each module is an observable part of the contract. A correct entry point
  // must not hide a broken implementation behind it.
  for (const [file, broken] of Object.entries(seed)) {
    await writeFile(join(dir, file), broken);
    await expect(verify(task), file).rejects.toThrow("AssertionError");
    await cp(join(reference, file), join(dir, file));
  }
});

function member(item: string, paths: string[], start: number, end: number, after: string[] = []): MemberEvidence {
  return { item, paths, after, start, end, startSeq: start, settledSeq: end, settledAt: end, status: "completed" };
}

it("checks runtime overlap, settlement order, write contention and slot refill", () => {
  const t04 = tasks.T04.work!.map((item, i) => member(item.id, item.paths, i * 2, i * 2 + 9));
  expect(coordination("T04", false, 3, t04, [t04.map(x => x.item)], 1)).toMatchObject({ passed: true, peak: 3 });
  expect(coordination("T04", false, 3, t04.map((m, i) => ({ ...m, start: i * 20, end: i * 20 + 9 })), [t04.map(x => x.item)], 1).reason).toBe("parallelism_missing");
  const a = member("A", ["config.json"], 1, 9), b = member("B", a.paths, 9, 20), c = member("C", ["docs/usage.md"], 2, 10);
  expect(coordination("T06", false, 3, [a, b, c], [["A", "B", "C"]], 1).passed).toBe(true);
  expect(coordination("T06", false, 3, [a, b, c], [["A", "C"], ["B"]], 2).reason).toBe("missing_common_batch");
  expect(coordination("T06", false, 3, [a, { ...b, start: 5 }, c], [["A", "B", "C"]], 1).reason).toBe("write_contention");
  const dag = tasks.T05.work!.map((item, i) => member(item.id, item.paths, i * 10 + 1, i * 10 + 9, item.after));
  expect(coordination("T05", false, 4, dag, [["A", "B", "C", "D"]], 1)).toMatchObject({ passed: true, handoffs: [
    { item: "B", gapMs: 2 }, { item: "C", gapMs: 12 }, { item: "D", gapMs: 2 },
  ] });
  dag[0]!.settledSeq = 13;
  expect(coordination("T05", false, 4, dag, [["A", "B", "C", "D"]], 1).reason).toBe("dependency_order");
  const refill = tasks.T08.work!.map((item, i) => member(item.id, item.paths, i < 3 ? 1 : 11, i < 3 ? 10 : 20));
  expect(coordination("T08", false, refill.length, refill, [refill.map(x => x.item)], 1)).toMatchObject({ passed: true, peak: 3 });
  expect(coordination("T08", false, refill.length, refill.map(m => ({ ...m, start: 1 })), [refill.map(x => x.item)], 1).reason).toBe("queue_refill");
  expect(coordination("T01", true, 0, [], [], 1).reason).toBe("solo_delegated");
});

const sha = "a".repeat(40), hash = "b".repeat(64);
function batch(id = "20261215T100000Z-00000001", fields: Partial<RunRecord> = {}): RunRecord {
  const definition = {
    format: 1, id, origin: "live", state: "finished", suite: "mvp", suiteDigest: hash, tasks: [...suites.mvp],
    startedAt: "2026-12-15T10:00:00Z", finishedAt: "2026-12-15T11:00:00Z", repeats: 1, model: { id: "sol", protocol: "openai", label: null },
    environment: { node: "v24.2.0", platform: "linux", arch: "x64", git: "2.52.0", browser: "123.0.0.0" },
    settings: { thinking: "low", autoCompact: true, thresholdPercent: 80, defaultWindow: 256000 },
    candidate: sha, runtime: hash, teamHarness: hash, soloHarness: hash, baselineHarness: null, baseline: null, ...fields,
  };
  const runs = planRuns(definition.tasks, definition.repeats, definition.baseline != null, !!definition.routing).map(key => {
    const total = key.variant === "team" ? 130000 : 100000;
    return { ...emptySample(key), status: "passed", taskId: "T-task", base: sha, delivered: sha,
      elapsedMs: key.variant === "team" ? 80000.5 : 100000.625,
      tokens: { input: total - 8, output: 8, cacheRead: 0, cacheWrite: 0, total, complete: true } };
  });
  return runRecord.parse({ ...definition, runs: fields.runs ?? runs });
}

it("separates multi-module, fixed-level and old-runtime comparisons", () => {
  const defaults = batch();
  const options = { suite: "modules" as const, tasks: [...suites.modules], baseline: sha, baselineHarness: hash,
    settings: { ...defaults.settings, thinking: "medium" as const } };
  const rolesOnly = batch(undefined, options);
  const previous = batch("20261215T100001Z-00000002", { ...options, baselineRuntime: "e".repeat(64) });
  const board = renderLeaderboard([rolesOnly, previous], {});
  const history = board.slice(board.indexOf("| Model | Suite |")).trim().split("\n");
  expect(history).toHaveLength(4);
  for (const line of history) expect(line.split("|")).toHaveLength(history[0]!.split("|").length);
  expect(board).toContain("Runtime + Harness");
  expect(board).toContain("Harness only");
  expect(renderReport(previous)).toContain("Baseline Runtime");
  expect(renderReport(previous)).toContain("Current vs baseline Runtime and Harness");
  expect(compare(rolesOnly, "baseline", previous, "baseline", false)).toBeNull();
  expect(compare(rolesOnly, "team", previous, "team", false)).not.toBeNull();
  expect(compare(previous, "baseline", previous, "team", true)?.time).toBe(20);
  expect(compare(defaults, "solo", previous, "solo", false)).toBeNull();
  const higher = batch(undefined, { ...options, settings: { ...options.settings, thinking: "xhigh" } });
  expect(compare(previous, "team", higher, "team", false)).toBeNull();
  expect(runRecord.safeParse({ ...defaults, baselineRuntime: hash }).success).toBe(false);
  expect(runRecord.safeParse({ ...previous, suite: "full" }).success).toBe(false);
  expect(coordination("T10", false, 0, [], [], 0).reason).toBe("missing_worker");
  expect(coordination("T12", false, 1, [member("settings", ["settings"], 1, 5)], [], 1).passed).toBe(true);
});

it("scores paired medians equally across tasks and preserves missing data and failures", () => {
  const example = batch(undefined, { repeats: 3 });
  expect(compare(example, "solo", example, "team", true)).toMatchObject({ time: 20, tokens: -30 });
  example.runs.find(r => r.task === "T01" && r.variant === "team" && r.repeat === 1)!.elapsedMs = 10;
  expect(compare(example, "solo", example, "team", true)?.time).toBeCloseTo(20);
  example.runs[1]!.tokens!.complete = false;
  expect(compare(example, "solo", example, "team", true)).toMatchObject({ time: 20, tokens: null });
  example.runs[0]!.elapsedMs = 0;
  expect(compare(example, "solo", example, "team", true)?.time).toBeNull();
  example.runs[0]!.status = "timed_out";
  expect(renderReport(example)).toContain("timed_out");
});

it("publishes selected live batches once, strips private fields and keeps the fixed reference per cohort", async () => {
  const root = await directory();
  const local = join(root, "local"), output = join(root, "public");
  const ref = batch();
  const terra = batch("20261215T100001Z-00000002", { model: { id: "terra", protocol: "openai", label: "v1" } });
  terra.runs.forEach(row => { row.elapsedMs! -= 1000; });
  terra.runs[1]!.status = "failed";
  const different = batch("20261215T100002Z-00000003", { suite: "full", tasks: [...suites.full] });
  const alternative = batch("20261215T100004Z-00000005");
  const newer = batch("20261215T100005Z-00000006", { candidate: "c".repeat(40), teamHarness: "d".repeat(64), baseline: sha, baselineHarness: hash });
  const controlled = batch("20261215T100003Z-00000004", { origin: "controlled" });
  for (const run of [ref, terra, different, controlled, alternative, newer]) {
    const dir = join(local, run.id);
    await mkdir(dir, { recursive: true });
    await writeJson(join(dir, "run.json"), {
      ...run, secret, url: model.baseUrl, localPath: "/home/test/private",
      runs: run.runs.map(row => ({ ...row, rawLog: "INTERNAL MESSAGE", rawArg: secret })),
    });
  }
  await expect(publish(local, output, controlled.id)).rejects.toThrow(/真实模型批次/);
  await expect(publish(local, output, different.id, ref.id)).rejects.toThrow();
  await publish(local, output, ref.id, ref.id);
  await publish(local, output, terra.id);
  await publish(local, output, different.id);
  const board = join(output, "LEADERBOARD.md");
  const previous = await readFile(board, "utf8");
  await publish(local, output, terra.id);
  expect(await readFile(board, "utf8")).toBe(previous);
  expect(previous).toContain("Reference · `sol`");
  expect(previous).toContain("Reference pending");
  expect(previous).toContain("terra (v1)");
  expect(previous).toContain("3/4");
  await publish(local, output, newer.id, newer.id);
  const pinned = Object.values(JSON.parse(await readFile(join(output, "results", "references.json"), "utf8")));
  expect(pinned.filter(id => id === ref.id)).toHaveLength(2);
  expect(pinned.filter(id => id === newer.id)).toHaveLength(1);
  expect((await readFile(board, "utf8")).match(/Reference · `sol`/g)).toHaveLength(3);
  await expect(publish(local, output, alternative.id, alternative.id)).rejects.toThrow(/已有固定参照/);
  const target = join(output, "results", terra.id);
  for (const file of await readdir(target)) {
    const content = await readFile(join(target, file), "utf8");
    expect(content).not.toMatch(/model-secret-fixture|\/private|INTERNAL MESSAGE/);
    expect(content).toContain("failed");
  }
});

it("runs formal delivery in both modes and uses the captured task and worker evidence", async () => {
  const root = await directory();
  const cases = [{ task: "T04", variant: "solo" }, { task: "T04", variant: "team" }, { task: "T07", variant: "solo" }, { task: "T03", variant: "solo" }] as const;
  for (const { task, variant } of cases) {
    const seed = await seedTask(join(root, `seed-${task}-${variant}`), task, pinnedChecker);
    const configBefore = await git(seed.project, "status", "--porcelain");
    assert.equal(configBefore, "");
    const folder = join(root, `${task}-${variant}`);
    const materialPath = task === "T04" ? "units.mjs" : task === "T03" ? "regression.test.mjs" : "parser.mjs";
    await mkdir(folder);
    const progress: number[] = [];
    const result = await runSample({
      api, key: { task, variant, repeat: 1 }, root: folder, seed, model, checker: pinnedChecker, soloHarness,
      fixedThinking: variant === "team" ? "xhigh" : undefined,
      timeoutMs: 35_000, signal: new AbortController().signal, regressionChecker,
      onProgress: value => progress.push(value),
      createFactory: (config, store) => controlledFactory(config, store, async (input, text, signal) => {
        if (input.role === "main") return "";
        if (input.role === "worker") {
          const item = JSON.parse(text).workItem as { id: string; ownedPaths: string[] };
          await delay(180, undefined, { signal });
          const path = item.ownedPaths[0]!;
          await populate(input.cwd, { [path]: fixes.T04[path]! });
          return JSON.stringify({ status: "completed", summary: "Verified " + item.id });
        }
        expect(Boolean(input.preparedModel?.profile.harness)).toBe(variant === "solo");
        const event = JSON.parse(text).event;
        const prepared = store.currentDelivery(input.taskId!)?.version;
        const call = async <T>(name: string, args: unknown) => toolData<T>(await invoke(input, name, args, signal));
        const check = () => call<{ id: string; exitCode: number; phase: string }>("run_check", { name: `Check ${task}`, command: `node check.mjs ${task}` + (task === "T03" ? " && node --test regression.test.mjs" : ""), outputs: [] });
        const evidence = (id: string, kind: "test" | "document" = "test") => ({
          title: `${task} results`, description: "Verified benchmark output",
          ...(kind === "test" ? { kind, checkRef: id } : { kind, materialRef: id }),
        });
        if (prepared?.synchronization) {
          const verified = await check();
          expect(verified).toMatchObject({ exitCode: 0, phase: "integrated" });
          const { materialId } = await call<{ materialId: string }>("register_delivery_material", { path: materialPath });
          await call("submit_delivery", { evidence: [evidence(verified.id), evidence(materialId, "document")] });
          return "integrated";
        }
        const tracked = store.task(input.taskId!);
        if (event === "task_start") {
          if (variant === "team") {
            await call("delegate_worker", { workItems: tasks.T04.work!.map(item => ({
              id: item.id, name: item.id, objective: "Implement and verify " + item.id, assignment: "Implement " + item.id,
              thinkingLevel: "low", dependencies: [], acceptanceCriteria: ["Verify behavior"], ownedPaths: item.paths,
              expectedArtifacts: item.paths,
            })) });
            return "delegated";
          }
          if (task === "T07") expect((await check()).exitCode).not.toBe(0);
          await populate(input.cwd, fixes[task]);
        }
        if (variant === "team" && store.workItemOutcomes(tracked.id, tracked.goalRevision).some(item => item.status !== "completed")) return "wait";
        const tasksPath = join(tracked.changeRoot!, "tasks.md");
        await writeFile(tasksPath, (await readFile(tasksPath, "utf8")).replaceAll("- [ ]", "- [x]"));
        expect((await check()).exitCode).toBe(0);
        await call("prepare_delivery", { message: "fix(benchmark): implement sample formatters" });
        const candidate = await check();
        expect(candidate).toMatchObject({ exitCode: 0, phase: "candidate" });
        const { materialId } = await call<{ materialId: string }>("register_delivery_material", { path: materialPath });
        await call("submit_delivery", { summary: "Implemented benchmark task", usage: `Run node check.mjs ${task}`, limitations: [], unverified: [],
          evidence: [evidence(candidate.id), evidence(materialId, "document")] });
        return "submitted";
      }).factory,
    });
    expect(result).toMatchObject({ status: "passed", workers: variant === "solo" ? 0 : 3, peak: variant === "solo" ? 0 : 3 });
    if (variant === "team") {
      // The controlled lead requests low in each work item. The batch override must win.
      expect(result.thinking.filter(actor => actor.role === "worker")).toHaveLength(3);
      expect(result.thinking.every(actor => actor.level === "xhigh")).toBe(true);
    }
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.every(value => value >= 0)).toBe(true);
    expect(result.phases.map(check => check.phase)).toEqual(task === "T07"
      ? ["source", "source", "candidate", "integrated"] : ["source", "candidate", "integrated"]);
    if (task === "T07") {
      expect(result.phases[0]?.exitCode).not.toBe(0);
      expect(result.phases.slice(1).every(check => check.exitCode === 0)).toBe(true);
    }
    expect(await git(seed.project, "status", "--porcelain")).toBe(configBefore);
    expect(await readdir(join(folder, "global"))).not.toContain("models.sqlite");
  }
}, 75_000);

it.each(["awaiting_input", "timed_out", "cancelled", "failed"] as const)("retains %s samples without a false pass", async expected => {
  const root = await directory();
  const seed = await seedTask(join(root, "seed"), "T06", pinnedChecker);
  const folder = join(root, "run");
  await mkdir(folder);
  const controller = new AbortController();
  const result = await runSample({
    api, key: { task: "T06", variant: "solo", repeat: 1 }, root: folder, seed, model, checker: pinnedChecker, soloHarness,
    timeoutMs: expected === "timed_out" ? 140 : 3500, signal: controller.signal,
    createFactory: (config, store) => controlledFactory(config, store, async (input, _text, signal) => {
      if (input.role === "main") return "";
      if (expected === "awaiting_input") {
        await invoke(input, "ask_user", { question: "Should I change the expected result?", kind: "text" }, signal);
        return "";
      }
      if (expected === "failed") throw new Error("controlled failure");
      if (expected === "cancelled") setTimeout(() => controller.abort(), 80);
      await delay(5000, undefined, { signal });
      return "";
    }).factory,
  });
  expect(result.status).toBe(expected);
  expect(result.taskId).toMatch(/^T-/);
  expect(await readdir(join(folder, "global"))).not.toContain("models.sqlite");
});

it("uses distinct Git Harness revisions with one isolated Runtime and rejects invalid refs", async () => {
  const root = await directory();
  const repo = resolve(".");
  const baseline = await git(repo, "rev-parse", "HEAD");
  const inputs = join(root, "inputs");
  await checkout(repo, baseline, inputs);
  await symlink(join(repo, "node_modules"), join(inputs, "node_modules"), "junction");
  await mkdir(join(inputs, "benchmarks/harness"), { recursive: true });
  await cp(soloHarness, join(inputs, "benchmarks/harness/solo"), { recursive: true });
  const role = "src/harness/task-lead/instructions.md";
  const instructions = await readFile(join(inputs, role), "utf8");
  await writeFile(join(inputs, role), instructions + "\nBenchmark candidate revision.\n");
  const entry = "scripts/comparison-runtime.ts";
  await writeFile(join(inputs, entry), await readFile(join(inputs, entry), "utf8") + "\nexport const candidateOnly = true;\n");
  await git(inputs, "add", "--", role, entry);
  await git(inputs, "-c", "user.name=Test", "-c", "user.email=test@localhost", "commit", "--no-gpg-sign", "-m", "Test a candidate Harness revision");
  const build = await prepareBuild(inputs, join(root, "valid"), "HEAD^");
  expect(build.candidate).toBe(await git(inputs, "rev-parse", "HEAD"));
  expect(build.baseline).toBe(baseline);
  expect(build.baselineHarness).not.toBe(build.teamHarness);
  const baselineDirectory = join(root, "old-roles");
  const candidateDirectory = join(root, "new-roles");
  const oldRuntime = await runtimeForSample(build, baselineDirectory, true);
  const newRuntime = await runtimeForSample(build, candidateDirectory, false);
  expect(await readFile(join(baselineDirectory, "dist/harness/task-lead/instructions.md"), "utf8")).toBe(instructions);
  expect(await readFile(join(candidateDirectory, "dist/harness/task-lead/instructions.md"), "utf8")).toContain("Benchmark candidate revision.");
  await verifyHarnessLoads(oldRuntime, baselineDirectory, model);
  await verifyHarnessLoads(newRuntime, candidateDirectory, model);
  await verifyHarnessLoads(newRuntime, join(root, "solo-harness"), model, soloHarness);
  expect(oldRuntime).toHaveProperty("candidateOnly", true);
  const both = await prepareBuild(inputs, join(root, "both"), "HEAD^", true);
  expect(both.baselineRuntime).not.toBe(both.runtime);
  const original = await runtimeForSample(both, join(root, "original"), true);
  expect(original).not.toHaveProperty("candidateOnly");
  await expect(prepareBuild(inputs, join(root, "missing"), undefined, true)).rejects.toThrow(/requires --baseline/);
  await expect(prepareBuild(inputs, join(root, "invalid"), "refs/missing-fixture-ref")).rejects.toThrow();
}, 45_000);

it("reads a local Anthropic connection, captures SDK usage, and preserves its cancelled task", async () => {
  const controller = new AbortController();
  const calls: Array<{ model: string; key: string | string[] | undefined }> = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    calls.push({ model: JSON.parse(body).model, key: request.headers["x-api-key"] });
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.end(anthropicTextResponse("This controlled request did not complete the benchmark task."));
    if (calls.length === 1) setTimeout(() => controller.abort(), 250);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  try {
    const root = await directory();
    const seed = await seedTask(join(root, "seed"), "T06", pinnedChecker);
    const folder = join(root, "run");
    await mkdir(folder);
    const result = await runSample({
      api, key: { task: "T06", variant: "solo", repeat: 1 }, root: folder, seed, checker: pinnedChecker, soloHarness,
      fixedThinking: "medium", model: { ...model, baseUrl: `http://127.0.0.1:${address.port}` },
      timeoutMs: 5000, signal: controller.signal,
    });
    expect(result.thinking).toContainEqual({ role: "taskLead", level: "medium" });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(call => call.model === model.modelId && call.key === model.apiKey)).toBe(true);
    expect(result).toMatchObject({ status: "cancelled", workers: 0, tokens: { total: expect.any(Number) }, calls: expect.any(Number) });
    expect(result.tokens!.total).toBeGreaterThan(0);
    expect(await readdir(join(folder, "global"))).not.toContain("models.sqlite");
    expect(JSON.stringify(result)).not.toContain(secret);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}, 20_000);

it("treats a missing per-execution response report and an ambiguous failed response as partial usage", () => {
  const responded: MonitorModelAttempt = {
    id: 1, startedAt: "2026-12-15T10:00:00Z", sampledAt: "2026-12-15T10:00:01Z", endedAt: "2026-12-15T10:00:01Z",
    elapsedMs: 1000, state: "ended", purpose: "background", retryOf: null, parentId: null, requests: 1,
    responseHeadersAt: "2026-12-15T10:00:00Z", firstProgressAt: null, firstProgressKind: null,
    lastProgressAt: null, lastProgressKind: null, outcome: "stop",
  };
  const view: Pick<TaskMonitorView, "coverage" | "executions"> = {
    coverage: { recorded: 1, total: 1, complete: true },
    executions: [{
      id: "lead", taskId: "T-fixture", sessionId: "S-fixture", role: "taskLead", name: "TaskLead", model: "fixture/model",
      thinkingLevel: "low", status: "completed", usageStatus: "recorded",
      usage: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0, inputTotal: 10, total: 11, hitRate: 0, reasoning: null },
      context: null, compactions: 0, currentStep: null, elapsedMs: 1000, finishedAt: responded.endedAt, incomplete: false,
      modelActivity: { collection: "recorded", attempts: [responded, { ...responded, id: 2 }], phases: [] },
    }],
  };
  expect(completeTokenCoverage(view, [{ executionId: "lead", sources: 1 }])).toBe(false);
  expect(completeTokenCoverage(view, [{ executionId: "lead", sources: 2 }])).toBe(true);
  view.executions[0]!.modelActivity!.attempts[1]!.outcome = "error";
  expect(completeTokenCoverage(view, [{ executionId: "lead", sources: 2 }])).toBe(false);
  expect(view.executions[0]!.usage?.total).toBe(11);
});

it("projects elapsed task time without treating queue time or stopped time as running time", () => {
  const since = "2026-12-15T10:00:05Z";
  const now = Date.parse(since) + 3000;
  expect(runningElapsed({ state: "not-started", revision: 0 }, now)).toBeNull();
  const elapsed = { state: "recorded" as const, revision: 2, accumulatedMs: 750.25, runningSince: since };
  expect(runningElapsed(elapsed, now)).toBe(3750.25);
  expect(runningElapsed({ ...elapsed, runningSince: null }, now)).toBe(750.25);
});

it("keeps one checker digest across samples and rejects a changed copy before reseeding", async () => {
  const dir = await directory();
  const path = join(dir, "check.mjs");
  const pinned = await pinCheck(checker, path);
  const seed = await seedTask(join(dir, "first"), "T04", pinned);
  expect(await readPinnedCheck(pinned, join(seed.project, "check.mjs"))).toEqual(await readFile(checker));
  await rm(path);
  await writeFile(path, "// changed checker");
  await expect(seedTask(join(dir, "second"), "T04", pinned)).rejects.toThrow(/摘要不一致/);
});

it("requires T03 to deliver an effective regression test", async () => {
  const root = await directory();
  const before = join(root, "seed"), after = join(root, "repair");
  await populate(before, tasks.T03.files);
  await populate(after, { ...tasks.T03.files, "controller.mjs": fixes.T03["controller.mjs"]! });
  const path = "regression.test.mjs";
  const run = () => node(process.execPath, [regressionPath, after, before]);
  await expect(run()).rejects.toThrow(/ENOENT/);
  await populate(after, { [path]: "import test from 'node:test';test.skip('skipped',()=>{});" });
  await expect(run()).rejects.toThrow(/run a passing test/);
  for (const directory of [before, after]) await populate(directory, { [path]: "import test from 'node:test';test('empty check',()=>{});" });
  await expect(run()).rejects.toThrow(/must fail on the seed/);
  for (const directory of [before, after]) await populate(directory, { [path]: fixes.T03[path]! });
  await expect(run()).resolves.toMatchObject({ stdout: expect.stringContaining("T03 regression passed") });
});

function routingBatch() {
  const b = batch(undefined, { tasks: [...suites.modules], suite: "modules", repeats: 3,
    routing: { autoHarness: hash, commonHarness: hash, checker: hash }, settings: { ...batch().settings, thinking: "medium" } });
  for (const row of b.runs) {
    const seconds = row.task === "T09" ? [60, 100, 62] : [180, 150, 158];
    row.elapsedMs = seconds[["solo", "team", "auto"].indexOf(row.variant)]! * 1000 + row.repeat - 2;
    row.formal = row.independent = row.strategyValid = row.sameResponse = true;
    row.executionStrategy = row.variant === "team" ? "multi" : "single";
    row.strategyReason = "INTERNAL MESSAGE";
    row.window = 64000;
  }
  return b;
}

it("rotates the fixed modules comparison without changing the old suites", () => {
  const data = routingBatch();
  expect(new Set(data.runs.map(r => [r.task, r.repeat, r.variant].join("/"))).size).toBe(36);
  for (const task of suites.modules) {
    expect(data.runs.filter(r => r.task === task).map(r => r.variant))
      .toEqual(["solo", "team", "auto", "team", "auto", "solo", "auto", "solo", "team"]);
    expect(taskGoal(task, true).goal).not.toMatch(/worker|delegate|team|solo|auto mode/i);
    expect(taskGoal(task, true).criteria).toEqual(taskGoal(task).criteria);
  }
  expect(runRecord.safeParse({ ...data, runs: data.runs.slice(1) }).success).toBe(false);
  expect(runRecord.safeParse({ ...data, routing: undefined }).success).toBe(false);
  const options = { suite: "modules", auto: true, fixedThinking: "medium" as const };
  validateModes(options);
  for (const change of [{ suite: "mvp" }, { fixedThinking: undefined }, { baseline: "HEAD" }, { baselineRuntime: true }])
    expect(() => validateModes({ ...options, ...change })).toThrow("--auto");
  expect(batch().runs).toHaveLength(8);
});

it("changes only the choice in the default TaskLead package", async () => {
  const root = await directory(), source = resolve("src/harness");
  const packages = await strategyPackages(source, root, true);
  const read = (base: string) => readFileSync(join(base, "task-lead/instructions.md"), "utf8");
  const auto = read(source), solo = read(packages!.solo!.roles), team = read(packages!.team.roles);
  expect(solo).toContain("必须使用 Single");
  expect(team).toContain("必须使用 Multi");
  expect(auto).toContain("新目标首次实施使用 Multi");
  const common = (text: string) => text.replace(/## Execution Strategy Gate[\s\S]+?## 开始实施/, "");
  expect(common(solo)).toEqual(common(auto));
  expect(common(team)).toEqual(common(auto));
  await expect(strategyPackages(source, join(root, "old"), false)).resolves.toMatchObject({ team: { digest: packages!.team.digest } });
  await writeFile(join(packages!.team.roles, "task-lead/instructions.md"), "No choice");
  await expect(strategyPackages(packages!.team.roles, join(root, "missing"), true)).rejects.toThrow("unique");
});

it("checks declared strategy separately from team overlap and quality", () => {
  const one = { ...emptySample({ variant: "auto", task: "T09", repeat: 1 }), executionStrategy: "single" as const,
    sameResponse: true, workers: 0, delegateCalls: 0 };
  expect(strategyFailure(one)).toBeUndefined();
  expect(strategyFailure({ ...one, variant: "team" })).toBe("strategy_mismatch");
  expect(strategyFailure({ ...one, delegateCalls: 1 })).toBe("solo_delegated");
  expect(strategyFailure({ ...one, executionStrategy: undefined })).toBe("missing_strategy");
  expect(strategyFailure({ ...one, sameResponse: false })).toBe("unpaired_action");
  const multi = { ...one, executionStrategy: "multi" as const, delegateCalls: 1 };
  expect(strategyFailure(multi)).toBe("missing_worker");
  expect(strategyFailure({ ...multi, variant: "solo" })).toBe("strategy_mismatch");
  expect(strategyFailure({ ...multi, workers: 2, members: [1, 3].map(started =>
    ({ started, member: started, phase: "completed", ended: started + 1, settled: started + 1 })) })).toBeUndefined();
});

it("uses per-question medians for regret, preserves negative values and reports incomplete coverage", () => {
  const sample = routingBatch();
  expect(routingRegret(sample).full).not.toBeNull();
  for (const row of sample.runs) if (row.task === "T11" || row.task === "T12") row.status = "timed_out";
  const result = routingRegret(sample);
  expect(result.full).toBeNull();
  expect(result.regret).toBeCloseTo((220 / 210 - 1) * 100);
  expect(result.cases.map(c => c.task)).toEqual(["T09", "T10"]);
  expect(renderReport(sample)).toContain("Comparable subset only · +4.76%");
  for (const row of sample.runs) if (row.variant === "auto") row.elapsedMs = 1;
  expect(routingRegret(sample).regret).toBeLessThan(0);
  sample.runs[0]!.tokens!.complete = false;
  expect(renderReport(sample)).toContain("partial");
  expect(routingRegret(sample).regret).toBeLessThan(0);
  for (const row of sample.runs) if (row.variant === "team") row.elapsedMs = 0;
  expect(routingRegret(sample).regret).toBeNull();
});

it("exports routing data without publishing local reasons", async () => {
  const run = routingBatch(), root = await directory(), out = join(root, "public");
  expect(renderReport(run)).toContain("INTERNAL MESSAGE");
  await mkdir(join(root, run.id));
  await writeJson(join(root, run.id, "run.json"), run);
  const published = await publish(root, out, run.id, run.id);
  for (const file of ["summary.json", "runs.csv", "report.md"]) {
    const raw = await readFile(join(published, file), "utf8");
    expect(raw).not.toContain("INTERNAL MESSAGE");
    expect(raw).toContain("auto");
  }
  expect(await readFile(join(out, "LEADERBOARD.md"), "utf8")).toContain("## Auto");
  expect(await readFile(join(published, "report.md"), "utf8")).toContain("unavailable");
});

it.each(["single", "multi", "missing"] as const)("verifies Auto delivery independently of %s strategy", async route => {
  const root = await directory(), path = resolve("benchmarks/harness/check-modules.mjs");
  const checker = { path, digest: computeDigest(await readFile(path)) };
  const seed = await seedTask(join(root, "seed"), "T09", checker);
  const folder = join(root, "run");
  await mkdir(folder);
  const result = await runSample({
    api, root: folder, seed, key: { task: "T09", variant: "auto", repeat: 1 }, model, checker,
    routing: true, soloHarness, fixedThinking: "medium", timeoutMs: 45_000, signal: new AbortController().signal,
    createFactory: (config, store) => controlledFactory(config, store, async (input, text, signal) => {
      if (input.role === "main") return "";
      const task = store.task(input.taskId!);
      const implement = async () => {
        for (const file of Object.keys(tasks.T09.files)) await cp(resolve("tests/fixtures/harness-modules", file), join(input.cwd, file));
      };
      if (input.role === "worker") { await implement(); return "Implemented evidence checks"; }
      const call = async <T>(name: string, args: unknown) => toolData<T>(await invoke(input, name, args, signal));
      const event = JSON.parse(text);
      if (!store.currentDelivery(task.id)?.version?.synchronization) {
        if (event.event === "task_start") {
          expect(input.preparedModel?.profile.harness).toBeUndefined();
          expect(event.scope.workerSkills).toEqual([]);
          if (route !== "missing") {
            const firstAction = route === "multi"
              ? { name: "delegate_worker", args: { name: "Evidence", assignment: "Implement the checks", objective: "Verify files", thinkingLevel: "medium" } }
              : { name: "bash", args: { command: "node check.mjs T09" } };
            await call("report_progress", { executionStrategy: route, goalRevision: 1, summary: "Local test", firstAction });
            if (route === "multi") return "delegated";
          }
          await implement();
        }
        const todo = join(task.changeRoot!, "tasks.md");
        await writeFile(todo, (await readFile(todo, "utf8")).replaceAll("- [ ]", "- [x]"));
        await call("run_check", { name: "Source", command: "node check.mjs T09" });
        await call("prepare_delivery", { message: "fix(release): verify evidence" });
      }
      const check = await call<{ id: string }>("run_check", { name: "Verify", command: "node check.mjs T09" });
      const { materialId } = await call<{ materialId: string }>("register_delivery_material", { path: "release/report.mjs" });
      const evidence = [
        { kind: "test", checkRef: check.id, title: "Check", description: "Checks passed" },
        { kind: "document", materialRef: materialId, title: "Report", description: "Inspects evidence" },
      ];
      await call("submit_delivery", store.currentDelivery(task.id)?.version?.synchronization ? { evidence } :
        { summary: "Delivered report", usage: "Run node check.mjs T09", limitations: [], unverified: [], evidence });
      return "checked";
    }).factory,
  });
  expect(result).toMatchObject({ formal: true, independent: true, strategyValid: route !== "missing",
    status: route === "missing" ? "failed" : "passed", reason: route === "missing" ? "missing_strategy" : null });
}, 55_000);

it.each(["solo", "team"] as const)("pins the actual SDK requests to two isolated role connections in %s", async variant => {
  const root = await directory(), controller = new AbortController();
  const calls: string[] = [];
  const server = createServer(async (req, res) => {
    let content = "";
    for await (const chunk of req) content += chunk;
    const who = JSON.parse(content).model;
    const taskStart = JSON.stringify(JSON.parse(content).messages.at(-1)).includes("task_start");
    calls.push([req.url?.split("/")[1], who, req.headers["x-api-key"]].join("/"));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (taskStart) {
      const firstAction = variant === "solo" ? { name: "write", args: { path: "gate-test.txt", content: "ok" } } :
        { name: "delegate_worker", args: { name: "Checks", objective: "Verify files", thinkingLevel: "low", assignment: "Implement evidence checks" } };
      res.end(anthropicToolResponse("report_progress", { executionStrategy: variant === "solo" ? "single" : "multi",
        goalRevision: 1, summary: "Verify the artifacts", firstAction }));
    } else if ((variant === "solo" && content.includes("report_progress") && content.includes("gate-test.txt")) || who === "terra") {
      res.end(anthropicTextResponse("Recorded"));
      setTimeout(() => controller.abort(), 100);
    } else res.end(anthropicTextResponse("Waiting"));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  const lead = { ...model, modelId: "sol", baseUrl: url + "/lead", contextWindow: 64000 };
  const worker = { ...model, id: "MC-000000000004", modelId: "terra", baseUrl: url + "/worker", apiKey: "worker-secret", contextWindow: 96000 };
  try {
    const roles = await verifyHarnessLoads(api, join(root, "preflight"), lead, undefined, { worker, thinking: "medium" });
    expect(calls).toEqual([]);
    expect(roles).toEqual({ taskLead: { id: "sol", protocol: "anthropic", window: 64000 },
      worker: { id: "terra", protocol: "anthropic", window: 96000 } });
    const folder = join(root, "run");
    await mkdir(folder);
    const result = await runSample({ api, key: { task: "T09", variant, repeat: 1 }, root: folder,
      seed: await seedTask(join(root, "seed"), "T09", pinnedChecker), checker: pinnedChecker, model: lead, workerModel: worker,
      roles, routing: true, fixedThinking: "medium", soloHarness, timeoutMs: 15000, signal: controller.signal });
    expect(result.status).toBe("cancelled");
    expect(calls[0]).toBe("lead/sol/" + secret);
    expect(calls.every(call => call === "lead/sol/" + secret || call === "worker/terra/worker-secret")).toBe(true);
    expect(calls.some(call => call.startsWith("worker/"))).toBe(variant === "team");
    expect(result.thinking.some(a => a.role === "worker")).toBe(variant === "team");
    for (const actor of result.thinking) expect(actor).toMatchObject({ level: "medium", model: roles[actor.role] });
    expect(await readdir(join(folder, "global"))).not.toContain("models.sqlite");
    expect(redactError(new Error([lead.apiKey, worker.apiKey, lead.baseUrl, worker.baseUrl].join(" ")), lead, worker))
      .not.toMatch(/secret|127\.0\.0\.1/);
  } finally { server.closeAllConnections(); server.close(); }
}, 30000);

function strategyBatch() {
  const roles = {
    taskLead: { id:"gpt-6.2-sol", protocol:"openai" as const, window:64000 },
    worker: { id:"gpt-6.1-terra", protocol:"openai" as const, window:96000 },
  };
  const base = routingBatch();
  const runs = planRuns(suites.strategy,3,false,true).map(key => {
    const multi = key.variant === "team" || (key.variant === "auto" && key.task === "T14" && key.repeat !== 1);
    const role = (name: keyof typeof roles) => ({ role:name, model:roles[name], level:"medium" as const });
    const teamFast = key.task === "T14";
    const slower = key.variant === "team" ? !teamFast : teamFast;
    return { ...base.runs[0]!, ...key, elapsedMs: (slower ? 200 : 100) + key.repeat, workers: multi ? 2 : 0,
      peak: multi ? key.repeat === 2 ? 1 : 2 : 0, window:64000, thinking:multi ? [role("taskLead"),role("worker"),role("worker")] : [role("taskLead")],
      executionStrategy:multi ? "multi" as const : "single" as const };
  });
  return runRecord.parse({ ...base, model:{ id:roles.taskLead.id, protocol:"openai", label:null },
    suite:"strategy", tasks:[...suites.strategy], roles, runs });
}

it("shows design expectations, mixed choices and actual overlap without a forced quota", () => {
  const b = strategyBatch();
  const report = strategyOverview(b).join("\n");
  expect(report).toContain("Solo 1/3，Team 2/3");
  expect(report).toContain("Team 有优势，选中 2/3");
  expect(report).toContain("Auto 自主组队 · T14 R2、T14 R3");
  expect(report).toContain("Auto 实际并行 · T14 R3");
  expect(report).toContain("T16 修复草稿丢失、CSV 损坏和日期遗漏 | Team");
  expect(report).toContain("Solo 有明确用时优势 · T13");
  expect(report).toContain("Team 有明确用时优势 · T14");
  expect(strategyOverview({ ...b,origin:"controlled" }).join("\n")).toContain("Auto 自主组队 · 未覆盖");
  for (const r of b.runs) {
    if (r.variant === "auto") { r.executionStrategy = "single"; r.workers = r.peak = 0; }
    if (r.task === "T14" && r.variant === "team") r.elapsedMs = 200+r.repeat;
    if (r.task === "T13" && r.variant === "team" && r.repeat === 1) r.elapsedMs = 99;
  }
  const solo = strategyOverview(b).join("\n");
  expect(solo).toContain("Auto 自主组队 · 未覆盖");
  expect(solo).toContain("Auto 实际并行 · 未覆盖");
  expect(solo).toContain("Team 有明确用时优势 · 未覆盖");
  expect(solo).toContain("持平 · 优势未确定");
  expect(solo).toContain("Solo · 优势未确定");
});

it("keeps incomplete groups and mismatched role assignments out of comparative scores", () => {
  const b = strategyBatch();
  expect(routingRegret(b).full).not.toBeNull();
  expect(groupKey(b,"auto")).not.toBe(groupKey(routingBatch(),"auto"));
  const switched = { ...b, roles: { taskLead:b.roles!.worker,worker:b.roles!.taskLead } };
  expect(compare(b,"team",switched,"team",false)).toBeNull();
  expect(runRecord.safeParse(switched).success).toBe(false);
  const w = b.runs.find(r=>r.variant==="team")!.thinking[1]!;
  w.model = b.roles!.taskLead;
  expect(runRecord.safeParse(b).success).toBe(false);
  w.model = b.roles!.worker;
  w.level = "low";
  expect(runRecord.safeParse(b).success).toBe(false);
  w.level = "medium";
  b.runs[0]!.tokens!.complete = false;
  expect(compare(b,"solo",b,"auto",true)?.tokens).toBeNull();
  expect(routingRegret(b).full).not.toBeNull();
  b.runs[0]!.status = "failed";
  expect(routingRegret(b).cases).toHaveLength(5);
  expect(compare(b,"team",b,"auto",true)?.time).toBeNull();
  expect(renderReport(b)).toContain("coverage 5/6");
  for (const row of b.runs) { row.status="failed"; row.strategyValid=false; }
  expect(routingRegret(b).regret).toBeNull();
  expect(strategyOverview(b).join("\n")).toContain("Auto 独立交付 · 未覆盖");
});

it("exports only public role identities and keeps the historical role-free format readable", async () => {
  const root = await directory(), b = strategyBatch();
  await mkdir(join(root,b.id));
  await writeJson(join(root,b.id,"run.json"), { ...b, roles:{...b.roles, secret, endpoint:model.baseUrl} });
  const published = await publish(root,join(root,"public"),b.id);
  for (const file of ["summary.json","runs.csv","report.md"]) {
    const contents = await readFile(join(published,file),"utf8");
    expect(contents).toContain("gpt-6.2-sol");
    expect(contents).toContain("gpt-6.1-terra");
    expect(contents).not.toMatch(/INTERNAL MESSAGE|fixture-secret|model-secret-fixture|127\.0\.0\.1/);
  }
  const saved = runRecord.parse(JSON.parse(await readFile(join(published,"summary.json"),"utf8")));
  expect(routingRegret(saved)).toEqual(routingRegret(b));
  expect(runRecord.parse(batch()).roles).toBeUndefined();
});

it("keeps serial and overlapping tasks separate when a batch changes scheduling", async () => {
  const original = strategyBatch();
  const b = runRecord.parse({ ...original, schedule:{ parallelFrom:41, maxConcurrent:8 } });
  expect(routingRegret(b).cases.map(t=>t.task)).toEqual(["T13"]);
  expect(routingRegret(b).full).toBeNull();
  expect(groupKey(original,"auto")).not.toBe(groupKey(b,"auto"));
  expect(compare(original,"team",b,"team",false)).toBeNull();
  expect(compare(b,"team",b,"auto",true)?.time).toBeNull();
  expect(renderReport(b)).toContain("跨任务并行，仅供观察");
  expect(renderReport(b)).toContain("Auto 自主组队 · T14 R2、T14 R3");
  expect(renderReport(b)).toContain("Team 有明确用时优势 · 未覆盖");
  const root = await directory();
  await mkdir(join(root,b.id));
  await writeJson(join(root,b.id,"run.json"),b);
  const dest = await publish(root,join(root,"public"),b.id);
  const csv = await readFile(join(dest,"runs.csv"),"utf8");
  expect(csv.split(",serial,")).toHaveLength(41);
  expect(csv.split(",parallel,")).toHaveLength(15);
});

it("uses cumulative paired times, actual routes, and excludes contested or incomplete observations",async()=>{
  const ids=[...suites.efficiency];
  const role={id:"sol",protocol:"openai" as const,window:256000};
  const settings={...batch().settings,thinking:"high" as const};
  const runs=planRuns(ids,2,false,true,true).map((k,i)=>{
    const auto=k.variant==="auto", multi=auto && k.repeat===1;
    const timing={start:i*150000,end:i*150000+120000,investigation:1000,workerUnion:0,overlap:0,review:null,delivery:200,
      submissions:2,rejections:[],sourceRejections:0,requests:2,firstProgress:25,progressSamples:1,pauses:0,attempts:2};
    const actors=multi?["taskLead","worker"] as const:["taskLead"] as const;
    return {...emptySample(k),timing,status:"passed" as const,taskId:"T-"+i,base:sha,delivered:sha,window:role.window,
      executionStrategy:multi?"multi" as const:"single" as const,sameResponse:true,delegateCalls:multi?1:0,workers:multi?1:0,
      formal:true,independent:true,strategyValid:true,strategyReason:"private strategy reason",
      thinking:actors.map(r=>({role:r,model:role,level:"high" as const})),
      members:multi?[{member:1,started:10,ended:200,settled:201,phase:"completed" as const}]:[],
      elapsedMs:auto?(multi?80000:110000):100000};
  });
  const b=batch(undefined,{suite:"efficiency",tasks:ids,repeats:2,runs,settings,
    locks:{source:sha,dependency:hash,timeout:900,slots:3,seeds:ids.map(task=>({task,sha,checker:hash}))},
    roles:{taskLead:role,worker:role},routing:{autoHarness:hash,commonHarness:hash,checker:hash}});
  const scores=efficiencyPairs(b);
  expect(scores).toMatchObject({full:5,multi:{percent:20},single:{percent:-10}});
  expect([scores.pairs[0]!.delta,scores.pairs[6]!.delta]).toEqual([20000,-10000]);
  expect(renderReport(b)).toContain("重叠的 Multi 为 0/6");
  expect(renderReport(b)).not.toMatch(/Regret|private strategy/);
  const parallel={...b,schedule:{parallelFrom:1,maxConcurrent:2}};
  expect(efficiencyPairs(parallel)).toMatchObject({full:null,all:{percent:null}});
  const diag=runRecord.parse({...b,tasks:[ids[0]],runs:b.runs.filter(r=>r.task===ids[0]),locks:{...b.locks,seeds:b.locks!.seeds.slice(0,1)}});
  expect(efficiencyPairs(diag)).toMatchObject({full:null,all:{percent:5}});
  expect(()=>runRecord.parse({...b,locks:undefined})).toThrow();
  expect(()=>runRecord.parse({...b,roles:{taskLead:role,worker:{...role,id:"other"}}})).toThrow();
  expect(()=>runRecord.parse({...b,runs:b.runs.slice(1)})).toThrow();
  const dir=await tempDir(); cleanup.push(dir);
  await mkdir(join(dir,b.id));
  await writeJson(join(dir,b.id,"run.json"),parallel);
  const output=await publish(dir,join(dir,"public"),b.id);
  for(const file of ["summary.json","report.md","runs.csv"]) {
    const body=await readFile(join(output,file),"utf8");
    expect(body).not.toMatch(/private strategy|Regret|https?:/);
  }
  for(const patch of [{elapsedMs:0},{base:"e".repeat(40)},{formal:false},{independent:false},{status:"timed_out"},{sameResponse:false}]) {
    const copy=structuredClone(b);
    Object.assign(copy.runs[1]!,patch);
    expect(efficiencyPairs(copy)).toMatchObject({full:null,all:{comparable:11}});
  }
  b.runs[1]!.timing!.start=1000;
  expect(efficiencyPairs(b).full).toBeNull();
  for(const r of b.runs) Object.assign(r,{workers:0,executionStrategy:"single",members:[],delegateCalls:0});
  expect(renderReport(b)).toContain("实际 Multi 未覆盖");
  b.runs[2]!.thinking[0]!.level="medium";
  expect(()=>runRecord.parse(b)).toThrow();
});
