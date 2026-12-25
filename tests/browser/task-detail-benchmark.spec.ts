import { arch, cpus, platform, release } from "node:os";
import { test, expect, type Page, type Request } from "@playwright/test";
import type { TaskView } from "../../src/shared/contracts";

const baselineDetails = process.env.PIDONE_BOARD_HIT_BASELINE === "1";

type VisibilitySample = {
  firstFrameMs: number;
  paintOpportunityMs: number;
  longTasks: { startMs: number; durationMs: number; overlapMs: number }[];
};

async function measureVisibility(page: Page, selector: string, target: "task" | "team", view: TaskView) {
  const expected = {
    id: view.id, title: view.title, goal: view.confirmedGoal,
    progress: `${view.todos.filter(todo => todo.done).length} / ${view.todos.length}`,
    seq: view.events.at(-1)!.seq,
  };
  const sample = await page.evaluateHandle(({ selector, target, expected }) => {
    // In-page timestamps, before React handles the real trusted click. Do not
    // include Playwright actionability retries or protocol round trips.
    const entries: PerformanceEntry[] = [];
    const observer = new PerformanceObserver(list => entries.push(...list.getEntries()));
    observer.observe({ type: "longtask" });
    const result = new Promise<VisibilitySample>((resolve, reject) => {
      const button = document.querySelector<HTMLButtonElement>(selector);
      if (!button) { reject(new Error(`Missing ${selector}`)); return; }
      button.addEventListener("click", event => {
        if (!event.isTrusted) { reject(new Error("Expected a real browser click")); return; }
        const start = event.timeStamp;
        const visible = (element: Element | null | undefined) => {
          if (!element?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
          const rect = element.getBoundingClientRect();
          let left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
          let top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            const { overflowX, overflowY } = getComputedStyle(parent);
            if (overflowX === "visible" && overflowY === "visible") continue;
            const bounds = parent.getBoundingClientRect();
            if (overflowX !== "visible") {
              const edge = bounds.left + parent.clientLeft;
              left = Math.max(left, edge);
              right = Math.min(right, edge + parent.clientWidth);
            }
            if (overflowY !== "visible") {
              const edge = bounds.top + parent.clientTop;
              top = Math.max(top, edge);
              bottom = Math.min(bottom, edge + parent.clientHeight);
            }
          }
          return right > left && bottom > top;
        };
        const text = (el: Element | null | undefined, expectedText: string) => el?.textContent?.trim() === expectedText && visible(el);
        const tick = () => {
          const d = document.querySelector('.task-details-sheet[role="dialog"]');
          const title = d?.querySelector(".drawer-heading h2");
          const close = d?.querySelector<HTMLButtonElement>(".sheet-close");
          const goal = d?.querySelector("#task-goal-text");
          const progress = d?.querySelector(".todos-section .task-section-heading span");
          const content = target === "task"
            ? text(goal, expected.goal) && text(progress, expected.progress)
            // A mounted overscan row is not proof: visible() intersects every
            // clipping ancestor, including the real virtual log viewport.
            : visible(d?.querySelector(`.log-stream .log-entry[data-seq="${expected.seq}"]`));
          const rect = close?.getBoundingClientRect();
          const closeUsable = close && rect && !close.disabled && visible(close)
            && close.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          if (d?.querySelector(".task-identifiers code")?.textContent === expected.id && text(title, expected.title) && closeUsable && content) {
            const firstFrameMs = performance.now() - start;
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const end = performance.now();
              // Let the paint opportunity's scheduling task finish so its
              // Long Tasks entry is available, without changing either timing.
              setTimeout(() => {
                const longTasks = [...entries, ...observer.takeRecords()].flatMap(entry => {
                  const overlapMs = Math.min(end, entry.startTime + entry.duration) - Math.max(start, entry.startTime);
                  return overlapMs > 0 ? [{ startMs: entry.startTime - start, durationMs: entry.duration, overlapMs }] : [];
                });
                resolve({ firstFrameMs, paintOpportunityMs: end - start, longTasks });
              }, 0);
            }));
          } else if (performance.now() - start > 5000) reject(new Error(`${target} never showed the expected visible content and close control`));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, { capture: true, once: true });
    });
    // Keep setup synchronous; await the result only after the real click.
    return { result: result.finally(() => observer.disconnect()) };
  }, { selector, target, expected });
  try {
    await page.locator(selector).click();
    return await sample.evaluate(({ result }) => result);
  } finally {
    await sample.dispose();
  }
}

