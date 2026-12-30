import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";
import type { Message, TaskMonitorView, TaskView } from "../../src/shared/contracts";
import { trackChatFixtureTasks } from "./chat-task.fixture";

const trackTask = trackChatFixtureTasks();

test("downloaded recovery diagnostics match the original execution, HTTP counts and retry target", async ({ page, request }, info) => {
  const setup = await request.post("/__test/recovery/setup");
  expect(setup.ok()).toBeTruthy();
  const { task, session, lead, worker, failure } = await setup.json();
  trackTask(task);
  expect([lead.calls, worker.calls, failure.calls]).toEqual([5, 2, 2]);
  expect(lead.segments).toEqual(["history", "prefix", "prefix"]);
  const url = `/api/projects/P-000000000001/tasks/${task}/monitor`;
  const monitor = await (await request.get(url)).json() as TaskMonitorView;
  expect(monitor.status).toBe("failed");
  expect(monitor.executions.map(e => e.id).sort()).toEqual([lead.id, worker.id, failure.id].sort());
  for (const actor of [lead, worker, failure]) {
    const execution = monitor.executions.find(e => e.id === actor.id)!;
    expect(execution).toMatchObject({ taskId: task, sessionId: session, status: actor.status, compactions: actor === lead ? 1 : 0 });
    const { attempts, phases } = execution.modelActivity!;
    expect(attempts).toHaveLength(actor.calls);
    expect(attempts.every(a => a.requests === 1 && a.state === "ended")).toBe(true);
    const lost = attempts.at(-2)!;
    expect(lost).toMatchObject({ outcome: "disconnect", retryOf: null });
    expect(attempts.at(-1)).toMatchObject({ retryOf: lost.id, outcome: actor === failure ? "disconnect" : "stop" });
    expect(phases.filter(p => p.kind === "sdk_retry")).toMatchObject([{ parentId: lost.id, outcome: "completed" }]);
    if (actor === lead) {
      const compaction = phases.find(p => p.kind === "compaction")!;
      expect(compaction.outcome).toBe("completed");
      expect(attempts.filter(a => a.parentId === compaction.id).map(a => [a.purpose, a.outcome, a.retryOf])).toEqual([
        ["compaction", "stop", null], ["compaction", "disconnect", null], ["compaction", "stop", lost.id],
      ]);
    }
    const detail = await (await request.get(`${url}/executions/${actor.id}`)).json();
    expect(detail.execution.modelActivity).toEqual(execution.modelActivity);
    expect(JSON.stringify(detail)).not.toMatch(/PRIVATE_RECOVERY_|stream disconnected before completion|response\.completed/);
  }
  expect(monitor.usage).toMatchObject({ input: 205004, output: 5 });
  expect(monitor.executions.find(e => e.id === failure.id)!.usage).toBeNull();
  await page.goto("/projects/P-000000000001");
  const card = page.locator(`.task-card[data-task-id="${task}"]`);
  await expect(card.locator(".badge.failed")).toHaveText("需处理");
  await card.click();
  await page.locator("#task-detail-tab-team").click();
  for (const actor of [worker, lead]) {
    await page.locator(`.task-team-member[data-execution-id="${actor.id}"]`).click();
    await expect(page.locator(".worker-execution-id")).toHaveText(actor.id);
    const history = page.locator(".worker-model-history li span");
    const attempts = monitor.executions.find(e => e.id === actor.id)!.modelActivity!.attempts;
    const label = actor === lead ? "摘要请求" : "模型请求";
    await expect(history.filter({ hasText: label })).toHaveCount(actor === lead ? 3 : 2);
    await expect(history.last()).toHaveText(`${label} #${attempts.at(-1)!.id} · 正常结束 · 重试请求 #${attempts.at(-2)!.id}`);
    if (actor === worker) {
      await expect(page.locator(".worker-execution-detail")).toContainText("模型响应流提前断开");
      await expect(page.locator(".worker-execution-detail")).toContainText("正在重试模型请求");
    }
    await history.last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`recovery-${actor.id}.png`) });
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("Escape");
  await page.locator("[data-model-settings-trigger]").click();
  await page.locator("#settings-tab-records").click();
  const panel = page.locator("#settings-panel-records");
  await panel.getByRole("searchbox").fill(task);
  await panel.getByRole("button", { name: "仅选当前结果" }).click();
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "导出 ZIP" }).click();
  const file = await download;
  const zip = unzipSync(await readFile(await file.path()));
  const read = (name: string) => JSON.parse(strFromU8(zip[`${task}/${name}.json`]!));
  const exported: TaskMonitorView = read("monitor");
  expect(exported.executions).toEqual(monitor.executions);
  expect(exported.usage).toEqual(monitor.usage);
  const data: TaskView = read("task");
  expect(data.status).toBe("failed");
  expect(data.events.filter(e => e.data.compaction).map(e => [e.actorId, e.data.compaction])).toEqual([
    [worker.id, "stream_disconnect"], [worker.id, "model_retry"],
  ]);
  const messages: Message[] = read("messages");
  const replies = messages.flatMap(m => m.replyActivity ?? []);
  expect(replies.map(r => r.status)).toEqual(["completed", "completed", "failed"]);
  expect(replies[1]!.events.map(e => e.kind)).toEqual([
    "started", "text", "compaction_start", "stream_disconnect", "model_retry", "compaction_done", "completed",
  ]);
  expect(replies[2]!.events.map(e => e.kind)).toEqual(["started", "stream_disconnect", "model_retry", "stream_disconnect", "failed"]);
  for (const bytes of Object.values(zip)) expect(strFromU8(bytes)).not.toMatch(/PRIVATE_RECOVERY_|stream disconnected before completion|response\.completed/);
});

