import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Command, InvalidArgumentError, Option } from "commander";
import { chromium } from "playwright";
import { suites, tasks, type TaskId } from "../benchmarks/harness/tasks.js";
import { pinEfficiency } from "./harness-benchmark/fixtures.js";
import { sourceCommit, type EfficiencyId } from "../benchmarks/harness/efficiency.js";
import { taskGoal } from "../benchmarks/harness/goal.js";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import { defaultContext } from "../src/shared/model-settings.js";
import { git, hash, pinCheck, prepareBuild, runtimeForSample, writeJson } from "./harness-benchmark/checkout.js";
import { modelCatalog, selectRoles } from "./harness-benchmark/models.js";
import { publish } from "./harness-benchmark/publish.js";
import { emptySample, fixedThinking, modelLabel, planRuns, runRecord, suiteName, validateModes, type FixedThinking, type RunRecord } from "./harness-benchmark/records.js";
import { redactError, runSample, sampleDirectory, seedTask, verifyHarnessLoads } from "./harness-benchmark/sample.js";
import { counts, duration, renderReport } from "./harness-benchmark/scores.js";

const repo = fileURLToPath(new URL("..", import.meta.url));
const output = join(repo, ".pidone", "harness-benchmark");
const publicRoot = join(repo, "benchmarks", "harness");
const program = new Command().name("pnpm benchmark").description("Run and export the PiDone Harness Benchmark");

function positiveInteger(text: string) {
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < 1)
    throw new InvalidArgumentError("Expected a positive integer");
  return value;
}

program.command("models").description("List the locally saved model connections").action(() => {
  const models = modelCatalog();
  if (!models.length) { console.log("No saved PiDone models"); return; }
  console.table(models.map(model => ({ model: model.modelId, protocol: model.protocol, connection: model.id })));
});

program.command("run").description("Run a suite locally with the selected saved model")
  .requiredOption("--model <model-or-connection>", "choose a model from benchmark models")
  .option("--task <id>", "run one efficiency question as a diagnostic")
  .option("--alongside <model>", "efficiency observations with a second model, one pair per model at a time")
  .option("--worker-model <model-or-connection>", "Worker connection for the strategy suite (defaults to --model)")
  .option("--label <version>", "add a public version label, e.g. 1214")
  .option("--auto", "compare Solo, Team and Auto on modules or strategy with fixed thinking")
  .option("--baseline <git-ref>", "compare a prior Harness on the same Runtime")
  .addOption(new Option("--fixed-thinking <level>", "fix the thinking level for all actors").choices(fixedThinking.options))
  .option("--baseline-runtime", "use the baseline Runtime with its own old Harness")
  .addOption(new Option("--suite <suite>", "choose a benchmark suite").choices(suiteName.options).default("mvp"))
  .option("--repeats <count>", "repeat each comparison", positiveInteger, 1)
  .option("--timeout-seconds <seconds>", "maximum wait for each formal Task", positiveInteger, 900)
  .action(run);

program.command("export").description("Generate publishable results from a chosen real run")
  .requiredOption("--run <run-id>", "local run ID")
  .option("--reference-run <run-id>", "pin the reference for a comparable group on first publication")
  .action(async ({ run, referenceRun }: { run: string; referenceRun?: string }) => {
    console.log(await publish(output, publicRoot, run, referenceRun));
    console.log(join(publicRoot, "LEADERBOARD.md"));
  });

try { await program.parseAsync(process.argv); }
catch (error) {
  console.error(error instanceof Error ? error.message : "Harness Benchmark failed");
  process.exitCode = 1;
}

interface Options {
  task?: TaskId; alongside?: string;
  model: string; workerModel?: string; auto?: boolean; label?: string; baseline?: string; baselineRuntime?: boolean;
  fixedThinking?: FixedThinking; suite: keyof typeof suites; repeats: number; timeoutSeconds: number;
}
async function run(opts: Options) {
  validateModes(opts);
  if (!opts.alongside) return runModel(opts);
  if (selectRoles(opts.model).lead.id === selectRoles(opts.alongside).lead.id) throw Error("Choose two different connections");
  // A barrier at each pair keeps the faster queue from moving on to another question.
  const controller = new AbortController();
  let release: (()=>void) | undefined;
  const barrier = async () => {
    if (controller.signal.aborted) return;
    if (release) { release(); release=undefined; return; }
    await new Promise<void>(resolve=>{ release=resolve; });
  };
  try {
    await Promise.all([opts.model,opts.alongside].map(model=>runModel({...opts,model},controller,barrier)));
  } finally {
    controller.abort();
    release?.();
  }
}

