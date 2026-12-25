import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { trackChatFixtureTasks } from "./chat-task.fixture";


async function ensureSessions(page: import("@playwright/test").Page) {
  if (!await page.locator(".session-picker").isVisible()) await page.locator(".session-trigger").click();
}

const trackChatTask = trackChatFixtureTasks();

for (const late of [false, true]) {
  test(`Main follow-ups retain their input position during streaming and reload (late C: ${late})`, async ({ page, request }) => {
    const { id } = await (await request.post("/__test/chat/order")).json();
    const other = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "另一讨论" } })).json();
    await open(page, id);
    if (late) await page.getByRole("button", { name: "与任务看板并排" }).click();
    const a = `order-case:${id}`, b = "change-B", c = "change-C";
    const rows = page.locator(".messages .message .markdown");
    const send = async (text: string) => {
      await page.getByRole("textbox", { name: "输入消息" }).fill(text);
      await page.getByRole("button", { name: "发送消息", exact: true }).click();
      await expect(rows.filter({ hasText: text })).toHaveCount(1);
    };
    const finish = async () => expect(await (await request.post(`/__test/chat/order/${id}/finish`)).json()).toEqual({ finished: true });
    await send(a);
    await expect(rows).toHaveText([a, "answer A"]);
    const firstBubble = await rows.nth(1).elementHandle();
    await send(b);
    if (late) {
      await finish();
      await expect(rows).toHaveText([a, "answer A", b, "answer through B"]);
    }
    await send(c);
    const before = late ? [a, "answer A", b, "answer through B", c] : [a, "answer A", b, c];
    await expect(rows).toHaveText(before);
    expect(await firstBubble!.evaluate(node => node.isConnected)).toBe(true);
    await finish();
    const after = [...before, "answer through C"];
    await expect(rows).toHaveText(after);
    await finish();
    await expect(page.locator(".reply-activity[data-status=running]")).toHaveCount(0);
    await page.reload();
    await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
    await expect(rows).toHaveText(after);
    for (const target of [other.id, id]) {
      await ensureSessions(page);
      await page.locator(`button[data-session-id="${target}"]`).click();
      await expect(rows).toHaveText(target === id ? after : []);
    }
  });
}

test("queued Main input preserves the previous truncation and its reason after reload", async ({ page, request }) => {
  const { id } = await (await request.post("/__test/chat/order")).json();
  await open(page, id);
  const a = `order-case:${id} truncate-case`, b = "change-B";
  const send = async (text: string) => {
    await page.getByRole("textbox", { name: "输入消息" }).fill(text);
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
  };
  const finish = () => request.post(`/__test/chat/order/${id}/finish`);
  const rows = page.locator(".messages .message .markdown");
  const activities = page.locator(".messages .reply-activity");
  try {
    await send(a);
    await expect(rows).toHaveText([a, "answer A"]);
    await send(b);
    await expect(rows).toHaveText([a, "answer A", b]);
    await finish();
    await expect(rows).toHaveText([a, "answer A", b, "answer through B"]);
    await expect(activities.first()).toContainText("回复失败，模型输出被截断");
    await finish();
    await expect(activities.last()).toContainText("回复完成");
    await page.evaluate(() => localStorage.setItem("pidone.language", "en"));
    await page.reload();
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Chat" }).click();
    await expect(activities).toHaveCount(2);
    await expect(activities.first()).toContainText("Reply failed. Model output was cut short.");
    await expect(activities.last()).toContainText("Reply completed");
    await expect(rows).toHaveText([a, "answer A", b, "answer through B"]);
  } finally { await finish(); }
});

test("a partial retry keeps the original text and settles only the combined reply", async ({ page, request }) => {
  const { id } = await (await request.post("/__test/chat/order")).json();
  await open(page, id);
  const a = `order-case:${id} partial-retry`, b = "change-B";
  const send = async (text: string) => {
    await page.getByRole("textbox", { name: "输入消息" }).fill(text);
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
  };
  const finish = () => request.post(`/__test/chat/order/${id}/finish`);
  const rows = page.locator(".messages .message .markdown");
  const activity = page.locator(".messages .reply-activity");
  try {
    await send(a);
    await expect(rows).toHaveText([a, "answer A"]);
    await send(b);
    await expect(rows).toHaveText([a, "answer A", b]);
    await finish();
    await expect(rows).toHaveText([a, "answer A", b, "answer through B"]);
    await expect(activity).toHaveCount(1);
    await expect(activity).toHaveAttribute("data-status", "running");
    await finish();
    await expect(activity).toHaveAttribute("data-status", "completed");
    await page.reload();
    await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
    await expect(rows).toHaveText([a, "answer A", b, "answer through B"]);
    await expect(activity).toHaveCount(1);
    await expect(activity).toHaveAttribute("data-status", "completed");
  } finally { await finish(); }
});

