import { writeFile } from "node:fs/promises";
import { test, expect, type Locator, type Page } from "@playwright/test";
import type { ActiveWorkersEvent, TaskEvent } from "../../src/shared/contracts";

async function openWithControlledEvents(page: Page) {
  await page.addInitScript(() => {
    const Native = window.EventSource;
    class ControlledEvents extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        (window as any).__events = this;
      }
    }
    window.EventSource = ControlledEvents;
  });
  await page.goto("/projects/P-000000000001");
  await expect(page.getByTestId("active-workers")).toHaveAttribute("aria-label", "0 个 Worker 正在工作");
}

test("worker snapshots, filtering, output feedback and disconnection", async ({ page }) => {
  await openWithControlledEvents(page);
  const crew = page.getByTestId("active-workers");
  const send = async (workers: { id: string; name: string }[], outputWorkerId?: string) => page.evaluate(({ workers, outputWorkerId }) => {
    (window as any).__events.dispatchEvent(new MessageEvent("active-workers", { data: JSON.stringify({ workers, outputWorkerId }) }));
  }, { workers, outputWorkerId });
  const workers = Array.from({ length: 100 }, (_, i) => ({ id: `W-${i}`, name: `Worker ${i}` }));
  await send(workers);
  await expect(crew).toHaveAttribute("aria-label", "100 个 Worker 正在工作");
  const faces = crew.locator("[data-worker-id]");
  await expect(faces.first()).toHaveAttribute("data-worker-id", "W-0");
  const count = await faces.count();
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(100);
  const hint = page.locator(".tool-hint:visible");
  await faces.first().hover();
  await expect(hint).toHaveText("Worker 0");
  await send(workers.map((worker, i) => i === 0 ? { ...worker, name: "Renamed Worker 0" } : worker));
  await expect(hint).toHaveText("Renamed Worker 0");
  await expect(hint).toHaveCount(1);
  await crew.locator(".active-worker-count").hover();
  await expect(hint).toHaveText("100 个 Worker 正在工作");
  await expect(crew).toHaveAccessibleName("100 个 Worker 正在工作");
  await page.getByRole("searchbox", { name: "搜索任务" }).fill("不存在的任务");
  await expect(crew).toHaveAttribute("aria-label", "100 个 Worker 正在工作");
  await send(workers, "W-1");
  await expect(faces.first()).toHaveAttribute("data-worker-id", "W-0");
  await expect.poll(() => faces.nth(1).evaluate(el => el.getAnimations().length)).toBeGreaterThan(0);
  await send(workers, "W-99");
  await expect(faces.first()).toHaveAttribute("data-worker-id", "W-99");
  await expect(crew).toHaveAttribute("aria-label", "100 个 Worker 正在工作");
  await page.evaluate(() => (window as any).__events.dispatchEvent(new Event("error")));
  await expect(crew).toHaveAttribute("aria-label", "Worker 状态不可用");
  await expect(crew.locator(".active-worker-count")).toHaveText("—");
  await send(workers.slice(0, 2));
  await expect(crew).toHaveAttribute("aria-label", "2 个 Worker 正在工作");
  await send([]);
  await expect(crew).toHaveAttribute("aria-label", "0 个 Worker 正在工作");
});

test("reduced motion and responsive layout retain controls and total", async ({ page }) => {
  await openWithControlledEvents(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const workers = Array.from({ length: 100 }, (_, i) => ({ id: `W-${i}`, name: `Worker ${i}` }));
  const send = async (outputWorkerId?: string) => page.evaluate(({ workers, outputWorkerId }) => (window as any).__events.dispatchEvent(new MessageEvent("active-workers", { data: JSON.stringify({ workers, outputWorkerId }) })), { workers, outputWorkerId });
  await send();
  const crew = page.getByTestId("active-workers"), faces = crew.locator("[data-worker-id]");
  await expect(faces.first()).toHaveAttribute("data-worker-id", "W-0");
  await send("W-99");
  await expect(faces.first()).toHaveAttribute("data-worker-id", "W-99");
  expect(await faces.first().evaluate(el => el.getAnimations().length)).toBe(0);
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await page.getByRole("button", { name: "与任务看板并排" }).click();
  const separator = page.getByRole("separator", { name: "调整左侧 Chat 宽度" });
  await expect(separator).toBeVisible();
  await separator.focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "780");
  const capacities: number[] = [];
  for (const width of [1440, 900, 360]) {
    await page.setViewportSize({ width, height: 800 });
    const workbench=page.locator(".workbench");
    if(width>=970) await expect(workbench).toHaveClass(/workbench-split/);
    else await expect(workbench).not.toHaveClass(/workbench-split/);
    await expect(crew).toHaveAttribute("aria-label", "100 个 Worker 正在工作");
    await expect(page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "任务看板" })).toBeVisible();
    const search = page.getByRole("searchbox", { name: "搜索任务" });
    if (!await search.isVisible()) await page.getByRole("button", { name: "展开任务搜索" }).click();
    await search.fill(`宽度 ${width}`);
    await expect(search).toHaveValue(`宽度 ${width}`);
    const closeSearch = page.getByRole("button", { name: "收起搜索" });
    if (await closeSearch.isVisible()) await closeSearch.click();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Wait for the ResizeObserver-driven face layout after a viewport/split change.
    await expect.poll(() => faces.count()).toBeGreaterThan(width>360?3:0);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    capacities.push(await faces.count());
    const rects = await page.locator(".task-toolbar").evaluate(el => {
      const toolbar = el.getBoundingClientRect();
      return [...el.querySelectorAll(".active-worker-face, .active-worker-count, .task-toolbar-actions")].map(node => {
        const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, toolbarLeft: toolbar.left, toolbarRight: toolbar.right };
      });
    });
    for (const rect of rects) { expect(rect.left).toBeGreaterThanOrEqual(rect.toolbarLeft - 1); expect(rect.right).toBeLessThanOrEqual(rect.toolbarRight + 1); }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!, b = rects[j]!;
      expect(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1).toBe(true);
    }
  }
  expect(capacities[0]).toBeGreaterThan(capacities[2]!);
  expect(capacities[1]).toBeGreaterThan(capacities[2]!);
});

