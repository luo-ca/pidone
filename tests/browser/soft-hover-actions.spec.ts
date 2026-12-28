import { expect, test, type Locator, type Page } from "@playwright/test";
import { openScroll, project, seedScroll } from "./chat-scroll.fixture";

const hint = (page: Page) => page.locator(".positioned-tool-hint");
const normalHint = (button: Locator) => button.locator(":scope > .tool-hint");
const copy = {
  zh: { home: "全局设置", settings: "设置", bell: "消息，有未读待处理项", closeBell: "关闭消息", memory: "会话记忆", send: "Enter 发送 · Shift + Enter 换行", limits: "最多 5 个附件；图片 5 MiB，文本 1 MiB，总计 10 MiB" },
  en: { home: "Global settings", settings: "Settings", bell: "Messages, unread pending items", closeBell: "Close messages", memory: "Session memory", send: "Enter to send · Shift + Enter for a new line", limits: "Up to 5 attachments; images 5 MiB, text 1 MiB, total 10 MiB" },
};

async function checkHint(page: Page, button: Locator, tip: Locator, text: string | RegExp, keyboard = false) {
  await expect(button).not.toHaveAttribute("title");
  const before = await button.boundingBox();
  if (keyboard) {
    // Programmatically select the preceding stop, then use the real browser Tab.
    await button.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(button).toBeFocused();
    expect(await tip.evaluate(el => getComputedStyle(el).opacity)).toBe("1");
  } else {
    await button.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveCSS("opacity", "1");
  }
  await expect(tip).toHaveText(text);
  await expect(page.locator(".tool-hint:visible")).toHaveCount(1);
  await expect(tip).toHaveCSS("pointer-events", "none");
  await expect(tip).toHaveCSS("border-radius", "4px");
  await expect(tip).toHaveCSS("font-size", "12px");
  const rect = (await tip.boundingBox())!;
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(rect.y + rect.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(await button.boundingBox()).toEqual(before);
  expect(await button.evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBeTruthy();
  return tip.evaluate(el => {
    const s = getComputedStyle(el);
    return [s.backgroundColor, s.color, s.borderRadius, s.font, s.padding];
  });
}

for (const { width, split, language } of [
  { width: 1440, split: false, language: "zh" }, { width: 1280, split: true, language: "en" },
  { width: 360, split: false, language: "zh" }, { width: 390, split: false, language: "en" },
] as const) {
  test(`header actions ${language} ${width}${split ? " real split" : " standalone"}`, async ({ page, request }, info) => {
    const names = copy[language];
    await page.setViewportSize({ width, height: 850 });
    await page.addInitScript(locale => {
      localStorage.setItem("pidone.language", locale);
      localStorage.setItem("pidone.modelSetupSkipped", "true");
    }, language === "zh" ? "zh-CN" : "en");
    await page.goto("/");
    const gear = page.locator("[data-model-settings-trigger]");
    const homeStyle = await checkHint(page, gear, hint(page), names.home);
    await page.screenshot({ path: info.outputPath("global-settings-hint.png") });
    expect(await checkHint(page, gear, hint(page), names.home, true)).toEqual(homeStyle);
    await gear.click();
    await expect(hint(page).filter({ hasText: names.home })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(gear).toBeFocused();

    const seed = await seedScroll(request);
    await page.route(`**/api${project}/snapshot`, async route => {
      const response = await route.fetch();
      const snapshot = await response.json();
      snapshot.pendingMainActionIds = ["controlled-pending"];
      await route.fulfill({ response, json: snapshot });
    });
    await openScroll(page, seed.main, split);
    await expect(page.locator(".workspace-chat")).toBeVisible();
    if (split) {
      const chat = (await page.locator(".workspace-chat").boundingBox())!;
      const work = (await page.locator(".task-area").boundingBox())!;
      expect(chat.x + chat.width).toBeLessThanOrEqual(work.x + 1);
    }
    const newMain = page.locator(".new-main-button");
    const reference = await checkHint(page, newMain, normalHint(newMain), language === "en" ? /New Main conversation · .*Alt.*N/ : /新建 Main 会话 · .*Alt.*N/);
    expect(homeStyle).toEqual(reference);
    await page.screenshot({ path: info.outputPath("new-main-reference.png") });
    await page.mouse.move(0, 0);
    const splitToggle = page.locator(".split-toggle");
    if (width > 1000) {
      expect(await checkHint(page, splitToggle, normalHint(splitToggle), language === "zh" ? "与任务看板并排" : "Exit split view")).toEqual(reference);
      await page.mouse.move(0, 0);
    }

    const bell = page.getByRole("button", { name: names.bell, exact: true });
    await expect(bell.locator(".message-dot")).toBeVisible();
    expect(await checkHint(page, bell, hint(page), names.bell)).toEqual(reference);
    await page.screenshot({ path: info.outputPath("message-hint.png") });
    expect(await checkHint(page, bell, hint(page), names.bell, true)).toEqual(reference);
    await bell.click();
    await expect(hint(page)).toBeHidden();
    const close = page.getByRole("button", { name: names.closeBell });
    await checkHint(page, close, hint(page), names.closeBell, true);
    await page.keyboard.press("Enter");
    await expect(close).toHaveCount(0);
    await expect(bell).toBeFocused();
    await expect(bell.locator(".message-dot")).toBeVisible();
    await page.mouse.move(0, 0);

    expect(await checkHint(page, gear, hint(page), names.settings)).toEqual(reference);
    await page.screenshot({ path: info.outputPath("project-settings-hint.png") });
    expect(await checkHint(page, gear, hint(page), names.settings, true)).toEqual(reference);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(hint(page).filter({ hasText: names.settings }).filter({ hasNotText: /Close|关闭/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(gear).toBeFocused();
    await page.mouse.move(1, 1);

    const memory = page.getByRole("button", { name: names.memory, exact: true });
    expect(await checkHint(page, memory, hint(page), names.memory)).toEqual(reference);
    await page.screenshot({ path: info.outputPath("session-memory-hint.png") });
    expect(await checkHint(page, memory, hint(page), names.memory, true)).toEqual(reference);
    await memory.click();
    const dialog = page.getByRole("dialog", { name: names.memory });
    await expect(dialog).toBeVisible();
    const memoryClose = dialog.locator(".dialog-close");
    await expect(hint(page).filter({ hasText: names.memory }).filter({ hasNotText: /Close|关闭/ })).toHaveCount(0);
    const memoryCloseLabel = (await memoryClose.getAttribute("aria-label"))!;
    expect(await checkHint(page, memoryClose, hint(page), memoryCloseLabel)).toEqual(reference);
    await memoryClose.click();
    await expect(dialog).toHaveCount(0);
    await expect(memory).toBeFocused();
    await page.mouse.move(0, 0);

    const scroll = () => page.locator(".workspace-chat .messages").evaluate(el => [el.scrollTop, el.scrollHeight]);
    const before = await scroll();
    const attach = page.locator(".workspace-chat .attach-button");
    await checkHint(page, attach, hint(page), new RegExp(names.limits));
    await page.screenshot({ path: info.outputPath("attachment-limits-hint.png") });
    await page.mouse.move(0, 0);
    expect(await scroll()).toEqual(before);
    const send = page.locator(".workspace-chat .composer button[type=submit]");
    await expect(send).toBeDisabled();
    await checkHint(page, send, hint(page), new RegExp(names.send.replace("+", "\\+")));
    expect(await send.evaluate(el => getComputedStyle(el).borderRadius)).toBe("50%");
    expect(await scroll()).toEqual(before);
  });
}

test.describe("touch-only narrow workbench", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("one tap opens and closes a dialog, without a hover hint", async ({ page, request }) => {
    const seed = await seedScroll(request);
    await openScroll(page, seed.main);
    const memory = page.locator(".session-memory-button");
    await memory.tap();
    const dialog = page.getByRole("dialog", { name: "会话记忆" });
    await expect(dialog).toBeVisible();
    await dialog.locator(".dialog-close").tap();
    await expect(dialog).toHaveCount(0);
    await expect(memory).toBeFocused();
    await page.waitForTimeout(500);
    await expect(hint(page)).toBeHidden();
    await expect(page.locator(".tool-hint:visible")).toHaveCount(0);
  });
});