test("downloads only the tasks checked across searches by title, ID and tag", async ({ page, request }) => {
  const { five, upper, lower, suffix, total } = await (await request.post("/__test/tags/setup", { data: {} })).json();
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const records = page.getByRole("tab", { name: "导出任务", exact: true });
  const exportUrl = "/api/projects/P-000000000001/tasks/export";
  const exportRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === exportUrl) exportRequests.push(request.method());
  });
  await records.click();
  const panel = page.getByRole("tabpanel", { name: "导出任务", exact: true });
  const search = panel.getByRole("searchbox", { name: "搜索任务" });
  const choices = panel.getByRole("checkbox");
  const downloadButton = panel.getByRole("button", { name: "导出 ZIP", exact: true });
  const onlyMatches = panel.getByRole("button", { name: "仅选当前结果" });
  await expect(panel.getByText(`已选 ${total} 个任务`, { exact: true })).toBeVisible();
  await expect(panel.getByRole("searchbox")).toHaveCount(1);
  await expect(panel.getByRole("combobox")).toHaveCount(0);
  await expect(downloadButton).toBeEnabled();
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(downloadButton).toBeInViewport();
    const field = await panel.locator(".task-export-search").boundingBox();
    const list = await panel.locator(".task-export-selection").boundingBox();
    expect(field!.x).toBeCloseTo(list!.x);
    expect(field!.width).toBeCloseTo(list!.width);
    const rows = await page.locator(".task-export-row").evaluateAll(elements => elements.map(row => {
      const checkbox = row.querySelector("input")!.getBoundingClientRect();
      const title = row.querySelector(".task-export-title")!.getBoundingClientRect();
      const status = row.querySelector(".badge")!.getBoundingClientRect();
      return { checkbox: checkbox.width, titleX: title.x, statusRight: status.right };
    }));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) {
      expect(row.checkbox).toBeLessThanOrEqual(20);
      expect(row.titleX).toBe(rows[0]!.titleX);
      expect(row.statusRight).toBe(rows[0]!.statusRight);
    }
    expect(await downloadButton.evaluate(button => button.scrollWidth <= button.clientWidth + 1)).toBe(true);
  }
  await search.fill(upper.title.slice(0, -3));
  await expect(choices).toHaveCount(1);
  await expect(panel.getByRole("checkbox", { name: new RegExp(upper.title) })).toBeChecked();
  await expect(panel.getByText(`已选 ${total} 个任务`, { exact: true })).toBeVisible();
  await onlyMatches.click();
  await expect(panel.getByText("已选 1 个任务", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await page.getByRole("tab", { name: "服务日志", exact: true }).click();
  await page.getByRole("button", { name: "项目设置", exact: true }).click();
  await expect(records).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "模型用量", exact: true }).click();
  await expect(panel).toBeHidden();
  await records.click();
  await expect(search).toHaveValue(upper.title.slice(0, -3));
  await expect(panel.getByRole("checkbox", { name: new RegExp(upper.title) })).toBeChecked();
  await expect(panel.getByText("已选 1 个任务", { exact: true })).toBeVisible();
  expect(exportRequests).toEqual([]);

  await search.fill(lower.id.toLowerCase());
  await expect(choices).toHaveCount(1);
  const lowerChoice = panel.getByRole("checkbox", { name: new RegExp(lower.title) });
  await expect(lowerChoice).not.toBeChecked();
  await lowerChoice.press("Space");
  await expect(lowerChoice).toBeChecked();

  await search.fill("uX" + suffix);
  await expect(choices).toHaveCount(3);
  await expect(panel.getByRole("checkbox", { name: new RegExp(five.title) })).not.toBeChecked();
  await expect(panel.getByText("匹配 3 个任务", { exact: true })).toBeVisible();
  const clear = panel.getByRole("button", { name: "清空搜索" });
  await clear.hover();
  const hint = page.getByRole("dialog").locator(".positioned-tool-hint");
  await expect(hint).toHaveText("清空搜索");
  await expect(hint).toBeInViewport({ ratio: 1 });
  await clear.press("Enter");
  await expect(hint).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(choices).toHaveCount(total);
  await expect(panel.getByText("已选 2 个任务", { exact: true })).toBeVisible();

  await page.route(`**${exportUrl}`, route => route.fulfill({ status: 409, json: { message: "Task 已移入回收站" } }), { times: 1 });
  await downloadButton.click();
  await expect(page.getByRole("alert")).toContainText("回收站");
  const downloaded = page.waitForEvent("download");
  const zipResponse = page.waitForResponse(response =>
    response.url().endsWith(exportUrl) && response.request().method() === "POST");
  await downloadButton.click();
  const file = await downloaded;
  const zipDisposition = (await zipResponse).headers()["content-disposition"];
  const zipName = file.suggestedFilename();
  expect(zipName).toMatch(/^pidone-tasks-\d{8}T\d{6}Z\.zip$/);
  expect(zipName).toBe(/filename="([^"]+)"/.exec(zipDisposition ?? "")?.[1]);
  const zip = unzipSync(await readFile((await file.path())!));
  expect([...new Set(Object.keys(zip).map(path => path.split("/")[0]))].sort()).toEqual([upper.id, lower.id].sort());
  expect(JSON.parse(strFromU8(zip[upper.id + "/task.json"]!)).title).toBe(upper.title);
  await search.fill("no such task");
  await expect(panel.getByText("匹配 0 个任务", { exact: true })).toBeVisible();
  await expect(downloadButton).toBeEnabled();
  await onlyMatches.click();
  await expect(downloadButton).toBeDisabled();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await page.getByRole("tab", { name: "服务日志", exact: true }).click();
  await page.route("**/api/logs/export", route => {
    if (route.request().method() === "HEAD") {
      // A distinct HEAD name proves the download adopts the GET response instead.
      return route.fulfill({ status: 200, headers: { "Content-Disposition": 'attachment; filename="pidone-head.log"' } });
    }
    return route.continue();
  });
  const logDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出完整日志" }).click();
  const logFile = await logDownload;
  const logName = logFile.suggestedFilename();
  // Browser download navigations bypass request routing, so verify the adopted name's
  // contract and that the distinct HEAD name is not used.
  expect(logName).toMatch(/^pidone-\d{8}T\d{6}Z\.log$/);
  expect(logName).not.toBe("pidone-head.log");
  expect(await readFile((await logFile.path())!, "utf8")).toBe("browser fixture old output\n");
  await page.getByRole("button", { name: "项目设置", exact: true }).click();
  await expect(records).toHaveAttribute("aria-selected", "true");
  await expect(downloadButton).toBeDisabled();
  await panel.getByRole("button", { name: "恢复全选" }).click();
  await expect(panel.getByText(`已选 ${total} 个任务`, { exact: true })).toBeVisible();
  await expect(downloadButton).toBeEnabled();
});
