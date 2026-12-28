import { test, expect } from "@playwright/test";
import type { MemoryEntry, MemoryProposal, MemoryRecords } from "../../src/shared/memory";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";


test("session memory chrome comparison evidence", async ({ page, request }) => {
  const session = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "Chrome evidence" } })).json();
  await request.post("/__test/memory/setup", { data: { sessionId: session.id } });
  await page.addInitScript(id => localStorage.setItem("pidone-ui:P-000000000001", JSON.stringify({ version: 0, state: { sessionId: id, standaloneChat: true } })), session.id);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "会话记忆", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "会话记忆" });
  await expect(dialog.locator(".task-monitor-resources")).toBeVisible();
  const close = dialog.locator(".dialog-close");
  await page.keyboard.press("Tab");
  for (let i = 0; i < 30 && !(await close.evaluate(el => el.matches(":focus-visible"))); i++) await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  const geometry = await dialog.evaluate(el => {
    const box = el.getBoundingClientRect(), title = el.querySelector("h2")!.getBoundingClientRect(), body = el.querySelector<HTMLElement>(".task-monitor-resources")!, close = el.querySelector<HTMLElement>(".dialog-close")!;
    return { titleInset: title.left - box.left, bodyInset: body.getBoundingClientRect().left + parseFloat(getComputedStyle(body).paddingLeft) - box.left, focusOffset: getComputedStyle(close).outlineOffset, focusVisible: close.matches(":focus-visible") };
  });
  const evidence = process.env.PIDONE_RUN_DETAILS_EVIDENCE;
  if (evidence) { await mkdir(evidence, { recursive: true }); await writeFile(join(evidence, "memory-chrome.json"), JSON.stringify(geometry, null, 2)); await page.screenshot({ path: join(evidence, "memory-chrome.png"), animations: "disabled" }); }
});

async function ensureSessions(page: import("@playwright/test").Page) {
  if (!await page.locator(".session-picker").isVisible()) await page.locator(".session-trigger").click();
}

for (const narrow of [false, true]) test(`memory editing and filters (${narrow ? "narrow" : "desktop"})`, async ({ page }) => {
  if (narrow) await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "记忆库" }).click();
  await page.getByRole("button", { name: "新建记忆" }).click();
  await page.getByLabel("标题", { exact: true }).fill(`预览 ${narrow ? "mobile" : "desktop"}`);
  await page.getByRole("textbox", { name: "正文" }).fill("原型 ZIP");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".memory-editor-head [role=status]")).toHaveText("已保存");
  if (narrow) await page.getByRole("button", { name: "返回列表" }).click();
  await page.getByRole("searchbox", { name: "搜索标题或正文" }).fill("原型");
  const entry = page.getByRole("button", { name: `预览 ${narrow ? "mobile" : "desktop"} Fact · Project` });
  await expect(entry).toBeVisible();
  await entry.click();
  await page.getByLabel("标题", { exact: true }).fill("changed draft");
  if (narrow) await page.getByRole("button", { name: "返回列表" }).click();
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("tab", { name: "Worker" }).click();
  if (narrow) await entry.click();
  await expect(page.getByLabel("标题", { exact: true })).toHaveValue("changed draft");
  await page.getByRole("button", { name: "删除", exact: true }).click();
  const decision = page.getByRole("alertdialog");
  await expect(decision).toContainText(`预览 ${narrow ? "mobile" : "desktop"}`);
  await expect(decision).toContainText("不可撤销");
  await decision.getByRole("button", { name: "删除" }).click();
  await expect(page.locator(".settings-toast")).toContainText("已删除");
  await expect(entry).toHaveCount(0);
  await expect(page.getByRole("button", { name: "删除", exact: true })).toBeDisabled();
  await expect(page.locator(".memory-results :focus").or(page.getByRole("searchbox").and(page.locator(":focus")))).toHaveCount(1);
});

