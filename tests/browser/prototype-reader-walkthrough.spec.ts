import { expect, test, type APIRequestContext, type Browser, type Locator, type Page, type Request, type TestInfo } from "@playwright/test";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PrototypeReference } from "../../src/shared/prototype";

const project = "/projects/P-000000000001";
const api = "/api/projects/P-000000000001";
const endpoint = "/__test/prototype-reader/preview";
const reviewApi = `${api}/prototypes/reviews`;

type SeededProposal = { proposalId: string; title: string; prototypes: PrototypeReference[] };
type ProposalSeed = {
  session: { id: string };
  pending: SeededProposal;
  history: SeededProposal;
  rejected: { sessionId: string; proposalId: string; title: string };
};

async function proposalSeed(request: APIRequestContext) {
  const response = await request.get(endpoint);
  expect(response.ok()).toBeTruthy();
  return { origin: new URL(response.url()).origin, fixture: await response.json() as ProposalSeed };
}

async function openProposal(page: Page, proposal: Pick<SeededProposal, "proposalId" | "title">, label = "查看提案") {
  const card = page.locator(`.question-card.goal-question[data-proposal-id="${proposal.proposalId}"]`);
  await card.getByRole("button", { name: label, exact: true }).click();
  return page.getByRole("dialog", { name: proposal.title });
}

async function selectPrototype(dialog: Locator, index: number) {
  const row = dialog.locator(".proposal-prototype-button").nth(index);
  if (!(await row.isVisible())) await dialog.locator("[data-change-directory-toggle]").click();
  await row.click();
  return dialog.locator(".prototype-attachment");
}

async function exportEvidence(info: TestInfo, files: string[]) {
  const output = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
  if (!output) return;
  await mkdir(output, { recursive: true });
  await Promise.all(files.map(file => copyFile(info.outputPath(file), join(output, file))));
}
test.skip(process.env.PIDONE_PROTOTYPE_READER_PREVIEW !== "1", "Requires the isolated prototype reader preview seed");

function observeMutations(page: Page) {
  const writes: string[] = [];
  page.on("request", request => {
    if (request.url().includes(api) && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) writes.push(request.url());
  });
  return writes;
}

async function measureBar(bar: Locator) {
  return bar.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    const centerY = (rect: DOMRect) => rect.y + rect.height / 2;
    const controls = Array.from(node.querySelectorAll<HTMLElement>("button[aria-label], a[aria-label], select"))
      .filter(control => !!control.getClientRects().length)
      .map(control => {
        const rect = control.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(control);
        const mark = control.querySelector("svg")?.getBoundingClientRect() ?? range.getBoundingClientRect();
        return { label: control.getAttribute("aria-label"), width: rect.width, height: rect.height,
          left: rect.left, right: rect.right, centerError: centerY(rect) - centerY(bounds),
          markCenterError: mark.height ? centerY(mark) - centerY(bounds) : null };
      });
    return { height: bounds.height, left: bounds.left, right: bounds.right, controls, width: innerWidth,
      documentWidth: document.documentElement.scrollWidth };
  });
}

async function assertTaskToolbar(detail: Locator, bar: Locator, sameRow: boolean) {
  const tabs = (await detail.getByRole("tablist").boundingBox())!;
  const tools = (await bar.boundingBox())!;
  if (sameRow) {
    expect(Math.abs(tools.y + tools.height / 2 - tabs.y - tabs.height / 2)).toBeLessThan(1);
    expect(tools.x).toBeGreaterThan(tabs.x + tabs.width);
  } else expect(tools.y).toBeGreaterThanOrEqual(tabs.y + tabs.height);
}

const actionHint = (page: Page) => page.locator(".positioned-tool-hint:visible");

async function pointerHint(control: Locator, label: string) {
  const hint = actionHint(control.page());
  await expect(hint).toHaveCount(0);
  await expect(control).not.toHaveAttribute("title");
  await control.hover();
  await expect(hint).toHaveCount(1);
  await expect(hint).toHaveText(label);
  await expect(hint).toHaveCSS("opacity", "1");
  await expect(control).toHaveAttribute("data-hover-intent", "pointer");
}

function assertBar(metrics: Awaited<ReturnType<typeof measureBar>>, height: number, minTarget: number) {
  expect(metrics.height).toBe(height);
  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.width);
  let right = metrics.left;
  for (const control of metrics.controls) {
    expect(control.left).toBeGreaterThanOrEqual(right - 1);
    expect(control.right, JSON.stringify(metrics)).toBeLessThanOrEqual(metrics.right + 1);
    expect(control.height).toBeGreaterThanOrEqual(minTarget);
    expect(control.width).toBeGreaterThanOrEqual(minTarget);
    expect(Math.abs(control.centerError)).toBeLessThan(1.5);
    if (control.markCenterError !== null) expect(Math.abs(control.markCenterError)).toBeLessThan(2);
    right = control.right;
  }
}

