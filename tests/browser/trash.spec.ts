import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import type { ChatSession, Snapshot, Task } from "../../src/shared/contracts.js";


async function ensureSessions(page: import("@playwright/test").Page) {
  if (!await page.locator(".session-picker").isVisible()) await page.locator(".session-trigger").click();
}

const card = (page: Page, task: Task) =>
  page.locator(`.task-card[data-task-id="${task.id}"]`);
const detail = (page: Page) => page.getByRole("dialog", { name: "Task 详情" });
const settings = (page: Page) =>
  page.getByRole("dialog", { name: "设置", exact: true });
const toast = (page: Page) => page.locator('.settings-toast[data-kind="success"]');
const projectApi = "/api/projects/P-000000000001";
const titleButton = "[data-trash-title]";
const reloaded = (page: Page) => page.getByRole("button", { name: "重新读取回收站" });
function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

test.afterEach(async ({ request }) => {
  await request.post("/__test/trash/cleanup");
});

async function setup(request: APIRequestContext) {
  return (await (
    await request.post("/__test/trash/setup")
  ).json()) as {
    first: Task;
    other: Task;
    session: ChatSession;
  };
}
async function openSettings(page: Page) {
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(settings(page)).toBeVisible();
}
async function openTrash(page: Page) {
  await openSettings(page);
  await page.getByRole("tab", { name: "回收站", exact: true }).click();
}
async function deleteFirst(page: Page, task: Task) {
  await card(page, task).click();
  await detail(page).getByRole("button", { name: /删除任务/ }).click();
  await expect(detail(page)).toHaveCount(0);
}

test("task details are the only delete entry and keep the card until the server confirms", async ({ page, request }, info) => {
  const { first } = await setup(request);
  await page.goto("/projects/P-000000000001");
  await expect(card(page, first)).toBeVisible();
  expect(await page.locator(".task-card [aria-label*='删除']").count()).toBe(0);
  await card(page, first).getByRole("button", { name: "复制 Task ID" }).click();
  await expect(card(page, first)).toBeVisible();

  await request.post("/__test/trash/hold", { data: { taskId: first.id } });
  await card(page, first).click();
  const sheet = detail(page);
  await expect(sheet.locator(".drawer-heading h2")).toHaveText(first.title);
  const neighbors = await card(page, first).evaluate(element => Array.from(element.closest(".column")!.querySelectorAll<HTMLElement>("[data-task-id]")).map(row => row.dataset.taskId));
  const index = neighbors.indexOf(first.id);
  const adjacent = neighbors[index + 1] ?? neighbors[index - 1];
  await page.screenshot({ path: info.outputPath("task-move-before.png") });
  const remove = sheet.getByRole("button", { name: /删除任务/ });
  const before = await sheet.locator(".task-detail-tabs").boundingBox();
  await remove.click();
  await expect(remove).toHaveAttribute("aria-busy", "true");
  await expect(remove).toBeDisabled();
  await expect(remove.locator(".lucide-loader-circle")).toBeVisible();
  await expect(remove).toBeFocused();
  expect(await sheet.locator(".task-detail-tabs").boundingBox()).toEqual(before);
  await page.screenshot({ path: info.outputPath("task-move-pending.png") });
  await expect(sheet).toBeVisible();
  await expect(card(page, first)).toBeVisible();

  await request.post("/__test/trash/release");
  await expect(sheet).toHaveCount(0);
  await expect(card(page, first)).toHaveCount(0);
  await expect(adjacent ? page.locator(`[data-task-id="${adjacent}"] .card-open`) : page.locator(".board")).toBeFocused();
  await expect(toast(page)).toContainText(`「${first.title}」已移入回收站，可在项目设置 → 回收站中恢复`);
  await expect(page.locator("[data-toast-announcer]")).toHaveCount(1);
  await expect(page.locator("[data-toast-announcer]")).toContainText(first.title);
  await page.screenshot({ path: info.outputPath("task-move-confirmed.png") });
});

