import { test, expect, type Locator } from "@playwright/test";

const fact = (dialog: Locator, label: string) => dialog.getByText(label, { exact: true }).locator("..").locator("dd");

for (const { width, language, colorScheme } of [
  { width: 360, language: "zh", colorScheme: "light" },
  { width: 520, language: "en", colorScheme: "dark" },
  { width: 1200, language: "zh", colorScheme: "dark" },
] as const) test(`member detail at ${width}px ${language} ${colorScheme}, reduced motion`, async ({ page, request }, info) => {
  await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
  if (language === "en") await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  const setup = await request.post("/__test/monitor/setup", { data: { state: "full" } });
  expect(setup.ok()).toBeTruthy();
  const { task, worker } = await setup.json();
  let monitorRequests = 0;
  const model = `test/${"long-model".repeat(20)}`;
  await page.route(`**/tasks/${task.id}/monitor`, async route => { monitorRequests++; await route.continue(); });
  await page.route(`**/tasks/${task.id}/monitor/executions/${worker.id}`, route => route.fulfill({ json: {
    execution: { id: worker.id, name: "Detail worker", model, thinkingLevel: "medium", status: "completed", elapsedMs: 1200, context: { tokens: 0, window: 256000, percent: 0, sampledAt: "2026-01-01T00:00:00Z" }, compactions: 0, usage: { input: 12, inputTotal: 12, output: 4, cacheRead: 0, cacheWrite: 0, total: 16, hitRate: 0, reasoning: 0 } },
    activity: { current: null, lastActivityAt: "2026-01-01T00:00:00Z" }, work: { taskId: task.id, goalRevision: 1, workItemId: "item", name: "Detail worker", objective: "Objective", assignment: "Complete assignment ".repeat(100), ownedPaths: ["src/example.ts"], dependencies: [], acceptanceCriteria: ["A criterion"], expectedArtifacts: ["An artifact"] }, settlement: { status: "completed", result: "Settled", reason: null }, result: "Actual result", events: []
  } }));
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/projects/P-000000000001");
  // The workspace has no global dark-theme setting. Apply a dark token fixture
  // to prove these views inherit colours, not merely the browser media query.
  if (colorScheme === "dark") await page.addStyleTag({ content: `:root {
    color-scheme: dark; --aw-canvas: #1d2126; --aw-workspace: #13161a; --aw-sidebar: #252b32;
    --aw-hover: #2b333d; --aw-line: #373f49; --aw-line-strong: #66717c; --aw-ink: #edf1f5;
    --aw-secondary: #c6cdd7; --aw-muted: #acb6c4; --aw-accent: #a2c7e7; --aw-selected: #263f52;
    --aw-success: #85d2ad; --aw-attention: #edbf78; --aw-danger: #ffa096; --aw-focus: #a2c7e7;
  }` });
  await page.locator(`.task-card[data-task-id="${task.id}"]`).click();
  await page.getByRole("tab", { name: language === "en" ? "Team" : "团队" }).click();
  const card = page.locator(`.task-team-member[data-execution-id="${worker.id}"]`);
  await card.click();
  await expect(page.getByText("Actual result")).toBeVisible();
  await expect(page.getByText("src/example.ts")).toBeVisible();
  const dialog = page.locator(".task-monitor-dialog");
  await expect(fact(dialog, language === "en" ? "Model" : "模型")).toHaveText(model);
  await expect(fact(dialog, language === "en" ? "Uncached input" : "未缓存输入")).toContainText("12");
  await expect(fact(dialog, language === "en" ? "Successful compactions" : "成功压缩次数")).toHaveText("0");
  await expect(fact(dialog, language === "en" ? "Cache hit rate" : "缓存命中率")).toHaveText("0%");
  const context = fact(dialog, language === "en" ? "Context" : "上下文");
  await expect(context.locator('[data-compact="0"]')).toBeVisible();
  await expect(context.locator('[data-compact="256K"]')).toHaveAttribute("title", "256,000");
  await expect(context.getByText(language === "en" ? "0% · Normal" : "0% · 正常", { exact: true })).toBeVisible();
  await expect(dialog.getByText(language === "en" ? "No execution records" : "暂无执行记录", { exact: true })).toBeVisible();
  await expect(dialog.locator(".worker-execution-detail")).toContainText("Complete assignment ".repeat(100).trim());
  expect(monitorRequests).toBe(0);
  const overflow = await dialog.locator(".task-monitor-scroll").evaluate(el => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (colorScheme === "dark") await expect(dialog).toHaveCSS("background-color", "rgb(29, 33, 38)");
  const screenshot = info.outputPath(`execution-${width}-${language}-${colorScheme}.png`);
  await page.screenshot({ path: screenshot, animations: "disabled" });
  await info.attach("execution detail", { path: screenshot, contentType: "image/png" });
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
});

// Only the execution-detail GET is mocked; fixture logs, monitor and resources
// use the controlled test server, not production SDK/backend evidence.
test("member close preserves filtered old log; task entry and resources stay lazy", async ({ page, request }) => {
  const setup = await request.post("/__test/monitor/setup", { data: { state: "full" } });
  expect(setup.ok()).toBeTruthy();
  const { task, worker, lead } = await setup.json();
  expect((await request.post(`/__test/live/${task.id}/logs`, { data: { count: 40, label: "member-reading" } })).ok()).toBeTruthy();
  const monitorGets: string[] = [], resourceGets: string[] = [], executionGets: string[] = [];
  page.on("request", req => {
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET") return;
    if (path.endsWith(`/tasks/${task.id}/monitor`)) monitorGets.push(path);
    if (path.includes(`/tasks/${task.id}/monitor/executions/`)) executionGets.push(path.split("/").at(-1)!);
    if (path.includes(`/tasks/${task.id}/`) && /\/(memory|skill-usage)$/.test(path)) resourceGets.push(path);
  });
  await page.route(`**/tasks/${task.id}/monitor/executions/${worker.id}`, route => route.fulfill({ json: {
    execution: { id: worker.id, name: "Detail worker", model: "test/model", thinkingLevel: "medium", status: "completed", elapsedMs: 1200, context: null, compactions: 0, usage: { input: 12, inputTotal: 19, output: 4, cacheRead: 5, cacheWrite: 2, total: 23, hitRate: 26.3, reasoning: 3 } },
    activity: { current: { kind: "sdk_retry", startedAt: "2026-01-01T00:00:00Z" }, lastActivityAt: null }, work: { taskId: task.id, goalRevision: 1, workItemId: "item", name: "Detail worker", objective: "Objective", assignment: "Assignment", ownedPaths: [], dependencies: [], acceptanceCriteria: [], expectedArtifacts: [] }, settlement: { status: "completed", result: "Settled", reason: null }, result: "Actual result", events: []
  } }));
  await page.goto("/projects/P-000000000001");
  await page.locator(`.task-card[data-task-id="${task.id}"]`).click();
  const detail = page.getByRole("dialog", { name: "Task 详情" });
  await detail.getByRole("tab", { name: "团队" }).click();
  const card = detail.locator(`.task-team-member[data-execution-id="${worker.id}"]`);
  const filter = detail.getByRole("combobox", { name: "筛选执行成员" });
  await card.hover();
  await card.locator("..").getByRole("button", { name: /筛选日志/ }).click();
  await expect(filter).toHaveValue(worker.id);
  const logs = detail.getByRole("log", { name: "Task 执行日志" });
  await expect(logs.locator(".log-entry").first()).toBeVisible();
  expect(executionGets).toEqual([]);
  await logs.evaluate(el => { el.scrollTop = (el.scrollHeight - el.clientHeight) * .5; });
  await page.waitForTimeout(300);
  const top = await logs.evaluate(el => Math.round(el.scrollTop));
  expect(top).toBeGreaterThan(0);
  await card.focus();
  await page.keyboard.press("Enter");
  const monitor = page.getByRole("dialog", { name: "运行详情" });
  await expect(monitor.getByText("Actual result")).toBeVisible();
  await expect(fact(monitor, "当前动作")).toContainText("等待重试");
  await expect(monitor.getByRole("tab", { name: "执行与交付" })).toHaveAttribute("aria-selected", "true");
  expect(executionGets).toEqual([worker.id]);
  expect(monitorGets).toHaveLength(0);
  expect(resourceGets).toHaveLength(0);
  await monitor.getByRole("button", { name: "关闭运行详情" }).click();
  await expect(card).toBeFocused();
  await expect(filter).toHaveValue(worker.id);
  await expect.poll(() => logs.evaluate(el => Math.round(el.scrollTop))).toBe(top);
  const leadRow = detail.locator(`.task-team-member[data-execution-id="${lead.id}"]`);
  await leadRow.press("Space");
  await expect(monitor.getByRole("tab", { name: "执行与交付" })).toHaveAttribute("aria-selected", "true");
  await expect(monitor.getByText(lead.id, { exact: true })).toBeVisible();
  await expect(monitor.getByText("Actual result")).toHaveCount(0);
  expect(executionGets).toEqual([worker.id, lead.id]);
  expect(monitorGets).toEqual([]);
  expect(resourceGets).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(leadRow).toBeFocused();
  await expect(filter).toHaveValue(worker.id);
  await detail.getByRole("button", { name: "运行详情" }).click();
  await expect(monitor.getByRole("tab", { name: "Token 用量" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => monitorGets.length).toBeGreaterThan(0);
  expect(resourceGets).toHaveLength(0);
  await monitor.getByRole("tab", { name: "使用的资料" }).click();
  await expect.poll(() => resourceGets.length).toBeGreaterThan(0);
});

test("member detail distinguishes loading, failed, unavailable and unrecorded history", async ({ page, request }) => {
  const setup = await request.post("/__test/monitor/setup", { data: { state: "empty" } });
  expect(setup.ok()).toBeTruthy();
  const { task, worker, lead } = await setup.json();
  let releaseFailure!: () => void;
  const loading = new Promise<void>(resolve => { releaseFailure = resolve; });
  let attempts = 0;
  await page.route(`**/tasks/${task.id}/monitor/executions/${worker.id}`, async route => {
    if (++attempts !== 1) return route.continue();
    await loading;
    await route.fulfill({ status: 500, json: { message: "Controlled failure" } });
  });
  await page.route(`**/tasks/${task.id}/monitor/executions/${lead.id}`, route =>
    route.fulfill({ status: 404, json: { code: "EXECUTION_NOT_FOUND", message: "找不到该执行" } }));

  await page.goto("/projects/P-000000000001");
  await page.locator(`.task-card[data-task-id="${task.id}"]`).click();
  const drawer = page.getByRole("dialog", { name: "Task 详情" });
  await drawer.getByRole("tab", { name: "团队" }).click();
  const workerRow = drawer.locator(`.task-team-member[data-execution-id="${worker.id}"]`);
  await workerRow.click();
  const dialog = page.getByRole("dialog", { name: "运行详情" });
  try {
    await expect(dialog.getByRole("status")).toHaveText("正在读取执行详情…");
  } finally {
    releaseFailure();
  }
  await expect(dialog.getByRole("alert")).toHaveText(/无法读取执行详情.*Controlled failure/);
  expect(attempts).toBe(1);
  await dialog.getByRole("button", { name: "重试" }).click();
  await expect(dialog.getByText(worker.id, { exact: true })).toBeVisible();
  await expect(dialog.getByText("历史记录未提供", { exact: true })).toBeVisible();
  await expect(fact(dialog, "成功压缩次数")).toHaveText("—");
  await expect(fact(dialog, "缓存命中率")).toHaveText("—");
  await expect(fact(dialog, "当前动作")).toHaveText("—");
  await expect(fact(dialog, "最近活动")).toHaveText("—");
  await expect(fact(dialog, "上下文")).toContainText("— / —");
  await expect(dialog.getByText("— · 未知", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(workerRow).toBeFocused();

  await drawer.locator(`.task-team-member[data-execution-id="${lead.id}"]`).press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("未找到该执行记录。");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByText(worker.id, { exact: true })).toHaveCount(0);
});

test("member detail distinguishes long tools, recorded inactivity and a lost live connection", async ({ page, request }) => {
  const seed = await request.post("/__test/live/team-observability");
  expect(seed.ok()).toBe(true);
  const { taskId, activeId } = await seed.json();
  const started = new Date();
  const activeSince = started.toISOString();
  let toolInProgress = true;
  let reads = 0;
  await page.clock.install({ time: started });
  await page.route(`**/tasks/${taskId}/monitor/executions/${activeId}`, async route => {
    reads++;
    const response = await route.fetch();
    const json = await response.json();
    json.activity = {
      current: toolInProgress ? { kind: "read", target: "src/example.ts", startedAt: activeSince } : null,
      lastActivityAt: activeSince,
    };
    await route.fulfill({ response, json });
  });

  await page.goto("/projects/P-000000000001");
  await page.locator(`[data-task-id="${taskId}"]`).click();
  const drawer = page.getByRole("dialog", { name: "Task 详情" });
  await drawer.getByRole("tab", { name: "团队" }).click();
  await drawer.locator(`.task-team-member[data-execution-id="${activeId}"]`).click();
  const dialog = page.getByRole("dialog", { name: "运行详情" });
  const current = fact(dialog, "当前动作");
  await expect(current).toHaveText("正在读取 · src/example.ts");
  await expect(fact(dialog, "最近活动").locator("time")).toHaveAttribute("datetime", activeSince);
  const readsBeforeHint = reads;
  await page.clock.fastForward(61_000);
  await expect(current.getByText("长时间工具调用", { exact: true })).toBeVisible();
  expect(reads).toBe(readsBeforeHint);
  await expect(fact(dialog, "执行状态")).toHaveText("执行中");

  toolInProgress = false;
  expect((await request.post(`/__test/live/${taskId}/identity`, { data: {
    id: activeId, name: "日志校验", role: "worker", status: "running", createdAt: activeSince, thinkingLevel: "medium",
  } })).ok()).toBe(true);
  await expect(current.getByText("近期无活动", { exact: true })).toBeVisible();
  await expect(current).toContainText("暂无进行中的动作");
  await expect(current.getByText("长时间工具调用", { exact: true })).toHaveCount(0);

  expect((await request.post("/__test/evolution/connection", { data: { blocked: true } })).ok()).toBe(true);
  try {
    await expect(current).toHaveText("上次记录: 暂无进行中的动作");
    await expect(fact(dialog, "最近活动").locator("time")).toHaveAttribute("datetime", activeSince);
    await expect(fact(dialog, "执行状态")).toHaveText("执行中");
  } finally {
    expect((await request.post("/__test/evolution/connection", { data: { blocked: false } })).ok()).toBe(true);
  }
  await expect(current.getByText("近期无活动", { exact: true })).toBeVisible();
});
