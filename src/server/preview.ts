import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createServer, createConnection } from "node:net";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { chromium, type Page, type Request } from "playwright";
import { z } from "zod";
import { AppError, errorText, Store } from "./store.js";
import type { PreviewWorkspace } from "./engineering.js";
import type { BrowserStep, Task } from "../shared/contracts.js";
import type { DeliveryCheckPhase } from "../shared/delivery.js";
import { gitEnvironment } from "./git-environment.js";

const browserStep = z.strictObject({
  action: z.enum(["fill", "click", "check", "uncheck", "text", "count", "visible"]),
  selector: z.string().min(1),
  value: z.string().optional(),
  count: z.number().int().nonnegative().optional(),
}).superRefine((step, context) => {
  const invalid = (message: string) => context.addIssue({ code: "custom", message });
  if (!step.selector.trim()) invalid("selector 不能为空");
  if (step.action === "fill" && step.value === undefined) invalid("fill 需要 value");
  if (step.action === "text" && !step.value?.trim()) invalid("text 需要非空 value");
  if (step.action === "count" && step.count === undefined) invalid("count 需要 count");
});

const hasBrowserAssertion = (steps: readonly BrowserStep[]) =>
  steps.some(step => ["text", "count", "visible"].includes(step.action));
const browserSteps = z.array(browserStep).min(1).max(60).refine(hasBrowserAssertion, "浏览器验证必须包含真实断言");
export const browserCheckInput = z.strictObject({ name: z.string().trim().min(1), steps: browserSteps });

interface PreviewStartOptions {
  prepare?: (signal: AbortSignal) => Promise<PreviewWorkspace>;
  validateReady?: (workspace: PreviewWorkspace) => Promise<void>;
}

interface PreviewVersion {
  goalRevision: number;
  codeSha: string;
}

/** Resolved by the trusted caller from managed Git records, never from tool input. */
export type PreviewLocation = PreviewVersion & { cwd: string } & (
  | { phase: "source"; candidateId?: never; deliveryRevision?: never }
  | { phase: "candidate"; candidateId: string; deliveryRevision?: number }
  | { phase: "integrated"; candidateId: string; deliveryRevision: number }
);

export interface PreviewIdentity extends PreviewVersion {
  taskId: string;
  instanceId: string;
  phase: DeliveryCheckPhase;
  candidateId?: string;
  deliveryRevision?: number;
}

interface Preview extends PreviewIdentity {
  workspace?: PreviewWorkspace;
  child: ChildProcess;
  url: string;
  port: number;
  command: string;
  ready: boolean;
  output: string;
  legacy: boolean;
  stopped: boolean;
  closed: Promise<void>;
  stopping?: Promise<void>;
  ended: AbortController;
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((accept, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", accept);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Cannot allocate port");
  await new Promise<void>((accept) => server.close(() => accept()));
  return address.port;
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const alive = (child: ChildProcess) => !!child.pid && child.exitCode === null && child.signalCode === null;
// A single server hosts multiple project runtimes. Don't recycle a port that
// still belongs to another managed entry, including one with uncertain cleanup.
const leasedPorts = new Set<number>();
async function leasePort() {
  while (true) {
    const port = await freePort();
    if (!leasedPorts.has(port)) {
      leasedPorts.add(port);
      return port;
    }
  }
}

function portListening(port: number) {
  return new Promise<boolean>((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(250);
    socket.once("timeout", () => { socket.destroy(); reject(new Error("Port probe timed out")); });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", error => {
      if ((error as NodeJS.ErrnoException).code === "ECONNREFUSED") resolve(false);
      else reject(error);
    });
  });
}

function identity(entry: Preview): PreviewIdentity {
  const { instanceId, taskId, goalRevision, codeSha, phase, candidateId, deliveryRevision } = entry;
  return { instanceId, taskId, goalRevision, codeSha, phase, candidateId, deliveryRevision };
}

export class Previews {
  private entries = new Map<string, Preview>();
  private starts = new Map<string, { instanceId: string; controller: AbortController }>();
  private browsing = new Set<Promise<unknown>>();
  private shutdown = new AbortController();
  get hasActivity() {
    return this.starts.size > 0 || this.browsing.size > 0 || [...this.entries.values()].some(entry =>
      !entry.stopped || !!entry.stopping);
  }
  constructor(
    private store: Store,
    private dataDir: string,
  ) {}
  /** In-memory snapshot only; use reachable() to report an online endpoint. */
  get(taskId: string) {
    return this.entries.get(taskId);
  }