test("finishing a deletion does not close a task the user opened later", async ({ page, request }) => {
  const { first, other } = await setup(request);
  await page.goto("/projects/P-000000000001");
  await request.post("/__test/trash/hold", { data: { taskId: first.id } });
  await card(page, first).click();
  await detail(page).getByRole("button", { name: /删除任务/ }).click();
  await detail(page).getByRole("button", { name: "关闭详情", exact: true }).click();
  await card(page, other).click();
  await expect(detail(page).locator(".drawer-heading h2")).toHaveText(other.title);
  await request.post("/__test/trash/release");
  await expect(card(page, first)).toHaveCount(0);
  await expect(detail(page).locator(".drawer-heading h2")).toHaveText(other.title);
  await detail(page).getByRole("button", { name: "关闭详情", exact: true }).click();
});

for (const tab of ["任务", "团队"]) {
  test(`the ${tab} header opens the selected task's original TaskLead conversation`, async ({ page, request }) => {
    const { first, session } = await setup(request);
    await page.goto("/projects/P-000000000001");
    await card(page, first).click();
    const activeTab = detail(page).getByRole("tab", { name: tab, exact: true });
    await activeTab.click();
    await expect(activeTab).toHaveAttribute("aria-selected", "true");
    await detail(page).getByRole("button", { name: "与 TaskLead 对话" }).click();
    await expect(detail(page)).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "输入消息" })).toBeVisible();
    await ensureSessions(page);
    await page.getByRole("tab", { name: "Task 会话", exact: true }).click();
    await expect(page.locator(`button[data-session-id="${session.id}"]`)).toHaveAttribute("aria-current", "true");
  });
}

test("TaskLead chat rejects locally, keeps focus, and retries with one POST per intent", async ({ page, request }) => {
  const { first, session } = await setup(request);
  const awaiting = gate();
  let writes = 0;
  await page.route(`**${projectApi}/sessions`, async route => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(route.request().postDataJSON()).toEqual({ taskId: first.id });
    if (++writes !== 1) return route.continue();
    await awaiting.wait;
    await route.fulfill({ status: 409, json: { message: "夹具：不能打开该任务会话" } });
  });
  await page.goto("/projects/P-000000000001");
  await card(page, first).locator(".card-open").press("Enter");
  const button = detail(page).getByRole("button", { name: "与 TaskLead 对话" });
  const tabs = detail(page).locator(".task-detail-tabs");
  const before = await tabs.boundingBox();
  await button.press("Enter");
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button.locator(".lucide-loader-circle")).toBeVisible();
  await button.press("Enter");
  await expect(button).toBeFocused();
  expect(await tabs.boundingBox()).toEqual(before);
  await expect.poll(() => writes).toBe(1);
  awaiting.release();
  await expect(detail(page).getByRole("alert")).toContainText("不能打开该任务会话");
  await expect(button).toBeFocused();
  await expect(toast(page)).toHaveCount(0);
  await button.press("Enter");
  await expect(detail(page)).toHaveCount(0);
  const composer = page.getByRole("textbox", { name: "输入消息" });
  await expect(composer).toBeFocused();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pidone-ui:P-000000000001")!).state.sessionId)).toBe(session.id);
  expect(writes).toBe(2);
});