for (const narrow of [false, true]) for (const en of [false, true]) test(`proposal decisions and historical snapshot (${narrow ? "narrow" : "desktop"}, ${en ? "en" : "zh"})`, async ({ page, request }) => {
  if (narrow) await page.setViewportSize({ width: 360, height: 800 });
  if (en) await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  const session = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: `记忆提案 ${Date.now()}` } })).json();
  const other = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: `其他会话 ${Date.now()}` } })).json();
  const setup = await (await request.post("/__test/memory/setup", { data: { sessionId: session.id } })).json();
  await page.addInitScript(id => localStorage.setItem("pidone-ui:P-000000000001", JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), session.id);
  await page.goto("/projects/P-000000000001");
  const rail = page.getByRole("navigation", { name: en ? "Workspace navigation" : "工作区导航" });
  await rail.getByRole("button", { name: "Chat" }).click();
  const proposal = page.getByRole("region", { name: en ? "Memory change proposal" : "记忆修改提案" });
  for (const name of en ? ["Confirm change", "Reject"] : ["确认修改", "拒绝"]) {
    const button = proposal.getByRole("button", { name });
    await expect(button).toBeVisible();
    expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(proposal).toContainText("worker · project");
  await expect(proposal).toContainText(en ? "Before" : "修改前");
  await expect(proposal).toContainText("读取时的历史正文");
  await expect(proposal).toContainText(en ? "After" : "修改后");
  await expect(proposal).toContainText("提案修改后的正文");
  await ensureSessions(page);
  await page.locator(`button[data-session-id="${other.id}"]`).click();
  await expect(proposal).toHaveCount(0);
  await ensureSessions(page);
  await page.locator(`button[data-session-id="${session.id}"]`).click();
  await expect(proposal).toContainText("提案修改后的正文");
  await proposal.getByRole("button", { name: en ? "Reject" : "拒绝" }).click();
  await expect(proposal).toHaveCount(0);
  expect((await (await request.get(`/api/projects/P-000000000001/memory/${setup.entry.id}`)).json()).content).toBe("读取时的历史正文");
  expect((await request.post("/__test/memory/propose", { data: { sessionId: session.id, id: setup.entry.id } })).ok()).toBeTruthy();
  await expect(proposal).toContainText("确认后的当前正文");
  await proposal.getByRole("button", { name: en ? "Confirm change" : "确认修改" }).click();
  await expect(proposal).toHaveCount(0);
  expect((await (await request.get(`/api/projects/P-000000000001/memory/${setup.entry.id}`)).json()).content).toBe("确认后的当前正文");

  await rail.getByRole("button", { name: en ? "Task board" : "任务看板" }).click();
  await page.locator(`.task-card[data-task-id="${setup.task.id}"]`).click();
  await page.getByRole("tab", { name: en ? "Team" : "团队" }).click();
  await page.getByRole("button", { name: en ? "Run details" : "运行详情" }).click();
  const detail = page.getByRole("dialog", { name: en ? "Run details" : "运行详情" });
  await detail.getByRole("tab", { name: en ? "Resources used" : "使用的资料" }).click();
  await expect(detail).toContainText(en ? "Some older snapshots" : "部分历史快照只记录了主动读取");
  await expect(detail.locator("summary").filter({ hasText: "已加载偏好" })).toBeVisible();
  await detail.locator("summary").filter({ hasText: setup.entry.title }).click();
  await expect(detail.getByText("读取时的历史正文")).toBeVisible();
  await expect(detail.getByText("确认后的当前正文")).toHaveCount(0);
  const open = detail.getByRole("button", { name: en ? "Open current entry" : "打开当前条目" });
  expect(await open.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await open.click();
  await expect(page.getByLabel(en ? "Title" : "标题", { exact: true })).toHaveValue(setup.entry.title);
  await expect(page.getByRole("textbox", { name: en ? "Content" : "正文" })).toHaveText("确认后的当前正文");
});

