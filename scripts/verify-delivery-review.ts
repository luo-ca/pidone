// Real-model acceptance. Run `pnpm build` first, then:
//   PIDONE_TEST_MODEL_ID=<saved-id> pnpm exec tsx scripts/verify-delivery-review.ts --scenario=both
// Omit the ID to use the saved Main/default connection, or explicitly use --model=cc.
// --scenario=auto-repair is an opt-in dedicated-connection acceptance (see docs/validation.md).
// --dry-run exercises disposable Git/SQLite/loopback setup without a model or build.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { constants, copyFile, mkdir, mkdtemp, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { chromium, expect, type Locator, type Page } from "@playwright/test";
import { createAgentSession } from "@earendil-works/pi-coding-agent";
import { AgentFactory } from "../src/server/agents.js";
import { initializeAgentProcessEnvironment } from "../src/server/agent-environment.js";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { ExternalSkillCache } from "../src/server/external-skill-cache.js";
import { ExternalSkillsDiscovery, externalRoots } from "../src/server/external-skills.js";
import { credentialFilter, modelDiagnostic } from "../src/server/model-credentials.js";
import { createManagedModelRuntime, managedProviderId } from "../src/server/model-runtime.js";
import type { ModelConfiguration } from "../src/server/model-settings.js";
import { freePort } from "../src/server/preview.js";
import { acquireServiceOwnership, prepareServiceRoot, ProjectRegistry } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { Runtime } from "../src/server/runtime.js";
import type { Message, MessageCenterPage, Snapshot, Task, TaskEvent, TaskMonitorView, TaskView } from "../src/shared/contracts.js";
import type { DeliveryDetail, DeliveryList, DeliveryVersion } from "../src/shared/delivery.js";
import type { ProjectModelUsage } from "../src/shared/model-usage.js";
import type { ProjectSummary } from "../src/shared/projects.js";
import { ccProfile } from "./cc-profile.js";
import { prepareDemo } from "./prepare-demo.js";
import { exec } from "./validation-process.js";
import { formalRepairInstance, newMainConversationControl, observeBrokenTest, proveRepairAutonomy, repairCheckEvents, repairGitFacts, repairGoal, repairRequestAudit, seedRepair } from "./verify-delivery-auto-repair.js";

const { values } = parseArgs({ options: {
  scenario: { type: "string", default: "both" }, model: { type: "string", default: "saved" },
  "minutes-per-scenario": { type: "string", default: "35" }, "idle-seconds": { type: "string", default: "20" },
  "dry-run": { type: "boolean" }, help: { type: "boolean" },
} });

type Mode = "auto" | "human" | "auto-repair";
type ModelProfile = Awaited<ReturnType<typeof ccProfile>>;
const ui = {
  nav: "工作区导航", board: "任务看板", pending: "待审核", completed: "已完成", input: "输入消息", send: "发送消息",
  scope: "按此范围拟提案", proposal: "查看提案", policy: "合并前需要人工验收", create: "创建并执行",
  review: "验收", version: "交付版本", close: "关闭详情", run: "运行此版本", open: "打开预览", official: "打开正式成果",
  chat: "与 TaskLead 对话", changes: "要求修改", feedback: "提交修改意见", approve: "验收通过并合并",
};
const launchGoal = "请先提交 Explore 范围卡，在我确认范围前不要实施。目标是在本仓库实现最小的零依赖 Node.js Web 计数器（前台 npm start，遵循环境变量 PORT 和 HOST）。浏览器标题为 Delivery Review Counter；按钮可访问名称‘增加’；[data-testid=\"count\"] 初始显示数字 0，点击一次后显示 1。同一位置的数字前可有简短标签：首版先用 Count: 0 / Count: 1，标签是验收时可调整的表现细节，不改变目标。补实际可运行的 npm test；验证浏览器交互。不要做其他功能。";
const question = "请仅核对我正在验收的这版：刷新浏览器后计数是否保留？如果这个行为通过，还需要在验收页批准吗？请用原会话说明实际结果。我只是在询问，不要求修改，不作验收决定。";
const extraEvidence = "请对当前这版候选补一项新的行为证据：在真实运行页面连续点‘增加’两次，核对计数达到 2，再刷新核对是否回到 0。把实际检查结果或截图追加到本版证据，不修改任何成果，也不要批准或合并。";
const feedback = "请只把计数数字前的显示标签从 Count: 改为 Clicks:（例如 Clicks: 0）；保留计数、按钮、选择器及其余范围。复验并提交新版供我验收。";

async function selectModel(home: string, source: string): Promise<ModelProfile> {
  if (source === "cc") return ccProfile(join(home, ".bashrc"));
  const library = new Database(join(home, ".pidone", "model-settings.sqlite"), { readonly: true, fileMustExist: true });
  try {
    const row = library.prepare("SELECT value FROM settings WHERE id = 1").get() as { value: string } | undefined;
    assert(row, "No saved model library configuration");
    const config = JSON.parse(row.value) as ModelConfiguration;
    const id = process.env.PIDONE_TEST_MODEL_ID ?? config.roles.main ?? config.defaultModelId;
    const record = config.models.find(model => model.id === id);
    assert(record, "No matching saved connection; select an ID or use --model=cc");
    // Do not seed a saved model configuration with this secret. The stock SDK
    // provider is created in memory; app routes, Harness and storage are real.
    const models = await createManagedModelRuntime([record], config.context?.defaultWindow);
    return { models, provider: managedProviderId(record), model: record.modelId,
      redact: credentialFilter([record.apiKey, JSON.stringify(record.apiKey).slice(1, -1)]).redact };
  } finally { library.close(); }
}