test("a late TaskLead chat POST cannot replace a later task or a manually selected session", async ({ page, request }) => {
  const { first, other, session } = await setup(request);
  let awaiting = gate(), writes = 0;
  await page.route(`**${projectApi}/sessions`, async route => {
    if (route.request().method() !== "POST") return route.fallback();
    writes++;
    await awaiting.wait;
    await route.continue();
  });
  await page.goto("/projects/P-000000000001");
  const rail = page.getByRole("navigation", { name: "工作区导航" });
  await rail.getByRole("button", { name: "Chat" }).click();
  await page.getByRole("button", { name: "与任务看板并排" }).click();
  const composer = page.getByRole("textbox", { name: "输入消息" });
  await composer.fill("Main 独立草稿");
  const main = await page.evaluate(() => JSON.parse(localStorage.getItem("pidone-ui:P-000000000001")!).state.sessionId) as string;
  await card(page, first).locator(".card-open").click();
  const button = detail(page).getByRole("button", { name: "与 TaskLead 对话" });
  await button.click();
  await expect.poll(() => writes).toBe(1);
  await detail(page).getByRole("button", { name: "关闭详情" }).click();
  await card(page, other).locator(".card-open").click();
  const team = detail(page).getByRole("tab", { name: "团队" });
  await team.press("Enter");
  let response = page.waitForResponse(res => res.url().endsWith("/sessions") && res.request().method() === "POST");
  awaiting.release();
  expect((await response).ok()).toBe(true);
  await expect(detail(page).locator(".drawer-heading h2")).toHaveText(other.title);
  await expect(team).toBeFocused();
  await detail(page).getByRole("button", { name: "关闭详情" }).click();
  await card(page, first).locator(".card-open").click();
  await expect(button).toHaveAttribute("aria-busy", "false");
  awaiting = gate();
  await button.click();
  await expect.poll(() => writes).toBe(2);
  await detail(page).getByRole("button", { name: "关闭详情" }).click();
  await ensureSessions(page);
  await page.getByRole("tab", { name: "Task 会话" }).click();
  await page.locator(`button[data-session-id="${session.id}"]`).click();
  await composer.fill("Task 独立草稿");
  await ensureSessions(page);
  await page.getByRole("tab", { name: "Main 讨论" }).click();
  await page.locator(`button[data-session-id="${main}"]`).click();
  await expect(composer).toHaveText("Main 独立草稿");
  await composer.focus();
  response = page.waitForResponse(res => res.url().endsWith("/sessions") && res.request().method() === "POST");
  awaiting.release();
  expect((await response).ok()).toBe(true);
  await card(page, first).locator(".card-open").click();
  await expect(button).toHaveAttribute("aria-busy", "false");
  await detail(page).getByRole("button", { name: "关闭详情" }).click();
  await expect(composer).toHaveText("Main 独立草稿");
  await expect(page.getByRole("separator", { name: "调整左侧 Chat 宽度" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "任务看板" })).toHaveAttribute("aria-current", "page");
});

test("deleting the current task chat returns to Main without mixing drafts", async ({ page, request }) => {
  const { first, session } = await setup(request);
  const snapshot = (await (await request.get("/api/projects/P-000000000001/snapshot")).json()) as Snapshot;
  // The most recently updated Main may differ from this task's origin if
  // earlier tests created other sessions. Seed the draft in the actual origin.
  const main = snapshot.sessions.find(row => row.target === "main" && row.id === first.originMainSessionId)!;
  expect(main).toBeDefined();
  await page.goto(`/projects/P-000000000001?chat=${main.id}`);
  await page.getByRole("button", { name: "与任务看板并排" }).click();
  const input = page.getByRole("textbox", { name: "输入消息" });
  await input.fill("Main 草稿");
  await ensureSessions(page);
  await page.getByRole("tab", { name: "Task 会话", exact: true }).click();
  await page.locator(`button[data-session-id="${session.id}"]`).click();
  await expect(input).toHaveJSProperty("textContent", "");
  await input.fill("任务草稿");
  await deleteFirst(page, first);
  await expect(input).toHaveJSProperty("textContent", "Main 草稿");
  const drafts = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("pidone-ui:P-000000000001")!);
    return raw.state.drafts as Record<string, string>;
  });
  expect(drafts[session.id]).toBe("任务草稿");
  expect(drafts[main.id]).toBe("Main 草稿");
  await ensureSessions(page);
  await page.getByRole("tab", { name: "Task 会话", exact: true }).click();
  await expect(page.locator(`button[data-session-id="${session.id}"]`)).toHaveCount(0);
});