function median(values: number[]) {
  return values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

for (const cpuRate of [1, 4]) {
  test(`500 public events: warm task and team visibility at ${cpuRate}x CPU throttle`, async ({ page, request, browser }, info) => {
    const viewport = { width: 1440, height: 1000 };
    await page.setViewportSize(viewport);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate });
    const setupResponse = await request.post("/__test/live/large");
    expect(setupResponse.ok()).toBe(true);
    const setup = await setupResponse.json();
    const api = `/api/projects/P-000000000001/tasks/${setup.task.id}`;
    const isTaskRead = (url: string) => new URL(url).pathname === api;
    try {
      const view: TaskView = await (await request.get(api)).json();
      expect(view.events).toHaveLength(500);
      const outputChars = view.events.reduce((sum, event) => sum + String(event.data.output ?? "").length, 0);
      expect(outputChars).toBe(setup.expected.totalOutputChars);
      expect(outputChars).toBeGreaterThan(600_000);
      await page.goto("/projects/P-000000000001");
      const cardSelector = `.task-card[data-task-id="${view.id}"]`;
      const card = page.locator(cardSelector);
      const warmPreview = card.getByTestId("card-log");
      await expect(warmPreview).toHaveAttribute("data-preview-key", `seq-${setup.expected.latestSeq}`);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const assets = await page.evaluate(() => [...document.querySelectorAll("script[src],link[rel=stylesheet]")]
        .map(el => el.getAttribute("src") ?? el.getAttribute("href")));
      expect(assets).toEqual(expect.arrayContaining([expect.stringMatching(/^\/assets\/index-.*\.js$/), expect.stringMatching(/^\/assets\/index-.*\.css$/)]));
      let teamRequests = 0;
      let taskResponses = 0;
      const taskReads = new Set<Request>();
      page.on("request", req => {
        if (isTaskRead(req.url())) taskReads.add(req);
        if (new URL(req.url()).pathname === `${api}/monitor/team`) teamRequests++;
      });
      page.on("requestfinished", req => taskReads.delete(req));
      page.on("requestfailed", req => taskReads.delete(req));
      page.on("response", response => { if (isTaskRead(response.url())) taskResponses++; });
      const samples = [];
      const detail = page.getByRole("dialog", { name: "Task 详情" });
      const close = detail.getByRole("button", { name: "关闭详情", exact: true });
      for (let i = 0; i < 5; i++) {
        let releaseRefresh!: () => void;
        const gate = new Promise<void>(resolve => { releaseRefresh = resolve; });
        let held = 0;
        const matcher = `**${api}`;
        const beforeResponses = taskResponses;
        const beforeRequests = teamRequests;
        // Only hold reads after the card has rendered the last event. The app
        // uses its normal React Query cache and sends its ordinary refresh.
        await page.route(matcher, async route => { held++; await gate; await route.continue(); });
        try {
          const task = await measureVisibility(page, `${cardSelector} .card-open`, "task", view);
          await expect.poll(() => held).toBe(1);
          expect(taskResponses - beforeResponses).toBe(0);
          expect(teamRequests - beforeRequests).toBe(0);
          const laidOutRows = await detail.locator("#task-detail-panel-team .log-entry").evaluateAll(rows =>
            rows.filter(row => { const r = row.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length);
          if (!baselineDetails) expect(laidOutRows).toBe(0);
          if (i === 0) await page.screenshot({ path: info.outputPath(`warm-task-${cpuRate}x.png`) });
          // The agreed Team bound is at normal CPU, on first visit only.
          const team = cpuRate === 1 ? await measureVisibility(page, "#task-detail-tab-team", "team", view) : null;
          expect(taskResponses - beforeResponses).toBe(0);
          if (i === 0 && team) await page.screenshot({ path: info.outputPath("first-team-1x.png") });
          samples.push({ round: i + 1, heldRefreshRequests: held, refreshResponsesAtSample: taskResponses - beforeResponses, laidOutRows, task, team });
          const response = page.waitForResponse(res => isTaskRead(res.url()));
          releaseRefresh();
          const refreshed = await response;
          expect(refreshed.ok()).toBe(true);
          expect(await refreshed.finished()).toBeNull();
          await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        } finally {
          releaseRefresh();
          await page.unroute(matcher);
        }
        await close.click();
        await expect(detail).toHaveCount(0);
        await expect(warmPreview).toHaveAttribute("data-preview-key", `seq-${setup.expected.latestSeq}`);
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        await expect.poll(() => taskReads.size).toBe(0);
      }
      const taskLongTasks = samples.flatMap(s => s.task.longTasks);
      const report = {
        baseline: baselineDetails, revision: process.env.PIDONE_BROWSER_BUILD, assets, viewport, cpuRate,
        os: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model, node: process.version, chromium: browser.version(),
        headless: true, locale: "zh-CN", warmCache: true, events: view.events.length, outputChars, samples,
        taskFirstFrameMedianMs: median(samples.map(s => s.task.firstFrameMs)),
        taskPaintOpportunityMedianMs: median(samples.map(s => s.task.paintOpportunityMs)),
        taskLongTasks: { count: taskLongTasks.length, durationMs: taskLongTasks.reduce((sum, task) => sum + task.durationMs, 0) },
        teamPaintOpportunityMedianMs: cpuRate === 1 ? median(samples.map(s => s.team!.paintOpportunityMs)) : null,
      };
      await info.attach("task-detail-benchmark.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
      if (report.teamPaintOpportunityMedianMs !== null) expect(report.teamPaintOpportunityMedianMs).toBeLessThanOrEqual(100);
    } finally {
      await request.post("/__test/live/large/cleanup");
    }
  });
}

test("a 500-event team keeps summary reads bounded during a burst", async ({ page, request }, info) => {
  const setup = await (await request.post("/__test/live/large")).json();
  const taskId = setup.task.id as string;
  // Run the same instrumented scenario against the checked-out baseline,
  // where the lightweight team endpoint has not been introduced yet.
  const baseline = process.env.PIDONE_TEAM_BENCH_BASELINE === "1";
  const prefix = `/api/projects/P-000000000001/tasks/${taskId}`;
  const paths: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path === prefix || path.startsWith(`${prefix}/`)) paths.push(path.slice(prefix.length) || "task");
  });
  try {
    await page.goto("/projects/P-000000000001");
    await page.locator(`.task-card[data-task-id="${taskId}"]`).click();
    await expect(page.getByRole("heading", { name: setup.task.title })).toBeVisible();
    expect(paths).not.toContain("/monitor/team");
    const summary = baseline ? null : page.waitForResponse(response => new URL(response.url()).pathname === `${prefix}/monitor/team`);
    await page.locator("#task-detail-tab-team").click();
    if (summary) expect((await summary).ok()).toBe(true);
    const log = page.getByRole("log", { name: "Task 执行日志" });
    await expect(log).toBeVisible();
    expect(paths.filter(path => path === "/monitor/team")).toHaveLength(baseline ? 0 : 1);
    const before = [...paths];
    const burstCount = 160;
    const observeMutations = await page.evaluateHandle(() => {
      const counts = { roster: 0, log: 0, outside: 0 };
      const drawer = document.querySelector("[role=dialog]");
      const roster = drawer?.querySelector(".task-team-roster");
      const log = drawer?.querySelector('[role="log"]');
      if (!drawer || !roster || !log) throw new Error("Team regions missing");
      const record = (records: MutationRecord[]) => {
        for (const { target } of records) {
          const region = roster.contains(target) ? "roster" : log.contains(target) ? "log" : "outside";
          counts[region]++;
        }
      };
      const observer = new MutationObserver(record);
      observer.observe(drawer, { childList: true, subtree: true, characterData: true });
      return () => { record(observer.takeRecords()); observer.disconnect(); return counts; };
    });
    expect((await request.post(`/__test/live/${taskId}/logs`, {
      data: { count: burstCount, label: "TEAM-BURST", actorIndex: 0 },
    })).ok()).toBe(true);
    await expect(log.getByRole("button", { name: /TEAM-BURST-159/ })).toBeVisible();
    // Let the existing bounded invalidation window flush before counting. The
    // latest visible log above also proves the SSE burst actually reached the UI.
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 400)));
    const during = paths.slice(before.length);
    expect(paths.filter(path => path.startsWith("/monitor") && path !== "/monitor/team")).toEqual([]);
    expect(paths.filter(path => /memory|skill-usage/.test(path))).toEqual([]);
    expect(during.filter(path => path === "/monitor/team").length).toBeLessThanOrEqual(3);
    const mutations = await observeMutations.evaluate(finish => finish());
    await observeMutations.dispose();
    const report = { baseline, fixture: 500, burstCount, before, during, domMutations: mutations };
    console.log(`task-team-requests ${JSON.stringify(report)}`);
    await info.attach("task-team-requests.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
  } finally { await request.post("/__test/live/large/cleanup"); }
});