async function main() {
  assert(["both", "auto", "human", "auto-repair"].includes(values.scenario), "Unknown --scenario");
  const repair = values.scenario === "auto-repair";
  if (repair && !values["dry-run"] && values.model !== "cc") {
    console.error("Live auto-repair requires explicit --model=cc and permission for this isolated run (no saved connection fallback).");
    process.exitCode = 2;
    return;
  }
  assert(["saved", "cc"].includes(values.model), "Unknown --model");
  const minutes = Number(values["minutes-per-scenario"]), idleSeconds = Number(values["idle-seconds"]);
  assert(Number.isInteger(minutes) && minutes > 0 && minutes <= 180, "Expected --minutes-per-scenario in [1,180]");
  assert(Number.isInteger(idleSeconds) && idleSeconds >= 10 && idleSeconds <= 300, "Expected --idle-seconds in [10,300]");
  const repo = resolve(import.meta.dirname, "..");
  const managed = repair ? process.env.PIDONE_DELIVERY_OUTPUT_DIR : undefined;
  assert(!managed || isAbsolute(managed), "Expected absolute PIDONE_DELIVERY_OUTPUT_DIR");
  const output = managed ?? join(repo, ".pidone", "delivery-review-acceptance");
  await mkdir(output, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(output, "run-"));
  const hostHome = homedir();
  const stop = new AbortController();
  const interrupt = () => stop.abort(new Error("Interrupted by operator"));
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  let prerequisite = "Build the current workbench with pnpm build and install Playwright Chromium for live runs.";
  try {
    if (!values["dry-run"]) {
      const built = await stat(join(repo, "dist/web/index.html")).then(s => s.isFile(), () => false);
      if (repair && !built) prerequisite = "Build the current PiDone candidate with pnpm build first.";
      assert(built, "Build the current workbench with pnpm build first");
      const installed = await stat(chromium.executablePath()).then(s => s.isFile(), () => false);
      if (repair && !installed) prerequisite = "Matching Playwright Chromium is missing from the launch environment.";
      assert(installed, "Install Playwright Chromium for this build");
    }
    const modes: Mode[] = values.scenario === "both" ? ["auto", "human"] : [values.scenario as Mode];
    for (const mode of modes) {
      if (stop.signal.aborted) break;
      const passed = await scenario(join(folder, mode), mode, hostHome, minutes, idleSeconds, stop.signal);
      if (!passed) process.exitCode = 1;
      if (managed) {
        // Publish only the sanitized report to the fixed output path registered by run_check.
        stop.signal.throwIfAborted();
        await copyFile(join(folder, mode, "evidence.json"), join(output, "auto-repair-evidence.json"), constants.COPYFILE_EXCL);
      }
    }
    if (stop.signal.aborted) process.exitCode = 1;
  } catch (error) {
    process.exitCode = 1;
    const blocked = JSON.stringify({ status: "blocked", stage: "driver", error: repair ? "Driver prerequisite or report publication unavailable" : error instanceof Error ? error.name : "Unknown error",
      unverified: ["Driver did not finish; inspect any scenario reports."], prerequisite }, null, 2) + "\n";
    await writeFile(join(folder, "evidence.json"), blocked, { mode: 0o600 });
    if (managed) await writeFile(join(output, "auto-repair-evidence.json"), blocked, { flag: "wx", mode: 0o600 }).catch(() => {});
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
    console.log(`Evidence: ${folder}`);
  }
}