  /** Last start wins. The SHA-only overload supports the old Runtime during migration. */
  async start(task: Task, command: string, locationOrSha: PreviewLocation | string, signal: AbortSignal,
    options?: PreviewStartOptions) {
    signal.throwIfAborted();
    const legacy = typeof locationOrSha === "string";
    const location: PreviewLocation = legacy
      ? { cwd: task.worktree ?? "", phase: "source", goalRevision: task.goalRevision, codeSha: locationOrSha }
      : locationOrSha;
    if (!location.cwd)
      throw new AppError(409, "WORKSPACE_NOT_READY", "工作区未就绪");
    const instanceId = `preview-${randomUUID()}`;
    const taskId = task.id;
    const requireVersion = () => {
      const current = this.store.task(taskId);
      if (current.deletedAt || current.goalRevision !== location.goalRevision)
        throw new AppError(409, "PREVIEW_STALE", "运行成果与当前目标版本不一致");
    };
    requireVersion();
    if (this.shutdown.signal.aborted) throw this.startCancelled();
    const controller = new AbortController();
    const startup = AbortSignal.any([signal, controller.signal, this.shutdown.signal]);
    const requireStart = () => { startup.throwIfAborted(); requireVersion(); };
    this.cancelStart(taskId);
    this.starts.set(taskId, { instanceId, controller });
    let entry: Preview | undefined;
    let workspace: PreviewWorkspace | undefined;
    const cancel = () => {
      if (entry) void this.stopEntry(entry).catch(() => {}); // Joined by startup on failure.
    };
    startup.addEventListener("abort", cancel, { once: true });
    try {
      requireStart();
      const previous = this.entries.get(taskId);
      if (previous) await this.stopEntry(previous);
      requireStart();
      workspace = await options?.prepare?.(startup);
      requireStart();
      const port = await leasePort();
      try {
        requireStart();
        entry = this.spawn(taskId, instanceId, port, command, workspace ? { ...location, cwd: workspace.path } : location, legacy);
        entry.workspace = workspace;
        this.entries.set(taskId, entry);
      } catch (error) {
        leasedPorts.delete(port);
        throw error;
      }
      const deadline = Date.now() + 30_000;
      do {
        requireStart();
        if (entry.stopped || !alive(entry.child))
          throw new AppError(409, "PREVIEW_EXITED", `应用启动失败：${entry.output}`);
        const ok = await this.probe(entry, startup);
        requireStart();
        if (ok && !entry.stopped && alive(entry.child)) {
          if (workspace) await options?.validateReady?.(workspace);
          requireStart();
          if (entry.stopped || !alive(entry.child)) continue;
          entry.ready = true;
          this.store.event({ taskId, kind: "system", summary: "成果运行入口已就绪", data: { preview: identity(entry), url: entry.url } });
          requireStart();
          return { ...identity(entry), url: entry.url, port, output: entry.output };
        }
        await delay(200);
      } while (Date.now() < deadline);
      throw new AppError(409, "PREVIEW_NOT_READY", `应用未在 PORT=${port} 就绪：${entry.output}`);
    } catch (error) {
      if (entry) await this.stopEntry(entry);
      else await workspace?.release();
      throw error;
    } finally {
      startup.removeEventListener("abort", cancel);
      if (this.starts.get(taskId)?.instanceId === instanceId) this.starts.delete(taskId);
    }
  }