for (const language of ["zh", "en"]) test(`seeded task materials, desktop ${language}`, async ({ page, request }, info) => {
  const response = await request.get("/__test/prototype-reader/preview");
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  const zh = language === "zh";
  if (!zh) await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${project}?task=${fixture.task.id}`);
  const detail = page.getByRole("dialog", { name: zh ? "Task 详情" : "Task details" });
  await detail.locator(".task-material-row-prototype .task-material-button").first().click();
  const attachment = detail.locator(".prototype-attachment");
  await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
  const frame = attachment.frameLocator("iframe");
  const writes = observeMutations(page);
  await frame.locator("#reader-input").fill("走查中的未提交输入");
  await frame.locator("#reader-toggle").click();
  await expect(frame.locator("#reader-view")).toHaveAttribute("data-view", "details");
  await page.mouse.move(0, 0);
  const bar = attachment.locator(".prototype-detail-bar");
  await assertTaskToolbar(detail, bar, true);
  await page.setViewportSize({ width: 800, height: 900 });
  await assertTaskToolbar(detail, bar, false);
  await expect(detail.locator(".task-content-panel")).toBeVisible();
  await expect(frame.locator("#reader-input")).toHaveValue("走查中的未提交输入");
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertTaskToolbar(detail, bar, true);
  const tools = await measureBar(bar);
  assertBar(tools, 38, 32);
  expect(tools.controls.map(control => control.label)).toEqual(zh
    ? ["渲染效果", "只读源码", "内容比例", "刷新", "更多", "在新窗口打开", "放大阅读"]
    : ["Preview", "Read-only source", "Content zoom", "Refresh", "More", "Open in new window", "Expand reader"]);
  const modeGap = tools.controls[2]!.left - tools.controls[1]!.right;
  expect(modeGap).toBeGreaterThan(150);
  await page.screenshot({ path: info.outputPath("task-prototype-toolbar.png") });
  await pointerHint(attachment.getByRole("button", { name: zh ? "内容比例" : "Content zoom" }), zh ? "内容比例" : "Content zoom");
  await attachment.getByRole("button", { name: zh ? "只读源码" : "Read-only source" }).click();
  await attachment.getByRole("button", { name: "style.css" }).click();
  const pre = attachment.locator("pre");
  await expect(pre).toContainText("reader-section-120");
  const runLabel = zh ? "在新窗口运行原型" : "Run prototype in new window";
  await pointerHint(attachment.getByRole("link", { name: runLabel }), runLabel);
  const originalSize = await pre.evaluate(node => getComputedStyle(node).fontSize);
  const zoom = attachment.getByRole("button", { name: zh ? "内容比例" : "Content zoom" });
  await zoom.click();
  await attachment.getByRole("button", { name: "125%", exact: true }).click();
  await pre.evaluate(node => { node.scrollTop = 1900; });
  const tab = detail.getByRole("tab", { name: zh ? "任务" : "Task", exact: true });
  await tab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(detail.getByRole("tab", { name: zh ? "团队" : "Team", exact: true })).toBeFocused();
  expect((await detail.boundingBox())!.width).toBe(520);
  await expect(bar).toBeHidden();
  await page.keyboard.press("Home");
  await expect(tab).toBeFocused();
  await assertTaskToolbar(detail, bar, true);
  await expect(pre).toContainText("reader-section-120");
  await expect(zoom).toHaveText("125%");
  expect(await pre.evaluate(node => node.scrollTop)).toBe(1900);
  await attachment.getByRole("button", { name: zh ? "渲染效果" : "Preview", exact: true }).click();
  await expect(frame.locator("#reader-input")).toHaveValue("走查中的未提交输入");
  await attachment.getByRole("button", { name: zh ? "刷新" : "Refresh", exact: true }).click();
  await expect(attachment.locator("iframe")).toHaveAttribute("src", /reload=1/);
  await expect(frame.locator("#reader-input")).toHaveValue("");
  await attachment.getByRole("button", { name: zh ? "只读源码" : "Read-only source" }).click();
  await expect(pre).toContainText("reader-section-120");
  await pre.evaluate(node => { node.scrollTop = 1900; });
  await attachment.locator("[data-reader-expand]").click();
  const modal = page.locator(".task-material-reader:modal");
  await expect(modal).toBeVisible();
  const modalTools = await measureBar(modal.locator(".prototype-detail-bar"));
  assertBar(modalTools, 38, 32);
  await expect(pre).toHaveCSS("font-size", originalSize);
  await expect(pre.locator("code")).toHaveCSS("zoom", "1.25");
  expect(await pre.evaluate(node => node.scrollTop)).toBe(1900);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: info.outputPath("task-source-centered.png") });
  await modal.getByRole("combobox", { name: zh ? "阅读资料" : "Reading material" }).selectOption("change");
  const file = modal.locator("button[data-change-file-path='notes/long-body.md']");
  await file.click();
  const body = detail.locator("[data-change-reader-body]");
  const markdown = body.locator(".proposal-markdown");
  await expect(markdown).toContainText("WORKTREE-LONG-MARKDOWN");
  await expect(modal.locator("[data-reader-external]")).toHaveCount(0);
  const changeTools = await measureBar(modal.locator(".change-reader-head"));
  assertBar(changeTools, 38, 32);
  const fileMetrics = await file.evaluate(node => {
    const row = node.getBoundingClientRect(), icon = node.querySelector("svg")!.getBoundingClientRect();
    return { height: row.height, centerError: icon.y + icon.height / 2 - row.y - row.height / 2 };
  });
  expect(fileMetrics.height).toBe(26);
  expect(Math.abs(fileMetrics.centerError)).toBeLessThan(1);
  const textSize = await markdown.evaluate(node => getComputedStyle(node).fontSize);
  expect(parseFloat(textSize)).toBeGreaterThanOrEqual(14);
  const chapters = modal.getByRole("button", { name: zh ? "章节目录" : "Chapters" });
  await chapters.click();
  const chapterMenu = modal.locator(".change-reader-chapters:popover-open");
  await expect(chapterMenu).toBeVisible();
  const chapterHeights = await chapterMenu.getByRole("button").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
  expect(chapterHeights).toEqual(chapterHeights.map(() => 28));
  await page.screenshot({ path: info.outputPath("task-openspec-chapters.png") });
  await page.keyboard.press("Escape");
  await expect(chapters).toBeFocused();
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(detail.locator("[data-reader-expand]")).toBeFocused();
  const rail = detail.locator(".task-content-panel");
  const changeRow = rail.locator("[data-material-change]");
  await expect(changeRow).toHaveAttribute("aria-current", "true");
  await page.setViewportSize({ width: 1440, height: 720 });
  const scrollTop = (node: Element) => node.scrollTop;
  await body.evaluate(node => { node.scrollTop = 720; });
  const prior = await body.evaluate(scrollTop);
  expect(prior).toBeGreaterThan(700);
  await rail.evaluate(node => { node.scrollTop = 170; });
  expect(await rail.evaluate(scrollTop)).toBeGreaterThan(80);
  expect(await body.evaluate(scrollTop)).toBe(prior);
  const sourceScroll = await rail.evaluate(scrollTop);
  await tab.press("End");
  await expect(detail.getByRole("tab", { name: zh ? "验收" : "Review", exact: true })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tab).toBeFocused();
  await expect(body).toContainText("WORKTREE-LONG-MARKDOWN");
  await expect(changeRow).toHaveAttribute("aria-current", "true");
  expect(await rail.evaluate(scrollTop)).toBe(sourceScroll);
  await expect.poll(() => body.evaluate(scrollTop)).toBe(prior);
  await writeFile(info.outputPath("task-reader-measurements.json"), JSON.stringify({ language, tools, modalTools, changeTools, fileMetrics, chapterHeights, textSize, originalSize }, null, 2));
  expect(writes).toEqual([]);
});

test("seeded task long title and both opening actions at 360px and 390px touch sizes", async ({ browser, request }, info) => {
  const response = await request.get("/__test/prototype-reader/preview");
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  const contexts = [360, 390].flatMap(width => ["zh-CN", "en-US"].map(locale => ({ width, locale })));
  for (const { width, locale } of contexts) {
    const zh = locale === "zh-CN";
    const long = fixture.task.prototypes.at(zh ? -2 : -1);
    const context = await browser.newContext({ viewport: { width, height: 800 }, locale, hasTouch: true });
    try {
      const page = await context.newPage();
      await page.goto(`${new URL(response.url()).origin}${project}?task=${fixture.task.id}`);
      const detail = page.getByRole("dialog", { name: zh ? "Task 详情" : "Task details" });
      await expect(detail.getByRole("heading", { name: fixture.task.title })).toBeVisible();
      await expect(detail.locator(".detail-tags [data-tag]")).toHaveText(fixture.task.tags);
      await expect(detail.locator("#task-todo-list .todo").nth(2)).toContainText("返回资料后核对原来的文件、比例和位置。");
      const row = detail.locator(`[data-material-path="${long.path}"]`);
      await row.tap();
      const attachment = detail.locator(".prototype-attachment");
      await assertTaskToolbar(detail, attachment.locator(".prototype-detail-bar"), false);
      await expect(detail.locator(".task-content-panel")).toBeHidden();
      await expect(detail.locator(".task-prototype-back")).toBeVisible();
      const touchTarget = width === 360 ? 38 : 40;
      const tools = await measureBar(attachment.locator(".prototype-detail-bar"));
      assertBar(tools, 44, touchTarget);
      const expand = attachment.locator("[data-reader-expand]");
      await expand.tap();
      const modal = page.getByRole("dialog", { name: long.title });
      await expect(modal).toBeVisible();
      const bounds = (await modal.boundingBox())!;
      expect(bounds.width).toBe(width - 32);
      const switcher = modal.getByRole("combobox", { name: zh ? "阅读资料" : "Reading material" });
      await expect(switcher).not.toHaveAttribute("title");
      await expect(switcher.locator('option:checked')).toHaveText(`${long.title} · v1`);
      const prototypeBar = await measureBar(modal.locator(".prototype-detail-bar"));
      assertBar(prototypeBar, 44, touchTarget);
      const externalLabel = zh ? "在新窗口打开" : "Open in new window";
      const external = modal.getByRole("link", { name: externalLabel });
      const hint = actionHint(page);
      await expect(expand).toBeFocused();
      await expect(expand).not.toHaveAttribute("data-hover-intent", "pointer");
      await expect(hint).toHaveCount(0);
      await page.keyboard.press("Shift+Tab");
      await expect(external).toBeFocused();
      await expect(external).toHaveAttribute("data-hover-intent", "keyboard");
      await expect(external).not.toHaveAttribute("title");
      await expect(external).toHaveCSS("outline-width", "2px");
      await expect(hint).toHaveCount(1);
      await expect(hint).toHaveText(externalLabel);
      await expect(hint).toHaveCSS("opacity", "1");
      const focus = { hint: await hint.innerText(), ring: await external.evaluate(node => getComputedStyle(node).outlineWidth) };
      // Other existing reader tools lie between the new-window link and the picker.
      for (let i = 0; i < 8 && !await switcher.evaluate(node => node === document.activeElement); i++) {
        await page.keyboard.press("Shift+Tab");
      }
      await expect(switcher).toBeFocused();
      await expect(hint).toHaveText(`${long.title} · v1`);
      await expect(hint).toBeInViewport({ ratio: 1 });
      await expect(hint).toHaveCSS("pointer-events", "none");
      await expect(hint).toHaveCSS("overflow-wrap", "anywhere");
      await page.screenshot({ path: info.outputPath(`task-prototype-touch-${locale}-${width}.png`) });
      await switcher.tap();
      await expect(hint).toHaveCount(0);
      // In Chromium, exercise the live picker and ensure this regression cannot skip it.
      if (browser.browserType().name() === "chromium") {
        const pickerOpen = () => switcher.evaluate(node => node.matches(":open"));
        await expect.poll(pickerOpen).toBe(true);
        const picker = (await switcher.boundingBox())!;
        await page.mouse.move(picker.x + picker.width / 2, picker.y + picker.height / 2);
        await page.waitForTimeout(550);
        await expect(hint).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect.poll(pickerOpen).toBe(false);
        await expect(modal).toBeVisible();
        await expect(switcher).toBeFocused();
        await expect(hint).toHaveCount(0);
        await page.keyboard.press("Space");
        await expect.poll(pickerOpen).toBe(true);
        await expect(hint).toHaveCount(0);
        await page.keyboard.press("Escape");
        await expect.poll(pickerOpen).toBe(false);
        await expect(modal).toBeVisible();
        await expect(switcher).toBeFocused();
        await page.waitForTimeout(550);
        await expect(hint).toHaveCount(0);
        await expect(switcher.locator('option:checked')).toHaveText(`${long.title} · v1`);
      }
      await switcher.selectOption("change");
      const change = page.getByRole("dialog", { name: "OpenSpec Change" });
      await expect(change.locator("[data-change-reader-body]")).toContainText("WORKTREE-TODO-ONE");
      const changeBar = await measureBar(change.locator(".change-reader-head"));
      assertBar(changeBar, 44, touchTarget);
      const directory = change.locator("[data-change-directory-toggle]");
      await directory.tap();
      const file = change.locator("button[data-change-file-path='notes/long-body.md']");
      expect((await file.boundingBox())!.height).toBeGreaterThanOrEqual(36);
      await file.tap();
      await expect(change.locator("[data-change-reader-body]")).toContainText("WORKTREE-LONG-MARKDOWN");
      const pathHeading = change.getByRole("heading", { name: "long-body.md", exact: true });
      await expect(pathHeading).not.toHaveAttribute("title");
      await expect(pathHeading).toHaveAccessibleDescription("notes/long-body.md");
      await expect(change.locator("[data-reader-external]")).toHaveCount(0);
      await writeFile(info.outputPath(`task-reader-touch-${locale}-${width}.json`), JSON.stringify({ locale, focus, bounds, tools, prototypeBar, changeBar }, null, 2));
      await change.locator("[data-reader-expand]").tap();
      await expect(change).toHaveCount(0);
      await assertTaskToolbar(detail, detail.locator(".change-reader-head"), false);
      await expect(detail.locator("[data-change-reader-body]")).toContainText("WORKTREE-LONG-MARKDOWN");
      await detail.locator("[data-change-reader-back]").tap();
      await expect(detail.locator("[data-material-change]")).toBeFocused();
      await expect(detail.locator(".task-content-panel")).toBeVisible();
    } finally {
      await context.close();
    }
  }
});

test("task detail same-scene comparison captures", async ({ browser, request }, info) => {
  const response = await request.get(endpoint);
  expect(response.ok()).toBeTruthy();
  const { task } = await response.json();
  const entry = `${project}?task=${task.id}`;
  const launch = "/__test/prototype-reader/task";
  const redirect = await request.get(launch, { maxRedirects: 0 });
  expect(redirect.status()).toBe(302);
  expect(redirect.headers().location).toBe(entry);
  const files: string[] = [];
  const scenarios = [
    { width: 1440, height: 900, lang: "zh-CN", hasTouch: false },
    { width: 390, height: 844, lang: "en", hasTouch: true },
  ];
  const scenes: unknown[] = [];
  for (const { width, height, lang, hasTouch } of scenarios) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1,
      locale: lang, hasTouch, isMobile: false, colorScheme: "light", reducedMotion: "reduce" });
    try {
      const page = await context.newPage();
      await page.addInitScript(value => localStorage.setItem("pidone.language", value), lang);
      await page.goto(new URL(entry, response.url()).href);
      const detail = page.getByRole("dialog", { name: lang === "en" ? "Task details" : "Task 详情", exact: true });
      await expect(detail.getByRole("heading", { name: task.title, exact: true })).toBeVisible();
      const capture = async (name: string, reading: string | null) => {
        await page.mouse.move(0, 0);
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        });
        const file = `task-details-${name}.png`;
        await page.screenshot({ path: info.outputPath(file) });
        files.push(file);
        scenes.push({ file, lang, viewport: { width, height }, hasTouch, reading, readerExpanded: false, dpr: 1 });
      };
      await expect(detail.locator("progress")).toHaveAttribute("value", "3");
      await expect(detail.locator("progress")).toHaveAttribute("max", "8");
      if (!hasTouch) await capture("overview", null);
      const item = task.prototypes[0];
      const row = detail.locator(`[data-material-path="${item.path}"]`);
      if (hasTouch) await row.tap(); else await row.click();
      const attachment = detail.locator(".prototype-attachment");
      await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
      await expect(attachment.frameLocator("iframe").getByRole("heading", { name: item.title, exact: true })).toBeVisible();
      await capture(hasTouch ? "narrow" : "wide", `${item.title} · ${item.path.split("/").at(-2)}, rendered preview, 100%, initial position`);
      if (!hasTouch) {
        const navigation = await page.goto(new URL(launch, response.url()).href);
        expect(navigation?.url()).toBe(new URL(entry, response.url()).href);
        await expect(detail.getByRole("heading", { name: task.title, exact: true })).toBeVisible();
        await expect(detail.locator(".task-material-reader")).toHaveCount(0);
      }
    } finally {
      await context.close();
    }
  }
  const report = "task-details-scenes.json";
  await writeFile(info.outputPath(report), JSON.stringify({ version: process.env.PIDONE_DRAWER_CAPTURE_VERSION ?? "not specified",
    node: process.version, browser: `Chromium ${browser.version()}`, entry, endpoint, launch, taskTitle: task.title, tags: task.tags,
    theme: "light", reducedMotion: "reduce", scenes }, null, 2) + "\n");
  await exportEvidence(info, [...files, report]);
});

test("reader fixture root opens the seeded English Chat at 390px", async ({ page, request }, info) => {
  const response = await request.get("/__test/prototype-reader/preview");
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  const navigation = await page.goto("/");
  expect(navigation?.url()).toBe(new URL(`${project}?chat=${fixture.session.id}`, response.url()).href);
  expect(navigation?.request().redirectedFrom()?.url()).toBe(new URL("/", response.url()).href);
  // The workbench consumes the Chat link after selecting the requested session.
  await expect(page).toHaveURL(project);
  await expect(page.locator(`.question-card.goal-question[data-proposal-id="${fixture.history.proposalId}"]`)).toContainText("Past proposal");
  const card = page.locator(`.question-card.goal-question[data-proposal-id="${fixture.pending.proposalId}"]`);
  await card.getByRole("button", { name: "View proposal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: fixture.pending.title });
  const row = dialog.locator(".proposal-prototype-button").first();
  if (!await row.isVisible()) await dialog.locator("[data-change-directory-toggle]").click();
  await row.click();
  const attachment = dialog.locator(".prototype-attachment");
  await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
  const frame = attachment.frameLocator("iframe");
  const writes = observeMutations(page);
  await frame.locator("#reader-input").fill("Unsubmitted walkthrough input");
  await frame.locator("#reader-toggle").click();
  await expect(frame.locator("#reader-view")).toHaveAttribute("data-view", "details");
  await expect(dialog.locator(".proposal-footer")).toBeVisible();
  await page.screenshot({ path: info.outputPath("proposal.png") });
  const external = dialog.getByRole("link", { name: "Open in new window" });
  const [popup] = await Promise.all([page.waitForEvent("popup"), external.click()]);
  try {
    await expect(popup.frameLocator("iframe").getByRole("heading", { name: fixture.pending.prototype.title })).toBeVisible();
    await expect(popup.frameLocator("iframe").locator("#reader-input")).toHaveValue("");
  } finally {
    await popup.close();
  }
  await expect(frame.locator("#reader-input")).toHaveValue("Unsubmitted walkthrough input");
  expect(writes).toEqual([]);
});

for (const kind of ["pending", "history"] as const) test(`proposal ${kind} opens reviewed non-first prototype from all four reader states`, async ({ page, request, context }, info) => {
  const { fixture, origin } = await proposalSeed(request);
  const language = kind === "pending" ? "zh" : "en";
  const zh = language === "zh";
  const labels = zh
    ? { open: "查看提案", preview: "渲染效果", source: "只读源码", external: "在新窗口打开", run: "在新窗口运行原型", zoom: "内容比例", more: "更多", material: "阅读资料", refresh: "刷新", input: "输入消息" }
    : { open: "View proposal", preview: "Preview", source: "Read-only source", external: "Open in new window", run: "Run prototype in new window", zoom: "Content zoom", more: "More", material: "Reading material", refresh: "Refresh", input: "Enter message" };
  if (!zh) await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  const writes: string[] = [];
  context.on("request", req => {
    if (new URL(req.url()).pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method()))
      writes.push(`${req.method()} ${new URL(req.url()).pathname}`);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${project}?chat=${fixture.session.id}`);
  // Use the actual split Chat in one half of the matrix.
  if (zh) {
    await page.getByRole("button", { name: "与任务看板并排" }).click();
    await expect(page.getByRole("separator", { name: "调整左侧 Chat 宽度" })).toBeVisible();
  }
  const draft = page.getByRole("textbox", { name: labels.input });
  await draft.fill("Independent unsent Chat draft");
  const proposal = fixture[kind];
  // The later pending review publishes v2 of the same long prototype. The
  // historical link must still deliver the v1 bytes from its own reference.
  expect(proposal.prototypes[1]?.path).toMatch(zh ? /-v2\/$/ : /-v1\/$/);
  const dialog = await openProposal(page, proposal, labels.open);
  await expect(dialog.locator("[data-change-reader-body]")).toContainText("Verify the implementation");
  await pointerHint(dialog.getByRole("heading", { name: "tasks.md", exact: true }), "tasks.md");
  await expect(dialog.locator("[data-reader-external]")).toHaveCount(0);
  const approval = dialog.getByRole("checkbox", { name: "合并前需要人工验收" });
  const team = dialog.locator(".ep-summary");
  let teamBefore: string | undefined;
  if (kind === "pending") {
    await expect(approval).not.toBeChecked();
    await approval.check();
    await expect(team.locator(".ep-trigger")).toBeVisible();
    teamBefore = await team.innerText();
  } else {
    await expect(dialog.locator(".proposal-footer")).toHaveCount(0);
    await expect(dialog.locator("[data-proposal-history] > span")).toHaveText("Past proposal");
    await expect(dialog.locator("[data-proposal-history] > span")).toBeVisible();
  }
  const attachment = await selectPrototype(dialog, 1);
  const chosen = proposal.prototypes[1]!;
  await expect(attachment).toHaveAccessibleName(chosen.title);
  await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
  expect(context.pages()).toEqual([page]);
  const frame = attachment.frameLocator("iframe");
  const input = frame.locator("#reader-input");
  const view = frame.locator("#reader-view");
  const link = dialog.locator("[data-reader-external]");
  const expand = dialog.locator("[data-reader-expand]");
  const zoom = dialog.getByRole("button", { name: labels.zoom });
  const preview = dialog.getByRole("button", { name: labels.preview });
  const source = dialog.getByRole("button", { name: labels.source });
  const sourceFile = attachment.getByRole("button", { name: "app.js", exact: true });
  const code = attachment.locator("pre");
  const setZoom = async (value: string) => {
    await zoom.click();
    await dialog.getByRole("button", { name: value, exact: true }).click();
  };
  const viewHash = `#${encodeURIComponent(JSON.stringify({ page: "details" }))}`;
  await expect(link).not.toHaveAttribute("href", /#/);
  await input.fill(`${kind} local canvas input`);
  await frame.locator("#reader-toggle").click();
  await expect(link).toHaveAttribute("href", new RegExp(`${viewHash}$`));
  await setZoom("90%");
  const paths: unknown[] = [];
  const files: string[] = [];
  const runExternal = async (mode: "preview" | "source", expanded: boolean, index: number, handoff: boolean, keyboard = false) => {
    const reference = proposal.prototypes[index]!;
    const review = `${proposal.proposalId}-${index}`;
    const resource = `${reviewApi}/${fixture.session.id}/${review}`;
    const observed: Request[] = [];
    const externalRequests = (req: Request) => {
      if (new URL(req.url()).pathname.includes("/prototypes/")) observed.push(req);
    };
    // Attach before clicking so even the initial metadata read is observed.
    context.on("request", externalRequests);
    const document = context.waitForEvent("response", { predicate: response => new URL(response.url()).pathname === `${resource}/files/index.html` });
    await expect(link).toHaveAccessibleName(mode === "source" ? labels.run : labels.external);
    expect(await link.evaluate(node => ({
      previous: node.previousElementSibling?.querySelector("button")?.getAttribute("aria-label"),
      next: node.parentElement?.nextElementSibling?.hasAttribute("data-reader-expand"),
    }))).toEqual({ previous: labels.more, next: true });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    const [popup] = await Promise.all([page.waitForEvent("popup"), keyboard ? link.press("Enter") : link.click()]);
    try {
      const mainResponse = await document;
      expect(mainResponse.status()).toBe(200);
      const header = `Prototype: ${reference.path.split("/").at(-2)}`;
      expect(await mainResponse.text()).toContain(header);
      const csp = mainResponse.headers()["content-security-policy"];
      for (const directive of ["sandbox allow-scripts", "connect-src 'none'", "form-action 'none'", "frame-src 'none'"])
        expect(csp).toContain(directive);
      const url = new URL(popup.url());
      expect(url.origin).toBe(origin);
      expect(url.pathname).toBe(`${project}/preview`);
      expect([...url.searchParams]).toEqual([["session", fixture.session.id], ["review", review]]);
      expect(url.hash).toBe(handoff ? viewHash : "");
      expect(await popup.evaluate(() => window.opener)).toBeNull();
      await expect(popup.locator(".vp-window .prototype-render")).toHaveAttribute("data-state", "ready");
      const iframe = popup.locator("iframe");
      await expect(iframe).toHaveCount(1);
      await expect(iframe).toHaveAttribute("sandbox", "allow-scripts");
      await expect(iframe).toHaveAttribute("referrerpolicy", "no-referrer");
      const frameBox = (await iframe.boundingBox())!;
      const viewport = await popup.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      expect(frameBox).toEqual({ x: 0, y: 0, ...viewport });
      await expect(popup.locator(".workbench, .proposal-review-dialog, .prototype-detail-bar, .prototype-file-list, pre, .vp-tools, .vp-toolbar, .vp-choices, [data-role='detached-window-simulation']")).toHaveCount(0);
      await expect(popup.getByRole("button")).toHaveCount(0);
      const running = popup.frameLocator("iframe");
      const windowInput = running.locator("#reader-input");
      const windowView = running.locator("#reader-view");
      await expect(running.getByRole("heading", { name: reference.title, exact: true })).toBeVisible();
      await expect(windowInput).toHaveValue("");
      await expect(windowView).toHaveAttribute("data-view", handoff ? "details" : "overview");
      const shot = `proposal-${kind}-${expanded ? "expanded" : "normal"}-${mode}-external.png`;
      if (expanded && mode === "source" && handoff) {
        await popup.screenshot({ path: info.outputPath(shot) });
        files.push(shot);
      }
      await windowInput.fill("Only in the new window");
      await running.locator("#reader-toggle").click();
      await expect(windowView).toHaveAttribute("data-view", handoff ? "overview" : "details");
      await expect(input).toHaveValue(index === 1 ? `${kind} local canvas input` : "");
      if (handoff && expanded && mode === "source") {
        await popup.reload();
        await expect(windowInput).toHaveValue("");
        await expect(windowView).toHaveAttribute("data-view", "details");
      }
      const requests = observed.filter(req => req.frame().page() === popup).map(req => new URL(req.url()).pathname);
      expect(requests).toContain(`${resource}/info`);
      expect(requests).toContain(`${resource}/files/index.html`);
      expect([...new Set(requests)].every(path => path.startsWith(`${resource}/`))).toBe(true);
      paths.push({ mode, expanded, handoff, index, url: url.pathname + url.search + url.hash, header, frameBox, sandbox: "allow-scripts", opener: null, requests: [...new Set(requests)] });
    } finally {
      context.off("request", externalRequests);
      await popup.close();
    }
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".proposal-reader-header")).toBeVisible();
    expect((await dialog.getAttribute("class"))?.includes("proposal-reader-fullscreen")).toBe(expanded);
    await expect(mode === "source" ? source : preview).toHaveAttribute("aria-pressed", "true");
  };

  await runExternal("preview", false, 1, true, true);
  await expect(view).toHaveAttribute("data-view", "details");
  await expect(zoom).toHaveText("90%");
  await expand.click();
  const canvasScroll = () => frame.locator("body").evaluate(() => scrollY);
  await frame.locator("body").evaluate(() => scrollTo(0, 300));
  const beforeScroll = await canvasScroll();
  expect(beforeScroll).toBeGreaterThan(0);
  await runExternal("preview", true, 1, true);
  expect(await canvasScroll()).toBe(beforeScroll);
  await expect(zoom).toHaveText("90%");
  await source.click();
  await expect(zoom).toHaveText("100%");
  await sourceFile.click();
  await expect(code).toContainText("reader source line 220");
  await setZoom("125%");
  const codeScroll = () => code.evaluate(node => ({ y: node.scrollTop, x: node.scrollLeft }));
  await code.evaluate(node => { node.scrollTop = 1800; node.scrollLeft = 500; });
  const sourceScroll = await codeScroll();
  expect(sourceScroll.y).toBeGreaterThan(0);
  expect(sourceScroll.x).toBeGreaterThan(0);
  await runExternal("source", true, 1, true);
  expect(await codeScroll()).toEqual(sourceScroll);
  await expect(sourceFile).toHaveAttribute("aria-pressed", "true");
  await expand.click();
  await runExternal("source", false, 1, true);
  expect(await codeScroll()).toEqual(sourceScroll);
  await expect(sourceFile).toHaveAttribute("aria-pressed", "true");
  await expect(zoom).toHaveText("125%");
  await preview.click();
  await expect(input).toHaveValue(`${kind} local canvas input`);
  await expect(view).toHaveAttribute("data-view", "details");
  await expect(zoom).toHaveText("90%");
  if (kind === "pending") {
    await expect(approval).toBeChecked();
    expect(await team.innerText()).toBe(teamBefore);
  }

  await frame.locator("#reader-invalid-view").click();
  await expect(link).not.toHaveAttribute("href", /#/);
  // The invalid declaration cleared the prior valid one; this is not a copy
  // of the canvas's current mode or its input.
  await runExternal("preview", false, 1, false);
  await expect(view).toHaveAttribute("data-view", "details");
  await frame.locator("#reader-toggle").click();
  await expect(link).toHaveAttribute("href", /overview/);
  await dialog.getByRole("button", { name: labels.refresh, exact: true }).click();
  await expect(attachment.locator("iframe")).toHaveAttribute("src", /reload=1/);
  await expect(view).toHaveAttribute("data-view", "overview");
  await expect(input).toHaveValue("");
  await expect(link).not.toHaveAttribute("href", /#/);
  await frame.locator("#reader-toggle").click();
  await expect(link).toHaveAttribute("href", /details/);
  await expand.click();
  await dialog.getByRole("combobox", { name: labels.material }).selectOption("0");
  await expect(link).toHaveAttribute("href", /-0$/);
  await expect(view).toHaveAttribute("data-view", "overview");
  await frame.locator("#reader-toggle").click(); // This alternate ref never declares a view.
  await runExternal("preview", true, 0, false);
  await expect(view).toHaveAttribute("data-view", "details");
  await dialog.getByRole("combobox", { name: labels.material }).selectOption("1");
  await expect(view).toHaveAttribute("data-view", "overview");
  await expect(link).not.toHaveAttribute("href", /#/);
  await dialog.getByRole("combobox", { name: labels.material }).selectOption("change");
  await expect(link).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(draft).toHaveText("Independent unsent Chat draft");
  expect(writes).toEqual([]);
  const report = `proposal-${kind}-external-paths.json`;
  await writeFile(info.outputPath(report), JSON.stringify({ browser: context.browser()?.version(), language, paths, sourceScroll, canvasScroll: beforeScroll, writes }, null, 2));
  await exportEvidence(info, [...files, report]);
});

test("review windows reject real changed, moved, and wrong-source bytes without fallback", async ({ page, context, request }, info) => {
  const { fixture, origin } = await proposalSeed(request);
  const cases: unknown[] = [];
  const files: string[] = [];
  const reviewedUrl = (session: string, proposal: string, index: number) => `${origin}${project}/preview?session=${session}&review=${proposal}-${index}`;
  const valid = reviewedUrl(fixture.session.id, fixture.pending.proposalId, 0);
  const wrongSession = reviewedUrl(fixture.rejected.sessionId, fixture.pending.proposalId, 0);
  const wrongIndex = reviewedUrl(fixture.session.id, fixture.pending.proposalId, 99);
  const rejected = async (kind: string, url: string, code?: string, status?: number, click?: Locator) => {
    const parsed = new URL(url);
    const resource = `${reviewApi}/${parsed.searchParams.get("session")}/${parsed.searchParams.get("review")}`;
    const observed: Request[] = [];
    const observe = (req: Request) => observed.push(req);
    context.on("request", observe);
    const expectedResponse = status === undefined ? undefined : context.waitForEvent("response", {
      predicate: response => new URL(response.url()).pathname === `${resource}/info` &&
        (click ? response.request().frame().page() !== page : response.request().frame().page() === page),
    });
    const external = click ? (await Promise.all([page.waitForEvent("popup"), click.click()]))[0] : page;
    try {
      if (!click) await page.goto(url);
      await expect(external.getByText(/此预览不可用/)).toBeVisible();
      await expect(external.locator("iframe, .vp-window, .workbench")).toHaveCount(0);
      await expect(external).toHaveURL(url);
      if (expectedResponse) {
        const response = await expectedResponse;
        expect(response.status()).toBe(status);
        expect((await response.json()).code).toBe(code);
      }
      const requests = observed.filter(req => req.frame().page() === external).map(req => ({ path: new URL(req.url()).pathname, method: req.method() }));
      expect(requests.filter(req => req.path.includes("/prototypes/"))).toEqual(code ? [{ path: `${resource}/info`, method: "GET" }] : []);
      expect(requests.filter(req => req.method !== "GET")).toEqual([]);
      if (kind === "changed" || kind === "moved" || kind === "open-mixed") {
        const shot = `proposal-unavailable-${kind}.png`;
        await external.screenshot({ path: info.outputPath(shot) });
        files.push(shot);
      }
      cases.push({ kind, url: parsed.pathname + parsed.search, status: status ?? null, code: code ?? null, requests });
    } finally {
      context.off("request", observe);
      if (click) await external.close();
    }
  };
  await page.goto(`${project}?chat=${fixture.rejected.sessionId}`);
  const dialog = await openProposal(page, fixture.rejected);
  await dialog.getByRole("button", { name: "合并与核验说明" }).click();
  await expect(dialog.locator(".proposal-policy-details")).toContainText("核验要求：检查已确认的文件、报告或命令成果。");
  await page.keyboard.press("Escape");
  const attachment = await selectPrototype(dialog, 0);
  const link = dialog.locator("[data-reader-external]");
  await expect(attachment.getByRole("status")).toContainText("此原型与提案发布时的版本不一致");
  await rejected("changed", reviewedUrl(fixture.rejected.sessionId, fixture.rejected.proposalId, 0), "PROPOSAL_CHANGED", 409, link);
  await selectPrototype(dialog, 1);
  await expect(attachment.getByRole("status")).toContainText("原型文件不可用");
  await rejected("moved", reviewedUrl(fixture.rejected.sessionId, fixture.rejected.proposalId, 1), "PROTOTYPE_UNAVAILABLE", 404, link);
  await rejected("wrong-session", wrongSession, "PROTOTYPE_UNAVAILABLE", 404);
  await rejected("wrong-index", wrongIndex, "PROTOTYPE_UNAVAILABLE", 404);
  await rejected("task-mixed", `${valid}&task=T-unrelated`);
  await rejected("open-mixed", `${valid}&open=1`);

  // Unrelated project navigation must still consume and act on explicit Open.
  const normalStart = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === `${api}/start`);
  await page.goto(`${project}?open=1`);
  expect((await normalStart).ok()).toBe(true);
  await expect(page).toHaveURL(`${origin}${project}`);
  await expect(page.locator(".workbench")).toBeVisible();
  const report = "proposal-external-failures.json";
  await writeFile(info.outputPath(report), JSON.stringify({ browser: context.browser()?.version(), cases, ordinaryProjectOpen: "POST /start; consumed open=1" }, null, 2));
  await exportEvidence(info, [...files, report]);
});