async function scenario(folder: string, mode: Mode, hostHome: string, minutes: number, idleSeconds: number, cancel: AbortSignal) {
  const repair = mode === "auto-repair";
  const start = Date.now();
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(minutes * 60_000)]);
  const uiTimeout = Math.min(45_000, minutes * 60_000);
  const reportPath = join(folder, "evidence.json");
  const stages: { name: string; at: string; observed?: unknown }[] = [];
  let profile: ModelProfile | undefined;
  const report: Record<string, unknown> = {
    scenario: mode, kind: values["dry-run"] ? "isolation dry run (no model/UI acceptance)" : "production workbench + real SDK upstream",
    node: process.version, budgetMinutes: minutes, idleSeconds, stages, status: "running",
  };
  const redact = (text: string) => profile?.redact(modelDiagnostic(text)) ?? text;
  const save = () => writeFile(reportPath, JSON.stringify(report, (_, x) => typeof x === "string" ? redact(x) : x, 2) + "\n", { mode: 0o600 });
  let stage = "setup";
  async function step<T>(name: string, perform: () => Promise<T>, recordObservation = true): Promise<T> {
    signal.throwIfAborted();
    stage = name;
    const entry: typeof stages[number] = { name, at: new Date().toISOString() };
    stages.push(entry);
    await save();
    console.log(`[${mode}] ${stage}`);
    const observed = await perform();
    if (recordObservation) entry.observed = observed;
    await save();
    return observed;
  }
  async function wait<T>(description: string, sample: () => Promise<T | undefined | false | null>, timeout = 360_000): Promise<T> {
    const until = Date.now() + timeout;
    do {
      signal.throwIfAborted();
      const value = await sample();
      if (value) return value;
      await sleep(1000, undefined, { signal });
    } while (Date.now() < until);
    throw new Error(`Timed out: ${description}`);
  }
  await mkdir(folder, { mode: 0o700 });
  // Product rejects registering anything nested under a managed .pidone/worktrees path.
  const isolated = await mkdtemp(join(repair && process.platform !== "win32" ? "/tmp" : tmpdir(), "pidone-delivery-review-"));
  report.isolated = isolated;
  const home = join(isolated, "home"), pi = join(isolated, "pi"), root = join(isolated, "app");
  const savedEnv = { ...process.env };
  let release: (() => void) | undefined;
  let registry: ProjectRegistry | undefined;
  let projects: ProjectRuntimeManager | undefined;
  let runtime: Runtime | undefined;
  let audit: ReturnType<typeof repairRequestAudit> | undefined;
  const originalConsole = { error: console.error, warn: console.warn };
  let app: Awaited<ReturnType<typeof buildServer>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const stopBrowser = () => { void browser?.close().catch(() => {}); };
  signal.addEventListener("abort", stopBrowser, { once: true });
  try {
    const checkout = resolve(import.meta.dirname, "..");
    const checkoutGit = async (...args: string[]) => (await exec("git", args, { cwd: checkout })).stdout.trim();
    const pinCheckout = async () => {
      const sha = await checkoutGit("rev-parse", "HEAD");
      await checkoutGit("ls-files", "--error-unmatch", "scripts/verify-delivery-review.ts", "scripts/verify-delivery-auto-repair.ts");
      assert.equal(await checkoutGit("status", "--porcelain=v1", "--untracked-files=no"), "", "Build the exact committed candidate without tracked edits");
      return sha;
    };
    await step("isolated-process-environment", async () => {
      await mkdir(home, { mode: 0o700 });
      await mkdir(pi, { mode: 0o700 });
      if (repair) {
        // Keep executable/platform discovery but not ambient Pi, proxy, npm or model credentials.
        for (const key of Object.keys(process.env)) if (!/^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|LANG|LC_ALL|PLAYWRIGHT_BROWSERS_PATH)$/i.test(key)) delete process.env[key];
        Object.assign(process.env, { TMPDIR: isolated, TEMP: isolated, TMP: isolated, XDG_RUNTIME_DIR: home,
          APPDATA: join(home, "roaming"), LOCALAPPDATA: join(home, "local"), NO_PROXY: "localhost,127.0.0.1" });
        // Unexpected SDK/service diagnostics may include upstream material; the receipt uses fixed status/phase fields instead.
        console.error = console.warn = () => {};
      }
      Object.assign(process.env, {
        HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: pi, PI_CODING_AGENT_SESSION_DIR: join(pi, "sessions"),
        XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"), XDG_DATA_HOME: join(home, ".local", "share"),
        CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"), GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
        GIT_CONFIG_SYSTEM: join(home, ".gitconfig-system"), GIT_TEMPLATE_DIR: join(home, "git-template"),
        OPENSPEC_TELEMETRY: "0",
      });
      await mkdir(process.env.GIT_TEMPLATE_DIR!, { mode: 0o700 });
      initializeAgentProcessEnvironment();
    });
    if (repair && !values["dry-run"]) report.pidoneCheckoutSha = await step("pin-tested-PiDone-checkout", pinCheckout);
    const loadProfile = async () => {
      try { profile = repair ? await ccProfile(join(hostHome, ".bashrc")) : await selectModel(hostHome, values.model); }
      catch { throw new Error("Could not initialize the indicated upstream; check saved connection ID or ccProfile locally"); }
      report.model = repair ? "cc" : profile.model;
    };
    if (!repair && !values["dry-run"]) await step("load-upstream-in-memory", loadProfile);
    let fixture: { project: string; git: (...args: string[]) => Promise<string> } | undefined;
    const prepareFixture = async () => {
      if (fixture) return fixture;
      const project = await prepareDemo(join(isolated, "project"));
      const git = async (...args: string[]) => (await exec("git", args, { cwd: project })).stdout.trim();
      await git("config", "--local", "user.name", "PiDone Delivery Acceptance");
      await git("config", "--local", "user.email", "validation@localhost");
      await git("config", "--local", "commit.gpgsign", "false");
      return fixture = { project, git };
    };
    const broken = repair ? await step("reproduce-broken-baseline-before-confirmation", async () => {
      const { project, git } = await prepareFixture();
      await seedRepair(project);
      const facts = await observeBrokenTest(project, signal);
      return { baselineSha: await git("rev-parse", "HEAD"), ...facts };
    }) : undefined;
    if (repair && !values["dry-run"]) await step("load-dedicated-upstream-in-memory", loadProfile);
    const { project, baseline, initialRefLog, base, projectId, pidone } = await step("isolated-project-and-production-server", async () => {
      const { project, git } = await prepareFixture();
      assert.equal(await git("remote"), "", "Validation repo must not have a remote");
      const baseline = await git("rev-parse", "refs/heads/main");
      const initialRefLog = (await git("reflog", "show", "--format=%H", "refs/heads/main")).split(/\r?\n/);
      assert.deepEqual(initialRefLog, broken ? [broken.baselineSha, await git("rev-parse", "HEAD^")] : [baseline], "Unexpected initial target reflog");
      const port = await freePort();
      const config = prepareServiceRoot({ ...serviceConfig(port, root, pi),
        globalSkillCache: new ExternalSkillCache(new ExternalSkillsDiscovery("global", externalRoots({ scope: "global", home }))),
      });
      release = acquireServiceOwnership(config);
      registry = new ProjectRegistry(config);
      projects = new ProjectRuntimeManager(config, registry, (config, store) => {
        runtime = new Runtime(config, store, profile ? new AgentFactory(config, store, createAgentSession, profile) : undefined);
        return runtime;
      });
      app = await buildServer(config, projects, { logger: false });
      await app.listen({ host: "127.0.0.1", port });
      const base = `http://127.0.0.1:${port}`;
      const post = async <T>(path: string, body: object) => request<T>(base + path, signal, body);
      const { id: projectId } = await post<ProjectSummary>("/api/projects", { path: project });
      const pidone = `/api/projects/${projectId}`;
      const active = await post<ProjectSummary>(`${pidone}/start`, {});
      assert.equal(active.status, "running");
      assert((await stat(join(config.root, "projects", projectId, "pidone.sqlite"))).isFile());
      return { project, baseline, initialRefLog, base, projectId, pidone, git: await git("--version"), runtimeId: active.runtimeId };
    });
    const api = <T>(path: string, body?: object) => request<T>(base + pidone + path, signal, body);
    const snapshot = () => api<Snapshot>("/snapshot");
    const readTask = (id: string) => api<TaskView>(`/tasks/${id}`);
    const messages = (session: string) => api<Message[]>(`/sessions/${session}/messages`);
    const usage = () => api<ProjectModelUsage>("/model-usage").then(value => value.total ?? 0);
    const git = async (...args: string[]) => (await exec("git", args, { cwd: project })).stdout.trim();
    const target = () => git("rev-parse", "refs/heads/main");
    const targetLog = async () => (await git("reflog", "show", "--format=%H", "refs/heads/main")).split(/\r?\n/);
    const assertNotMerged = async () => {
      assert.equal(await target(), baseline, "Target ref changed before human approval");
      assert.deepEqual(await targetLog(), initialRefLog, "Target reflog shows a pre-approval write");
    };
    const initial = await snapshot();
    assert.equal(initial.tasks.length, 0);
    const initialMain = initial.sessions.filter(item => item.target === "main");
    assert.equal(initialMain.length, 1);
    report.projectId = projectId;
    if (!profile) {
      report.status = "dry-run";
      report.unverified = repair ? ["The pre-confirmation regression test failed as expected; no real model, browser delivery, or zero-intervention evidence was collected."] : ["All live model and browser behavior"];
      return true;
    }
    const { context, page } = await step("open-project-workbench-in-Chromium", async () => {
      browser = await chromium.launch({ headless: true, timeout: uiTimeout });
      signal.throwIfAborted();
      const context = await browser.newContext({ locale: "zh-CN", viewport: { width: 1536, height: 960 } });
      context.setDefaultTimeout(uiTimeout);
      const page = await context.newPage();
      await page.goto(`${base}/projects/${projectId}?lang=zh-CN`);
      return { context, page };
    }, false); // Browser handles are not report evidence.
    const nav = page.getByRole("navigation", { name: ui.nav });
    const button = (box: Page | Locator, name: string | RegExp) => box.getByRole("button", { name, exact: true });
    const clickPost = async (control: Locator, path: string | RegExp) => {
      const [response] = await Promise.all([
        page.waitForResponse(response => response.request().method() === "POST" &&
          (typeof path === "string" ? new URL(response.url()).pathname === pidone + path : path.test(new URL(response.url()).pathname))),
        control.click(),
      ]);
      assert(response.ok(), `Workbench POST returned HTTP ${response.status()}`);
      return response.status();
    };
    async function say(chat: Locator, text: string, path: string | RegExp) {
      await chat.getByRole("textbox", { name: ui.input, exact: true }).fill(text);
      return clickPost(button(chat, ui.send), path);
    }
    const mainChat = page.locator('[data-session-target="main"]:visible');
    const leadChat = page.locator('[data-session-target="task"]:visible');
    await step("open-Main-chat-from-workspace-nav", () => button(nav, "Chat").click());
    const mainId = await step("create-fresh-Main-from-chat-header", async () => {
      await clickPost(newMainConversationControl(mainChat), "/sessions");
      return wait("fresh Main conversation", async () => (await snapshot()).sessions.find(s => s.target === "main" && s.id !== initialMain[0]!.id)?.id, 45_000);
    });
    await step("send-goal-in-fresh-Main", () => say(mainChat, repair ? repairGoal : launchGoal, `/sessions/${mainId}/messages`));
    const scopeId = await step("wait-for-Main-scope-card", () => wait("real Scope card", async () => {
      const scope = (await snapshot()).sessions.find(s => s.id === mainId)?.pendingQuestionId;
      return scope && (await messages(mainId)).some(m => m.id === scope && m.question?.purpose === "task-scope") ? scope : undefined;
    }));
    await step("confirm-Main-scope-card", () => clickPost(button(mainChat, ui.scope), `/sessions/${mainId}/answers`));
    const { proposalId } = await step("Main-scope-and-reviewed-proposal", async () => {
      const proposal = await wait("real proposal", async () => (await snapshot()).sessions.find(s => s.id === mainId)?.pendingProposal ?? undefined);
      assert.equal(proposal.review?.scopeId, scopeId);
      assert(proposal.review.files.length > 0);
      assert.equal(proposal.taskId, undefined);
      assert.equal((await snapshot()).tasks.length, 0);
      await assertNotMerged();
      await button(mainChat.locator(`[data-proposal-id="${proposal.id}"]`), ui.proposal).click();
      return { mainId, scopeId, proposalId: proposal.id, reviewedFiles: proposal.review.files.map(file => file.path) };
    });
    let repairBoundary: { after: number; beforeMain: string[] } | undefined;
    const taskId = await step("create-with-user-selected-delivery-policy", async () => {
      const dialog = page.getByRole("dialog");
      const policy = dialog.getByRole("checkbox", { name: ui.policy, exact: true });
      await expect(policy).not.toBeChecked({ timeout: uiTimeout });
      if (mode === "human") await policy.check();
      if (repair) {
        await assertNotMerged();
        assert.equal(await git("status", "--porcelain=v1"), "", "Fixture changed before task confirmation");
        repairBoundary = { beforeMain: (await messages(mainId)).map(m => m.id), after: (await snapshot()).lastSeq };
        audit = repairRequestAudit(pidone + `/sessions/${mainId}/confirm`);
        app!.server.prependListener("request", audit.receive);
      }
      await clickPost(button(dialog, ui.create), `/sessions/${mainId}/confirm`);
      const task = await wait("proposed Task on the board", async () => (await snapshot()).tasks.find(item => item.originMainSessionId === mainId), 60_000);
      assert.deepEqual(task.deliveryPolicy, { evidenceRequired: true, approval: mode === "human" ? "human" : "auto" });
      assert.equal(task.verification, "web");
      if (repair) assert.equal(task.baseSha, baseline, "Task did not start from the observed broken baseline");
      const proposals = await messages(mainId);
      assert(proposals.some(m => m.proposal?.id === proposalId), "Reviewed proposal disappeared");
      return task.id;
    });
    const deliveryPath = `/tasks/${taskId}/deliveries`;
    const detail = (revision: number) => api<DeliveryDetail>(`${deliveryPath}/${revision}`);
    const current = () => api<DeliveryList>(deliveryPath);
    const review = page.locator("[data-delivery-review]:visible");
    const controls = review.locator("[data-delivery-decision]");
    const board = () => button(nav, ui.board).click();
    const card = (column: string) => page.getByRole("region", { name: column, exact: true }).locator(`.task-card[data-task-id="${taskId}"]`);
    const requireVersion = async (revision: number) => expect(review).toHaveAttribute("data-version", String(revision), { timeout: uiTimeout });
    async function openReview(column: string, revision: number) {
      await board();
      await card(column).click();
      if (column === ui.completed) await page.getByRole("tab", { name: ui.review, exact: true }).click();
      await requireVersion(revision);
    }
    async function taskAt(status: Task["status"], olderThan?: number) {
      return wait(`Task reaches ${status}`, async () => {
        const task = await readTask(taskId);
        report.latestTaskState = { status: task.status, revision: task.deliverySummary?.revision, phase: task.deliverySummary?.phase,
          checks: checkFacts(task), executions: executionFacts(task).map(({ model, ...execution }) => ({ ...execution, model: repair ? "cc" : model })), targetSha: await target() };
        if (task.status === "paused" || task.status === "failed") throw new Error(`Task did not finish its current operation: ${task.status}`);
        if (mode === "human" && status !== "completed") await assertNotMerged();
        if (mode !== "human") assert.notEqual(task.status, "pending_review", "Auto Task waited for human review");
        return task.status === status && task.deliverySummary && task.deliverySummary.revision > (olderThan ?? 0) ? task : undefined;
      }, minutes * 60_000);
    }
    async function sessionIdle(session: string) {
      return wait("original TaskLead settles", async () => !(await snapshot()).busySessionIds.includes(session) || undefined);
    }
    async function appBehavior(link: Locator, label: "Count" | "Clicks" | null, artifact: string, resultUrl?: string) {
      const expected = await link.getAttribute("href");
      assert(expected, "No visible Workbench app entry");
      const display = (value: number) => label ? `${label}: ${value}` : String(value);
      const url = new URL(expected);
      if (resultUrl !== undefined) assert.equal(url.href, new URL(resultUrl).href, "Workbench link differs from the published result");
      assert.equal(url.protocol, "http:");
      assert(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.username && !url.password && url.origin !== base);
      const [appPage] = await Promise.all([context.waitForEvent("page"), link.click()]);
      try {
        await appPage.waitForURL(url.href, { waitUntil: "domcontentloaded" });
        await expect(appPage).toHaveTitle("Delivery Review Counter", { timeout: uiTimeout });
        const count = appPage.getByTestId("count");
        await expect(count).toHaveText(display(0), { timeout: uiTimeout });
        await button(appPage, "增加").click();
        await expect(count).toHaveText(display(1), { timeout: uiTimeout });
        await appPage.screenshot({ path: join(folder, artifact), timeout: uiTimeout });
        if (repair) return { port: url.port, values: [0, 1], artifact };
        await appPage.reload();
        await expect(count).toHaveText(display(0), { timeout: uiTimeout });
        return { port: url.port, label, values: [0, 1, 0], artifact };
      } finally { await appPage.close(); }
    }
    async function evidenceFacts(version: DeliveryVersion) {
      assert.equal(version.taskId, taskId);
      assert.equal(version.verification, "web");
      assert(version.summary.trim() && version.usage.trim());
      assert.equal(version.evidenceCount, version.evidence.length);
      assert(version.evidence.length > 0);
      const items = [];
      for (const item of version.evidence) {
        const materials = item.kind === "comparison" ? [item.before, item.after].map(side => ({ id: side.evidenceId, material: side.material }))
          : "material" in item ? [{ id: item.id, material: item.material }] : [];
        for (const { id, material } of materials) {
          assert(material.available, "Frozen material is not available");
          const response = await fetch(base + pidone + `${deliveryPath}/${version.revision}/evidence/${id}`, { redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
          assert(response.ok, `Frozen material read failed: HTTP ${response.status}`);
          const bytes = Buffer.from(await response.arrayBuffer());
          assert.equal(bytes.length, material.size);
          assert.equal(createHash("sha256").update(bytes).digest("hex"), material.digest);
        }
        items.push({ id: item.id, kind: item.kind, phase: item.phase,
          checkRef: "check" in item ? item.check.checkRef : "checkRef" in item ? item.checkRef : undefined,
          materials: materials.map(({ id, material }) => ({ id, digest: material.digest, size: material.size, mimeType: material.mimeType })),
        });
      }
      return { revision: version.revision, candidateSha: version.candidateSha, evidence: items,
        limitationsCount: version.limitations.length, reportedUnverifiedCount: version.unverified.length };
    }
    async function phaseFacts(task: TaskView, version: DeliveryVersion, integrated: boolean) {
      const parents = (await git("show", "-s", "--format=%P", version.candidateSha)).split(" ");
      assert.equal(parents.length, 2);
      assert.equal(parents[0], baseline);
      const source = task.checks.findLast(check => check.phase === "source" && check.kind === "test" && check.goalRevision === task.goalRevision && (repair || check.exitCode === 0) && !!check.codeSha &&
        check.codeSha !== version.candidateSha && check.codeSha !== baseline &&
        check.codeSha === parents[1]);
      // The second merge parent may be an OpenSpec archive commit; its own
      // parent is the verified implementation, not a second candidate.
      const preArchive = await git("rev-parse", `${parents[1]}^`);
      const verified = source ?? task.checks.findLast(check => check.phase === "source" && check.kind === "test" && check.goalRevision === task.goalRevision && (repair || check.exitCode === 0) && check.codeSha === preArchive && preArchive !== baseline);
      assert(verified?.exitCode === 0, "No successful source check matches the candidate's source/archived lineage");
      const checkPhase = (phase: "candidate" | "integrated") => {
        const checks = task.checks.filter(check => check.phase === phase && check.deliveryRevision === version.revision && check.codeSha === version.candidateSha && check.goalRevision === version.goalRevision);
        const test = checks.findLast(check => check.kind === "test"), behavior = checks.findLast(check => check.kind === "browser");
        assert(test?.exitCode === 0 && behavior?.exitCode === 0, `Missing distinct passing ${phase} test/browser checks`);
        return [test.id, behavior.id];
      };
      const candidate = checkPhase("candidate");
      const formal = integrated ? checkPhase("integrated") : [];
      assert(formal.every(id => !candidate.includes(id) && task.result?.checks.includes(id)), "Reported result reused candidate checks or omitted formal checks");
      return { targetBefore: parents[0]!, archivedOrSourceSha: parents[1]!, verifiedSourceSha: verified.codeSha,
        sourceCheck: verified.id, candidateChecks: candidate, integratedChecks: formal };
    }
    async function attention(revision: number, expectedPending: boolean) {
      const items = (await messages(mainId)).filter(m => m.type === "attention" && m.reviewAttention?.taskId === taskId && m.reviewAttention.revision === revision);
      assert.equal(items.length, 1);
      const item = items[0]!;
      assert(item.reviewAttention!.keyEvidence.length > 0);
      const center = await api<MessageCenterPage>("/message-center");
      assert.equal(center.pending.some(row => row.id === item.id && row.reviewAttention?.revision === revision), expectedPending);
      return item.id;
    }
    let firstRevision: number | undefined;
    let taskSession: string | undefined;
    if (mode === "human") {
      const first = await step("v1-waits-with-real-candidate-and-attention", async () => {
        const task = await taskAt("pending_review");
        const revision = task.deliverySummary!.revision;
        const { version, current, review: permissions } = await detail(revision);
        assert(current && permissions?.canRequest && !version.application && !version.decision && !task.result);
        const attentionId = await attention(revision, true);
        taskSession = (await snapshot()).sessions.find(session => session.taskId === taskId && session.target === "task")?.id;
        assert(taskSession);
        // Exercise the current version shortcut on the real pending board.
        await openReview(ui.pending, revision);
        assert(await review.getByRole("region", { name: "阅读交付证据" }).isVisible());
        return { ...(await evidenceFacts(version)), ...(await phaseFacts(task, version, false)), attentionId, taskSession };
      });
      firstRevision = first.revision;
      const originalSession = taskSession!;
      const waitStable = async () => {
        const s = await snapshot();
        const task = await readTask(taskId);
        if (s.busySessionIds.includes(originalSession) || task.executions.some(execution => execution.status === "running")) return undefined;
        assert.equal(task.status, "pending_review");
        assert.equal(task.elapsed?.state, "recorded");
        assert.equal(task.elapsed.runningSince, null);
        const monitor = await api<TaskMonitorView>(`/tasks/${taskId}/monitor`);
        const modelAttempts = monitor.executions.map(run => ({ id: run.id,
          attempts: run.modelActivity?.attempts.map(a => ({ id: a.id, state: a.state, requests: a.requests })) }));
        assert(modelAttempts.every(run => run.attempts?.every(a => a.state !== "active") ?? true));
        return { elapsed: task.elapsed, executions: executionFacts(task), modelAttempts, usage: await usage() };
      };
      await step("idle-review-stops-and-persists-across-Runtime-reopen", async () => {
        const before = await wait("idle TaskLead and Worker slots", waitStable);
        const until = Date.now() + idleSeconds * 1000;
        do {
          await assertNotMerged();
          assert.deepEqual(await waitStable(), before, "Review did not remain idle without user action");
          await sleep(1000, undefined, { signal });
        } while (Date.now() < until);
        const file = await detail(first.revision);
        const previousTask = await readTask(taskId);
        const previousMessageIds = (await messages(originalSession)).map(m => m.id);
        const previous = await request<ProjectSummary>(base + pidone, signal);
        const oldRun = file.version.evidence.findLast(item => item.kind === "run" && item.phase === "candidate");
        assert.equal((await api<ProjectSummary>("/stop", { confirmed: true })).status, "stopped");
        if (oldRun?.kind === "run" && oldRun.url) assert(!(await reachable(oldRun.url, signal)), "Candidate still serves after Runtime stop");
        const reopened = await api<ProjectSummary>("/start", {});
        assert(reopened.runtimeId && reopened.runtimeId !== previous.runtimeId);
        const restoredTask = await readTask(taskId);
        assert(previousTask.worktree);
        assert.equal(restoredTask.worktree, previousTask.worktree);
        assert.deepEqual((await messages(originalSession)).map(m => m.id), previousMessageIds);
        assert.equal(restoredTask.status, "pending_review");
        assert((await snapshot()).sessions.some(s => s.id === originalSession && s.taskId === taskId));
        const restored = await detail(first.revision);
        assert.equal(restored.version.candidateSha, file.version.candidateSha);
        assert.deepEqual(restored.version.evidence.map(e => e.id), file.version.evidence.map(e => e.id));
        assert(!restored.version.evidence.some(e => e.kind === "run" && e.phase === "candidate" && e.url), "Stopped preview was projected as online after reopen");
        await assertNotMerged();
        await page.reload();
        await openReview(ui.pending, first.revision);
        return { before, idleSeconds, runtimeIds: [previous.runtimeId, reopened.runtimeId], restored: await evidenceFacts(restored.version) };
      });
      await step("run-and-try-the-isolated-candidate", async () => {
        await clickPost(button(review, ui.run), `${deliveryPath}/${first.revision}/request`);
        // Model startup may take longer than a DOM operation. Poll the public
        // version record, then exercise the actual Workbench link in Chromium.
        await wait("new verified candidate preview", async () => (await detail(first.revision)).version.evidence.some(e => e.kind === "run" && e.phase === "candidate" && e.url && e.check.exitCode === 0));
        const result = await appBehavior(review.getByRole("link", { name: ui.open, exact: true }).first(), "Count", "candidate-v1.png");
        await sessionIdle(originalSession);
        assert.equal((await readTask(taskId)).status, "pending_review");
        await assertNotMerged();
        return result;
      });
      async function leadTurn(text: string) {
        const previous = await messages(originalSession);
        const previousIds = new Set(previous.map(m => m.id));
        const previousUsage = await usage();
        if (!await leadChat.isVisible()) await button(review, ui.chat).click();
        const post = await say(leadChat, text, new RegExp(`/(?:sessions/${originalSession}/messages|tasks/${taskId}/deliveries/${first.revision}/request)$`));
        const reply = await wait("new public assistant reply in the original TaskLead session", async () => {
          const latest = (await messages(originalSession)).filter(m => !previousIds.has(m.id));
          const user = latest.find(m => m.role === "user" && m.content.includes(text));
          const assistant = latest.find(m => m.role === "assistant" && m.type === "normal" && m.content.trim());
          if (user && assistant && !(await snapshot()).busySessionIds.includes(originalSession)) return { user: user.id, assistant: assistant.id };
          return undefined;
        });
        const after = await detail(first.revision);
        assert(after.current && !after.version.decision && !after.version.application);
        assert.equal((await readTask(taskId)).status, "pending_review");
        await assertNotMerged();
        const afterUsage = await usage();
        assert(afterUsage > previousUsage, "No model-reported usage for the on-demand TaskLead turn");
        return { post, sessionId: originalSession, ...reply, addedTokens: afterUsage - previousUsage };
      }
      await step("ordinary-question-does-not-reopen-or-authorize", () => leadTurn(question));
      await step("append-evidence-without-changing-the-candidate", async () => {
        const before = (await detail(first.revision)).version;
        const turn = await leadTurn(extraEvidence);
        const after = (await detail(first.revision)).version;
        assert.equal(after.candidateSha, before.candidateSha);
        assert(after.evidence.length > before.evidence.length, "No additional evidence submitted");
        assert.deepEqual(after.evidence.slice(0, before.evidence.length).map(e => e.id), before.evidence.map(e => e.id));
        assert.equal(await attention(first.revision, true), first.attentionId);
        return { turn, beforeCount: before.evidence.length, after: await evidenceFacts(after) };
      });
      await step("request-in-scope-changes-from-the-review-page", async () => {
        await button(controls, ui.changes).click();
        await controls.getByRole("textbox").fill(feedback);
        const post = await clickPost(button(controls, ui.feedback), `${deliveryPath}/${first.revision}/decision`);
        const old = await detail(first.revision);
        assert.equal(old.version.decision?.kind, "changes_requested");
        assert.equal(old.version.decision.source, "workbench");
        assert.equal(old.version.decision.feedback, feedback);
        assert(!old.review?.canApprove && !old.version.application);
        await attention(first.revision, false);
        await assertNotMerged();
        return { post, feedback, revision: first.revision };
      });
      const revised = await step("higher-revision-awaits-a-fresh-user-decision", async () => {
        const task = await taskAt("pending_review", first.revision);
        const revision = task.deliverySummary!.revision;
        const next = await detail(revision);
        assert(next.current && !next.version.decision && !next.version.application);
        assert.equal(next.version.goalRevision, 1);
        assert.notEqual(next.version.candidateSha, first.candidateSha);
        const sessions = (await snapshot()).sessions.filter(s => s.taskId === taskId && s.target === "task");
        assert(sessions.some(s => s.id === originalSession));
        const notice = await attention(revision, true);
        const old = await detail(first.revision);
        assert(!old.current && !old.review?.canApprove && !old.review?.decisionToken, "Historical revision is still decision-eligible");
        const versions = await current();
        assert.equal(versions.currentRevision, revision);
        assert(versions.versions.some(v => v.revision === first.revision));
        const picker = review.getByRole("combobox", { name: ui.version });
        await expect(picker.locator(`option[value="${revision}"]`)).toBeAttached({ timeout: uiTimeout });
        await picker.selectOption(String(first.revision));
        await requireVersion(first.revision);
        await expect(button(controls, ui.approve)).toHaveCount(0);
        await expect(controls.getByText("历史版本，仅供回看。", { exact: true })).toBeVisible({ timeout: uiTimeout });
        await picker.selectOption(String(revision));
        await requireVersion(revision);
        await assertNotMerged();
        return { ...(await evidenceFacts(next.version)), ...(await phaseFacts(task, next.version, false)), attentionId: notice };
      });
      await step("explicit-current-page-approval-only", async () => {
        const preview = await appBehavior(review.getByRole("link", { name: ui.open, exact: true }).first(), "Clicks", "candidate-revised.png");
        const currentDetail = await detail(revised.revision);
        assert(currentDetail.current && currentDetail.review?.canApprove && !currentDetail.version.decision);
        await assertNotMerged();
        // No fallback to HTTP for a failed/absent approval control, and no retries.
        const post = await clickPost(button(controls, ui.approve), `${deliveryPath}/${revised.revision}/decision`);
        const record = (await detail(revised.revision)).version;
        assert.equal(record.decision?.kind, "approved");
        assert.equal(record.decision.source, "workbench");
        return { post, revision: revised.revision, preview };
      });
    }
    const completedRepair = repair ? await step("wait-for-autonomous-completion", () => taskAt("completed").then(task => ({ taskId: task.id, revision: task.deliverySummary!.revision }))) : undefined;
    await step("protected-merge-and-distinct-formal-verification", async () => {
      const task = completedRepair ? await readTask(completedRepair.taskId) : await taskAt("completed");
      const revision = task.deliverySummary!.revision;
      const { version } = await detail(revision);
      assert.equal(version.phase, "completed");
      assert.equal(version.decision?.kind, "approved");
      assert.equal(version.decision.source, mode === "human" ? "workbench" : "policy");
      assert.equal(version.application?.status, "applied");
      assert(version.synchronization && version.completedAt);
      if (repair) {
        assert.equal(version.goalRevision, 1);
        assert((await detail(revision)).current);
        assert(version.application.appliedAt && version.application.appliedAt <= version.synchronization.syncedAt && version.synchronization.syncedAt <= version.completedAt);
      }
      assert.equal(version.application.mergeSha, version.candidateSha);
      assert.equal(task.result?.kind, "web");
      assert.equal(task.result.deliveryRevision, revision);
      assert.equal(task.result.mergeSha, version.candidateSha);
      assert.equal(await target(), version.candidateSha);
      const reflog = await targetLog();
      assert.deepEqual(reflog, [version.candidateSha, ...initialRefLog], "Expected exactly one protected update of the target ref");
      assert.equal(await git("rev-parse", "HEAD"), version.candidateSha);
      assert.equal(await git("status", "--porcelain=v1"), "");
      assert.equal(task.elapsed?.state, "recorded");
      assert.equal(task.elapsed.runningSince, null);
      if (mode !== "human") {
        assert(!task.events.some(e => (e.data.task as Task | undefined)?.status === "pending_review"));
        assert(!(await messages(mainId)).some(m => m.reviewAttention?.taskId === taskId));
      } else {
        assert(firstRevision !== undefined && revision > firstRevision);
        await attention(revision, false);
        await button(page, ui.close).click();
      }
      if (repair) {
        const phases = await step("verify-source-candidate-integrated-lineage", () => phaseFacts(task, version, true));
        const evidence = await step("verify-frozen-delivery-evidence", () => evidenceFacts(version));
        const tokens = await usage();
        assert(tokens > 0, "No real model usage observed on this run");
        assert.equal(task.commitSha, version.candidateSha);
        assert.equal(task.result.commitSha, version.candidateSha);
        const source = task.checks.find(check => check.id === phases.sourceCheck)!;
        const candidate = phases.candidateChecks.map(id => task.checks.find(check => check.id === id)!);
        const integrated = phases.integratedChecks.map(id => task.checks.find(check => check.id === id)!);
        await step("bind-frozen-candidate-browser-evidence", async () => {
          const submitted = version.evidence.find(e => e.phase === "candidate" && (e.kind === "run" || e.kind === "screenshot") &&
            (e.kind === "run" ? e.check.checkRef === candidate[1]!.id && e.instanceId === candidate[1]!.instanceId : e.checkRef === candidate[1]!.id));
          assert(submitted, "No submitted browser evidence for the actual candidate check");
          // A submission can truthfully report that post-sync verification has
          // not happened yet. Preserve the frozen record and its reported count;
          // only the later phase events and live entry can discharge these checks.
          return { evidenceId: submitted.id, reportedUnverifiedCount: evidence.reportedUnverifiedCount,
            requiredPostSyncProof: ["test", "managed-browser", "live-formal-entry"] };
        });
        const code = await step("actual-repair-in-source-candidate-and-target", () => repairGitFacts(project, task, baseline, phases.verifiedSourceSha, phases.archivedOrSourceSha, version.candidateSha));
        assert(runtime && audit && repairBoundary);
        const repairRuntime = runtime;
        const result = task.result;
        const formal = await step("open-formal-entry-and-verify-counter", async () => {
          assert.equal(result.previewStatus, "running", "Formal app is not running");
          await openReview(ui.completed, revision);
          const instanceId = formalRepairInstance(repairRuntime.previews.get(taskId), integrated[1]!, result.url);
          const observed = await appBehavior(review.getByRole("link", { name: ui.official, exact: true }).first(), null, "formal-app.png", result.url);
          assert.equal(formalRepairInstance(repairRuntime.previews.get(taskId), integrated[1]!, result.url), instanceId);
          return { ...observed, instanceId };
        });
        const leadId = await step("wait-for-settled-team-and-main-publication", () => wait("settled TaskLead and Main publication", async () => {
          const s = await snapshot();
          const leadId = s.sessions.find(session => session.taskId === taskId && session.target === "task")?.id;
          const published = (await messages(mainId)).some(m => m.role === "assistant" && m.taskId === taskId && m.delivery?.deliveryRevision === revision);
          return published && leadId && !s.busySessionIds.some(id => id === mainId || id === leadId) ? leadId : undefined;
        }));
        const finalSnapshot = await snapshot();
        assert.equal(finalSnapshot.tasks.length, 1, "Unexpected task was created during observation");
        const through = finalSnapshot.lastSeq;
        const events: TaskEvent[] = [];
        let cursor = repairBoundary.after;
        while (cursor < through) {
          const rows = runtime.store.eventList(undefined, cursor).filter(event => event.seq <= through);
          assert(rows[0] && rows[0].seq > cursor, "Missing post-confirmation event range");
          events.push(...rows);
          cursor = rows.at(-1)!.seq;
        }
        const autonomyInput = { ...repairBoundary, through, events, executions: runtime.store.executions(),
          messages: [...await messages(mainId), ...await messages(leadId)], counts: audit.counts, task, version, mainId, leadId, proposalId, model: `${profile!.provider}/${profile!.model}` };
        const autonomy = await step("prove-no-post-confirmation-intervention", async () => proveRepairAutonomy(autonomyInput));
        const checkEvents = await step("bind-passing-checks-to-stage-events", async () => repairCheckEvents(events, source, candidate, integrated, autonomy, version, result.url));
        assert.equal(await target(), version.candidateSha);
        assert.deepEqual(await targetLog(), reflog);
        assert.equal(await pinCheckout(), report.pidoneCheckoutSha, "Tested PiDone checkout changed during this run");
        return { formal, code, ...autonomy, ...checkEvents, ...phases, ...evidence, targetSha: version.candidateSha, targetReflog: reflog,
          application: version.application, synchronization: version.synchronization, executionCount: runtime.store.executions(taskId).length, modelTokensReported: tokens };
      }
      const completion = (await messages(mainId)).filter(m => m.taskId === taskId && m.delivery?.deliveryRevision === revision);
      assert.equal(completion.length, 1);
      await openReview(ui.completed, revision);
      const formal = await appBehavior(review.getByRole("link", { name: ui.official, exact: true }).first(), mode === "auto" ? "Count" : "Clicks", "formal-app.png");
      const tokens = await usage();
      assert(tokens > 0, "No real model usage observed on this run");
      return { formal, mainCompletionMessageId: completion[0]!.id, targetSha: await target(), targetReflog: reflog, ...(await evidenceFacts(version)),
        ...(await phaseFacts(task, version, true)), executions: executionFacts(task), modelTokensReported: tokens };
    });
    signal.throwIfAborted();
    report.status = "passed";
    report.unverified = ["This scenario does not replace concurrency/fault-injection, OS notifications, English/narrow layout or full-process restart coverage."];
    return true;
  } catch (error) {
    const unavailable = repair && stage === "load-dedicated-upstream-in-memory";
    report.status = signal.aborted && !cancel.aborted ? "timeout" : unavailable ? "blocked" : "failed";
    report.failedStage = stage;
    // No raw model output, HTTP bodies, Playwright traces or upstream headers.
    report.error = signal.aborted ? (cancel.aborted ? "Operator interruption" : "Scenario budget exceeded")
      : unavailable ? "Dedicated cc profile unavailable; verify the authorized local entry (no fallback)"
        : repair ? "Acceptance checkpoint failed; inspect the isolated local records"
          : redact(error instanceof Error ? error.message.split("\n")[0]! : "Acceptance assertion failed");
    report.unverified = [`${stage} and all later checkpoints did not pass in this scenario.`];
    if (repair && audit) report.observedMutationRequests = audit.counts;
    return false;
  } finally {
    signal.removeEventListener("abort", stopBrowser);
    const cleanup: string[] = [];
    try { await browser?.close(); } catch { cleanup.push("Chromium did not confirm closure"); }
    try { if (app) await app.close(); else await projects?.close(); } catch { cleanup.push("Runtime/preview closure did not confirm success"); }
    try { registry?.close(); } catch { cleanup.push("Registry closure failed"); }
    try { release?.(); } catch { cleanup.push("Service ownership lock closure failed"); }
    if (audit) app?.server.off("request", audit.receive);
    if (repair) Object.assign(console, originalConsole);
    for (const key of Object.keys(process.env)) if (!Object.hasOwn(savedEnv, key)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    report.cleanup = cleanup.length ? cleanup : "Closed only this scenario's browser, app and project runtime.";
    if (cleanup.length) { report.status = "failed"; process.exitCode = 1; }
    report.wallMs = Date.now() - start;
    await save();
  }
}

async function request<T>(url: string, signal: AbortSignal, body?: object) {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), redirect: "error",
    ...(body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json", origin: new URL(url).origin }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { code?: unknown } | null;
    const code = typeof data?.code === "string" && /^[A-Z_]+$/.test(data.code) ? ` (${data.code})` : "";
    throw new Error(`HTTP ${response.status}${code} at ${new URL(url).pathname}`);
  }
  return response.json() as Promise<T>;
}

