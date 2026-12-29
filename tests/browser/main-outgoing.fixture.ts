import assert from "node:assert/strict";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { serviceModelSettingsFile } from "../../src/server/config.js";
import { McpTestService } from "../../src/server/mcp-test.js";
import { ModelSettingsStore } from "../../src/server/model-settings.js";
import { freePort } from "../../src/server/preview.js";
import { outgoingDirectory } from "../../src/server/outgoing-files.js";
import { Runtime } from "../../src/server/runtime.js";
import { Store } from "../../src/server/store.js";
import { controlledFactory, invoke } from "../fakes.js";
import { tempDir, testConfig } from "../helpers.js";
import { clip, generatedName, generatedText, guide, projectPath, seedOutgoingConversation, seedOutgoingProject,
  seedOutgoingReview, sentText, shot } from "../outgoing-fixture.js";
import { attachFixtureRuntime, buildFixtureServer, fixtureApi, fixturePage, fixtureProjectId } from "../project-server.js";

export const controlledRequest = "Please send the original acceptance screenshot, a fresh review report, the homepage copy, the recording and acceptance notes.";

/** Seeds only the synthetic source project and existing Task history. The new
 * reply is produced by the production Main tool through the controlled actor. */
export async function openMainOutgoingFixture({ port = 0, host = "127.0.0.1", preseed = false } = {}) {
  if (host !== "127.0.0.1") throw new Error("The outgoing fixture is loopback-only");
  port ||= await freePort();
  const root = await tempDir();
  const project = join(root, "cedar-trail"), dataDir = join(root, "data");
  const service = { root: join(root, "service"), piDir: join(dataDir, "pi"), host, port } as const;
  const config = { ...testConfig(project, dataDir, port), appRoot: service.root, globalModelSettingsFile: serviceModelSettingsFile(service),
    projectId: fixtureProjectId };
  const dbPath = join(dataDir, "project.sqlite");
  const base = `http://127.0.0.1:${port}`;
  let store: Store | undefined, runtime: Runtime | undefined, app: Awaited<ReturnType<typeof buildFixtureServer>> | undefined;
  let mcp: { tests: McpTestService; binding: AbortController } | undefined;
  let ids: ReturnType<typeof seedOutgoingConversation>;
  let sha: string;
  let originalEvidenceDir: string;
  const ref = (evidenceId: string) => ({ source: "review", taskId: ids.taskId, revision: 1, evidenceId });
  const generatedPath = () => join(outgoingDirectory(dataDir, ids.mainId), generatedName);
  const closeServer = async () => {
    try { if (app) await app.close(); else await runtime?.close(); }
    finally {
      try { mcp?.binding.abort(); await mcp?.tests.stop(); }
      finally { store?.close(); store = undefined; runtime = undefined; app = undefined; mcp = undefined; }
    }
  };
  const close = async () => {
    try { await closeServer(); } finally { await rm(root, { recursive: true, force: true }); }
  };
  const start = async () => {
    const db = store ??= new Store(dbPath);
    // Match a registered project's empty MCP state without API stubs or
    // external connections, so unrelated settings errors don't appear in chat.
    mcp = { tests: new McpTestService(service.root), binding: new AbortController() };
    const projectConfig = { ...config, mcpTests: mcp.tests, mcpTestBinding: { cwd: project, signal: mcp.binding.signal } };
    const { factory } = controlledFactory(projectConfig, db, async (input, text, signal) => {
      if (input.role !== "main" || input.sessionId !== ids.mainId || text !== controlledRequest)
        throw new Error("Only the controlled outgoing scenario is available here");
      await mkdir(outgoingDirectory(dataDir, ids.mainId), { recursive: true });
      await writeFile(generatedPath(), generatedText);
      await invoke(input, "send_message", { content: sentText,
        attachments: [ref(shot.evidence.id), { source: "generated", name: generatedName }, { source: "project", path: projectPath },
          ref(clip.evidence.id), ref(guide.evidence.id)] }, signal);
      return "";
    });
    const active = runtime = new Runtime(projectConfig, db, factory);
    const server = await buildFixtureServer(projectConfig, db, { logger: false, closeRemainingConnections: true });
    attachFixtureRuntime(server, active, { closeWithServer: true });
    app = server;
    server.addHook("onRequest", async (request, reply) => {
      if (request.url === "/" && (request.method === "GET" || request.method === "HEAD"))
        return reply.header("Cache-Control", "no-store").redirect(`${fixturePage}?chat=${ids.mainId}`, 302);
    });
    await server.listen({ port, host });
  };
  const publishNewReview = () => seedOutgoingReview(store!, dataDir, ids.taskId, 2, sha);
  try {
    await mkdir(config.appRoot, { recursive: true });
    await mkdir(dataDir, { recursive: true });
    // Both service and project settings see the same offline default while the
    // controlled actor handles chat. Don't race the UI's first-model check.
    const settings = new ModelSettingsStore(config.globalModelSettingsFile);
    try {
      settings.save({ expectedRevision: 0, protocol: "anthropic", modelId: "controlled-outgoing",
        baseUrl: "http://127.0.0.1:9", apiKey: "offline-fixture" });
    } finally { settings.close(); }
    sha = await seedOutgoingProject(project);
    store = new Store(dbPath);
    ids = seedOutgoingConversation(store, sha);
    originalEvidenceDir = await seedOutgoingReview(store, dataDir, ids.taskId, 1, sha);
    await start();
    if (preseed) {
      await runtime!.send(ids.mainId, controlledRequest);
      const deadline = Date.now() + 8_000;
      while (runtime!.snapshot().busySessionIds.includes(ids.mainId)) {
        assert(Date.now() < deadline, "Controlled Main did not finish");
        await delay(30);
      }
      assert(store.messages(ids.mainId).some(message => message.content === sentText && message.outgoing?.length === 5),
        "Controlled Main did not send the mixed reply");
      await publishNewReview();
    }
    return {
      base, api: base + fixtureApi, ...ids, close, publishNewReview,
      corruptScreenshot: () => writeFile(join(originalEvidenceDir, shot.evidence.id), Buffer.alloc(shot.bytes.length, 1)),
      removeOriginalReview: () => store!.raw.prepare("DELETE FROM task_deliveries WHERE taskId = ? AND revision = 1").run(ids.taskId),
      changeOrdinarySources: async () => {
        await rename(generatedPath(), `${generatedPath()}.moved`);
        await writeFile(generatedPath(), "Changed generated source; do not serve this.\n");
        await rm(join(project, projectPath));
      },
      restart: async () => { await closeServer(); await start(); },
    };
  } catch (error) { await close(); throw error; }
}

export async function startMainOutgoingPreview(port: number, host: string) {
  const fixture = await openMainOutgoingFixture({ port, host, preseed: true });
  console.log(`Main outgoing fixture ready: ${fixture.base}/`);
  const stop = () => { void fixture.close().then(() => process.exit(0), () => process.exit(1)); };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
