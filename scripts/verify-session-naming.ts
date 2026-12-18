// Real upstream acceptance using a disposable project and an isolated model library.
import Database from "better-sqlite3";
import { channel } from "node:diagnostics_channel";
import { homedir } from "node:os";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { serviceConfig } from "../src/server/config.js";
import { ExternalSkillsDiscovery } from "../src/server/external-skills.js";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ProjectRegistry, prepareServiceRoot, acquireServiceOwnership } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { ModelSettingsStore, type ModelConfiguration } from "../src/server/model-settings.js";
import { buildServer } from "../src/server/app.js";
import { credentialFilter } from "../src/server/model-credentials.js";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import type { ProjectSkillSummary } from "../src/shared/agent-resources.js";
import type { ChatReference, ChatSession, Message, Snapshot } from "../src/shared/contracts.js";
import type { ProjectModelUsage } from "../src/shared/model-usage.js";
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
const config = prepareServiceRoot({ ...serviceConfig(port, join(isolated, "app"), join(isolated, "pi")),
  globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", [])) });
const release = acquireServiceOwnership(config);
const registry = new ProjectRegistry(config);
const projects = new ProjectRuntimeManager(config, registry);
const modelFile = join(config.root, "model-settings.sqlite");
const evidence: Record<string, unknown> = {
  kind: "real upstream Pi SDK and HTTP routes; not a browser benchmark", status: "failed", node: process.version,
};
let redact = credentialFilter([]).redact;
let app: Awaited<ReturnType<typeof buildServer>> | undefined;
let root: string | undefined;
let unsubscribe: (() => void) | undefined;
let stage = "read saved connection";
try {
  const library = new Database(join(homedir(), ".pidone", "model-settings.sqlite"), { readonly: true, fileMustExist: true });
  let selected: ModelConfiguration["models"][number];
  try {
    const row = library.prepare("SELECT value FROM settings WHERE id=1").get() as { value: string } | undefined;
    if (!row) throw Error("No saved model configuration");
    const value = JSON.parse(row.value) as ModelConfiguration;
    const id = process.env.PIDONE_TEST_MODEL_ID?.trim() || (value.roles.main ?? value.defaultModelId);
    const found = value.models.find(model => model.id === id);
    if (!found) throw Error("No saved Main/default connection");
    selected = found;
  } finally { library.close(); }
  const upstream = new URL(selected.baseUrl);
  redact = credentialFilter([selected.apiKey, selected.baseUrl, upstream.origin]).redact;
  stage = "prepare isolated project";
  const models = new ModelSettingsStore(modelFile);
  let provider: string;
  try {
    const saved = models.save({ expectedRevision: 0, protocol: selected.protocol, baseUrl: selected.baseUrl,
      modelId: selected.modelId, apiKey: selected.apiKey, contextWindow: selected.contextWindow });
    provider = `pidone-${saved.models[0]!.id}`;
  } finally { models.close(); }
  // Standard public IDs are useful; don't publish custom IDs containing paths.
  evidence.model = /^[a-z0-9][a-z0-9_.:-]{0,127}$/i.test(selected.modelId) ? selected.modelId : "[custom model ID omitted]";
  evidence.protocol = selected.protocol;
  root = await gitProject();
  const registered = await projects.add(root);
  const runtime = await projects.start(registered.id);
  app = await buildServer(config, projects, { logger: false });
  await app.listen({ host: "127.0.0.1", port });
  const base = `http://127.0.0.1:${port}/api/projects/${registered.id}`;
  const json = async <T>(path: string, data?: unknown): Promise<T> => {
    const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(10_000),
      ...(data === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) }) });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return await response.json() as T;
  };
  const session = await json<ChatSession>("/sessions", {});

  stage = "create and select isolated Main Skills";
  const subject = "请用两三句讨论 Chat 会话的手动改名和 Main 首问自动命名应如何协同，重点说明手动名称优先、首轮失败和后台命名的体验。只解释方案，不要读取文件、调用工具、修改代码或创建任务。";
  let prefix = "";
  const references: Extract<ChatReference, { kind: "skill" }>[] = [];
  const skillNames = ["concise-review", "conversation-context"];
  for (const name of skillNames) {
    const skill = await json<ProjectSkillSummary>("/agent-resources/skills", { name, description: "Synthetic read-only acceptance Skill" });
    const candidates = () => json<{ id: string; name: string }[]>(`/sessions/${session.id}/candidates?kind=skill&q=${name}`);
    if ((await candidates()).some(candidate => candidate.id === skill.id)) throw Error("Unselected Skill unexpectedly available");
    await json("/agent-resources/roles/main/skills", { skillId: skill.id, selected: true, expectedVersion: skill.selectionVersion });
    const scoped = await json<ProjectSkillSummary>(`/agent-resources/skills/${skill.id}`);
    const candidate = (await candidates()).find(row => row.id === skill.id && row.name === name);
    if (!candidate || scoped.roles.join() !== "main") throw Error("Skill is not selected for Main only");
    const label = `$${candidate.name}`;
    references.push({ kind: "skill", id: candidate.id, name: candidate.name, start: prefix.length, end: prefix.length + label.length });
    prefix += label + " ";
  }
  const content = prefix + subject;
  evidence.prompt = content;
  evidence.confirmedMainSkillReferences = references.map(({ name, start, end }) => ({ name, start, end }));
  const temporaryName = Array.from(subject).slice(0, 28).join("").trim();
  const lastState: { status?: string } = {};
  const timing: { mainFirstSuccessHeadersMs?: number; firstPublicTextMs?: number; autoTitleMs?: number; mainIdleMs?: number } = {};
  evidence.elapsedFromSendMs = timing;
  let started: number | undefined;
  const elapsed = () => Math.round(performance.now() - started!);
  let autoTitle: string | undefined;
  let busyAtTitle: boolean | undefined;
  let temporarySeen = false, replySeen = false, idle = false;
  const observeName = () => {
    const name = runtime.store.session(session.id).name;
    if (name === temporaryName) temporarySeen = true;
    else if (name !== session.name && timing.autoTitleMs === undefined) {
      timing.autoTitleMs = elapsed();
      autoTitle = name;
      busyAtTitle = runtime.snapshot().busySessionIds.includes(session.id);
    }
  };
  const observeReply = (text: string) => {
    if (started !== undefined && text.trim() && !replySeen) {
      replySeen = true;
      timing.firstPublicTextMs = elapsed();
    }
  };
  const onEvent = runtime.store.onEvent(event => {
    if (started === undefined || event.sessionId !== session.id || event.kind !== "system") return;
    if (event.summary === "会话名称已更新") observeName();
    if (event.summary === "会话执行状态已更新" && !runtime.snapshot().busySessionIds.includes(session.id) && !idle) {
      lastState.status = runtime.store.executions().find(e => e.role === "main" && e.sessionId === session.id)?.status;
      timing.mainIdleMs = elapsed();
      idle = true;
    }
  });
  const onDelta = runtime.store.onDelta(delta => { if (delta.sessionId === session.id) observeReply(delta.text); });
  const onActivity = runtime.store.onReplyActivity(activity => {
    if (activity.sessionId === session.id && activity.message?.role === "assistant" && activity.message.type === "normal")
      observeReply(activity.message.content);
  });
  // One fresh Main prompt and no other upstream operations before it. Observe
  // Undici's incoming 2xx headers for matching POST model requests, never log
  // diagnostic objects (they include headers) or change the transport.
  const diagnostics = channel("undici:request:headers");
  const modelPath = upstream.pathname.replace(/\/+$/, "");
  const receiveHeaders = (value: unknown) => {
    if (started === undefined || timing.mainFirstSuccessHeadersMs !== undefined) return;
    const { request, response } = value as { request?: { method: string; origin: string | URL; path: string }; response?: { statusCode: number } };
    if (!request || !response || request.method !== "POST" || String(request.origin) !== upstream.origin) return;
    const path = request.path.split("?", 1)[0] ?? "";
    if (modelPath && !path.startsWith(`${modelPath}/`)) return;
    if (response.statusCode >= 200 && response.statusCode < 300) timing.mainFirstSuccessHeadersMs = elapsed();
  };
  diagnostics.subscribe(receiveHeaders);
  unsubscribe = () => { onEvent(); onDelta(); onActivity(); diagnostics.unsubscribe(receiveHeaders); };

  stage = "send and observe real upstream";
  started = performance.now();
  const sent = await json<{ accepted: boolean; message: Message }>(`/sessions/${session.id}/messages`, { content, references });
  if (!sent.accepted || sent.message?.content !== content) throw Error("Public message was not accepted intact");
  const deadline = started + 180_000;
  // Observers are attached before sending and run independently of this bounded
  // wait: an early title or first text is captured while Main remains busy.
  while ((!idle || !autoTitle) && performance.now() < deadline) {
    if (idle && lastState.status !== "completed") break;
    if (idle && timing.mainIdleMs !== undefined && elapsed() > timing.mainIdleMs + 32_000) break;
    await delay(50);
  }
  stage = "verify HTTP reread and attributed title usage";
  const snapshot = await json<Snapshot>("/snapshot");
  const rereadTitle = snapshot.sessions.find(row => row.id === session.id)?.name;
  const execution = runtime.store.executions().find(e => e.role === "main" && e.sessionId === session.id);
  const titleRows = runtime.store.raw.prepare(`SELECT u.provider, u.modelId, u.input, u.output, u.cacheRead, u.cacheWrite, u.identity
    FROM project_model_usage u WHERE u.taskId IS NULL AND u.executionId = ? AND u.entryId LIKE 'title-%'`).all(execution?.id ?? "") as {
      provider: string; modelId: string; input: number; output: number; cacheRead: number; cacheWrite: number; identity: string;
    }[];
  const titleUsage = titleRows[0];
  const publicUsage = await json<ProjectModelUsage>("/model-usage");
  const shown = publicUsage.models.find(row => row.id === titleUsage?.identity);
  const usageAttributed = !!titleUsage && titleUsage.provider === provider && titleUsage.modelId === selected.modelId && !!shown?.main && !shown.historical;
  // Report only the synthetic prompt, title and evidence fields. No upstream
  // response/chat body, database identities, diagnostic object or path dump.
  const safeTitle = (title?: string) => title === undefined ? undefined
    : /(?:[\\/]|https?:|\b(?:authorization|api[-_ ]?key)\s*[:=])/iu.test(title) || redact(title) !== title
      ? "[title omitted: contains a path or credential-like text]" : title;
  Object.assign(evidence, {
    temporaryName, temporarySeen, autoTitle: safeTitle(autoTitle), rereadTitle: safeTitle(rereadTitle),
    matchedHttpReread: !!autoTitle && autoTitle === rereadTitle, busyAtTitle, mainStatus: execution?.status,
    publicReplyPresent: replySeen, titleUsageRows: titleRows.length, usageAttributed,
    titleUsage: titleUsage && { input: titleUsage.input, output: titleUsage.output, cacheRead: titleUsage.cacheRead, cacheWrite: titleUsage.cacheWrite },
    projectMainUsage: shown?.main?.total,
  });
  if (!temporarySeen || execution?.status !== "completed" || !idle || !replySeen || !autoTitle || !rereadTitle || autoTitle !== rereadTitle ||
      timing.mainFirstSuccessHeadersMs === undefined || timing.autoTitleMs! < timing.mainFirstSuccessHeadersMs ||
      titleRows.length !== 1 || !usageAttributed || skillNames.some(name => autoTitle!.includes(name)))
    throw Error("Live naming evidence incomplete");
  evidence.status = "passed";
} catch (error) {
  // Error messages from SDKs/tools may echo request bodies, URLs or headers.
  evidence.failedStage = stage;
  evidence.error = error instanceof Error && /^HTTP [1-5]\d\d$/.test(error.message) ? error.message : "Check prerequisites or the sanitized observations";
  process.exitCode = 1;
} finally {
  unsubscribe?.();
  try { if (app) await app.close(); else await projects.close(); }
  finally {
    registry.close(); release();
    await rm(config.root, { recursive: true, force: true });
    await rm(config.piDir, { recursive: true, force: true });
    if (root) await rm(root, { recursive: true, force: true });
    const report = JSON.stringify(evidence, (_, value) => typeof value === "string" ? redact(value) : value, 2);
    await writeFile(join(isolated, "evidence.json"), report + "\n", { mode: 0o600 });
    console.log(report); console.log(`Evidence: ${join(".pidone/session-naming-acceptance", isolated.split(/[\\/]/).at(-1)!, "evidence.json")}`);
  }
}
