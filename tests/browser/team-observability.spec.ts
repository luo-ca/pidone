import { test, expect } from "@playwright/test";

// A thin end-to-end scenario without route mocks or a real upstream model.
test("scoped Team and execution reads show real persisted Worker facts", async ({ page, request }) => {
  await page.setViewportSize({ width: 520, height: 820 });
  const seed = await request.post("/__test/live/team-observability");
  expect(seed.ok()).toBe(true);
  const { taskId, historyId, activeId } = await seed.json() as Record<"taskId" | "historyId" | "activeId", string>;
  const path = `/api/projects/P-000000000001/tasks/${taskId}/monitor`;
  const paths: string[] = [];
  page.on("request", req => {
    const url = new URL(req.url()).pathname;
    if (url.startsWith(path)) paths.push(url);
  });
  await page.goto("/projects/P-000000000001");
  await page.locator(`[data-task-id="${taskId}"]`).click();
  const drawer = page.getByRole("dialog", { name: "Task 详情" });
  await expect(drawer.getByRole("tab", { name: "任务", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(paths).toEqual([]);
  const overview = page.waitForResponse(res => new URL(res.url()).pathname === `${path}/team`);
  await drawer.getByRole("tab", { name: "团队", exact: true }).click();
  expect((await overview).ok()).toBe(true);
  const roster = drawer.locator(".task-team-roster");
  await expect(roster.locator(".task-team-member").first()).toHaveAttribute("data-execution-id", activeId);
  const history = roster.locator(`[data-execution-id="${historyId}"]`);
  const active = roster.locator(`[data-execution-id="${activeId}"]`);
  await expect(active).toContainText("日志校验");
  await expect(history).toContainText("日志校验");
  const filter = drawer.getByRole("combobox", { name: "筛选执行成员" });
  const funnel = active.locator("..").getByRole("button", { name: /筛选日志/ });
  await active.hover();
  await funnel.click();
  await expect(filter).toHaveValue(activeId);
  await expect(drawer.getByRole("log").getByText("活跃执行公开内容", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("log").getByText("历史执行公开内容", { exact: true })).toHaveCount(0);
  expect(paths).toEqual([`${path}/team`]);

  await history.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "运行详情" });
  await expect(dialog.getByRole("tab", { name: "执行与交付" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByText(historyId, { exact: true })).toBeVisible();
  await expect(dialog.getByText("验证旧执行的结果。", { exact: true })).toBeVisible();
  await expect(dialog.getByText("60% · 注意", { exact: true })).toBeVisible();
  await expect(dialog.getByText("缓存命中率", { exact: true }).locator("..").locator("dd")).toHaveText("0%");
  await expect(dialog.getByText("按执行 ID 核对", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/完整分工的末行/)).toBeVisible();
  await expect(dialog.getByText("旧执行的真实公开结果", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText("历史执行公开内容", { exact: true })).toBeVisible();
  await expect(dialog.getByText("活跃执行公开内容", { exact: true })).toHaveCount(0);
  expect(paths).toEqual([`${path}/team`, `${path}/executions/${historyId}`]);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(history).toBeFocused();
  await expect(filter).toHaveValue(activeId);

  await active.press("Space");
  await expect(dialog.getByText(activeId, { exact: true })).toBeVisible();
  await expect(dialog.getByText("核对新执行的独立日志。", { exact: true })).toBeVisible();
  await expect(dialog.getByText("85% · 高压力", { exact: true })).toBeVisible();
  await expect(dialog.getByText("活跃执行公开内容", { exact: true })).toBeVisible();
  await expect(dialog.getByText("验证旧执行的结果。", { exact: true })).toHaveCount(0);
  expect(paths).toEqual([`${path}/team`, `${path}/executions/${historyId}`, `${path}/executions/${activeId}`]);
});
