// Local acceptance/preview only. Uses the same wire and model-response fixtures as the browser suite.
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildServer } from "../src/server/app.js";
import { serviceConfig, serviceModelSettingsFile } from "../src/server/config.js";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ExternalSkillsDiscovery, externalRoots } from "../src/server/external-skills.js";
import { ModelSettingsStore } from "../src/server/model-settings.js";
import { freePort } from "../src/server/preview.js";
import { acquireServiceOwnership, prepareServiceRoot, ProjectRegistry } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { anthropicTextResponse, anthropicToolResponse } from "../tests/model-http.js";
import type { ExecutionCandidates, ExecutionTeamSelection, TaskMcpTeamInput } from "../src/shared/execution-presets.js";
import type { McpProjectGrantUpdate, McpProjectGrantView } from "../src/shared/mcp-grants.js";
import type { McpServerView, McpTestResult } from "../src/shared/mcp-servers.js";
import { gitProject, reviewedProposalFixture, taskFixture, tempDir } from "../tests/helpers.js";
import type { z } from "zod";
import type { modelSaveSchema } from "../src/shared/model-settings.js";

const script = fileURLToPath(new URL("../tests/fixtures/mcp-native/server.mjs", import.meta.url));
const matrixScript = fileURLToPath(new URL("../tests/browser/fixtures/team-mcp-server.mjs", import.meta.url));
const alternateModel = "controlled-team-alternate";
export const controlledPrompt = "Add and test the local Main MCP preview fixture, then let me review Main and Worker tool grants.";
export const stdioName = "native-fixture-stdio";
export const httpName = "native-fixture-http";
export const mainName = "native-fixture-main";
export type TestModel = z.input<typeof modelSaveSchema>;