for (const narrow of [false, true]) test(`toolbar stays fixed and preserves failed drafts (${narrow ? "360px" : "desktop"})`, async ({ page }) => {
  if (narrow) await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "记忆库" }).click();
  const buttons = ["新建记忆", "保存", "删除"].map(name => page.getByRole("button", { name, exact: true }));
  const positions = async () => Promise.all(buttons.map(async b => { const box = await b.boundingBox(); if (!box) throw new Error("toolbar button missing"); return box; }));
  const initial = await positions();
  expect(initial[0]!.y).toBe(initial[1]!.y);
  expect(initial[1]!.y).toBe(initial[2]!.y);
  await expect(buttons[1]!).toBeDisabled();
  await expect(buttons[2]!).toBeDisabled();
  await page.keyboard.press("Tab");
  await buttons[0]!.focus();
  await expect(page.locator(".memory-tool-slot:has(button[aria-label='新建记忆']) .memory-tip")).toBeVisible();
  await buttons[0]!.click();
  await page.getByLabel("标题", { exact: true }).fill("filter fixture");
  await page.getByRole("textbox", { name: "正文" }).fill("draft retained");
  await page.getByRole("textbox", { name: "正文" }).fill(Array.from({ length: 100 }, (_, i) => `line ${i}`).join("\n"));
  const panel = page.locator(".memory-editor");
  await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await panel.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  const after = await positions();
  for (let i = 0; i < 3; i++) { expect(after[i]!.x).toBe(initial[i]!.x); expect(after[i]!.y).toBe(initial[i]!.y); }
  await page.getByRole("textbox", { name: "正文" }).fill("draft retained");
  // Hovering a neighbor must not add a second hint while a tool has keyboard focus.
  await page.keyboard.press("Tab");
  await buttons[0]!.focus();
  await buttons[1]!.hover();
  await expect(page.locator(".memory-tip:visible")).toHaveText(["新建记忆"]);
  await page.getByLabel("标题", { exact: true }).click();
  await buttons[1]!.hover();
  await expect(page.locator(".memory-tip:visible")).toHaveText(["保存"]);
  await page.route("**/api/projects/P-000000000001/memory", route => route.request().method() === "POST" ? route.fulfill({ status: 400, json: { code: "INVALID_INPUT" } }) : route.continue());
  await buttons[1]!.click();
  await expect(page.getByRole("alert")).toHaveText(/未能保存“filter fixture”/);
  await expect(buttons[1]!).toBeEnabled();
  await expect(page.getByRole("textbox", { name: "正文" })).toHaveText("draft retained");
  await expect(page.locator(".memory-editor-head [role=status]")).toHaveText("未保存");
  await page.unroute("**/api/projects/P-000000000001/memory");
  if (narrow) await page.getByRole("button", { name: "返回列表" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("searchbox", { name: "搜索标题或正文" }).fill("filter");
  await page.getByLabel("类型", { exact: true }).first().selectOption("preference");
  if (narrow) await page.getByRole("button", { name: /filter fixture/ }).click();
  await buttons[1]!.click();
  await expect(page.locator(".memory-editor-head [role=status]")).toHaveText("已保存");
  if (narrow) await page.getByRole("button", { name: "返回列表" }).click();
  await expect(page.getByRole("searchbox", { name: "搜索标题或正文" })).toHaveValue("filter");
  await expect(page.getByLabel("类型", { exact: true }).first()).toHaveValue("preference");
  await buttons[2]!.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "取消" }).click();
  await expect(buttons[2]!).toBeEnabled();
  await buttons[2]!.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(buttons[2]!).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});