async function reachable(raw: string, signal: AbortSignal) {
  const url = new URL(raw);
  assert.equal(url.protocol, "http:");
  assert(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  return fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]), redirect: "error" }).then(response => response.ok, () => false);
}
const checkFacts = (task: TaskView) => task.checks.map(({ id, goalRevision, kind, phase, codeSha, deliveryRevision, exitCode, instanceId }) =>
  ({ id, goalRevision, kind, phase, codeSha, deliveryRevision, exitCode, instanceId }));
const executionFacts = (task: TaskView) => task.executions.map(({ id, sessionId, role, model, status }) => ({ id, sessionId, role, model, status }));

if (values.help) {
  console.log("Usage: pnpm exec tsx scripts/verify-delivery-review.ts [--scenario=both|auto|human|auto-repair] [--model=saved|cc] [--minutes-per-scenario=35] [--idle-seconds=20] [--dry-run]\nLive auto-repair requires explicit --model=cc, task-specific permission, a clean committed PiDone checkout freshly built with pnpm build, and matching Playwright Chromium. Uses real upstream tokens. Auto-repair --dry-run observes the broken baseline without reading credentials or running model/browser delivery.\nReports: .pidone/delivery-review-acceptance/run-*/{auto,human,auto-repair}/. For auto-repair with PIDONE_DELIVERY_OUTPUT_DIR, the sanitized registerable receipt is auto-repair-evidence.json in that directory. Git and data are retained privately for inspection.");
} else {
  await main();
}