test("settings recycle bin inspects, copies, restores and confirms permanent deletion", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { first } = await setup(request);
  await request.post(`/api/projects/P-000000000001/tasks/${first.id}/delete`, { data: {} });
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const row = page.locator(".trash-row", { hasText: first.title });
  await expect(row).toBeVisible();
  await expect(row).toContainText("已暂停");
  await expect(row.locator("code")).toHaveText(first.id);
  const copy = row.getByRole("button", { name: `复制任务 ID ${first.id}` });
  const status = row.locator(".identity-feedback[role=status]");
  const geometry = () => Promise.all([copy, row, row.locator("[data-trash-title]"), row.locator(".trash-row-actions")].map(item => item.boundingBox()));
  const before = await geometry();
  expect(before[0]).toMatchObject({ width: 32, height: 32 });
  const url = page.url();
  await page.evaluate(async () => {
    const clipboard = navigator.clipboard;
    await clipboard.writeText("trash sentinel");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      readText: clipboard.readText.bind(clipboard),
      writeText: (text: string) => new Promise<void>((resolve, reject) => {
        window.addEventListener("release-trash-copy", () => { void clipboard.writeText(text).then(resolve, reject); }, { once: true });
      }),
    } });
  });
  await copy.press("Enter");
  await expect(copy).toHaveAttribute("aria-busy", "true");
  await expect(status).toHaveText("");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("trash sentinel");
  expect(await geometry()).toEqual(before);
  await page.evaluate(() => window.dispatchEvent(new Event("release-trash-copy")));
  await expect(copy.locator(".lucide-check")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first.id);
  await expect(row.locator('[data-copy-feedback="success"][role=status]')).toHaveCount(1);
  await expect(status).toHaveClass(/sr-only/);
  await expect(page.getByRole("status").filter({ hasText: "已复制任务 ID" })).toHaveCount(1);
  await expect(copy).toBeFocused();
  expect(await geometry()).toEqual(before);
  expect(page.url()).toBe(url);
  await expect(detail(page)).toHaveCount(0);
  await expect(copy.locator(".lucide-copy")).toBeVisible({ timeout: 5000 });
  expect(await geometry()).toEqual(before);

  for (const mode of ["missing", "rejected"]) {
    await page.evaluate((mode) => Object.defineProperty(navigator, "clipboard", { configurable: true, value:
      mode === "missing" ? undefined : { writeText: () => Promise.reject(new Error("denied")) },
    }), mode);
    await copy.click();
    await expect(status).toHaveAttribute("data-copy-feedback", "failure");
    await expect(status).toBeInViewport();
    await expect(status).toContainText("请使用复制按钮重试");
    await expect(copy.locator(".lucide-copy")).toBeVisible();
  }
  await page.evaluate(() => Reflect.deleteProperty(navigator, "clipboard"));
  await copy.click();
  await expect(copy.locator(".lucide-check")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(first.id);
  await expect(row.locator('[data-copy-feedback="failure"]')).toHaveCount(0);
  await expect(row).toBeVisible();

  // Opening the shared detail does not restore the task; closing returns to
  // the same category and focused row.
  await row.locator("[data-trash-title]").click();
  const sheet = detail(page);
  await expect(sheet.locator(".drawer-heading h2")).toHaveText(first.title);
  await expect(sheet.locator(".badge.trashed")).toHaveText("回收站");
  await expect(sheet.getByRole("button", { name: /删除任务/ })).toHaveCount(0);
  await expect(sheet.locator(".task-header-chat")).toBeDisabled();
  await sheet.getByRole("tab", { name: "验收" }).click();
  await expect(sheet.locator(".task-header-chat")).toBeDisabled();
  await expect(sheet.locator(".task-header-chat")).toHaveAttribute("aria-expanded", "false");
  await expect(sheet.locator("[data-task-review-chat]")).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /恢复/ })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /彻底删除/ })).toBeVisible();
  await sheet.getByRole("button", { name: "关闭详情", exact: true }).click();
  await expect(settings(page)).toBeVisible();
  await expect(page.getByRole("tab", { name: "回收站", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(row.locator("[data-trash-title]")).toBeFocused();

  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    writeText: () => new Promise<void>((_, reject) => window.addEventListener("reject-removed-row", () => reject(new Error("denied")), { once: true })),
  } }));
  await copy.click();
  await expect(copy).toHaveAttribute("aria-busy", "true");
  await row.getByRole("button", { name: /恢复/ }).press("Enter");
  await expect(row).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("reject-removed-row")));
  await expect(settings(page).locator("[data-copy-feedback]")).toHaveCount(0);
  await expect(toast(page)).toContainText(`「${first.title}」已恢复`);
  await expect(settings(page).locator("[data-toast-announcer]")).toContainText(first.title);
  await expect(settings(page).getByRole("heading", { name: "回收站" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(settings(page)).toBeHidden();
  await expect(card(page, first)).toBeVisible();
  await expect(card(page, first).locator(".badge.paused")).toHaveText("已暂停");

  await deleteFirst(page, first);
  await openTrash(page);
  const deleted = page.locator(".trash-row", { hasText: first.title });
  const beforeDecision = await deleted.boundingBox();
  await deleted.getByRole("button", { name: /彻底删除/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "永久删除确认" });
  await expect(confirm).toContainText("无法恢复");
  expect(await confirm.evaluate(node => node.matches(":modal"))).toBe(true);
  expect(await deleted.boundingBox()).toEqual(beforeDecision);
  await expect(confirm).toContainText(first.title);
  await expect(confirm.getByRole("button", { name: "取消" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(deleted.getByRole("button", { name: "彻底删除" })).toBeFocused();
  await expect(deleted).toBeVisible();
  await deleted.getByRole("button", { name: /彻底删除/ }).click();
  await expect(deleted.locator("dialog")).toHaveCount(0);
  await expect(confirm).toHaveJSProperty("open", true);
  await confirm.getByRole("button", { name: "取消" }).click();
  await deleted.locator(titleButton).click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "关闭详情" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(deleted.locator(titleButton)).toBeFocused();
  await deleted.getByRole("button", { name: /彻底删除/ }).click();
  await confirm.getByRole("button", { name: "永久删除", exact: true }).click();
  await expect(deleted).toHaveCount(0);
  await expect(toast(page)).toContainText(`「${first.title}」的任务管理记录已永久删除`);
  expect((await request.get(`/api/projects/P-000000000001/tasks/${first.id}`)).status()).toBe(404);
});

test("a failed delete keeps the task and details, shows the real reason and rechecks facts", async ({ page, request }) => {
  const { first } = await setup(request);
  let deletes = 0,
    taskReads = 0,
    snapshots = 0;
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && path === `/api/projects/P-000000000001/tasks/${first.id}/delete`) deletes++;
    if (req.method() === "GET" && path === `/api/projects/P-000000000001/tasks/${first.id}`) taskReads++;
    if (req.method() === "GET" && path === "/api/projects/P-000000000001/snapshot") snapshots++;
  });
  await page.route(`**/api/projects/P-000000000001/tasks/${first.id}/delete`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fulfill({
      status: 409,
      json: {
        code: "TASK_STOP_UNCONFIRMED",
        message: "无法确认任务活动已停止，请稍后重试",
      },
    });
  });
  await page.goto("/projects/P-000000000001");
  await expect(card(page, first)).toBeVisible();
  await card(page, first).click();
  const sheet = detail(page);
  await expect(sheet.locator(".drawer-heading h2")).toHaveText(first.title);
  const readsBefore = taskReads,
    snapshotsBefore = snapshots;
  await sheet.getByRole("button", { name: /删除任务/ }).click();
  await expect(sheet.locator(".detail-action-error")).toHaveText(
    "无法确认任务活动已停止，请稍后重试",
  );
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".drawer-heading h2")).toHaveText(first.title);
  await expect(card(page, first)).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  expect(deletes).toBe(1);
  await expect.poll(() => taskReads).toBeGreaterThan(readsBefore);
  await expect.poll(() => snapshots).toBeGreaterThan(snapshotsBefore);
  await sheet.getByRole("button", { name: "关闭详情", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(card(page, first)).toBeVisible();
});