test("a lost create or delete receipt can be checked by reading the list without resubmitting", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  const path = "/api/projects/P-000000000001/memory";
  const name = "Lost receipt fixture";
  let created!: MemoryEntry;
  let reads = 0, entryReads = 0, creates = 0, updates = 0, deletes = 0;
  await page.route(url => url.pathname === path, async route => {
    if (route.request().method() === "GET") {
      if (++reads === 2) return route.fulfill({ status: 503 });
      return route.continue();
    }
    creates++;
    const response = await route.fetch({ maxRetries: 0 });
    expect(response.status()).toBe(201);
    created = await response.json();
    await route.abort("failed");
  });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Memory library" }).click();
  const library = page.getByRole("region", { name: "Memory library" });
  const alert = library.getByRole("alert");
  const save = library.getByRole("button", { name: "Save", exact: true });
  const refresh = library.getByRole("button", { name: "Refresh memory list" });
  const title = library.getByLabel("Title", { exact: true });
  const body = library.getByRole("textbox", { name: "Content" });
  await expect.poll(() => reads).toBe(1);
  await library.getByRole("button", { name: "New memory" }).click();
  await title.fill(name);
  await body.fill("Keep this draft even if the server wrote it.");
  await save.press("Enter");
  await expect(alert).toHaveText(`Could not confirm that “${name}” was saved. Refresh the list and check the entries and filters before deciding whether to save again.`);
  await expect(save).toBeFocused();
  await expect(save).toBeDisabled();
  await save.press("Enter");
  await expect(body).toHaveText("Keep this draft even if the server wrote it.");
  await expect(library.locator(".memory-editor-head [role=status]")).toHaveText("Result unconfirmed");
  await library.getByRole("button", { name: "Back to list" }).click();
  await expect(alert).toBeVisible();
  expect(creates).toBe(1);
  expect(reads).toBe(1);
  await refresh.press("Enter");
  await expect(library.getByText("Could not read memories.")).toBeVisible();
  await expect(refresh).toBeFocused();
  await expect(save).toBeDisabled();
  await expect(library.getByRole("button", { name: "Retry" })).toHaveCount(0);
  expect(reads).toBe(2);
  await refresh.press("Enter");
  const serverRow = library.locator(`[data-memory-entry="${created.id}"]`);
  await expect(serverRow).toBeVisible();
  await expect(refresh).toBeFocused();
  expect(reads).toBe(3);
  expect(creates).toBe(1);
  const draft = library.getByRole("button", { name: `${name} Result unconfirmed` });
  await draft.click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue(name);
  await expect(body).toHaveText(created.content);
  await library.getByRole("button", { name: "Back to list" }).click();
  page.once("dialog", dialog => dialog.accept());
  await serverRow.click();
  await expect(title).toHaveValue(name);
  await expect(alert).toHaveCount(0);
  await page.route(url => url.pathname === `${path}/${created.id}`, async route => {
    if (route.request().method() === "GET") { entryReads++; return route.continue(); }
    const updating = route.request().method() === "PUT";
    if (updating) updates++;
    else deletes++;
    const response = await route.fetch({ maxRetries: 0 });
    expect(response.status()).toBe(updating ? 200 : 204);
    // An unusable success body is also not a confirmation.
    await route.fulfill(updating ? { status: 200, json: {} } : { status: 503 });
  });
  await body.fill("Updated content to verify from the existing entry");
  await save.press("Enter");
  await expect(alert).toContainText("was saved");
  await refresh.press("Enter");
  await expect(serverRow).toBeVisible();
  await expect(save).toBeEnabled();
  page.once("dialog", dialog => dialog.accept());
  await serverRow.click();
  await expect(alert).toHaveCount(0);
  await expect(body).toHaveText("Updated content to verify from the existing entry");
  expect(entryReads).toBe(1);
  expect(updates).toBe(1);
  const remove = library.getByRole("button", { name: "Delete", exact: true });
  await remove.press("Enter");
  const decision = page.getByRole("alertdialog");
  await expect(decision).toContainText(`Delete “${name}”? This cannot be undone.`);
  await decision.getByRole("button", { name: "Delete" }).click();
  await expect(alert).toContainText(`Could not confirm that “${name}” was deleted.`);
  await expect(library.locator(".memory-editor-head [role=status]")).toHaveText("Result unconfirmed");
  await expect(remove).toBeFocused();
  await expect(remove).toBeDisabled();
  await remove.press("Enter");
  await refresh.press("Enter");
  await expect(serverRow).toHaveCount(0);
  await expect(refresh).toBeFocused();
  await expect(alert).toHaveCount(1);
  expect(reads).toBe(5);
  expect(deletes).toBe(1);
  expect(creates).toBe(1);
  expect((await request.get(`${path}/${created.id}`)).status()).toBe(404);
});

test("saving locks the draft until the request completes", async ({ page }) => {
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "记忆库" }).click();
  await page.getByRole("button", { name: "新建记忆" }).click();
  const title = page.getByLabel("标题", { exact: true });
  const body = page.getByRole("textbox", { name: "正文" });
  await title.fill("pending save");
  await body.fill("original draft");
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const requested = new Promise<void>(resolve => { started = resolve; });
  await page.route("**/api/projects/P-000000000001/memory", async route => {
    if (route.request().method() !== "POST") return route.continue();
    started(); await waiting; await route.continue();
  });
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await requested;
  await expect(title).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Worker" })).toBeDisabled();
  await expect(body).toHaveAttribute("contenteditable", "false");
  release();
  await expect(page.locator(".memory-editor-head [role=status]")).toHaveText("已保存");
  await expect(title).toBeEnabled();
  await expect(body).toHaveText("original draft");
});