async function runModel(opts: Options, controller = new AbortController(), barrier?: ()=>Promise<void>) {
  const efficiency = opts.suite==="efficiency";
  const routing = opts.auto || efficiency;
  const { suite, repeats, fixedThinking: thinking } = opts;
  if (opts.baselineRuntime && !opts.baseline) throw new Error("--baseline-runtime requires --baseline <git-ref>");
  const checkerSource = join(publicRoot, suite === "strategy" ? "check-strategy.mjs" : suite === "modules" ? "check-modules.mjs" : "check.mjs");
  if (opts.timeoutSeconds > 4_294_967) throw new Error("Timeout exceeds the supported timer range.");
  const { lead: selection, worker } = selectRoles(opts.model, opts.workerModel);
  const model = { id: selection.modelId, protocol: selection.protocol, label: opts.label ? modelLabel.parse(opts.label) : null };
  const ids = opts.task ? [opts.task] : [...suites[suite]];
  const planned = planRuns(ids, repeats, opts.baseline !== undefined, routing, efficiency);
  const startedAt = new Date().toISOString();
  const id = startedAt.slice(0, 19).replace(/[-:]/g, "") + "Z-" + randomBytes(4).toString("hex");
  const root = join(output, id);
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    initializeAgentProcessEnvironment();
    await mkdir(output, { recursive: true, mode: 0o700 });
    await mkdir(root, { mode: 0o700 });
    if (process.platform !== "win32" && !process.env.TMPDIR) {
      const temporary = join(root, "tmp");
      await mkdir(temporary, { mode: 0o700 });
      process.env.TMPDIR = temporary;
    }
    if (efficiency && await git(repo,"status","--porcelain","--","src","scripts","benchmarks/harness","pnpm-lock.yaml","package.json"))
      throw Error("Commit the efficiency harness, fixtures and scripts before benchmarking");
    const seeds = new Map<TaskId, Awaited<ReturnType<typeof seedTask>>>();
    const checkers = new Map<TaskId,Awaited<ReturnType<typeof pinCheck>>>();
    const shared = efficiency ? undefined : await pinCheck(checkerSource, join(root, "check.mjs"));
    for (const task of ids) {
      const check = shared ?? await pinEfficiency(task as EfficiencyId,join(root,task+".mjs"));
      checkers.set(task,check);
      if (efficiency) seeds.set(task,await seedTask(join(root,"seeds",task),task,check));
    }
    const locks = efficiency ? {source:sourceCommit, dependency:hash(await readFile(join(repo,"pnpm-lock.yaml"))),
      timeout:opts.timeoutSeconds,slots:3,
      seeds:ids.map(task=>({task,sha:seeds.get(task)!.sha,checker:checkers.get(task)!.digest}))} : undefined;
    const checkerDigest = shared?.digest ?? hash(JSON.stringify(locks));
    const regressionChecker = suite === "full"
      ? await pinCheck(join(publicRoot, "check-regression.mjs"), join(root, "check-regression.mjs"))
      : undefined;
    console.log(`${id} · ${model.id} · ${suite} · ${planned.length} tasks`);
    const build = await prepareBuild(repo, root, opts.baseline, opts.baselineRuntime, routing);
    const { candidate, baseline, runtime, teamHarness, soloHarness, baselineHarness } = build;
    const preflight = join(root, "preflight");
    const activeApi = await runtimeForSample(build, join(preflight, "current"), efficiency ? "auto":false);
    const roleSettings = { worker, thinking };
    const roles = await verifyHarnessLoads(activeApi, join(preflight, "current"), selection, undefined, roleSettings);
    if (routing) {
      for (const mode of ["solo", "auto"] as const) {
        if (efficiency && mode === "auto") continue;
        const directory = join(preflight, mode);
        const actual = await verifyHarnessLoads(await runtimeForSample(build, directory, mode), directory, selection, undefined, roleSettings);
        if (JSON.stringify(actual) !== JSON.stringify(roles)) throw new Error("角色模型预检结果不一致");
      }
    } else await verifyHarnessLoads(activeApi, join(preflight, "solo"), selection, build.solo);
    if (baseline) {
      const baselineDirectory = join(preflight, "baseline");
      await verifyHarnessLoads(await runtimeForSample(build, baselineDirectory, true), baselineDirectory, selection);
    }
    controller.signal.throwIfAborted();

    // Fail early if required browser tools are unavailable, before using the model.
    const browser = await chromium.launch();
    const browserVersion = browser.version();
    await browser.close();
    const gitVersion = (await git(repo, "--version")).match(/^git version (\S+)/)?.[1];
    if (!gitVersion) throw new Error("Cannot identify the Git version.");
    const environment = { node: process.version, platform: process.platform, arch: process.arch, git: gitVersion, browser: browserVersion };
    const digest = hash(JSON.stringify([ids.map(task => [task, tasks[task], taskGoal(task, routing)]), checkerDigest,
      ...(regressionChecker ? [regressionChecker.digest] : [])]));
    const batch: RunRecord = runRecord.parse({
      locks, schedule:barrier ? {parallelFrom:1,maxConcurrent:2} : undefined,
      roles: suite === "strategy" || efficiency ? roles : undefined,
      format: 1, id, origin: "live", suite, suiteDigest: digest, tasks: ids, repeats, startedAt,
      state: "running", finishedAt: null, model, environment, settings: { ...defaultContext, thinking: thinking ?? "low" },
      routing: routing ? { autoHarness: build.productionHarness, commonHarness: build.packages!.commonHarness, checker: checkerDigest } : undefined,
      candidate, baseline, runtime, baselineRuntime: build.baselineRuntime, teamHarness, soloHarness, baselineHarness, runs: planned.map(emptySample),
    });
    console.log(`Candidate ${candidate} · runtime ${runtime} · solo ${soloHarness} · team ${teamHarness}` +
      (batch.routing ? ` · auto ${batch.routing.autoHarness} · common ${batch.routing.commonHarness}` : ""));
    if (batch.roles) console.log("Role models", batch.roles, "thinking", thinking);
    const reportPath = join(root, "report.md");
    const persist = async () => {
      await writeJson(join(root, "run.json"), runRecord.parse(batch));
      await writeFile(reportPath, renderReport(batch));
    };
    await persist();
    try {
      for (const [index, key] of planned.entries()) {
        if (barrier && index%2===0) await barrier();
        if (controller.signal.aborted) break;
        const checker=checkers.get(key.task)!;
        const prefix = `${model.id} [${index + 1}/${planned.length}] ${key.task} ${key.variant} · repeat ${key.repeat}`;
        console.log(prefix);
        const directory = sampleDirectory(root, key);
        await mkdir(directory, { recursive: true });
        try {
          let seed = seeds.get(key.task);
          if (!seed) {
            seed = await seedTask(join(root, "seeds", key.task), key.task, checker);
            seeds.set(key.task, seed);
          }
          const api = await runtimeForSample(build, directory, key.variant);
          batch.runs[index] = await runSample({
            api, root: directory, seed, key, model: selection, workerModel: worker, roles: batch.roles, routing, fixedThinking: thinking, signal: controller.signal,
            timeoutMs: opts.timeoutSeconds * 1000, checker, regressionChecker, soloHarness: build.solo,
            onProgress: elapsedMs => console.log(`${prefix} · running · ${duration(elapsedMs)} s elapsed`),
          });
        } catch (error) {
          batch.runs[index] = { ...emptySample(key), status: controller.signal.aborted ? "cancelled" : "failed", reason: "driver_error" };
          await writeFile(join(directory, "driver.log"), redactError(error, selection, worker));
        }
        const result = batch.runs[index]!;
        console.log(`${prefix} · ${result.status} · ${duration(result.elapsedMs)} s · ${result.tokens?.total ?? "—"} tokens`);
        await persist();
      }
    } finally {
      batch.state = controller.signal.aborted || batch.runs.some(sample => sample.status === "pending") ? "interrupted" : "finished";
      batch.finishedAt = new Date().toISOString();
      for (const item of batch.runs) if (item.status === "pending") item.status = "not_run";
      await persist();
      console.log(`Passes ${counts(batch.runs)} · ${reportPath}`);
      if (batch.runs.some(item => item.status !== "passed")) process.exitCode = controller.signal.aborted ? 130 : 1;
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
