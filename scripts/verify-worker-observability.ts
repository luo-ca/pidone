// Real upstream acceptance; never use the ordinary project's Runtime or data.
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createAgentSession } from "@earendil-works/pi-coding-agent";
import Database from "better-sqlite3";
import { createManagedModelRuntime, managedProviderId } from "../src/server/model-runtime.js";
import type { ModelConfiguration, StoredModel } from "../src/server/model-settings.js";
import { credentialFilter, modelDiagnostic } from "../src/server/model-credentials.js";
import { ccProfile } from "./cc-profile.js";
import { prepareDemo } from "./prepare-demo.js";
import { serverConfig, loadSettings } from "../src/server/config.js";
import { AgentFactory } from "../src/server/agents.js";
import { Store } from "../src/server/store.js";
import { Runtime } from "../src/server/runtime.js";
import { buildFixtureServer as buildServer } from "../tests/project-server.js";
import { attachFixtureRuntime as registerRuntimeRoutes } from "../tests/project-server.js";
import { freePort } from "../src/server/preview.js";
import type { TaskTeamSummary, WorkerExecutionDetail } from "../src/shared/worker-observability.js";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";

initializeAgentProcessEnvironment();

const folder = resolve(".pidone/worker-names-acceptance", new Date().toISOString().replace(/[:.]/g, "-"));
await mkdir(folder, { recursive: true, mode: 0o700 });
const project = await prepareDemo(join(folder, "project"));
const config = serverConfig(project, join(folder, "data"), await freePort());
config.globalSkillsDir = join(folder, "global-skills");
config.globalMemoryFile = join(folder, "memory.sqlite");
config.piDir = join(folder, "pi");
const userModelLibrary = config.globalModelSettingsFile;
config.globalModelSettingsFile = join(folder, "global-models.sqlite");
await loadSettings(config);
// Use one explicitly chosen saved connection for every role in the isolated project.
async function savedProfile(id: string) {
  const library = new Database(userModelLibrary, { readonly: true, fileMustExist: true });
  let connection: StoredModel;
  try {
    const row = library.prepare("SELECT value FROM settings WHERE id=1").get() as { value: string } | undefined;
    if (!row) throw new Error("No saved PiDone model configuration");
    const libraryConfig = JSON.parse(row.value) as ModelConfiguration;
    const found = libraryConfig.models.find(model => model.id === id);
    if (!found) throw new Error("Selected PiDone model connection does not exist");
    connection = found;
  } finally { library.close(); }
  return { models: await createManagedModelRuntime([connection]), provider: managedProviderId(connection),
    model: connection.modelId, redact: credentialFilter([connection.apiKey]).redact };
}
const profile = process.env.PIDONE_TEST_MODEL_ID ? await savedProfile(process.env.PIDONE_TEST_MODEL_ID) : await ccProfile();
const store = new Store(join(config.dataDir, "pidone.sqlite"));
const runtime = new Runtime(config, store, new AgentFactory(config, store, createAgentSession, profile));
const app = await buildServer(config, store, { logger: false, snapshot: () => runtime.snapshot() });
registerRuntimeRoutes(app, runtime);
await app.listen({ host: config.host, port: config.port });
const main = store.sessions()[0]!;
const evidence: Record<string, unknown> = { project, model: profile.model, status: "running", node: process.version };

const base = `http://127.0.0.1:${config.port}/api/projects/P-000000000001`;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function wait(check: () => boolean, label: string, ms = 240000) { const end = Date.now()+ms; while (!check()) { if (Date.now()>end) throw Error(`Timeout: ${label}`); await pause(500); } }
async function say(text: string) { await runtime.send(main.id, text); await wait(() => !runtime.snapshot().busySessionIds.includes(main.id), "Main response"); }
try {
  await say("请先讨论一个最小静态页面：左侧显示一句中文欢迎语，右侧显示当前项目简介；两部分互不依赖。先不要修改文件，不要创建任务。");
  await say("请提供范围确认卡：实现一个最小静态页面，左侧中文欢迎语、右侧项目简介，并做必要验证；两部分可独立实现，确认后交给团队完成。不要增加其他功能。");
  const q = store.session(main.id).pendingQuestionId;
  if (!q) throw Error("Main did not publish scope confirmation");
  await runtime.answer(main.id, { questionId:q, optionIds:["propose"], text:"" });
  await wait(() => !!store.session(main.id).pendingProposal?.review, "reviewed proposal", 180_000);
  const proposal = store.session(main.id).pendingProposal;
  if (!proposal?.review) throw Error("Main did not publish reviewed proposal");
  await runtime.confirm(main.id, proposal.id);
  await wait(() => store.listTasks().length > 0, "task");
  const task = store.listTasks()[0]!; evidence.taskId=task.id;
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    const workers = store.executions(task.id).filter(x => x.role === "worker");
    const settled = workers.filter(x => x.status !== "running" && store.workerSettlement(task.id, x.id));
    if (settled.length >= 2 || ["failed", "paused"].includes(store.task(task.id).status)) break;
    await pause(1000);
  }
  const path = `${base}/tasks/${task.id}/monitor`;
  const teamResponse = await fetch(`${path}/team`);
  if (!teamResponse.ok) throw Error(`Team HTTP ${teamResponse.status}`);
  const team = await teamResponse.json() as TaskTeamSummary;
  const workers = [];
  for (const worker of team.members.filter(x => x.role === "worker")) {
    const response = await fetch(`${path}/executions/${worker.id}`);
    if (!response.ok) throw Error(`Detail HTTP ${response.status}`);
    const detail = await response.json() as WorkerExecutionDetail;
    if (detail.execution.id !== worker.id || detail.work?.objective !== worker.objective) throw Error("Execution identity mismatch");
    workers.push({ id: worker.id, name: worker.name, objective: worker.objective, startedAt: worker.startedAt, finishedAt: worker.finishedAt,
      dependencies: detail.work?.dependencies, workItemId: detail.work?.workItemId, settlement: detail.settlement, result: detail.result });
  }
  evidence.workers = workers;
  evidence.taskStatus = store.task(task.id).status;
  const completed = workers.filter(w => w.settlement?.status === "completed" && w.result && w.objective && w.dependencies?.length === 0);
  const independent = completed.some((a, index) => completed.slice(index + 1).some(b =>
    a.name !== b.name && a.workItemId !== b.workItemId && a.finishedAt && b.finishedAt &&
    Date.parse(a.startedAt) < Date.parse(b.finishedAt) && Date.parse(b.startedAt) < Date.parse(a.finishedAt)));
  if (!independent) throw Error("Did not observe two distinct, overlapping Worker executions with matching successful settlements and results");
  evidence.status = "collected"; // Review the names and objectives for language and quality separately.
} catch (error) {
  evidence.status = "failed";
  evidence.error = modelDiagnostic(profile.redact(String(error)));
  process.exitCode = 1;
} finally {
  await runtime.close();
  await app.close();
  store.close();
  await writeFile(join(folder, "evidence.json"), JSON.stringify(evidence, (_, value) => typeof value === "string" ? profile.redact(value) : value, 2) + "\n", { mode: 0o600 });
  console.log(`Evidence: ${join(folder, "evidence.json")}; status ${evidence.status}; ${evidence.error ?? ""}`);
}