  private spawn(taskId: string, instanceId: string, port: number, command: string, location: PreviewLocation, legacy: boolean): Preview {
    const child = spawn(command, {
      cwd: location.cwd,
      shell: true,
      detached: process.platform !== "win32",
      windowsHide: true,
      env: gitEnvironment({ PORT: String(port), HOST: "127.0.0.1", BROWSER: "none" }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    const entry: Preview = {
      taskId, instanceId, port, url: `http://127.0.0.1:${port}`, command, legacy, child,
      goalRevision: location.goalRevision, codeSha: location.codeSha, phase: location.phase,
      candidateId: location.candidateId, deliveryRevision: location.deliveryRevision,
      ready: false, output: "", stopped: false, ended: new AbortController(),
      closed: new Promise<void>(accept => child.once("close", () => accept())),
    };
    const append = (value: string) => { entry.output = (entry.output + value).slice(-32_000); };
    child.stdout?.on("data", value => append(value.toString()));
    child.stderr?.on("data", value => append(value.toString()));
    const exited = () => {
      this.invalidate(entry);
      // Stop any remaining processes in this group. If cleanup fails, leave
      // the exact entry in place so the next stop/start cannot bypass it.
      void this.stopEntry(entry).catch(() => {});
    };
    child.once("error", error => { append(errorText(error)); exited(); });
    child.once("exit", exited);
    return entry;
  }

  private invalidate(entry: Preview) {
    entry.ready = false;
    entry.ended.abort();
  }

  private reportStopped(entry: Preview) {
    if (this.entries.get(entry.taskId) !== entry) return;
    this.store.event({ taskId: entry.taskId, kind: "system", summary: "成果应用进程已停止", data: { preview: identity(entry), output: entry.output } });
    // Compatibility only: versioned results are owned by Runtime, which must
    // resolve their saved instance through reachable(), not by URL matching.
    if (entry.legacy) {
      const current = this.store.task(entry.taskId);
      if (current.result?.url === entry.url && current.result.previewStatus !== "stopped")
        this.store.patchTask(entry.taskId, { result: { ...current.result, previewStatus: "stopped" } });
    }
  }

  private async probe(entry: Preview, signal: AbortSignal) {
    try {
      const combined = AbortSignal.any([signal, entry.ended.signal, AbortSignal.timeout(1000)]);
      const origin = new URL(entry.url).origin;
      let url = entry.url;
      for (let hop = 0; hop < 10; hop++) {
        const response = await fetch(url, { redirect: "manual", signal: combined });
        await response.body?.cancel();
        if (response.ok) return true;
        const target = response.headers.get("location");
        if (!target || ![301, 302, 303, 307, 308].includes(response.status)) return false;
        const next = new URL(target, url);
        if (next.origin !== origin) return false;
        url = next.href;
      }
      return false;
    } catch {
      signal.throwIfAborted();
      return false;
    }
  }

  private current(entry: Preview) {
    if (this.entries.get(entry.taskId) !== entry || !entry.ready || !alive(entry.child)) return false;
    const task = this.store.task(entry.taskId);
    return !task.deletedAt && task.goalRevision === entry.goalRevision;
  }

  /** A persisted URL, or another run of the same version, is not proof of liveness. */
  async reachable(taskId: string, instanceId: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const entry = this.entries.get(taskId);
    if (!entry || entry.instanceId !== instanceId || !this.current(entry) || !await this.probe(entry, signal) || !this.current(entry))
      return undefined;
    signal.throwIfAborted();
    return { ...identity(entry), url: entry.url, port: entry.port };
  }

  private async page<T extends object>(taskId: string, signal: AbortSignal, instanceId: string | undefined, action: (page: Page, check: () => void) => Promise<T>) {
    const work = this.browse(taskId, AbortSignal.any([signal, this.shutdown.signal]), instanceId, action);
    this.browsing.add(work);
    try { return await work; } finally { this.browsing.delete(work); }
  }

  private async browse<T extends object>(taskId: string, signal: AbortSignal, instanceId: string | undefined, action: (page: Page, check: () => void) => Promise<T>) {
    const entry = this.entries.get(taskId);
    const notRunning = () => new AppError(409, "PREVIEW_NOT_RUNNING", "请先启动实际成果应用");
    if (!entry || (!entry.legacy && instanceId === undefined) ||
      (instanceId !== undefined && entry.instanceId !== instanceId) || !await this.reachable(taskId, entry.instanceId, signal))
      throw notRunning();
    const origin = new URL(entry.url).origin;
    const sameOrigin = (url: string) => new URL(url).origin === origin;
    const combined = AbortSignal.any([signal, entry.ended.signal]);
    const browser = await chromium.launch({ headless: true });
    const stop = () => { void browser.close().catch(() => {}); };
    combined.addEventListener("abort", stop, { once: true });
    let result: T;
    try {
      combined.throwIfAborted();
      if (!this.current(entry)) throw notRunning();
      const context = await browser.newContext({ serviceWorkers: "block" });
      const page = await context.newPage();
      let leftOrigin = false;
      const rejectOrigin = () => new AppError(409, "PREVIEW_ORIGIN_CHANGED", "浏览器已离开受管成果运行入口");
      // Guard each main-frame navigation, including redirect hops which can
      // bypass Playwright routing and transient visits that return to origin.
      const externalNavigation = (request: Request) => {
        if (!request.isNavigationRequest() || sameOrigin(request.url())) return false;
        let first = request;
        while (first.redirectedFrom()) first = first.redirectedFrom()!;
        // A provisional subframe may not be attached yet. Committed frames
        // are checked separately below.
        try { return first.frame() === page.mainFrame(); } catch { return false; }
      };
      await page.route("**/*", route => externalNavigation(route.request()) ? route.abort() : route.continue());
      page.on("request", request => { if (externalNavigation(request)) leftOrigin = true; });
      page.on("framenavigated", frame => {
        if (frame === page.mainFrame() && !sameOrigin(frame.url())) leftOrigin = true;
      });
      const check = () => {
        signal.throwIfAborted();
        if (!this.current(entry)) throw notRunning();
        if (leftOrigin || !sameOrigin(page.url())) throw rejectOrigin();
      };
      page.setDefaultTimeout(8000);
      try {
        const response = await page.goto(entry.url, { waitUntil: "domcontentloaded", timeout: 15_000 });
        check();
        if (!response?.ok()) throw notRunning();
        result = await action(page, check);
        check();
      } catch (error) {
        if (leftOrigin) throw rejectOrigin();
        throw error;
      }
    } finally {
      combined.removeEventListener("abort", stop);
      await browser.close();
    }
    if (!await this.reachable(taskId, entry.instanceId, signal)) throw notRunning();
    return { ...result, ...identity(entry) };
  }

  async inspect(taskId: string, signal: AbortSignal, instanceId?: string) {
    return this.page(taskId, signal, instanceId, async (page) => ({
      url: page.url(),
      title: await page.title(),
      text: (await page.locator("body").innerText()).slice(0, 12_000),
      controls: await page
        .locator("input,textarea,button,a,[role=button]")
        .evaluateAll((elements) =>
          elements.slice(0, 100).map((element) => ({
            tag: element.tagName,
            text: element.textContent?.trim().slice(0, 100),
            id: element.id,
            type: element.getAttribute("type"),
            placeholder: element.getAttribute("placeholder"),
            label: element.getAttribute("aria-label"),
          })),
        ),
    }));
  }

  async verify(taskId: string, steps: BrowserStep[], screenshotId: string, signal: AbortSignal, instanceId?: string) {
    if (!hasBrowserAssertion(steps))
      throw new AppError(400, "ASSERTIONS_REQUIRED", "浏览器验证必须包含真实断言");
    const parsed = browserSteps.safeParse(steps);
    if (!parsed.success) throw new AppError(400, "INVALID_BROWSER_STEP", parsed.error.issues[0]!.message);
    if (!/^[A-Za-z0-9_-]+$/.test(screenshotId))
      throw new AppError(400, "INVALID_SCREENSHOT_ID", "报告标识无效");
    const { png, ...report } = await this.page(taskId, signal, instanceId, async (page, check) => {
      const results: string[] = [];
      for (const step of parsed.data) {
        check();
        const locator = page.locator(step.selector);
        switch (step.action) {
          case "fill":
            if (step.value === undefined) throw new Error("fill 需要 value");
            await locator.fill(step.value);
            break;
          case "click": await locator.click(); break;
          case "check": await locator.check(); break;
          case "uncheck": await locator.uncheck(); break;
          case "visible": await locator.waitFor({ state: "visible" }); break;
          case "text": {
            if (step.value === undefined) throw new Error("text 断言需要 value");
            let matched = false;
            for (let i = 0; i < 80; i++) {
              check();
              if ((await locator.innerText()).includes(step.value)) { matched = true; break; }
              await delay(100);
            }
            if (!matched) throw new Error(`未找到预期文本：${step.value}`);
            break;
          }
          case "count": {
            if (step.count === undefined) throw new Error("count 断言需要 count");
            let matched = false;
            for (let i = 0; i < 80; i++) {
              check();
              if (await locator.count() === step.count) { matched = true; break; }
              await delay(100);
            }
            if (!matched) throw new Error(`元素数量不符：${step.selector}`);
            break;
          }
        }
        results.push(`${step.action}: ${step.selector} ✓`);
      }
      check();
      return { results, png: await page.screenshot({ fullPage: true }), url: page.url() };
    });
    const folder = join(this.dataDir, "reports", taskId);
    await mkdir(folder, { recursive: true });
    const requireInstance = () => {
      signal.throwIfAborted();
      this.shutdown.signal.throwIfAborted();
      const entry = this.entries.get(taskId);
      if (!entry || entry.instanceId !== report.instanceId || !this.current(entry))
        throw new AppError(409, "PREVIEW_NOT_RUNNING", "浏览器验证期间运行实例已改变");
    };
    requireInstance();
    const screenshot = join(folder, `${screenshotId}.png`);
    await writeFile(screenshot, png, { flag: "wx" });
    try { requireInstance(); } catch (error) {
      await unlink(screenshot);
      throw error;
    }
    // Fingerprint the bytes captured in the browser, not a later read of the
    // mutable report path. Evidence registration can then detect replacement.
    const screenshotReceipt = { size: png.byteLength, digest: createHash("sha256").update(png).digest("hex") };
    return { ...report, screenshot, screenshotReceipt };
  }

  private startCancelled() {
    return new AppError(409, "PREVIEW_START_CANCELLED", "本次应用启动已取消或被替换");
  }

  private cancelStart(taskId: string, instanceId?: string) {
    const pending = this.starts.get(taskId);
    if (!pending || (instanceId !== undefined && pending.instanceId !== instanceId)) return;
    this.starts.delete(taskId);
    pending.controller.abort(this.startCancelled());
  }

  async stop(taskId: string, instanceId?: string) {
    this.cancelStart(taskId, instanceId);
    const entry = this.entries.get(taskId);
    if (entry && (instanceId === undefined || entry.instanceId === instanceId)) await this.stopEntry(entry);
  }

  private stopEntry(entry: Preview) {
    if (entry.stopped) return Promise.resolve();
    return entry.stopping ??= Promise.resolve().then(() => this.terminate(entry)).finally(() => { entry.stopping = undefined; });
  }

  private async terminate(entry: Preview) {
    this.invalidate(entry);
    const { child, port } = entry;
    try {
      if (child.pid) {
        if (process.platform === "win32") {
          if (alive(child)) {
            const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
            try { await promisify(execFile)(taskkill, ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 3000 }); }
            catch (error) { if (alive(child)) throw error; }
          }
        } else {
          // A shell can exit while leaving its process group listening.
          const send = (signal: NodeJS.Signals) => {
            try { process.kill(-child.pid!, signal); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
          };
          send("SIGTERM");
          const deadline = Date.now() + 1500;
          while (alive(child) || await portListening(port)) {
            if (Date.now() >= deadline) break;
            await delay(50);
          }
          // Escalate even when the shell exited and descendants closed their pipes.
          send("SIGKILL");
        }
      }
      const deadline = Date.now() + 2000;
      let closed = false;
      void entry.closed.then(() => { closed = true; });
      while (!closed || await portListening(port)) {
        if (Date.now() >= deadline) throw new Error("进程或端口仍未停止");
        await delay(50);
      }
    } catch (error) {
      throw new AppError(409, "PREVIEW_STOP_FAILED", `无法确认成果应用已停止：${errorText(error)}`);
    }
    await entry.workspace?.release();
    entry.stopped = true;
    leasedPorts.delete(port);
    this.reportStopped(entry);
  }

  forget(taskId: string) {
    const entry = this.entries.get(taskId);
    if (entry?.stopped) this.entries.delete(taskId);
  }

  async close() {
    this.shutdown.abort();
    this.starts.clear();
    const [results] = await Promise.all([
      Promise.allSettled([...this.entries.keys()].map(id => this.stop(id))),
      Promise.allSettled(this.browsing),
    ]);
    const failure = results.find(result => result.status === "rejected");
    if (failure) throw failure.reason;
  }
}
