import { writeFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { chatApi, project, seedScroll } from "./chat-scroll.fixture";
import type { Message } from "../../src/shared/contracts.js";

const visible = (page: Page) => page.locator(".tool-hint:visible");
const referenceStyle = (locator: Locator) => locator.evaluate(el => {
  const css = getComputedStyle(el);
  return { background: css.backgroundColor, color: css.color, radius: css.borderRadius, font: css.font, padding: css.padding, pointerEvents: css.pointerEvents };
});
async function point(locator: Locator) {
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}
async function checkHit(locator: Locator) {
  const at = await point(locator);
  expect(await locator.evaluate((el, at) => {
    const actual = document.elementFromPoint(at.x, at.y);
    const native = [];
    for (let node = actual; node; node = node.parentElement) {
      if (node.hasAttribute("title") || node.namespaceURI === "http://www.w3.org/2000/svg" && node.querySelector(":scope > title")) native.push(node.tagName);
    }
    return { hit: !!actual && el.contains(actual), native };
  }, at)).toEqual({ hit: true, native: [] });
  return at;
}

const fixtureName = "Native hints 项目";
const path = "/fixture/" + "long-path-没有截断的项目路径/".repeat(7) + "project";
async function projectSummary(page: Page, fullPath = path) {
  await page.route(`**/api${project}`, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), name: fixtureName, path: fullPath } });
  });
}

for (const [locale, width, split, reduced] of [
  ["zh-CN", 1440, false, false], ["en", 1280, true, false],
  ["zh-CN", 360, false, true], ["en", 390, false, false],
] as const) {
  test(`native-hints project ${locale} ${width}${split ? " real split" : ""}${reduced ? " reduced motion" : ""}`, async ({ page, request }, info) => {
    const zh = locale === "zh-CN";
    const panelName = zh ? "项目控制面板" : "Project control panel";
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    const { main } = await seedScroll(request);
    await projectSummary(page);
    await page.addInitScript(locale => localStorage.setItem("pidone.language", locale), locale);
    await page.goto(`${project}?chat=${main}`);
    const pane = page.locator(".workspace-chat");
    await expect(pane).toBeVisible();
    const splitToggle = page.locator(".split-toggle");
    const ref = page.locator(".new-main-button");
    const tooltip = ref.locator(":scope > .tool-hint");
    await ref.hover();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveCSS("opacity", "1");
    await expect(tooltip).toHaveCSS("transition-duration", reduced ? "0s" : "0.16s");
    const style = await referenceStyle(tooltip);
    await page.screenshot({ path: info.outputPath("chat-new-main-reference.png") });
    if (width >= 970) {
      await splitToggle.hover();
      await expect(splitToggle.locator(".tool-hint")).toBeVisible();
      expect(await referenceStyle(splitToggle.locator(".tool-hint"))).toEqual(style);
      if (split) {
        await splitToggle.click();
        await expect(page.locator(".workbench")).toHaveClass(/workbench-split/);
        const left = (await pane.boundingBox())!, right = (await page.locator(".task-area").boundingBox())!;
        expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1);
      }
    }
    const trigger = page.getByRole("button", { name: `${zh ? "打开" : "Open "}${zh ? panelName : "project control panel"} · ${fixtureName}`, exact: true });
    await expect(trigger).toHaveAccessibleDescription(path);
    const [folder, name, arrow] = ["svg:first-child", "span", "svg:last-child"].map(selector => trigger.locator(`:scope > ${selector}`));
    const hitPoints = await Promise.all([folder!, name!, arrow!].map(checkHit));
    const before = await trigger.boundingBox();
    const scroll = () => pane.locator(".messages").evaluate(el => [el.scrollTop, el.scrollHeight]);
    const priorScroll = await scroll();
    await page.mouse.move(0, 0);
    await page.clock.install();
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100));
    const move = (position: { x: number; y: number }) => page.mouse.move(position.x, position.y);
    await move(hitPoints[0]!);
    await page.clock.runFor(200);
    await page.mouse.move(0, 0);
    await page.clock.runFor(500);
    expect(await visible(page).count()).toBe(0);
    await move(hitPoints[0]!);
    await page.clock.runFor(300);
    await move(hitPoints[1]!);
    await page.clock.runFor(100);
    await move(hitPoints[2]!);
    await page.clock.runFor(49);
    expect(await visible(page).count()).toBe(0);
    await page.clock.runFor(1);
    expect(await visible(page).allTextContents()).toEqual([path]);
    await page.clock.resume();
    const tip = visible(page);
    await expect(tip).toHaveCSS("animation-duration", reduced ? "0s" : "0.16s");
    await expect(tip).toHaveCSS("opacity", "1");
    await expect(tip).toBeInViewport({ ratio: 1 });
    expect(await referenceStyle(tip)).toEqual(style);
    expect((await tip.boundingBox())!.height).toBeGreaterThan(30);
    expect(await trigger.boundingBox()).toEqual(before);
    expect(await scroll()).toEqual(priorScroll);
    await checkHit(trigger);
    await page.screenshot({ path: info.outputPath("project-path-hint.png") });
    if (width >= 970) {
      const avatar = pane.locator(".session-trigger .session-avatar");
      await avatar.hover();
      await checkHit(avatar);
      await expect(avatar).toHaveAccessibleName(zh ? "Main 头像" : "Main avatar");
      await expect(tip).toHaveText("Main");
      await expect(tip).toHaveCount(1);
      await page.screenshot({ path: info.outputPath("nested-avatar-hint.png") });
      await move(hitPoints[2]!);
      await expect(tip).toHaveText(path);
    }
    const measurements = info.outputPath("hint-measurement.json");
    await writeFile(measurements, JSON.stringify({ width, locale, split, reduced, style, dwellMs: 450, animation: await tip.evaluate(el => getComputedStyle(el).animationDuration), tooltip: await tip.boundingBox(), trigger: before, hitPoints }, null, 2));
    await info.attach("hint-measurement", { path: measurements, contentType: "application/json" });

    await move(hitPoints[2]!);
    await page.mouse.down();
    await page.mouse.up();
    const dialog = page.getByRole("dialog", { name: panelName });
    await expect(dialog).toBeVisible();
    await expect(tip).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(tip).toHaveCount(0);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    expect(await tip.allTextContents()).toEqual([path]);
    await expect(tip).toHaveAttribute("data-hover-tip-mode", "keyboard");
    await expect(tip).toHaveCSS("opacity", "1");
    await expect(tip).toHaveCSS("animation-name", "none");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(tip).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await page.waitForTimeout(500);
    await expect(tip).toHaveCount(0);
    if (width >= 970) {
      const local = page.getByRole("status", { name: zh ? "本地工作台" : "Local workbench", exact: true });
      await local.hover();
      await checkHit(local);
      await expect(tip).toHaveText(zh ? "本地工作台" : "Local workbench");
    }
  });
}