test("a slow memory selection cannot retarget an open delete confirmation", async ({ page, request }) => {
  const path = "/api/projects/P-000000000001/memory";
  const add = async (title: string) => {
    const response = await request.post(path, { data: { title, role: "main", scope: "project", type: "fact", content: title } });
    expect(response.ok()).toBe(true);
    return await response.json() as MemoryEntry;
  };
  const a = await add("Selected A"), b = await add("Pending B");
  const deleted: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let held = false;
  await page.route(`**${path}/*`, async route => {
    const req = route.request();
    if (req.method() === "DELETE") deleted.push(new URL(req.url()).pathname);
    if (req.method() !== "GET" || !req.url().endsWith("/" + b.id)) return route.continue();
    const response = await route.fetch();
    held = true;
    await pending;
    await route.fulfill({ response }).catch(() => {}); // The selection may already be aborted.
  });
  try {
    await page.goto("/projects/P-000000000001");
    await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "记忆库" }).click();
    const library = page.getByRole("region", { name: "记忆库" });
    await library.locator(`[data-memory-entry="${a.id}"]`).click();
    await expect(library.getByLabel("标题", { exact: true })).toHaveValue(a.title);
    await library.locator(`[data-memory-entry="${b.id}"]`).click();
    await expect.poll(() => held).toBe(true);
    await library.getByRole("button", { name: "删除", exact: true }).click();
    const dialog = library.getByRole("alertdialog");
    await expect(dialog).toContainText(a.title);
    release();
    await expect(library.locator(`[data-memory-entry="${b.id}"]`)).not.toHaveAttribute("aria-busy", "true");
    await expect(dialog).toContainText(a.title);
    await dialog.getByRole("button", { name: "删除", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(deleted).toEqual([`${path}/${a.id}`]);
    expect((await request.get(`${path}/${a.id}`)).status()).toBe(404);
    expect((await request.get(`${path}/${b.id}`)).ok()).toBe(true);
  } finally {
    release();
    for (const entry of [a, b]) await request.delete(`${path}/${entry.id}`, { data: { expectedVersion: entry.version } });
  }
});

test("the memory library discards late reads in favor of the newest selection, editor input, or role", async ({ page, request }) => {
  const path = "/api/projects/P-000000000001/memory";
  const add = async (title: string) => {
    const response = await request.post(path, { data: { title, role: "main", scope: "project", type: "fact", content: `${title} original` } });
    expect(response.ok()).toBe(true);
    return await response.json() as MemoryEntry;
  };
  const [a, b] = await Promise.all([add("race A"), add("race B")]);
  let finish: (() => Promise<void>) | null = null;
  await page.route(`**${path}/${a.id}`, async route => {
    await new Promise<void>(resolve => {
      finish = async () => {
        await route.fulfill({ json: a }).catch(() => {});
        resolve();
      };
    });
  });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "记忆库" }).click();
  const library = page.getByRole("region", { name: "记忆库" });
  const button = library.getByRole("button", { name: /race A/ });
  const title = library.getByLabel("标题", { exact: true });
  const body = library.getByRole("textbox", { name: "正文" });
  const holdOld = async () => {
    finish = null;
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect.poll(() => !!finish).toBe(true);
  };
  const deliverOld = async () => { await finish!(); };
  await holdOld();
  await library.getByRole("button", { name: /race B/ }).click();
  await expect(title).toHaveValue(b.title);
  await deliverOld();
  await expect(title).toHaveValue(b.title);
  await expect(library.getByText(/自动发给所选模型/).filter({ visible: true })).toHaveCount(1);
  await holdOld();
  await body.fill("newer typed input");
  await deliverOld();
  await expect(title).toHaveValue(b.title);
  await expect(body).toHaveText("newer typed input");
  page.once("dialog", dialog => dialog.accept());
  await holdOld();
  page.once("dialog", dialog => dialog.accept());
  await library.getByRole("button", { name: "新建记忆" }).click();
  await title.fill("newer draft");
  await deliverOld();
  await expect(title).toHaveValue("newer draft");
  page.once("dialog", dialog => dialog.accept());
  await holdOld();
  page.once("dialog", dialog => dialog.accept());
  await library.getByRole("tab", { name: "TaskLead" }).click();
  await deliverOld();
  await expect(library.getByRole("tab", { name: "TaskLead" })).toHaveAttribute("aria-selected", "true");
  await expect(title).toHaveCount(0);
  await expect(library.getByText("此角色还没有记忆")).toBeVisible();
  await library.getByRole("tab", { name: "Main" }).click();
  await expect(button).toBeVisible();
  await page.unroute(`**${path}/${a.id}`);
  await Promise.all([a, b].map(entry => request.delete(`${path}/${entry.id}`, { data: { expectedVersion: entry.version } })));
});