test("a bodyless recovery error keeps its tool log when a queued Main reply succeeds", async ({ page, request }) => {
  const { id } = await (await request.post("/__test/chat/order")).json();
  await open(page, id);
  const input = page.getByRole("textbox", { name: "输入消息" });
  const send = page.getByRole("button", { name: "发送消息", exact: true });
  const finish = () => request.post(`/__test/chat/order/${id}/finish`);
  const failed = page.locator('.messages .reply-activity[data-status="failed"]');
  const done = page.locator('.messages .reply-activity[data-status="completed"]');
  try {
    await input.fill(`order-case:${id} truncate-case recovery-error`);
    await send.click();
    await expect(page.locator(".messages .reply-activity")).toContainText("读取遇到问题");
    await input.fill("change-B");
    await send.click();
    await expect(page.locator(".messages .markdown").last()).toHaveText("change-B");
    await expect.poll(async () => (await (await finish()).json()).finished).toBe(true);
    await expect(failed).toContainText("回复失败，截断后的恢复请求出错");
    await expect(page.locator(".messages .markdown").last()).toHaveText("answer through B");
    await finish();
    await expect(done).toContainText("回复完成");
    await page.evaluate(() => localStorage.setItem("pidone.language", "en"));
    await page.reload();
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Chat" }).click();
    await expect(failed).toContainText("Reply failed during recovery from truncated output.");
    await failed.locator("button").click();
    await expect(failed.locator("ol")).toContainText("Read encountered a problem");
    await done.locator("button").click();
    await expect(done.locator("ol")).toContainText("Reply completed");
    await expect(done.locator("ol")).not.toContainText("Read encountered a problem");
    const history = await request.get(`/api/projects/P-000000000001/sessions/${id}/messages`);
    expect(await history.text()).not.toContain("PRIVATE_RECOVERY_DIAGNOSTIC");
  } finally { await finish(); }
});

test("split words stay intact during streaming, on reconnect and in saved history", async ({ page, request }) => {
  const { id } = await (await request.post("/__test/chat/order")).json();
  await open(page, id);
  await page.getByRole("textbox", { name: "输入消息" }).fill(`order-case:${id} split-case`);
  await page.getByRole("button", { name: "发送消息", exact: true }).click();
  const answer = page.locator(".messages .message.assistant .markdown");
  const expected = "Main / Task / Chat";
  try {
    await expect(answer).toHaveText(expected, { timeout: 5000 });
    await page.reload();
    await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
    await expect(answer).toHaveText(expected);
  } finally {
    await request.post(`/__test/chat/order/${id}/finish`);
  }
  await expect.poll(async () => {
    const rows = await (await request.get(`/api/projects/P-000000000001/sessions/${id}/messages`)).json();
    return rows.filter((row: { role: string }) => row.role === "assistant").map((row: { content: string }) => row.content);
  }).toEqual([expected]);
});

async function open(page: Page, sessionId: string) {
  await page.addInitScript((id) => localStorage.setItem("pidone-ui:P-000000000001", JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), sessionId);
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await expect(page.getByRole("textbox", { name: "输入消息" })).toBeVisible();
}
async function start(page: Page, request: APIRequestContext, id: string) {
  await request.post("/__test/activity/enable", { data: { sessionId: id } });
  await page.getByRole("textbox", { name: "输入消息" }).fill(`fixture:activity:${id}`);
  await page.getByRole("button", { name: "发送消息", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`/__test/activity/${id}`)).json()).ready).toBe(true);
}
async function event(request: APIRequestContext, id: string, kind: string, tool?: string) {
  expect((await request.post(`/__test/activity/${id}`, { data: { kind, tool } })).ok()).toBeTruthy();
}