test.describe("native-hints touch", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("first tap opens and fallback project name remains accessible", async ({ page }) => {
    await projectSummary(page, "");
    await page.goto(project);
    const trigger = page.getByRole("button", { name: `打开项目控制面板 · ${fixtureName}` });
    await trigger.tap();
    const dialog = page.getByRole("dialog", { name: "项目控制面板" });
    await expect(dialog).toBeVisible();
    await expect(visible(page)).toHaveCount(0);
    await dialog.locator(".dialog-close").tap();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.waitForTimeout(500);
    await expect(visible(page)).toHaveCount(0);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(trigger).toBeFocused();
    await expect(visible(page)).toHaveText(fixtureName);
    await checkHit(trigger);
  });
});

test("native-hints Markdown preserves raw title text, links, images and untitled content", async ({ page, request }) => {
  const session = await (await request.post(`${chatApi}/sessions`, { data: { name: "Markdown hints fixture" } })).json();
  // Use the controlled plain reply branch rather than generating scope and proposal cards.
  const text = `fixture:chat\n\n[Guide](/readme "<em>Plain &amp; intact</em>")\n\n![Fixture alt](/missing-fixture.png "Image detail")\n\n[Untitled](/no-hint)`;
  expect((await request.post(`${chatApi}/sessions/${session.id}/messages`, { data: { content: text } })).ok()).toBeTruthy();
  await page.route("**/missing-fixture.png", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="20" />' }));
  await page.goto(`${project}?chat=${session.id}`);
  await expect(page.getByText("已收到。可以继续补充需求和参考材料。", { exact: true })).toBeVisible();
  const message = page.locator(".message.user .markdown");
  const link = message.getByRole("link", { name: "Guide" });
  const image = message.getByRole("img", { name: "Fixture alt" });
  const untitled = message.getByRole("link", { name: "Untitled" });
  await expect(link).toHaveAttribute("href", "/readme");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noreferrer");
  await expect(link).toHaveAccessibleDescription("<em>Plain & intact</em>");
  await expect(image).toHaveAttribute("src", "/missing-fixture.png");
  await expect(image).toHaveAttribute("alt", "Fixture alt");
  for (const [target, expected] of [[link, "<em>Plain & intact</em>"], [image, "Image detail"]] as const) {
    await target.hover();
    await checkHit(target);
    const tip = visible(page);
    await expect(tip).toHaveText(expected);
    await expect(tip.locator("*")).toHaveCount(0);
  }
  await untitled.hover();
  await checkHit(untitled);
  await page.waitForTimeout(500);
  await expect(visible(page)).toHaveCount(0);
  await untitled.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(link).toBeFocused();
  expect(await visible(page).allTextContents()).toEqual(["<em>Plain & intact</em>"]);
  const stored = await (await request.get(`${chatApi}/sessions/${session.id}/messages`)).json();
  expect(stored.find((item: Message) => item.role === "user").content).toBe(text);
});

test("native-hints message badges expose attention and completion in the current conversation", async ({ page, request }) => {
  const session = await (await request.post(`${chatApi}/sessions`, { data: { name: "Message badge hints fixture" } })).json();
  const badges = [
    { type: "attention", title: "需关注", detail: "这条消息需要你的关注或处理" },
    { type: "completion", title: "已完成", detail: "这条消息是已验证的交付成果" },
  ];
  for (const badge of badges) expect((await request.post(`/__test/messages/${session.id}`, { data: { type: badge.type, content: `Controlled ${badge.type}` } })).ok()).toBeTruthy();
  await page.goto(`${project}?chat=${session.id}`);
  for (const badge of badges) {
    const target = page.locator(`.message-type.${badge.type}`);
    await expect(target).toHaveText(badge.title);
    await target.hover();
    await checkHit(target);
    await expect(visible(page)).toHaveText(badge.detail);
  }
});

test("native-hints scope and proposal readers render titled Markdown in their active layer", async ({ page, request }) => {
  const session = await (await request.post(`${chatApi}/sessions`, { data: { name: "Reader hints fixture" } })).json();
  const send = await request.post(`${chatApi}/sessions/${session.id}/messages`, { data: { content: "fixture:scoped-proposal" } });
  expect(send.ok()).toBeTruthy();
  await expect.poll(async () => {
    const response = await request.get(`${chatApi}/sessions/${session.id}/messages`);
    return ((await response.json()) as Message[]).some(message => message.question?.purpose === "task-scope");
  }).toBe(true);
  await page.route(`**/sessions/${session.id}/messages`, async route => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const messages = await response.json() as Message[];
    await route.fulfill({ response, json: messages.map(message => message.question?.purpose === "task-scope" ? {
      ...message, content: `${message.content}\n\n[Scope link](/scope-source "Scope document title")`,
    } : message) });
  });
  await page.route(url => /\/proposals\/[^/]+\/file$/.test(url.pathname) && url.searchParams.get("path") === "tasks.md", async route => {
    const response = await route.fetch();
    const file = await response.json();
    await route.fulfill({ response, json: { ...file, content: `${file.content}\n\n[Reader link](/proposal-source "Proposal document title")` } });
  });
  await page.goto(`${project}?chat=${session.id}`);
  const scope = page.locator(".scope-markdown").getByRole("link", { name: "Scope link" });
  await scope.hover();
  await checkHit(scope);
  await expect(scope).toHaveAccessibleDescription("Scope document title");
  await expect(visible(page)).toHaveText("Scope document title");
  await page.getByRole("button", { name: "按此范围拟提案" }).click();
  await page.getByRole("button", { name: "查看提案" }).click();
  const dialog = page.getByRole("dialog", { name: "已评审的计划" });
  const reader = dialog.locator(".proposal-markdown").getByRole("link", { name: "Reader link" });
  await reader.hover();
  await checkHit(reader);
  await expect(reader).toHaveAttribute("href", "/proposal-source");
  await expect(reader).toHaveAccessibleDescription("Proposal document title");
  await expect(visible(page)).toHaveText("Proposal document title");
  await expect(dialog.locator(".tool-hint:visible")).toHaveText("Proposal document title");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(visible(page)).toHaveCount(0);
});
