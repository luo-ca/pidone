import { test, expect } from "@playwright/test";

test("Team retains its snapshot after a real SSE transport loss and refreshes on reconnect", async ({ page, request }) => {
  const seed = await request.post("/__test/live/team-observability");
  expect(seed.ok()).toBeTruthy();
  const { taskId, activeId, historyId } = await seed.json() as { taskId: string; activeId: string; historyId: string };
  const monitor = `/api/projects/P-000000000001/tasks/${taskId}/monitor`;
  const reads: string[] = [];
  page.on("request", req => {
    const path = new URL(req.url()).pathname;
    if (path.startsWith(monitor)) reads.push(path);
  });
  await page.goto("/projects/P-000000000001");
  await page.locator(`[data-task-id="${taskId}"]`).click();
  const drawer = page.getByRole("dialog", { name: "Task 详情" });
  await drawer.getByRole("tab", { name: "团队", exact: true }).click();
  const member = drawer.locator(`[data-execution-id="${activeId}"]`);
  const expectActiveSnapshot = async () => {
    await expect(member.locator("strong")).toHaveText("日志校验");
    await expect(member.locator(".task-team-member-status")).toHaveText("执行中");
    await expect(drawer.locator(`[data-execution-id="${historyId}"] .task-team-member-status`)).toHaveText("已完成");
  };
  await expectActiveSnapshot();
  const disconnect = await request.post("/__test/evolution/connection", { data: { blocked: true } });
  expect(disconnect.ok()).toBeTruthy();
  try {
    await expect(drawer.getByText("实时连接已断开，显示上次同步记录")).toBeVisible();
    await expectActiveSnapshot();
    const updated = await request.post(`/__test/live/${taskId}/identity`, { data: {
      id: activeId, name: "日志校验", role: "worker", status: "completed", createdAt: new Date(Date.now() - 1500).toISOString(), thinkingLevel: "medium",
    } });
    expect(updated.ok()).toBeTruthy();
  } finally {
    const reconnect = await request.post("/__test/evolution/connection", { data: { blocked: false } });
    expect(reconnect.ok()).toBeTruthy();
  }
  await expect(drawer.getByText("实时连接已断开，显示上次同步记录")).toHaveCount(0);
  await expect(member.locator("strong")).toHaveText("日志校验");
  await expect(member.locator(".task-team-member-status")).toHaveText("已完成");
  expect(reads.filter(path => path === `${monitor}/team`).length).toBeGreaterThanOrEqual(2);
  expect(reads.filter(path => path !== `${monitor}/team`)).toEqual([]);
});