test("Main activity follows SDK events, preserves scroll and terminal history", async ({ page, request }, testInfo) => {
  const session = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "执行动态验收" } })).json();
  await open(page, session.id);
  await start(page, request, session.id);
  const row = page.locator('.reply-activity[data-status="running"]');
  await expect(row).toContainText("开始处理");
  const slot = row.locator(".reply-activity-slot");
  const before = await slot.innerText();
  await page.waitForTimeout(800);
  expect(await slot.innerText()).toBe(before);
  await row.locator("button").focus();
  await page.keyboard.press("Enter");
  await expect(row.locator("button")).toHaveAttribute("aria-expanded", "true");
  for (let i = 0; i < 12; i++) await event(request, session.id, i % 2 ? "end" : "start");
  const list = row.locator("ol");
  await expect(list.locator("li")).toHaveCount(13);
  await list.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event("scroll")); });
  await event(request, session.id, "start", "read");
  await expect(list.locator("li")).toHaveCount(14);
  expect(await list.evaluate(el => el.scrollTop)).toBeLessThan(8);
  await event(request, session.id, "delta");
  await expect(page.getByText("受控流式正文")).toBeVisible();
  await event(request, session.id, "unrelated");
  await expect(page.getByText("独立消息")).toBeVisible();
  await expect(page.getByText("受控流式正文")).toBeVisible();
  await event(request, session.id, "message_end");
  await expect(page.getByText("受控流式正文")).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath("desktop-running.png") });
  await event(request, session.id, "completed");
  const done = page.locator('.reply-activity[data-status="completed"]');
  await expect(done).toBeVisible();
  await expect(done.locator("button")).toHaveAttribute("aria-expanded", "false");
  await done.locator("button").click();
  await expect(done.locator("ol")).toContainText("运行命令");
  await expect(page.locator("body")).not.toContainText("SECRET_ARGUMENT");
  await expect(page.locator("body")).not.toContainText("SECRET_OUTPUT");
  await page.reload();
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await expect(page.locator('.reply-activity[data-status="completed"]')).toBeVisible();
  await page.evaluate(() => localStorage.setItem("pidone.language", "en"));
  await page.reload();
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Chat" }).click();
  const translated = page.locator('.reply-activity[data-status="completed"]');
  await expect(translated).toContainText("Reply completed");
  await translated.locator("button").click();
  await expect(translated.getByRole("list", { name: "Public activity for this reply" })).toContainText("Command");
});

test("503 uses the same activity row and retains bilingual evidence", async ({ page, request }, testInfo) => {
  const session = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "503 fixture" } })).json();
  await open(page, session.id);
  await start(page, request, session.id);
  const row = page.locator('.reply-activity[data-status="running"]');
  await event(request, session.id, "waiting");
  await expect(row.locator(".reply-activity-slot")).toContainText("模型接口暂不可用（503），等待自动重试");
  await row.locator("button").click();
  await expect(row.locator("ol")).toContainText("模型接口暂不可用（503）");
  await page.screenshot({ path: testInfo.outputPath("503-waiting.png") });
  await event(request, session.id, "recovered");
  await expect(row.locator(".reply-activity-slot")).toContainText("模型接口已恢复，继续执行");
  await event(request, session.id, "completed");
  await page.evaluate(() => localStorage.setItem("pidone.language", "en"));
  await page.reload();
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Chat" }).click();
  const done = page.locator('.reply-activity[data-status="completed"]');
  await done.locator("button").click();
  await expect(done.locator("ol")).toContainText("Model API unavailable (503), waiting to retry automatically");
  await expect(done.locator("ol")).toContainText("Model API recovered, continuing execution");
});

