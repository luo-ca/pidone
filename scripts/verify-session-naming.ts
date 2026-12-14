// Real upstream acceptance using a disposable project and an isolated model library.
import Database from "better-sqlite3";
import { homedir } from "node:os";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { serviceConfig } from "../src/server/config.js";
import { ProjectRegistry, prepareServiceRoot, acquireServiceOwnership } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { ModelSettingsStore, type ModelConfiguration } from "../src/server/model-settings.js";
import { buildServer } from "../src/server/app.js";
import { credentialFilter } from "../src/server/model-credentials.js";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import { gitProject } from "../tests/helpers.js";

initializeAgentProcessEnvironment();
const output = resolve(".pidone/session-naming-acceptance");
await mkdir(output, { recursive: true });
const isolated = await mkdtemp(join(output, "live-"));
const probe = createServer();
await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
const probeAddress = probe.address();
if (!probeAddress || typeof probeAddress === "string") throw Error("No free port");
const port = probeAddress.port;
await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
const config = prepareServiceRoot(serviceConfig(port, join(isolated, "app"), join(isolated, "pi")));
const release = acquireServiceOwnership(config);
const registry = new ProjectRegistry(config);
const projects = new ProjectRuntimeManager(config, registry);
const modelFile = join(config.root, "model-settings.sqlite");
const evidence: Record<string, unknown> = { kind: "real upstream Pi SDK and HTTP routes; separate from controlled tests", status: "failed", node: process.version };
let redact = credentialFilter([]).redact;
let app: Awaited<ReturnType<typeof buildServer>> | undefined;
let root: string | undefined;
try {
  const library = new Database(join(homedir(), ".pidone", "model-settings.sqlite"), { readonly: true, fileMustExist: true });
  let selected: ModelConfiguration["models"][number];
  try {
    const row = library.prepare("SELECT value FROM settings WHERE id=1").get() as { value: string } | undefined;
    if (!row) throw Error("No saved model configuration");
    const value = JSON.parse(row.value) as ModelConfiguration;
    const id = process.env.PIDONE_TEST_MODEL_ID ?? value.roles.main ?? value.defaultModelId;
    const found = value.models.find(model => model.id === id);
    if (!found) throw Error("No saved Main/default connection");
    selected = found;
    redact = credentialFilter([selected.apiKey]).redact;
  } finally { library.close(); }
  const models = new ModelSettingsStore(modelFile);
  try { models.save({ expectedRevision: 0, protocol: selected.protocol, baseUrl: selected.baseUrl, modelId: selected.modelId, apiKey: selected.apiKey }); }
  finally { models.close(); }
  evidence.model = selected.modelId;
  root = await gitProject();
  const registered = await projects.add(root);
  const runtime = await projects.start(registered.id);
  const session = runtime.store.sessions().find(s => s.target === "main")!;
  app = await buildServer(config, projects, { logger: false });
  await app.listen({ host: "127.0.0.1", port });
  const address = app.server.address();
  if (!address || typeof address === "string") throw Error("No loopback listener");
  const base = `http://127.0.0.1:${address.port}/api/projects/${registered.id}`;
  const content = "$product-design-pro $grill-with-prototype $engineering-guard 请讨论 Chat 会话的手动改名和 Main 首轮自动命名应如何协同，重点说明手动名称优先、首轮失败和后台命名的体验。只讨论方案，不要改变项目代码，也不要创建任务。";
  const sent = await fetch(`${base}/sessions/${session.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content }) });
  if (sent.status !== 202) throw Error(`Message rejected: HTTP ${sent.status}`);
  const temp = runtime.store.session(session.id).name;
  evidence.temporaryName = temp;
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (!runtime.snapshot().busySessionIds.includes(session.id)) {
      const execution = runtime.store.executions().find(e => e.role === "main" && e.sessionId === session.id);
      if (execution?.status === "failed" || execution?.status === "paused")
        throw Error(`Upstream Main turn ${execution.status}; no title requested`);
      if (runtime.store.session(session.id).name !== temp) break;
    }
    await new Promise(r => setTimeout(r, 250));
  }
  const executions = runtime.store.executions();
  const completed = executions.some(e => e.role === "main" && e.status === "completed");
  const messages = runtime.store.messages(session.id);
  const reply = messages.filter(m => m.role === "assistant").map(m => m.content).join("\n");
  const auto = runtime.store.session(session.id).name;
  const response = await fetch(`${base}/snapshot`);
  if (!response.ok) throw Error(`Snapshot failed: HTTP ${response.status}`);
  const snapshot = await response.json() as { sessions: { id: string; name: string }[] };
  const reread = snapshot.sessions.find(s => s.id === session.id)?.name;
  const usage = runtime.store.raw.prepare("SELECT COUNT(*) AS count FROM project_model_usage WHERE taskId IS NULL AND entryId LIKE 'title-%'").get() as { count: number };
  Object.assign(evidence, { projectId: registered.id, sessionId: session.id, autoTitle: auto, rereadTitle: reread, completed, publicReplyPresent: !!reply.trim(), titleUsageRows: usage.count, prompt: content });
  if (!completed || !reply.trim() || auto === temp || auto !== reread || usage.count !== 1)
    throw Error("Completion, generated title, HTTP reread or title usage check failed");
  evidence.status = "passed";
} catch (error) {
  evidence.error = error instanceof Error ? error.message : String(error);
  process.exitCode = 1;
} finally {
  try { if (app) await app.close(); else await projects.close(); }
  finally {
    registry.close(); release();
    await rm(config.root, { recursive: true, force: true });
    if (root) await rm(root, { recursive: true, force: true });
    const report = JSON.stringify(evidence, (_, value) => typeof value === "string" ? redact(value) : value, 2);
    await writeFile(join(isolated, "evidence.json"), report + "\n", { mode: 0o600 });
    console.log(report); console.log(`Evidence: ${join(isolated, "evidence.json")}`);
  }
}