test("memory list and entry errors can be retried without replacing the current draft", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const path = "/api/projects/P-000000000001/memory";
  const response = await request.post(path, { data: { title: "retry-source", role: "main", scope: "project", type: "fact", content: "confirmed body" } });
  expect(response.ok()).toBe(true);
  const entry: MemoryEntry = await response.json();
  let listAttempts = 0, entryAttempts = 0;
  await page.route(url => url.pathname === path, route => {
    if (route.request().method() === "GET" && ++listAttempts === 1) return route.fulfill({ status: 500, json: { message: "list failure" } });
    return route.continue();
  });
  await page.route(`**${path}/${entry.id}`, route => {
    if (route.request().method() === "GET" && ++entryAttempts === 1) return route.fulfill({ status: 500, json: { message: "entry failure" } });
    return route.continue();
  });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "记忆库" }).click();
  const library = page.getByRole("region", { name: "记忆库" });
  await expect(library.getByRole("alert")).toHaveText("无法读取记忆列表。");
  await expect(library.getByText(/还没有记忆|没有匹配的记忆/)).toHaveCount(0);
  await library.getByRole("button", { name: "重试" }).click();
  const row = library.getByRole("button", { name: /retry-source/ });
  await expect(row).toBeVisible();
  const search = library.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("matches nothing 3f29");
  await expect(library.getByText("没有匹配的记忆")).toBeVisible();
  await search.fill("");
  await library.getByRole("button", { name: "新建记忆" }).click();
  await expect(library.getByText(/自动发给所选模型/).filter({ visible: true })).toHaveCount(1);
  await expect(library.getByText(/全局记忆跨项目共享/).filter({ visible: true })).toHaveCount(1);
  await library.getByLabel("标题", { exact: true }).fill("retained draft title");
  await library.getByRole("button", { name: "返回列表" }).click();
  const draft = library.getByRole("button", { name: /retained draft title/ });
  await expect(draft).toBeFocused();
  page.once("dialog", dialog => dialog.accept());
  await row.click();
  await expect(library.getByRole("alert")).toContainText("retry-source");
  await expect(draft).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await library.getByRole("button", { name: "重试" }).click();
  await expect(library.getByLabel("标题", { exact: true })).toBeFocused();
  await expect(library.getByRole("textbox", { name: "正文" })).toHaveText("confirmed body");
  await expect(library.getByRole("alert")).toHaveCount(0);
  expect(entryAttempts).toBe(2);
  await request.delete(`${path}/${entry.id}`, { data: { expectedVersion: entry.version } });
});