test("narrow TaskLead failure remains isolated from Main and can be reopened", async ({ page, request }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const main = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "隔离 Main" } })).json();
  const { session } = await (await request.post("/__test/chat/task", { data: { status: "paused" } })).json();
  trackChatTask(session.taskId);
  await open(page, session.id);
  await start(page, request, session.id);
  const row = page.locator('.reply-activity[data-status="running"]');
  await event(request, session.id, "waiting");
  await expect(row.locator(".reply-activity-slot")).toContainText("模型接口暂不可用（503），等待自动重试");
  await event(request, session.id, "recovered");
  await expect(row.locator(".reply-activity-slot")).toContainText("模型接口已恢复，继续执行");
  await event(request, session.id, "start", "read");
  await expect(row).toContainText("正在读取");
  await page.screenshot({ path: testInfo.outputPath("narrow-task.png") });
  await event(request, session.id, "failed");
  const failed = page.locator('.reply-activity[data-status="failed"]');
  await expect(failed).toContainText("回复失败");
  await failed.locator("button").click();
  await expect(failed.locator("ol")).toContainText("正在读取");
  await ensureSessions(page);
  await page.getByRole("tab", { name: "Main 讨论", exact: true }).click();
  await page.locator(`button[data-session-id="${main.id}"]`).click();
  await expect(page.locator(".reply-activity")).toHaveCount(0);
  await start(page, request, main.id);
  await event(request, main.id, "waiting");
  await expect(page.locator('.reply-activity[data-status="running"]')).toContainText("模型接口暂不可用（503）");
  await page.getByRole("button", { name: "停止生成", exact: true }).click();
  const stopped = page.locator('.reply-activity[data-status="paused"]');
  await expect(stopped).toContainText("已停止");
  await expect(stopped.locator(".reply-activity-new")).toHaveCount(0);
  await expect.poll(async () => (await (await request.get(`/__test/activity/${main.id}`)).json()).ready).toBe(false);
  // A late callback from an invalidated reply must not revive its activity.
  expect((await request.post(`/__test/activity/${main.id}`, { data: { kind: "recovered" } })).ok()).toBeTruthy();
  await expect(stopped).not.toContainText("模型接口已恢复");
});

test("recovery history distinguishes a capped summary, retry, exhausted budget and a cancelled retry", async ({ page, request }, info) => {
  const setup = await request.post("/__test/recovery/setup");
  expect(setup.ok()).toBeTruthy();
  const { main, task, session, resume, blocked } = await setup.json();
  trackChatTask(task);
  expect(resume).toMatchObject({ calls: 3, segments: ["setup", "history", "generation"], triggers: ["overflow"], status: "completed" });
  expect(blocked).toMatchObject({ calls: 2, segments: ["setup", "history"], triggers: ["overflow"], status: "failed" });
  expect(resume.id).not.toBe(blocked.id);
  await open(page, main);
  const reply = (status: string) => page.locator(`.messages .reply-activity[data-status=${status}]`);
  await expect(reply("completed")).toHaveCount(1);
  await expect(page.locator(".messages")).toContainText("受控续接完成。");
  await reply("completed").locator("button").click();
  await expect(reply("completed").locator("li")).toHaveText([
    "开始处理", "正在压缩上下文", "压缩失败，摘要达到输出上限", "摘要超限后继续生成", "正在回复", "回复完成",
  ]);
  await reply("failed").locator("button").click();
  await expect(reply("failed").locator("li")).toHaveText([
    "开始处理", "正在压缩上下文", "上下文压缩失败", "上下文空间不足，无法生成", "回复失败",
  ]);
  await reply("completed").getByText("压缩失败，摘要达到输出上限").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("main-budget-zh.png") });
  await page.locator("#chat-draft").fill("stop-test");
  await page.locator(".composer button[type=submit]").click();
  await expect(reply("running")).toContainText("模型响应流提前断开");
  await page.locator("[data-composer-stop]").click();
  await reply("paused").locator("button").click();
  await expect(reply("paused").locator("li")).toHaveText(["开始处理", "模型响应流提前断开", "已停止"]);
  await ensureSessions(page);
  await page.locator("#session-tab-task").click();
  await page.locator(`button[data-session-id="${session}"]`).click();
  await expect(reply("completed")).toHaveCount(2);
  await reply("completed").last().locator("button").click();
  await expect(reply("completed").last().locator("li")).toHaveText([
    "开始处理", "正在回复", "正在压缩上下文", "模型响应流提前断开", "正在重试模型请求", "上下文已压缩", "回复完成",
  ]);
  await reply("failed").locator("button").click();
  await expect(reply("failed").locator("li")).toHaveText([
    "开始处理", "模型响应流提前断开", "正在重试模型请求", "模型响应流提前断开", "回复失败",
  ]);
  await reply("failed").locator("li").last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("task-retry-zh.png") });
  await page.evaluate(() => localStorage.setItem("pidone.language", "en"));
  await page.setViewportSize({ width: 375, height: 790 });
  await page.reload();
  await page.locator('.workspace-rail button[aria-label="Chat"]').click();
  await ensureSessions(page);
  await page.locator("#session-tab-task").click();
  await page.locator(`button[data-session-id="${session}"]`).click();
  await expect(reply("completed")).toHaveCount(2);
  await reply("completed").last().locator("button").click();
  await expect(reply("completed").last().locator("li")).toHaveText([
    "Started", "Responding", "Compacting context", "The model response stream ended early",
    "Retrying the model request", "Context compacted", "Reply completed",
  ]);
  await expect(reply("failed")).toContainText("Reply failed");
  await ensureSessions(page);
  await page.locator("#session-tab-main").click();
  await page.locator(`button[data-session-id="${main}"]`).click();
  await reply("paused").locator("button").click();
  await expect(reply("paused").locator("li")).toHaveText(["Started", "The model response stream ended early", "Stopped"]);
  await reply("completed").locator("button").click();
  await expect(reply("completed").locator("li")).toHaveText([
    "Started", "Compacting context", "Compaction failed because the summary reached the output limit",
    "Generation resumed after the summary reached the output limit", "Responding", "Reply completed",
  ]);
  await reply("failed").locator("button").click();
  await expect(reply("failed").locator("li")).toHaveText([
    "Started", "Compacting context", "Context compaction failed", "Not enough context space to generate a reply", "Reply failed",
  ]);
  await reply("completed").getByText(/^Compaction failed because/).evaluate(el => el.scrollIntoView({ block: "start" }));
  await page.screenshot({ path: info.outputPath("main-budget-en-mobile.png") });
  for (const id of [main, session]) {
    const history = await request.get(`/api/projects/P-000000000001/sessions/${id}/messages`);
    expect(history.ok()).toBeTruthy();
    expect(await history.text()).not.toMatch(/PRIVATE_RECOVERY_|recovery:S-|stream disconnected before completion|response\.completed/);
    if (id === main) {
      const rows = await history.json();
      expect(rows).toMatchObject([
        { role: "user", content: "受控示例：摘要超限后还有生成空间" },
        { role: "assistant", content: "受控续接完成。", anchorUserMessageId: rows[0].id },
        { role: "user", content: "受控示例：上下文空间不足" },
        { role: "assistant", content: "", anchorUserMessageId: rows[2].id },
        { role: "user", content: "stop-test" },
        { role: "assistant", content: "", anchorUserMessageId: rows[4].id },
      ]);
    }
  }
});

