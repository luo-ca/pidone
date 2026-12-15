import { test, expect } from "@playwright/test";

test("500 public events: warm task and team visibility", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const setup = await (await request.post("/__test/live/large")).json();
  try {
    const view = await (await request.get(`/api/projects/P-000000000001/tasks/${setup.task.id}`)).json();
    expect(view.events).toHaveLength(500);
    await page.goto("/projects/P-000000000001");
    const card = page.locator(`.task-card[data-task-id="${setup.task.id}"]`);
    await expect(card.getByTestId("card-log")).toHaveAttribute("data-preview-key", `seq-${setup.expected.latestSeq}`);
    const classify = (url: string) => {
      const path = new URL(url).pathname;
      const prefix = `/api/projects/P-000000000001/tasks/${setup.task.id}`;
      if (path === prefix) return "task";
      if (!path.startsWith(`${prefix}/`)) return null;
      return path.slice(prefix.length + 1);
    };
    let requests: Record<string, number> = {};
    page.on("request", request => {
      const kind = classify(request.url());
      if (kind) requests[kind] = (requests[kind] ?? 0) + 1;
    });
    const samples: { task: number; team: number; beforeTeam: Record<string, number>; afterTeam: Record<string, number> }[] = [];
    for (let i = 0; i < 5; i++) {
      const measure = async (selector: string, target: "task" | "team") => {
        await page.evaluate(({ selector, target, seq }) => {
          const scope = window as any;
          scope.__sample = new Promise<number>((resolve, reject) => {
            const button = document.querySelector<HTMLElement>(selector);
            if (!button) return reject(new Error(`missing ${selector}`));
            button.addEventListener("click", () => {
              const start = performance.now();
              const visible = (el: Element | null) => {
                if (!el || !(el as HTMLElement).checkVisibility()) return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0;
              };
              const tick = () => {
                const d = document.querySelector('[role="dialog"]');
                const header = d?.querySelector('.drawer-heading h2') ?? null;
                const close = d?.querySelector<HTMLButtonElement>('.sheet-close') ?? null;
                const content = target === "task" ? d?.querySelector('#task-detail-panel-task') : d?.querySelector(`.log-entry[data-seq="${seq}"]`);
                if (visible(header) && visible(close) && !close?.disabled && visible(content ?? null)) {
                  requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
                } else if (performance.now() - start > 5000) reject(new Error(`${target} visibility timed out`));
                else requestAnimationFrame(tick);
              };
              requestAnimationFrame(tick);
            }, { capture: true, once: true });
          });
        }, { selector, target, seq: setup.expected.latestSeq });
        await page.locator(selector).click();
        return page.evaluate(() => (window as any).__sample as Promise<number>);
      };
      requests = {};
      const task = await measure(`.task-card[data-task-id="${setup.task.id}"]`, "task");
      const beforeTeam = { ...requests };
      const team = await measure('#task-detail-tab-team', "team");
      samples.push({ task, team, beforeTeam, afterTeam: { ...requests } });
      await page.getByRole('button', { name: '关闭详情', exact: true }).click();
    }
    const median = (key: "task" | "team") => samples.map(s => s[key]).sort((a, b) => a - b)[2];
    const report = { viewport: '1440x1000', cpu: 'normal', warmCache: true, count: view.events.length, samples, taskMedian: median('task'), teamMedian: median('team') };
    console.log(`task-detail-benchmark ${JSON.stringify(report)}`);
    await info.attach('task-detail-benchmark.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    expect(report.teamMedian).toBeLessThanOrEqual(100);
  } finally { await request.post('/__test/live/large/cleanup'); }
});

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