test("a delayed rejected proposal decision stays on its card and returns focus on removal", async ({ page, request }) => {
  const path = "/api/projects/P-000000000001";
  const session = await (await request.post(`${path}/sessions`, { data: { name: "Multiple proposal decisions" } })).json();
  const otherSession = await (await request.post(`${path}/sessions`, { data: { name: "Other proposals session" } })).json();
  const setup = await (await request.post("/__test/memory/setup", { data: { sessionId: session.id } })).json();
  const separate = await (await request.post(`${path}/memory`, { data: { title: "Separate pending proposal", role: "worker", scope: "project", type: "fact", content: "independent proposal" } })).json();
  const other = await (await request.post("/__test/memory/propose", { data: { sessionId: session.id, id: separate.id } })).json() as MemoryProposal;
  let writes = 0;
  let fail!: () => void;
  let settle!: () => void;
  const failed = new Promise<void>(resolve => { fail = resolve; });
  const settled = new Promise<void>(resolve => { settle = resolve; });
  const decision = `**${path}/sessions/${session.id}/memory-proposals/${setup.proposal.id}/decision`;
  await page.route(decision, async route => {
    if (++writes === 1) {
      await failed;
      return route.fulfill({ status: 409, json: { message: "Controlled card rejection" } });
    }
    await settled;
    await route.continue();
  });
  await page.addInitScript(id => localStorage.setItem("pidone-ui:P-000000000001", JSON.stringify({ state: { sessionId: id, standaloneChat: true }, version: 0 })), session.id);
  await page.goto("/projects/P-000000000001");
  const first = page.locator(`[data-memory-proposal="${setup.proposal.id}"]`);
  const second = page.locator(`[data-memory-proposal="${other.id}"]`);
  const reject = first.getByRole("button", { name: "拒绝" });
  await reject.press("Enter");
  await expect(reject).toBeDisabled();
  await expect(reject).toBeFocused();
  await expect(second.getByRole("button", { name: "拒绝" })).toBeEnabled();
  await reject.press("Enter");
  await expect.poll(() => writes).toBe(1);
  await ensureSessions(page);
  await page.locator(`button[data-session-id="${otherSession.id}"]`).click();
  await expect(first).toHaveCount(0);
  await ensureSessions(page);
  await page.locator(`button[data-session-id="${session.id}"]`).click();
  await expect(reject).toBeDisabled();
  await reject.press("Enter");
  fail();
  await expect(first.getByRole("alert")).toContainText("Controlled card rejection");
  expect(writes).toBe(1);
  await expect(second.getByRole("alert")).toHaveCount(0);
  await reject.press("Enter");
  await expect.poll(() => writes).toBe(2);
  settle();
  await expect(first).toHaveCount(0);
  const otherReject = second.getByRole("button", { name: "拒绝" });
  await expect(second.getByRole("button", { name: "确认修改" })).toBeFocused();
  await otherReject.press("Enter");
  await expect(second).toHaveCount(0);
  await expect(page.locator("#chat-draft")).toBeFocused();
  expect((await (await request.get(`${path}/memory/${setup.entry.id}`)).json()).content).toBe("读取时的历史正文");
  await request.delete(`${path}/memory/${separate.id}`, { data: { expectedVersion: separate.version } });
});