test("compaction stays on the current reply and preserves completion, failure and stop", async ({ page, request }) => {
  const { id } = (await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "Context" } })).json());
  await open(page, id);
  await start(page, request, id);
  const current = page.locator('.reply-activity[data-status="running"]');
  await event(request, id, "compact");
  await expect(current).toContainText("正在压缩上下文");
  await event(request, id, "compacted");
  await expect(current).toContainText("上下文已压缩");
  await event(request, id, "text");
  await event(request, id, "completed");
  await expect(page.locator('.reply-activity[data-status="completed"]')).toContainText("回复完成");
  await start(page, request, id);
  await event(request, id, "compact");
  await expect(current).toContainText("正在压缩上下文");
  await page.getByRole("button", { name: "停止生成", exact: true }).click();
  await expect(page.locator('.reply-activity[data-status="paused"]')).toContainText("已停止");

  const { session } = await (await request.post("/__test/chat/task", { data: { status: "paused" } })).json();
  trackChatTask(session.taskId);
  await open(page, session.id);
  await start(page, request, session.id);
  await event(request, session.id, "truncated");
  await event(request, session.id, "compact");
  await expect(current).toContainText("正在压缩上下文");
  await event(request, session.id, "compressionFailed");
  await event(request, session.id, "completed");
  const failed = page.locator('.reply-activity[data-status="failed"]');
  await expect(failed).toContainText("回复失败");
  await expect(page.locator(".messages").getByText(/模型回复被截断，上下文压缩失败/)).toBeVisible();
  await page.reload();
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await expect(page.locator(".messages").getByText("受控截断正文")).toBeVisible();
  await expect(page.locator(".messages").getByText(/模型回复被截断，上下文压缩失败/)).toBeVisible();
  await failed.locator("button").click();
  await expect(failed.locator("ol")).toContainText("上下文压缩失败");
  await page.evaluate(() => localStorage.setItem("pidone.language", "en"));
  await page.reload();
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Chat" }).click();
  await expect(page.locator(".messages")).toContainText("The reply was cut short and context compaction failed.");
  await expect(page.locator(".messages")).toContainText("受控截断正文");
  expect(await (await request.get(`/api/projects/P-000000000001/sessions/${session.id}/messages`)).text()).not.toContain("SECRET_SUMMARY");
});