test("trash distinguishes a first read failure, pending retry, a real empty list and cached refresh", async ({ page, request }) => {
  const readGate = gate();
  let reads = 0;
  await page.route(`**${projectApi}/tasks/trash`, async route => {
    const attempt = ++reads;
    if (attempt === 2) await readGate.wait;
    if (attempt === 1 || attempt === 3) return route.fulfill({ status: 503, json: { message: "夹具：回收站暂不可读" } });
    await route.continue();
  });
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const panel = page.locator(".trash-settings");
  const alert = panel.getByRole("alert");
  await expect(alert).toContainText("回收站暂不可读");
  await expect(panel.locator("[data-trash-count], .trash-empty, .trash-list")).toHaveCount(0);
  await reloaded(page).press("Enter");
  await expect(reloaded(page)).toHaveAttribute("aria-busy", "true");
  await reloaded(page).press("Enter");
  expect(reads).toBe(2);
  readGate.release();
  await expect(alert).toHaveCount(0);
  await expect(panel.locator("[data-trash-count]")).toHaveText("0");
  await expect(panel.locator(".trash-empty")).toContainText("回收站是空的");

  await reloaded(page).click();
  await expect(alert).toContainText("回收站暂不可读");
  await expect(panel.locator(".trash-empty")).toBeVisible();
  await expect(panel.locator("[data-trash-count]")).toHaveText("0");
  const { first } = await setup(request);
  expect((await request.post(`${projectApi}/tasks/${first.id}/delete`, { data: {} })).ok()).toBe(true);
  await reloaded(page).click();
  const row = panel.locator(`[data-trash-row="${first.id}"]`);
  await expect(row).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(panel.locator("[data-trash-count]")).toHaveText("1");
});