async function captureProposal(browser: Browser, origin: string, fixture: ProposalSeed, kind: "pending" | "history", info: TestInfo) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1,
    locale: "zh-CN", colorScheme: "light", reducedMotion: "reduce", hasTouch: false, isMobile: false });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}${project}?chat=${fixture.session.id}`);
    await expect(page.locator(".workbench-split")).toHaveCount(0);
    const proposal = fixture[kind];
    const dialog = await openProposal(page, proposal);
    const body = dialog.locator("[data-change-reader-body]");
    const shots: Record<string, unknown> = {};
    const capture = async (mode: "tasks" | "preview") => {
      const preview = mode === "preview";
      const name = `proposal-${kind}-${mode}-after.png`;
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      });
      const values = await dialog.evaluate(node => {
        const round = (n: number) => Math.round(n * 100) / 100;
        const rect = (element: Element | null) => {
          if (!element?.getClientRects().length || !element.checkVisibility()) return null;
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x: round(x), y: round(y), width: round(width), height: round(height) };
        };
        const box = (selector: string) => rect(node.querySelector(selector));
        const sheetHeader = box(".dialog-header")!;
        const center = (bounds: NonNullable<ReturnType<typeof rect>>) => round(bounds.y + bounds.height / 2);
        const controls = [...node.querySelectorAll(".dialog-header :is(button[aria-label], a[aria-label], select, h2, [data-proposal-history] > span)")].flatMap(control => {
          const bounds = rect(control);
          if (!bounds) return [];
          return [{ label: control.getAttribute("aria-label") ?? control.textContent, ...bounds,
            centerY: center(bounds), centerError: round(center(bounds) - center(sheetHeader)) }];
        });
        return { sheet: rect(node), sheetHeader, centerY: center(sheetHeader), sheetTitle: box(".dialog-header .dialog-heading h2"), sheetClose: box(".sheet-close"), controls,
          fileToolbar: box(".change-reader-head"), fileTitle: box(".change-reader-file-heading"), fileMetadata: box(".change-reader-meta"),
          prototypeToolbar: box(".prototype-detail-bar"), historyNotice: box("[data-change-notice]"),
          readingPane: box("[data-change-reader-body]"), markdown: box(".proposal-markdown"),
          prototypeRender: box(".prototype-render"), iframe: box(".prototype-render iframe"), actionFooter: box(".proposal-footer"),
          viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, finePointer: matchMedia("(pointer: fine)").matches,
            hover: matchMedia("(hover: hover)").matches, touchPoints: navigator.maxTouchPoints, lang: document.documentElement.lang,
            light: matchMedia("(prefers-color-scheme: light)").matches, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches } };
      });
      const paragraph = preview
        ? dialog.frameLocator("iframe").getByText("真实目录原型 · 受控阅读基线", { exact: true })
        : body.locator(".proposal-markdown :is(p, li)").first();
      await expect(paragraph).toHaveText(preview ? "真实目录原型 · 受控阅读基线" : "Verify the implementation");
      const text = await paragraph.evaluate(async node => {
        await document.fonts.ready;
        const round = (n: number) => Math.round(n * 100) / 100;
        const { fontFamily, fontSize, lineHeight } = getComputedStyle(node);
        const { x, y, width, height } = node.getBoundingClientRect();
        const cssZoom = node.currentCSSZoom;
        return { text: node.textContent, tag: node.tagName.toLowerCase(), fontFamily, fontSize, cssZoom,
          effectiveFontSize: parseFloat(fontSize) * cssZoom, lineHeight,
          box: { x: round(x), y: round(y), width: round(width), height: round(height) } };
      });
      expect(values.viewport).toEqual({ width: 1440, height: 900, dpr: 1, finePointer: true, hover: true, touchPoints: 0, lang: "zh-CN", light: true, reducedMotion: true });
      expect(values.sheetHeader.height).toBe(38);
      expect(values.controls.length).toBeGreaterThan(4);
      for (const control of values.controls) expect(Math.abs(control.centerError), `${name}: ${control.label}`).toBeLessThanOrEqual(1);
      expect(values.fileMetadata).toBeNull();
      expect(values.historyNotice).toBeNull();
      expect(text.effectiveFontSize).toBe(preview ? 16 : 14);
      await expect(dialog.getByRole("button", { name: "内容比例" })).toHaveText("100%");
      await page.screenshot({ path: info.outputPath(name) });
      shots[name] = { proposalTitle: proposal.title, ...(preview ? { prototypeTitle: proposal.prototypes[0]?.title,
        prototypePath: proposal.prototypes[0]?.path, frameReady: true, frameTextBoxRelativeToIframe: true }
        : { file: "tasks.md", bodyScrollTop: await body.evaluate(node => node.scrollTop) }), ...values, text };
    };
    await expect(dialog.locator(".change-reader-file-heading")).toHaveText("tasks.md");
    await expect(body).toContainText("Verify the implementation");
    await capture("tasks");
    const attachment = await selectPrototype(dialog, 0);
    await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
    const frame = attachment.frameLocator("iframe");
    await expect(frame.getByRole("heading", { name: proposal.prototypes[0]!.title })).toBeVisible();
    await expect(frame.locator("#reader-view")).toHaveAttribute("data-view", "overview");
    await expect(frame.locator("#reader-input")).toHaveValue("");
    await capture("preview");
    return shots;
  } finally {
    await context.close();
  }
}

test("proposal before comparison: four same-scene after captures", async ({ browser, request }, info) => {
  const { origin, fixture } = await proposalSeed(request);
  const shots = { ...await captureProposal(browser, origin, fixture, "pending", info), ...await captureProposal(browser, origin, fixture, "history", info) };
  const report = "proposal-after-measurements.json";
  await writeFile(info.outputPath(report), JSON.stringify({ browser: browser.version(), node: process.version,
    measurementProtocol: "getBoundingClientRect border boxes, rounded to 0.01 CSS px; iframe text relative to iframe; computed font-size × currentCSSZoom",
    entry: `${project}?chat=${fixture.session.id}`, pendingProposalId: fixture.pending.proposalId, historyProposalId: fixture.history.proposalId, shots }, null, 2));
  await exportEvidence(info, [...Object.keys(shots), report]);
});

test("new Main message card in split Chat", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const created = await request.post(`${api}/sessions`, { data: { name: "隔离原型走查" } });
  expect(created.ok()).toBeTruthy();
  const session = await created.json();
  await page.goto(`${project}?chat=${session.id}`);
  await page.getByRole("button", { name: "与任务看板并排" }).click();
  const input = page.getByRole("textbox", { name: "输入消息" });
  await input.fill("fixture:visual-preview");
  await page.getByRole("button", { name: "发送消息", exact: true }).click();
  const card = page.locator(".vp-html-card");
  const frame = card.frameLocator("iframe");
  await expect(frame.locator("#reader-input")).toBeVisible();
  const writes = observeMutations(page);
  await frame.locator("#reader-input").fill("未提交的原型输入");
  await frame.getByRole("button", { name: "查看日志" }).click();
  await expect(frame.getByText("测试已通过")).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  const separator = page.getByRole("separator", { name: "调整左侧 Chat 宽度" });
  await expect(separator).toBeVisible();
  await card.getByRole("button", { name: "放大预览" }).click();
  const modal = card.getByRole("dialog");
  const bounds = (await modal.boundingBox())!;
  expect(bounds).toMatchObject({ x: 200, y: 90, width: 1040, height: 720 });
  await pointerHint(modal.locator(".vp-preview-bar > strong"), "任务详情原型");
  const primary = modal.getByRole("button", { name: "右侧抽屉", exact: true });
  await primary.hover();
  await expect(actionHint(page)).toHaveText("右侧抽屉");
  await expect(actionHint(page)).toBeInViewport({ ratio: 1 });
  await expect(modal.locator("iframe")).toHaveAccessibleName("右侧抽屉");
  await expect(modal.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await page.screenshot({ path: info.outputPath("chat-dialog-split.png") });
  const popup = await Promise.all([page.waitForEvent("popup"), modal.getByRole("link", { name: "在新窗口打开" }).click()]).then(([popup]) => popup);
  await expect(popup.frameLocator("iframe").getByText("测试已通过")).toBeVisible();
  await expect(popup.frameLocator("iframe").locator("#reader-input")).toHaveValue("");
  expect(await popup.evaluate(() => window.opener)).toBeNull();
  await expect(popup.locator(".vp-toolbar, .vp-choices, .prototype-detail-bar")).toHaveCount(0);
  await popup.screenshot({ path: info.outputPath("chat-real-external-window.png") });
  await popup.close();
  await expect(modal).toBeVisible();
  await expect(frame.locator("#reader-input")).toHaveValue("未提交的原型输入");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(page.locator('.question-card[aria-label="待回答的问题"]')).toBeVisible();
  await expect(page.locator('.message.user', { hasText: "fixture:visual-preview" })).toHaveCount(1);
  expect(writes).toEqual([]);
});