async function listen(server: ReturnType<typeof createServer>) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export async function startMcpPreview(mode: "global" | "controlled-main" | TestModel) {
  if (process.env.HOST && process.env.HOST !== "127.0.0.1") throw new Error("loopback_required");
  const port = process.env.PORT ? Number(process.env.PORT) : await freePort();
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("invalid_port");
  const root = await tempDir();
  const home = join(root, "home"), pi = join(home, ".pi", "agent");
  const isolation = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"), XDG_DATA_HOME: join(home, ".local", "share"), PI_CODING_AGENT_DIR: pi,
    PI_CODING_AGENT_SESSION_DIR: join(pi, "sessions"), GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
    ...(mode === "controlled-main" && { OPENSPEC_TELEMETRY: "0", GIT_CONFIG_NOSYSTEM: "1" }) };
  const previous = Object.fromEntries(Object.keys(isolation).map(key => [key, process.env[key]]));
  Object.assign(process.env, isolation);
  let cwd: string | undefined;
  let model: ReturnType<typeof createServer> | undefined;
  let fixture: ReturnType<typeof spawn> | undefined;
  let fixtureExited: Promise<unknown> | undefined;
  let release: (() => void) | undefined;
  let registry: ProjectRegistry | undefined;
  let projects: ProjectRuntimeManager | undefined;
  let app: Awaited<ReturnType<typeof buildServer>> | undefined;
  let closing: Promise<void> | undefined;
  const cleanup = () => closing ??= (async () => {
    try {
      if (app) await app.close();
      else await projects?.close();
    } finally {
      try {
        registry?.close();
        release?.();
        if (model) {
          model.closeAllConnections();
          await new Promise<void>(done => model!.close(() => done()));
        }
      } finally {
        if (fixture && fixture.exitCode === null && fixture.signalCode === null) fixture.kill();
        await fixtureExited;
        for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
        await Promise.all([root, ...(cwd ? [cwd] : [])].map(path => rm(path, { recursive: true, force: true })));
      }
    }
  })();
  const ledger = (name: string) => join(root, `${name}.jsonl`);
  try {
    const command = await realpath(process.execPath);
    const importedFrom = (name: string) => readFile(new URL(`../tests/fixtures/mcp-native/examples/${name}.json`, import.meta.url), "utf8");
    const stdio = { command, args: [script, "stdio", ledger(stdioName)] };
    const stdioSource = (await importedFrom("stdio"))
      .replace(/"ABSOLUTE_(NODE_EXECUTABLE|FIXTURE_SCRIPT|STDIO_LEDGER)"/g, (_, key: string) => JSON.stringify(
        { NODE_EXECUTABLE: command, FIXTURE_SCRIPT: script, STDIO_LEDGER: ledger(stdioName) }[key]));
    fixture = spawn(command, [script, "http", ledger(httpName)], { stdio: ["ignore", "pipe", "ignore"], cwd: root, env: {} });
    fixtureExited = new Promise(done => { fixture!.once("exit", done); fixture!.once("error", done); });
    const output = createInterface({ input: fixture.stdout! });
    const fixtureUrl = await Promise.race([
      once(output, "line", { signal: AbortSignal.timeout(10_000) }).then(([line]) => String(line)),
      fixtureExited.then(() => { throw new Error("fixture_start_failed"); }),
    ]).finally(() => output.close());
    if (!/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(fixtureUrl)) throw new Error("invalid_fixture_address");
    const httpSource = (await importedFrom("http")).replace("http://127.0.0.1:14312/mcp", fixtureUrl);
    const examplesDir = join(root, "examples");
    await mkdir(examplesDir);
    await Promise.all([writeFile(join(examplesDir, "stdio.json"), stdioSource), writeFile(join(examplesDir, "http.json"), httpSource)]);
    const config = prepareServiceRoot({ ...serviceConfig(port, join(root, "data"), pi), globalSkillCache: new ExternalSkillCache(
      new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home, env: {} })),
    ) });
    release = acquireServiceOwnership(config);
    registry = new ProjectRegistry(config);
    projects = new ProjectRuntimeManager(config, registry);
    app = await buildServer(config, projects, { logger: false });
    const host = `${config.host}:${port}`;
    let project: Awaited<ReturnType<ProjectRuntimeManager["add"]>> | undefined;
    let main: { id: string; transcript: () => string | null | undefined } | undefined;
    let teamTasks: { legacy: string; configured: string } | undefined;
    if (mode !== "global") {
      let modelConfig: TestModel;
      if (mode === "controlled-main") {
        let n = 0;
        model = createServer(async (incoming, response) => {
          try {
            let raw = "";
            for await (const chunk of incoming) raw += chunk;
            const body = JSON.parse(raw) as { messages: { role: string; content: unknown }[] };
            const last = body.messages.at(-1);
            const content = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "");
            const preview = last?.role === "user" && content.includes(controlledPrompt);
            const answer = preview ? anthropicToolResponse("propose_mcp_action", { proposal: {
              operation: "add", config: { name: mainName, ...stdio, args: [script, "stdio", ledger(mainName)] }, test: true, roles: ["main", "worker"],
            } }, "tool_use", `toolu_preview_${++n}`) : anthropicTextResponse("Controlled preview: review the target and tool scopes in the original card.");
            response.writeHead(200, { "content-type": "text/event-stream" }).end(answer);
          } catch { if (!response.destroyed) response.writeHead(500).end(); }
        });
        modelConfig = { protocol: "anthropic", modelId: "controlled-main-mcp-preview", baseUrl: await listen(model), apiKey: "synthetic-model-key", expectedRevision: 0 };
      } else modelConfig = mode;
      const settings = new ModelSettingsStore(serviceModelSettingsFile(config));
      try {
        const saved = settings.save(modelConfig);
        if (mode === "controlled-main") settings.save({ ...modelConfig, modelId: alternateModel, expectedRevision: saved.revision });
      } finally { settings.close(); }
      cwd = await gitProject();
      project = await projects.add(cwd);
      const runtime = await projects.start(project.id);
      const session = runtime.store.sessions().find(row => row.target === "main")!;
      runtime.store.renameSession(session.id, "Main MCP validation");
      main = { id: session.id, transcript: () => runtime.store.session(session.id).sdkSessionFile };
      if (mode === "controlled-main") {
        // Prepare the two healthy local inventories through the same routes as the browser.
        async function setupRequest<T>(path: string, method: "GET" | "POST" | "PUT", payload?: object) {
          const response = await app!.inject({ url: `/api${path}`, method, payload,
            headers: { host, origin: `http://${host}`, "sec-fetch-site": "same-origin" } });
          assert(response.statusCode >= 200 && response.statusCode < 300, `Preview setup failed: ${method} ${path}`);
          return response.json<T>();
        }
        const saveSample = (name: string, startup?: "fail-init" | "hang-list") => setupRequest<McpServerView>("/mcp", "POST", {
          name, command, args: [script, "stdio", ledger(name)], ...(startup && { env: { MCP_FIXTURE_STARTUP: startup } }),
        });
        const team = await saveSample("native-fixture-team");
        await saveSample("native-fixture-fail", "fail-init");
        await saveSample("native-fixture-slow", "hang-list");
        const capture = await setupRequest<McpServerView>("/mcp", "POST", {
          name: "capture-tools", command, args: [matrixScript, ledger("capture-tools")],
        });
        async function listSample(server: McpServerView) {
          const target = `/mcp/${server.id}/test`;
          const { testId, expectedVersion } = await setupRequest<{ testId: string; expectedVersion: number }>(`${target}/preview`, "POST", { expectedVersion: server.version });
          const { result, inventory } = await setupRequest<McpTestResult>(`${target}/confirm`, "POST", { confirmed: true, testId, expectedVersion });
          assert(result.status === "success" && inventory, `Preview inventory failed for ${server.name}`);
          return { ...await setupRequest<McpServerView>(`/mcp/${server.id}`, "GET"), inventory };
        }
        const testedTeam = await listSample(team), testedCapture = await listSample(capture);
        const projectPath = `/projects/${project.id}`;
        const grantPath = `${projectPath}/agent-resources/mcp-grants`;
        const { roles } = await setupRequest<McpProjectGrantView>(grantPath, "GET");
        const grant = (server: typeof testedTeam, toolNames: string[]) => ({ action: "set" as const, serverId: server.id,
          expectedServerVersion: server.version, connectionVersion: server.connectionVersion, inventoryVersion: server.inventory.version, toolNames });
        const changes: McpProjectGrantUpdate["roles"] = (["taskLead", "worker"] as const).map(role => ({
          role, expectedVersion: roles[role].version, changes: [grant(testedTeam, ["fixture_read", role === "taskLead" ? "fixture_echo" : "fixture_write"]),
            grant(testedCapture, role === "taskLead" ? ["page_snapshot"] : testedCapture.inventory.tools.map(tool => tool.name))],
        }));
        await setupRequest(grantPath, "PUT", { roles: changes });
        await setupRequest(`${projectPath}/agent-resources/skills`, "POST", { name: "web-testing", description: "浏览器测试 / Browser testing" });
        const candidates = await setupRequest<ExecutionCandidates>(`${projectPath}/execution-team-candidates`, "GET");
        const lead = candidates.defaults.taskLead.model, worker = candidates.defaults.worker.model;
        const alternate = candidates.models.find(option => option.modelId === alternateModel)?.ref;
        assert(lead && worker && alternate?.source === "managed", "Preview team model choices missing");
        await setupRequest(`${projectPath}/execution-presets`, "POST", { name: "Preview alternate models", models: { taskLead: alternate, worker: alternate } });
        const legacy = runtime.store.insertTask(taskFixture(runtime.store, { title: "Matrix · Legacy task", status: "paused" }));
        const configured = runtime.store.insertTask(taskFixture(runtime.store, { title: "Matrix · Configured task", status: "paused" }));
        teamTasks = { legacy: legacy.id, configured: configured.id };
        const path = `${projectPath}/tasks/${configured.id}`;
        const selection: ExecutionTeamSelection = { taskLead: { model: lead, skillIds: [] }, worker: { model: worker, skillIds: [] } };
        await setupRequest(`${path}/execution-team`, "POST", { expectedTeam: null, team: selection });
        const mcp: TaskMcpTeamInput = { expectedVersion: null, mcp: { taskLead: [{ serverId: testedCapture.id,
          connectionVersion: testedCapture.connectionVersion, toolNames: ["page_snapshot"] }], worker: [] } };
        await setupRequest(`${path}/mcp-team`, "POST", mcp);
        await reviewedProposalFixture(runtime, session.id, {
          title: "Review task MCP scope", goal: "Review the file and tool access in this isolated preview.", criteria: ["Verify the tool scopes"],
        });
      }
    }
    const origin = await app.listen({ host: config.host, port });
    return { origin, fixtureUrl, examplesDir, project, main, teamTasks, ledger, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const mode = process.argv[2] ?? "global";
  if (process.argv.length > 3 || (mode !== "global" && mode !== "controlled-main")) {
    console.error("Usage: pnpm exec tsx scripts/preview-native-mcp.ts [global|controlled-main]");
    process.exitCode = 2;
  } else {
    try {
      if (!existsSync(new URL("../dist/web/index.html", import.meta.url))) throw new Error("build_web_first");
      const preview = await startMcpPreview(mode);
      let stopping = false;
      const stop = () => {
        // A managed process-group signal can also be forwarded by the CLI wrapper.
        if (stopping) return;
        stopping = true;
        void preview.cleanup().catch(() => { console.error("MCP preview cleanup failed"); process.exitCode = 1; });
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      console.log(`PiDone MCP preview: ${preview.origin}${preview.project ? `/projects/${preview.project.id}` : "/"}`);
      console.log(`Import examples: ${preview.examplesDir}`);
      if (preview.project && preview.teamTasks) {
        const base = `${preview.origin}/projects/${preview.project.id}`;
        console.log(`Legacy task: ${base}?task=${preview.teamTasks.legacy}`);
        console.log(`Configured task: ${base}?task=${preview.teamTasks.configured}`);
        console.log(`Controlled Chat prompt: ${controlledPrompt}`);
      }
    } catch (error) {
      console.error(`MCP preview failed${error instanceof Error && /^(loopback_required|invalid_port|build_web_first)$/.test(error.message) ? `: ${error.message}` : ""}`);
      process.exitCode = 1;
    }
  }
}