type ParallelSample = { taskId: string; workerId: string; title: string; name: string; target: string; text: string };
type ParallelProbe = {
  opens: number;
  errors: number;
  changes: { seq: number; taskId: string | null; actorId: string | null; output: string }[];
  active: ActiveWorkersEvent[];
  removedEvents: number;
  pulses: string[];
};
declare global { interface Window { parallelProbe: ParallelProbe } }

const parallelProject = "/projects/P-000000000001";
const parallelApi = `/api${parallelProject}`;

test("parallel tasks keep their own live card and Team logs across transport loss", async ({ page, request }, info) => {
  const evolutionReads: string[] = [];
  page.on("request", req => {
    if (new URL(req.url()).pathname === `${parallelApi}/evolution`) evolutionReads.push(req.url());
  });
  // Observe the native network stream and avatar animation, never dispatch test
  // events or intercept project requests in this end-to-end scenario.
  await page.addInitScript(() => {
    const probe: ParallelProbe = window.parallelProbe = { opens: 0, errors: 0, changes: [], active: [], removedEvents: 0, pulses: [] };
    const Native = window.EventSource;
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        if (!new URL(url, location.href).pathname.endsWith("/events")) return;
        this.addEventListener("open", () => { probe.opens++; });
        this.addEventListener("error", () => { probe.errors++; });
        this.addEventListener("change", event => {
          const { seq, taskId, actorId, data } = JSON.parse(event.data) as TaskEvent;
          if (typeof data.output === "string") probe.changes.push({ seq, taskId, actorId, output: data.output });
        });
        this.addEventListener("active-workers", event => { probe.active.push(JSON.parse(event.data)); });
        this.addEventListener("worker-output", () => { probe.removedEvents++; });
      }
    };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const id = this.getAttribute("data-worker-id");
      if (id && this.classList.contains("active-worker-face") && Array.isArray(frames) &&
          frames.some(frame => String(frame.transform).includes("scale(1.2)"))) probe.pulses.push(id);
      return animate.call(this, frames, options);
    };
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const setup = await request.post("/__test/parallel/setup");
  expect(setup.ok(), await setup.text()).toBe(true);
  const [a, b] = await setup.json() as [ParallelSample, ParallelSample];
  const setConnection = async (blocked: boolean) => {
    expect((await request.post("/__test/events/connection", { data: { blocked } })).ok()).toBe(true);
  };
  const stop = async (sample: ParallelSample) => {
    expect((await request.post(`/__test/parallel/${sample.taskId}/stop`)).ok()).toBe(true);
  };
  const output = async (sample: ParallelSample, text: string) => {
    const response = await request.post(`/__test/parallel/${sample.taskId}/output`, { data: { text } });
    expect(response.ok(), await response.text()).toBe(true);
    const { seq } = await response.json() as { seq: number };
    return { seq, taskId: sample.taskId, actorId: sample.workerId, output: text };
  };
  const crew = page.getByTestId("active-workers");
  const count = crew.locator(".active-worker-count");
  const face = (sample: ParallelSample) => crew.locator(`[data-worker-id="${sample.workerId}"]`);
  const card = ({ taskId }: ParallelSample) => page.locator(`.task-card[data-task-id="${taskId}"]`);
  const cardLog = (sample: ParallelSample) => card(sample).getByTestId("card-log");
  const opener = (sample: ParallelSample) => card(sample).locator(".card-open");
  const detail = page.getByRole("dialog", { name: "Task 详情" });
  const member = (sample: ParallelSample) => detail.locator(`[data-execution-id="${sample.workerId}"]`);
  const teamLog = detail.getByRole("log", { name: "Task 执行日志" });
  const logEntry = (sample: ParallelSample, text: string) => teamLog.locator(`[data-actor-id="${sample.workerId}"]`).filter({ hasText: text });
  const run = page.getByRole("dialog", { name: "运行详情" });
  const runActivity = run.locator(".worker-execution-activity");
  const banner = detail.getByText("实时连接已断开，显示上次同步记录", { exact: true });
  const rail = page.getByRole("navigation", { name: "工作区导航" });
  const separator = page.getByRole("separator", { name: "调整左侧 Chat 宽度" });
  const input = page.getByRole("textbox", { name: "输入消息" });
  const probe = () => page.evaluate(() => window.parallelProbe);
  const pulseFor = (sample: ParallelSample) => expect.poll(async () => (await probe()).pulses.at(-1)).toBe(sample.workerId);
  const capture = async (name: string) => {
    const path = info.outputPath(`${name}.png`);
    await page.screenshot({ path, animations: "disabled" });
    await info.attach(name, { path, contentType: "image/png" });
  };
  try {
    const oldApi = await request.get(`${parallelApi}/evolution`);
    expect(oldApi.status()).toBe(404);
    await page.goto(parallelProject);
    await expect(count).toHaveText("2");
    await expect(cardLog(a)).toContainText(a.text);
    await expect(cardLog(b)).toContainText(b.text);
    await rail.getByRole("button", { name: "Chat", exact: true }).click();
    await input.fill("并行样例中的未发送草稿");
    await page.getByRole("button", { name: "与任务看板并排" }).click();
    await separator.press("ArrowRight");
    const width = await separator.getAttribute("aria-valuenow");
    await page.reload();
    const expectSplit = async () => {
      await expect(separator).toBeVisible();
      await expect(separator).toHaveAttribute("aria-valuenow", width!);
      await expect(input).toHaveText("并行样例中的未发送草稿");
    };
    await expectSplit();
    await expect(crew).toHaveAccessibleName("2 个 Worker 正在工作");
    for (const sample of [a, b]) {
      await expect(face(sample)).toBeVisible();
      await expect(face(sample)).toHaveAttribute("data-action-hint", sample.name);
    }
    expect((await probe()).pulses).toEqual([]);

    const events: Awaited<ReturnType<typeof output>>[] = [];
    const textA1 = "入口公开进展 1：梳理快捷键";
    const textB1 = "日志公开进展 1：明确成员来源";
    const textA2 = "入口公开进展 2：复核 Return 键";
    events.push(await output(a, textA1));
    await expect(cardLog(a)).toContainText(textA1);
    await expect(cardLog(b)).toContainText(b.text);
    await pulseFor(a);
    events.push(await output(b, textB1));
    await expect(cardLog(b)).toContainText(textB1);
    await expect(cardLog(a)).toContainText(textA1);
    await pulseFor(b);
    events.push(await output(a, textA2));
    await expect(cardLog(a)).toContainText(textA2);
    await expect(cardLog(b)).toContainText(textB1);
    await pulseFor(a);
    expect((await probe()).pulses).toEqual([a.workerId, b.workerId, a.workerId]);
    await capture("parallel-board");

    const elapsed = async (locator: Locator) => {
      const readout = locator.locator('[data-role="task-elapsed"]');
      await expect(readout).toHaveAttribute("data-elapsed-state", "recorded");
      return Number(await readout.getAttribute("data-elapsed-seconds"));
    };
    const openTeam = async (sample: ParallelSample) => {
      const seconds = await elapsed(card(sample));
      await opener(sample).press("Enter");
      await expect(detail.getByRole("heading", { name: sample.title, exact: true })).toBeVisible();
      expect(Math.abs(await elapsed(detail) - seconds)).toBeLessThanOrEqual(2);
      await detail.getByRole("tab", { name: "团队", exact: true }).click();
      await expect(member(sample).locator("strong")).toHaveText(sample.name);
    };
    const closeDetail = async (sample: ParallelSample) => {
      await detail.getByRole("button", { name: "关闭详情" }).click();
      await expect(opener(sample)).toBeFocused();
      await expectSplit();
    };
    await openTeam(a);
    await expect(logEntry(a, textA1).locator(".log-actor")).toHaveText(a.name);
    await expect(logEntry(a, textA2).locator(".log-actor")).toHaveText(a.name);
    await expect(member(b)).toHaveCount(0);
    await expect(teamLog).not.toContainText(textB1);
    await detail.getByRole("tab", { name: "验收", exact: true }).click();
    await expect(detail.getByRole("tab", { name: "验收", exact: true })).toHaveAttribute("aria-selected", "true");
    await detail.getByRole("tab", { name: "团队", exact: true }).click();
    await expect(logEntry(a, textA2)).toBeVisible();
    await closeDetail(a);
    await openTeam(b);
    await expect(logEntry(b, textB1).locator(".log-actor")).toHaveText(b.name);
    await expect(member(a)).toHaveCount(0);
    await expect(teamLog).not.toContainText(textA2);
    await capture("parallel-team");

    await member(b).click();
    await expect(run.getByRole("heading", { name: b.name, exact: true })).toBeVisible();
    await expect(runActivity).toContainText(`正在读取 · ${b.target}`);
    const lastActivity = runActivity.locator("time");
    await expect(lastActivity).toHaveAttribute("datetime", /T/);
    const lastActivityAt = await lastActivity.getAttribute("datetime");
    await setConnection(true);
    await expect(runActivity).toContainText(`上次记录: 正在读取 · ${b.target}`);
    await expect(lastActivity).toHaveAttribute("datetime", lastActivityAt!);
    await run.getByRole("button", { name: "关闭运行详情" }).click();
    await expect(member(b)).toBeFocused();
    await expect(banner).toBeVisible();
    await expect(logEntry(b, textB1)).toBeVisible();
    await closeDetail(b);
    await expect(crew).toHaveAccessibleName("Worker 状态不可用");
    await expect(count).toHaveText("—");
    await expect(crew.locator("[data-worker-id]")).toHaveCount(0);
    await capture("parallel-disconnected");
    await openTeam(b);
    await member(b).click();
    await expect(runActivity).toContainText(`上次记录: 正在读取 · ${b.target}`);
    const offlineText = "日志离线进展：留存记录，不补播头像";
    events.push(await output(b, offlineText));
    await stop(a);
    await expect(run).not.toContainText(offlineText);
    const beforeReconnect = await probe();
    const connected = page.waitForResponse(res => new URL(res.url()).pathname === `${parallelApi}/events` && res.ok());
    await setConnection(false);
    await connected;
    await expect(runActivity).not.toContainText("上次记录");
    await expect(run).toContainText(offlineText);
    await run.getByRole("button", { name: "关闭运行详情" }).click();
    await expect(banner).toHaveCount(0);
    await expect(logEntry(b, offlineText)).toBeVisible();
    await closeDetail(b);
    await expect(count).toHaveText("1");
    await expect(face(a)).toHaveCount(0);
    await expect(face(b)).toBeVisible();
    expect((await probe()).pulses).toEqual(beforeReconnect.pulses);
    const afterText = "日志恢复后进展：新输出继续更新";
    events.push(await output(b, afterText));
    await expect(cardLog(b)).toContainText(afterText);
    await expect.poll(async () => (await probe()).pulses).toEqual([...beforeReconnect.pulses, b.workerId]);
    await stop(b);
    await expect(crew).toHaveAccessibleName("0 个 Worker 正在工作");
    await expect(count).toHaveText("0");
    await expect(crew.locator("[data-worker-id]")).toHaveCount(0);
    await expectSplit();

    const network = await probe();
    expect(network.opens).toBeGreaterThanOrEqual(2);
    expect(network.errors).toBeGreaterThanOrEqual(1);
    expect(network.removedEvents).toBe(0);
    const expectedSeqs = new Set(events.map(event => event.seq));
    const received = new Map(network.changes.filter(event => expectedSeqs.has(event.seq)).map(event => [event.seq, event]));
    expect([...received.values()]).toEqual(events);
    const liveFeedback = network.active.flatMap(event => event.outputWorkerId ?? []);
    expect(liveFeedback).toEqual([a.workerId, b.workerId, a.workerId, b.workerId]);
    expect(evolutionReads).toEqual([]);
    const evidence = { transport: "Store → native EventSource", oldApiStatus: oldApi.status(), evolutionReads, network };
    const streamPath = info.outputPath("parallel-project-stream.json");
    await writeFile(streamPath, JSON.stringify(evidence, null, 2));
    await info.attach("parallel-project-stream.json", { path: streamPath, contentType: "application/json" });
    console.log(JSON.stringify({ transport: evidence.transport, legacyProbeStatus: evidence.oldApiStatus,
      browserHistoryRequests: evolutionReads.length, connections: network.opens, disconnectErrors: network.errors,
      normalOutputChanges: received.size, activeFeedbackEvents: liveFeedback.length, avatarPulses: network.pulses.length,
      workerOutputEvents: network.removedEvents }));
  } finally {
    await setConnection(false);
    expect((await request.post("/__test/parallel/cleanup")).ok()).toBe(true);
  }
});