for (const en of [true, false])
  test(`session memory is scoped, read-only and keyboard accessible (${en ? "320px dock" : "360px"})`, async ({
    page,
    request,
  }) => {
    const api = "/api/projects/P-000000000001";
    const session = await (await request.post(api + "/sessions", { data: { name: "Main " + Date.now() } })).json();
    const other = await (await request.post(api + "/sessions", { data: { name: "Other Main" } })).json();
    await request.post("/__test/memory/setup", { data: { sessionId: session.id } });
    const path = api + "/sessions/" + session.id + "/memory";
    let requests = 0;
    page.on("request", (r) => {
      if (r.url().endsWith(path)) requests++;
    });
    if (!en) await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript(
      ({ en, id }) => {
        if (en) localStorage.setItem("pidone.language", "en");
        localStorage.setItem(
          "pidone-ui:P-000000000001",
          JSON.stringify({
            version: 0,
            state: {
              sessionId: id,
              sidebarWidth: 320,
              splitWork: en ? "board" : null,
              standaloneChat: !en,
            },
          }),
        );
      },
      { en, id: session.id },
    );
    await page.goto("/projects/P-000000000001");
    const title = en ? "Session memory" : "会话记忆";
    const entry = page.getByRole("button", { name: title, exact: true });
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    const editor = page.locator("#chat-draft");
    await editor.fill("保留我的草稿");
    await entry.focus();
    expect(requests).toBe(0);
    expect(await page.locator(".deck-head").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await entry.press("Enter");
    await expect(dialog.getByText(en ? "Index visible" : "索引可见", { exact: true })).toBeVisible();
    await expect(dialog).not.toContainText(en ? "Some older snapshots" : "部分历史快照");
    await expect(dialog.locator("summary").filter({ hasText: session.name })).toContainText(
      en ? "Loaded automatically" : "自动加载",
    );
    await expect(dialog.locator("summary").filter({ hasText: en ? "Read on demand" : "主动读取" })).toHaveCount(1);
    await dialog.locator("summary").filter({ hasText: session.name }).click();
    await expect(dialog.getByText("偏好历史正文")).toBeVisible();
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(entry).toBeFocused();
    await expect(editor).toHaveText("保留我的草稿");
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**" + path, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });
    const pending = page.waitForRequest((r) => r.url().endsWith(path));
    await entry.click();
    await pending;
    await page.keyboard.press("Escape");
    await ensureSessions(page);
    await page.locator(`button[data-session-id="${other.id}"]`).click();
    release();
    await entry.click();
    await expect(dialog).toContainText(en ? "No automatic load records" : "没有自动加载记录");
    await expect(dialog).not.toContainText(session.name);
    await expect(dialog).not.toContainText("偏好历史正文");
  });

for (const target of ["Main", "Task"] as const) {
  test(`${target} preserves the open snapshot across a failed memory refresh and recovery`, async ({ page, request }) => {
    const main = target === "Main";
    const api = "/api/projects/P-000000000001";
    const session = await (await request.post(api + "/sessions", { data: { name: "Refresh test" } })).json();
    const { task } = await (await request.post("/__test/memory/setup", { data: { sessionId: session.id } })).json();
    const path = main ? api + "/sessions/" + session.id + "/memory" : api + "/tasks/" + task.id + "/memory?view=records";
    const data: MemoryRecords = await (await request.get(path)).json();
    const snapshot = data.records.find(row => row.source === "automatic");
    if (snapshot?.source !== "automatic") throw new Error("Missing automatic snapshot");
    snapshot.entry.content = "Reading position\n".repeat(60);
    let requests = 0;
    await page.route(url => url.pathname + url.search === path, route => {
      if (++requests === 2) return route.fulfill({ status: 500, body: "refresh failed" });
      return route.fulfill({ json: data });
    });
    if (main) {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.addInitScript(id => {
        localStorage.setItem("pidone.language", "en");
        localStorage.setItem("pidone-ui:P-000000000001", JSON.stringify({ version: 0, state: { sessionId: id, standaloneChat: true } }));
      }, session.id);
    }
    await page.goto("/projects/P-000000000001");
    const name = main ? "Session memory" : "运行详情";
    if (!main) {
      await page.locator(`.task-card[data-task-id="${task.id}"]`).click();
      await page.getByRole("tab", { name: "团队" }).click();
    }
    await page.getByRole("button", { name, exact: true }).click();
    const dialog = page.getByRole("dialog", { name, exact: true });
    if (!main) await dialog.getByRole("tab", { name: "使用的资料" }).click();
    const row = dialog.locator("details").filter({ hasText: "Reading position" });
    await row.locator("summary").click();
    const body = row.locator("pre");
    await expect(body).toBeVisible();
    const scroll = dialog.locator(".task-monitor-scroll");
    await scroll.evaluate((el, offset) => { el.scrollTop = offset; }, main ? 300 : 25);
    const start = await body.evaluate(el => el.getBoundingClientRect().top);
    const alert = dialog.getByRole("alert");
    await expect(alert).toBeVisible();
    expect(await body.isVisible()).toBe(true);
    await expect(alert).toContainText(main ? "Refresh failed" : "刷新失败");
    expect(await body.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(start, 0);
    const retry = alert.getByRole("button", { name: main ? "Retry" : "重试" });
    await expect(retry).toBeEnabled();
    // Main recovers on the next poll. Task exercises an explicit retry.
    if (!main) await retry.click();
    await expect(alert).toHaveCount(0);
    await expect(body).toBeVisible();
    expect(await body.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(start, 0);
    expect(requests).toBeGreaterThanOrEqual(3);
  });
}

test("a late memory request cannot cross projects with identical Main session IDs", async ({ page, request }) => {
  const session = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "Memory project A" } })).json();
  await request.post("/__test/memory/setup", { data: { sessionId: session.id } });
  const { paths } = await (await request.post("/__test/multi-project/repositories")).json();
  const { id } = await (await request.post("/api/projects", { data: { path: paths[0] } })).json();
  await request.post("/__test/multi-project/session", { data: { projectId: id, sessionId: session.id } });
  await page.addInitScript(({ id, sessionId }) => {
    for (const project of ["P-000000000001", id])
      localStorage.setItem("pidone-ui:" + project, JSON.stringify({ version: 0, state: { sessionId, standaloneChat: true } }));
  }, { id, sessionId: session.id });
  const path = "/api/projects/P-000000000001/sessions/" + session.id + "/memory";
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**" + path, async route => {
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto("/projects/P-000000000001");
  const pending = page.waitForRequest(r => r.url().endsWith(path));
  const entry = page.getByRole("button", { name: "会话记忆", exact: true });
  await entry.click();
  await pending;
  await page.goto("/projects/" + id);
  release();
  await entry.click();
  const dialog = page.getByRole("dialog", { name: "会话记忆" });
  await expect(dialog).toContainText("没有自动加载记录");
  await expect(dialog).not.toContainText("偏好历史正文");
});