test("slow recycle refresh keeps the visible list, scroll and focused row", async ({ page, request }) => {
  const fixtures = await Promise.all(Array.from({ length: 4 }, () => setup(request)));
  for (const task of fixtures.flatMap(({ first, other }) => [first, other])) await request.post(`${projectApi}/tasks/${task.id}/delete`, { data: {} });
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const list = page.locator(".trash-list"), last = list.locator(titleButton).last();
  await expect(list.locator(titleButton)).toHaveCount(8);
  await last.focus();
  const before = await list.evaluate(el => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  const readGate = gate();
  let reads = 0;
  await page.route(`**${projectApi}/tasks/trash`, async route => {
    reads++;
    if (reads === 1) {
      await readGate.wait;
      return route.fulfill({ status: 503, json: { message: "夹具：后台刷新失败" } });
    }
    await route.continue();
  });
  await reloaded(page).click();
  await expect.poll(() => reads).toBe(1);
  await last.focus();
  await expect(last).toBeInViewport();
  expect(await list.evaluate(el => el.scrollTop)).toBe(before);
  readGate.release();
  await expect(page.locator(".trash-settings").getByRole("alert")).toContainText("后台刷新失败");
  await expect(last).toBeFocused();
  expect(await list.evaluate(el => el.scrollTop)).toBe(before);
  await reloaded(page).click();
  await expect(page.locator(".trash-settings").getByRole("alert")).toHaveCount(0);
  await expect(list.locator(titleButton)).toHaveCount(8);
});

test("slow restore locks its own row, keeps geometry, and returns focus to the adjacent row", async ({ page, request }, info) => {
  const fixtures = await Promise.all([setup(request), setup(request)]);
  for (const task of fixtures.flatMap(({ first, other }) => [first, other])) await request.post(`${projectApi}/tasks/${task.id}/delete`, { data: {} });
  await page.setViewportSize({ width: 390, height: 790 });
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const rows = page.locator(".trash-row");
  await expect(rows).toHaveCount(4);
  const ids = await rows.evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset.trashRow!));
  const row = rows.filter({ has: page.getByText(ids[1]!, { exact: true }) });
  const restore = row.getByRole("button", { name: "恢复" });
  const restorePath = `**${projectApi}/tasks/${ids[1]}/restore`;
  const restoreGate = gate();
  let writes = 0;
  await page.route(restorePath, async route => { writes++; await restoreGate.wait; await route.continue(); });
  await restore.scrollIntoViewIfNeeded();
  const rect = await row.boundingBox();
  await page.screenshot({ path: info.outputPath("trash-restore-before.png") });
  await restore.press("Enter");
  await restore.press("Enter");
  await expect(restore).toHaveAttribute("aria-busy", "true");
  await expect(restore).toBeFocused();
  await page.screenshot({ path: info.outputPath("trash-restore-pending.png") });
  await expect(rows.first().getByRole("button", { name: "恢复" })).toBeEnabled();
  expect(await row.boundingBox()).toEqual(rect);
  await expect.poll(() => writes).toBe(1);
  restoreGate.release();
  await expect(row).toHaveCount(0);
  const next = page.locator(`[data-trash-row="${ids[2]}"] ${titleButton}`);
  await expect(next).toBeFocused();
  await expect(settings(page).locator("[data-toast-announcer]")).toContainText("已恢复");
  await expect(toast(page)).toBeInViewport();
  const notification = (await toast(page).boundingBox())!, focus = (await next.boundingBox())!;
  expect(notification.x + notification.width <= focus.x || focus.x + focus.width <= notification.x ||
    notification.y + notification.height <= focus.y || focus.y + focus.height <= notification.y).toBe(true);
  await page.screenshot({ path: info.outputPath("trash-restore-confirmed.png") });
  expect(writes).toBe(1);
});

