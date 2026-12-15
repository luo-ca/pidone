import { test, expect } from "@playwright/test";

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
  await page.route(`**/tasks/${task.id}/monitor`, async route => { monitorRequests++; await route.continue(); });
  await page.route(`**/tasks/${task.id}/monitor/executions/${worker.id}`, route => route.fulfill({ json: {
    execution: { id: worker.id, name: "Detail worker", model: "test/model", thinkingLevel: "medium", status: "completed", elapsedMs: 1200, context: null, compactions: 0, usage: { input: 12, inputTotal: 19, output: 4, cacheRead: 5, cacheWrite: 2, total: 23, hitRate: 26.3, reasoning: 3 } },
    activity: { current: { kind: "sdk_retry", startedAt: "2026-01-01T00:00:00Z" }, lastActivityAt: null }, work: { taskId: task.id, goalRevision: 1, workItemId: "item", name: "Detail worker", objective: "Objective", assignment: "Complete assignment ".repeat(100), ownedPaths: ["src/example.ts"], dependencies: [], acceptanceCriteria: ["A criterion"], expectedArtifacts: ["An artifact"] }, settlement: { status: "completed", result: "Settled", reason: null }, result: "Actual result", events: []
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
  await info.attach(`team-${width}-${language}-${colorScheme}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  const card = page.locator(`.task-team-member[data-execution-id="${worker.id}"]`);
  await card.click();
  await expect(page.getByText("Actual result")).toBeVisible();
  await expect(page.getByText("src/example.ts")).toBeVisible();
  await expect(page.getByText(language === "en" ? "Waiting to retry" : "等待重试", { exact: true })).toBeVisible();
  await expect(page.locator(".worker-execution-detail").getByText("12", { exact: true })).toBeVisible();
  await expect(page.locator(".worker-execution-detail").getByText(language === "en" ? "Completed" : "已完成", { exact: true }).first()).toBeVisible();
  await expect(page.locator(".worker-execution-detail")).toContainText("Complete assignment ".repeat(100).trim());
  expect(monitorRequests).toBe(0);
  const dialog = page.locator(".task-monitor-dialog");
  const overflow = await dialog.evaluate(el => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (colorScheme === "dark") await expect(dialog).toHaveCSS("background-color", "rgb(29, 33, 38)");
  await info.attach(`execution-${width}-${language}-${colorScheme}`, { body: await page.screenshot({ animations: "disabled" }), contentType: "image/png" });
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
});

// Only the execution-detail GET is mocked; fixture logs, monitor and resources
// use the controlled test server, not production SDK/backend evidence.
test("member close preserves filtered old log; task entry and resources stay lazy", async ({ page, request }) => {
  const setup = await request.post("/__test/monitor/setup", { data: { state: "full" } });
  expect(setup.ok()).toBeTruthy();
  const { task, worker } = await setup.json();
  expect((await request.post(`/__test/live/${task.id}/logs`, { data: { count: 40, label: "member-reading" } })).ok()).toBeTruthy();
  const monitorGets: string[] = [], resourceGets: string[] = [];
  page.on("request", req => {
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET") return;
    if (path.endsWith(`/tasks/${task.id}/monitor`)) monitorGets.push(path);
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
  await card.locator("..").getByRole("button", { name: /筛选日志/ }).click();
  await expect(filter).toHaveValue(worker.id);
  const logs = detail.getByRole("log", { name: "Task 执行日志" });
  await expect(logs.locator(".log-entry").first()).toBeVisible();
  await logs.evaluate(el => { el.scrollTop = (el.scrollHeight - el.clientHeight) * .5; });
  await page.waitForTimeout(300);
  const top = await logs.evaluate(el => Math.round(el.scrollTop));
  expect(top).toBeGreaterThan(0);
  await card.focus();
  await page.keyboard.press("Enter");
  const monitor = page.getByRole("dialog", { name: "运行详情" });
  await expect(monitor.getByText("Actual result")).toBeVisible();
  await expect(monitor.getByRole("tab", { name: "执行与交付" })).toHaveAttribute("aria-selected", "true");
  expect(monitorGets).toHaveLength(0);
  expect(resourceGets).toHaveLength(0);
  await monitor.getByRole("button", { name: "关闭运行详情" }).click();
  await expect(card).toBeFocused();
  await expect(filter).toHaveValue(worker.id);
  await expect.poll(() => logs.evaluate(el => Math.round(el.scrollTop))).toBe(top);
  await detail.getByRole("button", { name: "运行详情" }).click();
  await expect(monitor.getByRole("tab", { name: "Token 用量" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => monitorGets.length).toBeGreaterThan(0);
  expect(resourceGets).toHaveLength(0);
  await monitor.getByRole("tab", { name: "使用的资料" }).click();
  await expect.poll(() => resourceGets.length).toBeGreaterThan(0);
});
