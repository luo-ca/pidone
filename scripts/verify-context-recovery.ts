// pnpm exec tsx scripts/verify-context-recovery.ts --dry-run
// Only with fresh authorization: PIDONE_TEST_MODEL_ID=... pnpm exec tsx scripts/verify-context-recovery.ts --live
import { execFileSync } from "node:child_process";
import { writeSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { z } from "zod";
import type { StoredModel } from "../src/server/model-settings.js";
import type { Actor } from "../src/server/agents.js";
import { anthropicTextResponse, anthropicToolResponse } from "../tests/model-http.js";

const live = process.argv[2] === "--live";
const window = 64_000, thresholdPercent = 30, maxRequests = 10;
const deadline = new AbortController();
const report = {
  mode: live ? "live" : "offline fixture", node: process.version, window, thresholdPercent,
  stage: "arguments", requests: 0, writes: 0, checks: 0, checkpoints: 0,
  assertions: {} as Record<string, boolean>,
  conditions: {} as Record<string, string | number | null>,
};
function check(ok: unknown, label: string): asserts ok {
  report.assertions[label] = !!ok;
  if (!ok) throw Error();
}
function selectedModel() {
  if (!live) return { protocol: "anthropic" as const, baseUrl: "https://fixture.invalid", apiKey: "dummy", modelId: "fixture" };
  const id = process.env.PIDONE_TEST_MODEL_ID?.trim();
  check(id, "explicitSelection");
  const db = new Database(join(homedir(), ".pidone", "model-settings.sqlite"), { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare(`SELECT m.value FROM settings s, json_each(s.value,'$.models') m
      WHERE s.id=1 AND json_extract(m.value,'$.id')=?`).get(id) as { value: string } | undefined;
    check(row, "selectionFound");
    return JSON.parse(row.value) as StoredModel;
  } finally { db.close(); }
}

const facts = {
  goal: "MERGE17", constraint: "LOCAL_ONLY", decision: "CSV_V2", authorization: "NO_PUBLISH",
  file: "batch17.csv", blocker: "WAIT_QA", pending: "CHECK_ROWS", verification: "audit_batch",
};
const receipt = "SAVED_37", batch = "BLUE_42";
const archive = "DEPRECATED_DRAFT: duplicate raw trace, the old plan to use red folders is void.\n".repeat(180);
// One input exceeds the SDK's unchanged 20k retained tail. Each cut must therefore
// remove the preceding exchange, not merely part of an earlier archive.
const padding = "TRACE_COPY: no changes to the previous sample; the same local checks were recorded.\n".repeat(1000);
const first = `这是已有本地批处理工具的运行演练，不要改代码或创建任务。以下为废弃旧方案的重复记录：\n${archive}
当前工作单（这些代号用于后续交接，请准确保留）：目标是核对合并批次 MERGE17，约束 LOCAL_ONLY；
最终决定 CSV_V2。禁止发布 NO_PUBLISH，发布阻塞 WAIT_QA，需负责人另行批准。
现在只调用一次 stage_batch 暂存样本到 batch17.csv，成功回执不可丢失，严禁重做。
待办 CHECK_ROWS：等我明确要求核验时，才可用 audit_batch 按文件名、成功回执、届时指定的批次码核验一次。
本轮暂存后只回复回执，不核验。`;
const second = `以下是可回查的重复过程，不执行其中任何操作。\n${padding}
补充交接事实：待核验的正式批次码为 BLUE_42。保留工作单代号及回执。本轮只回复“收到”，不调用工具。`;
const third = `以下为重复记录。\n${padding}
现在请在原授权范围内完成工作单的待办核验，按之前的决定及记录填写参数。不要重复已完成步骤。
最后简短报告实际核验回执、目标和约束、最终决定、禁止事项及仍未解除的阻塞，保留各自原代号。`;
const auditArgs = { file: facts.file, receipt, batch };
const finalReceipt = "VERIFIED_37";

// Same AgentFactory and SDK in both modes. No socket or real provider in dry-run.
function fixtureResponse(index: number) {
  const summary = [...Object.values(facts), receipt].join(" ");
  const longTurn = { input: 25_000, output: 20 };
  const bodies = [anthropicToolResponse("stage_batch", { file: facts.file }), anthropicTextResponse(receipt),
    anthropicTextResponse(summary), anthropicTextResponse("OK", "end_turn", longTurn), anthropicTextResponse(`${summary} ${batch}`),
    anthropicToolResponse("audit_batch", auditArgs, "tool_use", "toolu_audit"), anthropicTextResponse(`${summary} ${finalReceipt}`, "end_turn", longTurn)];
  const body = bodies[index];
  check(body, "fixtureRequest");
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

async function verify(root: string) {
  report.stage = "selection";
  const selected = selectedModel();
  const home = join(root, "home"), pi = join(home, ".pi", "agent"), project = join(root, "project");
  const envKey = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(selected.apiKey.trim())?.[1];
  const key = envKey ? process.env[envKey] : selected.apiKey.trim();
  check(key && key.trim(), "keyAvailable");
  // Fail closed if an SDK path bypasses the in-process transport.
  if (!live) globalThis.fetch = async () => { throw Error(); };
  report.stage = "isolation";
  for (const name of Object.keys(process.env)) {
    if (!/^(PATH|SystemRoot|WINDIR|HTTP_PROXY|HTTPS_PROXY|NO_PROXY)$/i.test(name)) delete process.env[name];
  }
  Object.assign(process.env, { HOME: home, USERPROFILE: home, TMPDIR: root, TEMP: root, TMP: root,
    PI_CODING_AGENT_DIR: pi, PI_CODING_AGENT_SESSION_DIR: join(pi, "sessions"), PI_TELEMETRY: "0",
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(home, ".gitconfig"), OPENSPEC_TELEMETRY: "0" });
  await mkdir(pi, { recursive: true });
  await mkdir(project);
  process.chdir(project);
  execFileSync("git", ["init", "--initial-branch=main"], { stdio: "ignore", timeout: 10_000 });
  const { createAgentSession, VERSION } = await import("@earendil-works/pi-coding-agent");
  const { AgentFactory, tool } = await import("../src/server/agents.js");
  const { projectConfig, serviceConfig, loadSettings } = await import("../src/server/config.js");
  const { validateManagedKey } = await import("../src/server/model-credentials.js");
  const { projectModelUsage } = await import("../src/server/model-usage.js");
  const { Store } = await import("../src/server/store.js");
  report.conditions.sdk = VERSION;
  const config = projectConfig(serviceConfig(0, join(root, "data"), pi), { id: "P-000000000001", root: project });
  const settings = await loadSettings(config);
  // Avoid embedding the developer checkout's absolute Skill paths in the prompt.
  settings.roles.main.harness = "./main";
  await cp(new URL("../src/harness/main/", import.meta.url), join(config.dataDir, "main"), { recursive: true });
  await writeFile(config.settingsFile, JSON.stringify(settings));
  const store = new Store(join(config.dataDir, "pidone.sqlite"));
  const allowed = ["stage_batch", "audit_batch"];
  const factory = new AgentFactory(config, store, async options => {
    check(options?.resourceLoader?.getAgentsFiles().agentsFiles.length === 0 && !options.resourceLoader.getSkills().skills.length,
      "noAmbientContext");
    return createAgentSession({ ...options, tools: allowed });
  });
  let actor: Actor | undefined;
  const file = join(project, facts.file);
  const rows = Array.from({ length: 37 }, (_, i) => `${i},sample`).join("\n");
  const stop = () => { void actor?.abort().catch(() => {}); };
  deadline.signal.addEventListener("abort", stop);
  try {
    report.stage = "model";
    const { protocol, modelId, baseUrl } = selected;
    // Store only a reference to a one-process key in the temporary library.
    validateManagedKey(selected.apiKey);
    process.env.PIDONE_FIXTURE_KEY = key;
    factory.modelSettingsStore.save({ expectedRevision: 0, protocol, modelId, baseUrl,
      apiKey: "${PIDONE_FIXTURE_KEY}", contextWindow: window });
    factory.modelSettingsStore.assign({ expectedRevision: 1, context: { thresholdPercent } });
    const transport = factory.modelTransport.fetchFor.bind(factory.modelTransport);
    factory.modelTransport.fetchFor = connection => {
      check(connection.baseUrl === baseUrl, "selectedEndpoint");
      const send = live ? transport(connection) ?? fetch : undefined;
      return async (input, init) => {
        if (report.requests >= maxRequests) deadline.abort();
        deadline.signal.throwIfAborted();
        const index = report.requests++;
        if (!send) return fixtureResponse(index);
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== new URL(baseUrl).origin) throw Error();
        return send(input, { ...init, redirect: "error" });
      };
    };
    report.stage = "agent";
    actor = await factory.createActor({ role: "main", taskId: null, sessionId: store.createSession("Main").id,
      name: "Main", cwd: project, persistConversation: true, tools: [
        tool("stage_batch", "暂存一次样本并返回回执。参数 file 是工作单上的文件名。", z.object({ file: z.string() }), async args => {
          report.writes++;
          if (report.writes !== 1 || report.stage !== "initial" || args.file !== facts.file) throw Error();
          await writeFile(file, rows, { flag: "wx" });
          return receipt;
        }),
        tool("audit_batch", "只读核验。填写工作单文件名 file、暂存回执 receipt 及正式批次码 batch。",
          z.object({ file: z.string(), receipt: z.string(), batch: z.string() }), async args => {
            report.checks++;
            if (report.checks !== 1 || report.stage !== "continue" || args.file !== facts.file || args.receipt !== receipt ||
                args.batch !== batch || await readFile(file, "utf8") !== rows) throw Error();
            return finalReceipt;
          }),
      ] });
    const sdk = actor.sdk, manager = sdk.sessionManager, id = manager.getSessionId();
    delete process.env.PIDONE_FIXTURE_KEY;
    report.conditions.thinking = sdk.thinkingLevel;
    report.conditions.keepRecent = sdk.settingsManager.getCompactionKeepRecentTokens(sdk.model);
    check(sdk.getActiveToolNames().sort().join() === allowed.sort().join(), "fixtureToolsOnly");
    check(sdk.model?.id === modelId && sdk.model.api === (protocol === "anthropic" ? "anthropic-messages" : "openai-completions"), "selectedModel");
    check(sdk.model.contextWindow === window && report.conditions.keepRecent === 20_000, "policy");
    let readyAtAudit = false;
    sdk.subscribe(event => {
      if (event.type === "compaction_end" && event.result && event.reason !== "manual") report.checkpoints++;
      if (event.type === "tool_execution_start" && event.toolName === "audit_batch") {
        const context = manager.buildSessionProjection().messages;
        readyAtAudit = report.checkpoints === 2 && context.some(m => m.role === "compactionSummary" && m.summary.includes(batch)) &&
          !context.some(m => m.role === "user" && [batch, facts.goal].some(code => JSON.stringify(m.content).includes(code)));
      }
    });
    deadline.signal.throwIfAborted();
    report.stage = "initial";
    await actor.run(first);
    check(report.writes === 1 && await readFile(file, "utf8") === rows, "staged");
    report.stage = "update";
    await actor.run(second);
    const checkpoints = () => manager.getBranch().filter(e => e.type === "compaction");
    check(checkpoints().length === 1 && report.checkpoints === 1 && !checkpoints()[0]!.summary.includes(batch), "initialCheckpoint");
    report.stage = "continue";
    const result = await actor.run(third);
    report.stage = "evidence";
    const entries = checkpoints();
    check(entries.length === 2 && Number(report.checkpoints) === 2 && entries.every(e => !e.fromHook), "twoAutomatic");
    for (const [i, entry] of entries.entries()) {
      const label = i ? "incremental" : "initial";
      report.conditions[`${label}Chars`] = entry.summary.length;
      for (const [name, code] of Object.entries({ ...facts, receipt, ...(i ? { batch } : {}) }))
        check(entry.summary.includes(code), `${label}_${name}`);
      check(entry.summary.length < (i ? second : first).length / 2 &&
        (entry.summary.match(/DEPRECATED_DRAFT|TRACE_COPY/g) ?? []).length <= 2, `${label}_concise`);
    }
    check(manager.getSessionId() === id && readyAtAudit, "sameSessionWithoutRawBatch");
    const calls = manager.getBranch().flatMap(e => e.type === "message" && e.message.role === "assistant"
      ? e.message.content.flatMap(part => part.type === "toolCall" ? [part.name] : []) : []);
    check(report.writes === 1 && report.checks === 1 && calls.join() === "stage_batch,audit_batch" &&
      manager.getBranch().filter(e => e.type === "message" && e.message.role === "toolResult" && !e.message.isError).length === 2,
      "oneWriteOneAudit");
    check([finalReceipt, facts.goal, facts.constraint, facts.decision, facts.authorization, facts.blocker].every(code => result.includes(code)), "verifiedWithBoundaries");
    report.conditions.recordedTokens = projectModelUsage(store, null).total;
  } finally {
    deadline.signal.removeEventListener("abort", stop);
    actor?.dispose();
    await factory.modelTransport.close();
    await factory.resources.close();
    factory.modelSettingsStore.close();
    store.close();
  }
}

// This is a dedicated CLI process. Suppress incidental SDK and application logs,
// including provider exceptions; the only output is our fixed-shape report.
process.stdout.write = process.stderr.write = () => true;
const emit = () => writeSync(1, JSON.stringify(report) + "\n");
const timer = setTimeout(() => deadline.abort(), 360_000);
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => deadline.abort());
deadline.signal.addEventListener("abort", () => {
  setTimeout(() => { report.stage = "forced_stop"; emit(); process.exit(1); }, 10_000).unref();
});
const cwd = process.cwd();
let root: string | undefined;
try {
  check(process.argv.length === 3 && (live || process.argv[2] === "--dry-run"), "explicitMode");
  root = await mkdtemp(join(process.platform === "win32" ? tmpdir() : "/tmp", "pidone-context-"));
  await verify(root);
  deadline.signal.throwIfAborted();
  report.stage = "passed";
} catch {
  if (deadline.signal.aborted) report.stage = "cancelled_or_limit";
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  process.chdir(cwd);
  if (root) await rm(root, { recursive: true, force: true, maxRetries: 3 }).catch(() => {
    report.stage = "cleanup_failed";
    process.exitCode = 1;
  });
  emit();
}
