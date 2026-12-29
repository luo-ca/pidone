// Explicitly authorized live check only: pnpm exec tsx scripts/verify-main-outgoing.ts --live-cc
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

type Stage = "profile" | "fixture" | "main-turn" | "persisted-reply" | "download-bytes" | "unchanged-task" | "cleanup";
type Outcome = { status: "passed" } | { status: "failed" | "blocked"; stage: Stage };
const stages = new Set<Stage>(["profile", "fixture", "main-turn", "persisted-reply", "download-bytes", "unchanged-task", "cleanup"]);
const reportName = "main-outgoing-live.json";

async function runIsolated(root: string, profilePath: string): Promise<Outcome> {
  let stage: Stage = "profile";
  let endpoint: URL | undefined, unavailable = false, accepting = false;
  const nativeFetch = globalThis.fetch;
  const requestPermit = new AsyncLocalStorage<{ used: boolean }>();
  globalThis.fetch = async (input, init) => {
    const permit = requestPermit.getStore();
    const request = new Request(input, { ...init, redirect: "error" });
    const target = new URL(request.url);
    assert(accepting && permit && !permit.used && request.method === "POST" && target.origin === endpoint?.origin &&
      target.pathname.endsWith("/messages"));
    permit.used = true;
    try {
      const response = await nativeFetch(request);
      if (!response.ok) unavailable = true;
      return response;
    } catch (error) {
      unavailable = true;
      throw error;
    }
  };
  try {
    const { ccProfile } = await import("./cc-profile.js");
    const profile = await ccProfile(profilePath);
    const registration = profile.models.getRegisteredProviderConfig(profile.provider);
    // A literal token must not become a Pi shell-command reference.
    assert(registration?.baseUrl && registration.apiKey && !registration.apiKey.startsWith("!"));
    endpoint = new URL(registration.baseUrl);
    assert(["http:", "https:"].includes(endpoint.protocol) && !endpoint.username && !endpoint.password);

    stage = "fixture";
    const { createAgentSession } = await import("@earendil-works/pi-coding-agent");
    const { initializeAgentProcessEnvironment } = await import("../src/server/agent-environment.js");
    initializeAgentProcessEnvironment();
    const { AgentFactory } = await import("../src/server/agents.js");
    const { Runtime } = await import("../src/server/runtime.js");
    const { Store } = await import("../src/server/store.js");
    const { exec, testConfig } = await import("../tests/helpers.js");
    const { attachFixtureRuntime, buildFixtureServer, fixtureApi } = await import("../tests/project-server.js");
    const { generatedName, generatedText, projectName, projectText, requestText, seedOutgoingConversation, seedOutgoingProject,
      seedOutgoingReview, shot } = await import("../tests/outgoing-fixture.js");
    const project = join(root, "project"), dataDir = join(root, "data");
    const config = { ...testConfig(project, dataDir, 4310), appRoot: join(root, "service") };
    await mkdir(dataDir, { recursive: true });
    await mkdir(config.appRoot, { recursive: true });
    const sha = await seedOutgoingProject(project);
    const store = new Store(join(dataDir, "project.sqlite"));
    let runtime: InstanceType<typeof Runtime> | undefined;
    let app: Awaited<ReturnType<typeof buildFixtureServer>> | undefined;
    try {
      const { mainId, taskId } = seedOutgoingConversation(store, sha);
      await seedOutgoingReview(store, dataDir, taskId, 1, sha);
      await seedOutgoingReview(store, dataDir, taskId, 2, sha);
      const before = { task: store.task(taskId), list: store.deliveryList(taskId), v1: store.deliveryVersion(taskId, 1), v2: store.deliveryVersion(taskId, 2) };
      // Permit only the opening SDK request and continuations with new tool
      // results. A transport retry or redirect must not send another request.
      const settledToolCalls = new Set<string>();
      let dispatched = false, created = false;
      const factory = new AgentFactory(config, store, async options => {
        assert(accepting && !created && options?.modelRuntime === profile.models &&
          options.model?.provider === profile.provider && options.model?.id === profile.model);
        created = true;
        options.settingsManager?.applyOverrides({ retry: { enabled: false }, compaction: { enabled: false } });
        const result = await createAgentSession(options);
        const stream = result.session.agent.streamFunction;
        result.session.agent.streamFunction = (model, context, streamOptions) => {
          assert(accepting && model.provider === profile.provider && model.id === profile.model);
          assert(!store.messages(mainId).some(message => message.outgoing?.length));
          const newResults = context.messages.flatMap(message => message.role === "toolResult" && !settledToolCalls.has(message.toolCallId)
            ? [message.toolCallId] : []);
          assert(!dispatched || newResults.length > 0);
          dispatched = true;
          for (const id of newResults) settledToolCalls.add(id);
          return requestPermit.run({ used: false }, () => stream(model, context, streamOptions));
        };
        return result;
      }, profile);
      const resolve = factory.resolveModel.bind(factory);
      factory.resolveModel = async (name, role, configuration, selected, signal) => {
        // A mistaken dispatch must not cause a paid TaskLead/Worker turn or select another connection.
        assert(name === "main" && (!role || role === "main"));
        const result = await resolve(name, role, configuration, selected, signal);
        assert.equal(result.modelRuntime, profile.models);
        assert.equal(result.model.provider, profile.provider);
        assert.equal(result.model.id, profile.model);
        return result;
      };
      runtime = new Runtime(config, store, factory);
      app = await buildFixtureServer(config, store, { logger: false });
      attachFixtureRuntime(app, runtime, { closeWithServer: true });
      const history = `${fixtureApi}/sessions/${mainId}/messages`;
      const headers = { host: `127.0.0.1:${config.port}` };
      const beforeCount = store.messages(mainId).length;

      stage = "main-turn";
      accepting = true;
      const accepted = await app.inject({ method: "POST", url: history, headers, payload: { content: requestText } });
      assert.equal(accepted.statusCode, 202);
      // HTTP acceptance reserves the turn; wait for production Runtime to settle it.
      const deadline = Date.now() + 180_000;
      while (runtime.snapshot().busySessionIds.includes(mainId) || !store.executions().length) {
        assert(Date.now() < deadline);
        await delay(100);
      }
      accepting = false;
      const executions = store.executions();
      assert.equal(executions.length, 1);
      assert.equal(executions[0]!.role, "main");
      assert.equal(executions[0]!.status, "completed");

      stage = "persisted-reply";
      const readBack = await app.inject({ url: history, headers });
      assert.equal(readBack.statusCode, 200);
      const [user, reply, ...extra] = readBack.json<import("../src/shared/contracts.js").Message[]>().slice(beforeCount);
      assert(user?.role === "user" && reply?.role === "assistant" && reply.type === "normal" && reply.content.trim());
      assert.equal(extra.length, 0);
      assert.equal(reply.taskId, null);
      assert(!reply.content.includes(root));
      assert.deepEqual(reply.outgoing?.map(item => item.source), ["review", "generated", "project"]);
      assert.equal(reply.attachments.length, 2);
      const [evidence, generated, copy] = reply.outgoing!;
      assert(evidence?.source === "review" && generated?.source === "generated" && copy?.source === "project");
      assert.deepEqual([evidence.taskId, evidence.revision, evidence.evidenceId, evidence.material.name], [taskId, 1, shot.evidence.id, shot.name]);

      stage = "download-bytes";
      const verify = async (url: string, name: string, bytes: Buffer) => {
        const result = await app!.inject({ url, headers });
        assert.equal(result.statusCode, 200);
        assert(result.headers["content-disposition"]?.toString().includes(name));
        assert(result.rawPayload.equals(bytes));
      };
      await verify(`${history}/${reply.id}/outgoing/0?download=1`, shot.name, shot.bytes);
      for (const [id, name, text] of [[generated.attachmentId, generatedName, generatedText], [copy.attachmentId, projectName, projectText]]) {
        assert.equal(reply.attachments.find(entry => entry.id === id)?.name, name);
        await verify(`${fixtureApi}/sessions/${mainId}/attachments/${id}`, name!, Buffer.from(text!));
      }

      stage = "unchanged-task";
      assert.deepEqual(store.listTasks().map(task => task.id), [taskId]);
      assert.deepEqual({ task: store.task(taskId), list: store.deliveryList(taskId), v1: store.deliveryVersion(taskId, 1), v2: store.deliveryVersion(taskId, 2) }, before);
      assert.equal(store.session(mainId).pendingProposal, null);
      assert.equal(store.session(mainId).pendingQuestionId, null);
      assert.equal((await exec("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: project })).stdout, "");
      stage = "cleanup";
    } finally {
      accepting = false;
      try { if (app) await app.close(); else await runtime?.close(); }
      finally { store.close(); }
    }
    return { status: "passed" };
  } catch {
    // Assertions and SDK diagnostics may contain local paths or upstream payloads.
    return { status: stage === "profile" || (stage === "main-turn" && unavailable) ? "blocked" : "failed", stage };
  } finally { globalThis.fetch = nativeFetch; }
}

async function supervise(): Promise<Outcome> {
  const root = await realpath(await mkdtemp(join(process.platform === "win32" ? tmpdir() : "/tmp", "pidone-main-outgoing-")));
  const home = join(root, "home"), project = join(root, "project");
  try {
    await mkdir(home, { recursive: true, mode: 0o700 });
    await mkdir(project);
    const agentDirs = [join(homedir(), ".pi"), join(homedir(), ".pidone"), process.env.PI_CODING_AGENT_DIR].filter(Boolean);
    const path = (process.env.PATH ?? "").split(delimiter).filter(entry => isAbsolute(entry) && !agentDirs.some(dir => {
      const rel = relative(dir!, entry);
      return !rel || (!isAbsolute(rel) && rel.split(/[\\/]/)[0] !== "..");
    }));
    const pi = join(home, ".pi", "agent");
    const env = {
      PATH: [...new Set([dirname(process.execPath), ...path])].join(delimiter), HOME: home, USERPROFILE: home,
      APPDATA: join(home, "roaming"), LOCALAPPDATA: join(home, "local"), SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR,
      XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"), XDG_DATA_HOME: join(home, ".local", "share"),
      PI_CODING_AGENT_DIR: pi, PI_CODING_AGENT_SESSION_DIR: join(pi, "sessions"), TMPDIR: root, TEMP: root, TMP: root,
      GIT_CONFIG_GLOBAL: join(home, ".gitconfig"), GIT_TEMPLATE_DIR: join(home, "git-template"), OPENSPEC_TELEMETRY: "0",
      NO_PROXY: "localhost,127.0.0.1", PI_OFFLINE: "1", PIDONE_OUTGOING_LIVE_CHILD: "1",
    };
    const hooks = join(root, "empty-git-hooks");
    await mkdir(env.GIT_TEMPLATE_DIR);
    await mkdir(hooks);
    await writeFile(env.GIT_CONFIG_GLOBAL, `[core]\n  hooksPath = ${JSON.stringify(hooks.replaceAll("\\", "/"))}\n`);
    const child = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), fileURLToPath(import.meta.url), "--fixture-worker", root, join(homedir(), ".bashrc")],
      { cwd: project, env, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    const finished = once(child, "close");
    let outcome: Outcome = { status: "failed", stage: "fixture" };
    child.on("message", (result: unknown) => {
      if (!result || typeof result !== "object" || !("status" in result)) return;
      if (result.status === "passed") outcome = { status: "passed" };
      else if ((result.status === "failed" || result.status === "blocked") && "stage" in result && stages.has(result.stage as Stage))
        outcome = { status: result.status, stage: result.stage as Stage };
    });
    const stop = () => child.kill("SIGTERM");
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    const deadline = setTimeout(stop, 200_000).unref();
    const killDeadline = setTimeout(() => child.kill("SIGKILL"), 205_000).unref();
    try {
      const [code] = await finished;
      return code === 0 ? outcome : { status: "failed", stage: "main-turn" };
    } finally {
      clearTimeout(deadline); clearTimeout(killDeadline);
      process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
}

const [mode, first, second] = process.argv.slice(2);
if (mode === "--fixture-worker" && first && second && process.env.PIDONE_OUTGOING_LIVE_CHILD === "1" && process.send) {
  const result = await runIsolated(first, second);
  await new Promise<void>((resolve, reject) => process.send!(result, error => error ? reject(error) : resolve()));
  process.disconnect?.();
} else if (mode === "--live-cc" && process.argv.length === 3) {
  const output = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
  let receipt: string | undefined;
  const run = async () => {
    if (output) {
      assert(isAbsolute(output));
      const file = join(output, reportName);
      await mkdir(output, { recursive: true });
      // Reserve the receipt before spending anything; never rerun on the same
      // receipt, even if the previous launch was interrupted.
      await writeFile(file, '{"check":"main-outgoing-live","status":"started"}\n', { flag: "wx", mode: 0o600 });
      receipt = file;
    }
    return supervise();
  };
  const result = await run().catch((): Outcome => ({ status: "failed", stage: "fixture" }));
  const report = JSON.stringify({ check: "main-outgoing-live", ...result, node: process.version,
    ...(result.status === "passed" && { sources: ["review", "generated", "project"], reviewRevision: 1, exactDownloadBytes: true, newTasks: 0 }) }) + "\n";
  process.stdout.write(report);
  try { if (receipt) await writeFile(receipt, report); }
  catch { process.exitCode = 1; }
  process.exitCode ??= result.status === "passed" ? 0 : result.status === "blocked" ? 2 : 1;
} else {
  process.stderr.write("Usage: pnpm exec tsx scripts/verify-main-outgoing.ts --live-cc (one authorized live Main turn)\n");
  process.exitCode = 2;
}