test("an unknown restore outcome re-reads without replay; newer settings focus survives a slow successful retry", async ({ page, request }) => {
  const { first } = await setup(request);
  await request.post(`${projectApi}/tasks/${first.id}/delete`, { data: {} });
  const restoreGate = gate();
  let reads = 0, writes = 0;
  page.on("request", req => { if (req.url().endsWith("/tasks/trash")) reads++; });
  await page.route(`**${projectApi}/tasks/${first.id}/restore`, async route => {
    if (++writes === 1) return route.fulfill({ status: 503, json: { message: "夹具：结果未知" } });
    await restoreGate.wait;
    await route.continue();
  });
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const row = page.locator(`[data-trash-row="${first.id}"]`), restore = row.getByRole("button", { name: "恢复" });
  await restore.click();
  await expect(row.getByRole("alert")).toHaveCount(0);
  const problem = settings(page).locator(".trash-write-problem").getByRole("alert");
  await expect(problem).toContainText(first.title);
  await expect(problem).toContainText("未能确认操作结果");
  await expect(problem).toContainText("夹具：结果未知");
  await expect(toast(page)).toHaveCount(0);
  expect(writes).toBe(1);
  expect(reads).toBeGreaterThanOrEqual(2);
  await restore.click();
  await expect(restore).toHaveAttribute("aria-busy", "true");
  const close = settings(page).getByRole("button", { name: "关闭设置" });
  await close.focus();
  restoreGate.release();
  await expect(row).toHaveCount(0);
  await expect(close).toBeFocused();
  await expect(toast(page)).toContainText(first.title);
  expect(writes).toBe(2);
});

test("detail restore closes to its neighboring row and uses the active settings announcement", async ({ page, request }) => {
  const { first, other } = await setup(request);
  for (const task of [first, other]) expect((await request.post(`${projectApi}/tasks/${task.id}/delete`, { data: {} })).ok()).toBe(true);
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const trashRow = (task: Task) => page.locator(`[data-trash-row="${task.id}"]`);
  await trashRow(first).locator(titleButton).press("Enter");
  const sheet = detail(page);
  await sheet.getByRole("button", { name: "恢复", exact: true }).press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(trashRow(first)).toHaveCount(0);
  await expect(trashRow(other).locator(titleButton)).toBeFocused();
  await expect(settings(page).locator("[data-toast-announcer]")).toContainText(`「${first.title}」已恢复`);
  await expect(toast(page)).toContainText(first.title);
});

test("a lost purge receipt reconciles a real removal without a false success or replay", async ({ page, request }) => {
  const { first } = await setup(request);
  await request.post(`${projectApi}/tasks/${first.id}/delete`, { data: {} });
  let writes = 0;
  await page.route(`**${projectApi}/tasks/${first.id}/purge`, async route => {
    writes++;
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort("failed");
  });
  await page.goto("/projects/P-000000000001");
  await openTrash(page);
  const row = page.locator(`[data-trash-row="${first.id}"]`);
  await row.getByRole("button", { name: "彻底删除" }).press("Enter");
  await page.getByRole("alertdialog").getByRole("button", { name: "永久删除", exact: true }).press("Enter");
  await expect(row).toHaveCount(0);
  const problem = settings(page).locator(".trash-write-problem");
  await expect(problem.getByRole("alert")).toContainText(first.title);
  await expect(problem.getByRole("alert")).toContainText("未能确认操作结果");
  await expect(toast(page)).toHaveCount(0);
  await page.clock.fastForward(6_500);
  await expect(problem).toBeVisible();
  expect((await request.get(`${projectApi}/tasks/${first.id}`)).status()).toBe(404);
  expect(writes).toBe(1);
  await problem.getByRole("button", { name: "关闭操作提示" }).press("Enter");
  await expect(problem).toHaveCount(0);
  await expect(settings(page).getByRole("heading", { name: "回收站" })).toBeFocused();
});

test("the recycle bin reads independently of model configuration and keeps a model draft", async ({ page, request }) => {
  const { first } = await setup(request);
  await request.post(`/api/projects/P-000000000001/tasks/${first.id}/delete`, { data: {} });
  await page.route("**/api/model-settings", (route) =>
    route.fulfill({ status: 503, json: { message: "模型配置暂不可读" } }),
  );
  await page.goto("/projects/P-000000000001");
  await openSettings(page);
  await page.getByRole("tab", { name: "回收站", exact: true }).click();
  await expect(page.locator(".trash-row", { hasText: first.title })).toBeVisible();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await page.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(page.locator(".model-settings-error")).toContainText("模型配置暂不可读");
  await page.keyboard.press("Escape");
});

test("settings recycle bin keeps drafts and layout on desktop and narrow screens", async ({ page, request }) => {
  const { first } = await setup(request);
  await request.post(`/api/projects/P-000000000001/tasks/${first.id}/delete`, { data: {} });
  await page.goto("/projects/P-000000000001");
  await openSettings(page);
  const opener = page.getByRole("button", { name: "设置", exact: true });
  const dialog = settings(page);
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  const models = dialog.getByRole("tabpanel", { name: "模型", exact: true });
  const add = models.getByRole("button", { name: "添加模型", exact: true });
  const address = models.getByRole("textbox", { name: "API 地址", exact: true });
  // Wait for either the loaded library or the first-model form, not the loading shell.
  await expect(add.or(address)).toBeVisible();
  if (await add.isVisible()) await add.click();
  await address.fill("https://draft.example");
  await page.getByRole("button", { name: "项目设置", exact: true }).click();
  await page.getByRole("tab", { name: "回收站", exact: true }).click();
  await expect(page.locator(".trash-row", { hasText: first.title })).toBeVisible();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await page.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(address).toHaveValue("https://draft.example");

  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 720 });
    await page.getByRole("button", { name: "项目设置", exact: true }).click();
    await page.getByRole("tab", { name: "回收站", exact: true }).click();
    const row = page.locator(".trash-row", { hasText: first.title });
    await expect(row).toBeVisible();
    for (const button of await row.getByRole("button").all())
      await expect(button).toBeInViewport();
    const copy = row.getByRole("button", { name: `复制任务 ID ${first.id}` });
    const size = width === 360 ? 40 : 32;
    expect(await copy.boundingBox()).toMatchObject({ width: size, height: size });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.getByRole("button", { name: "关闭设置", exact: true })).toBeInViewport();
    await expect(page.getByRole("tablist", { name: "设置分类" }).getByRole("tab")).toHaveText(["模型用量", "Agent", "回收站", "任务执行记录"]);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
