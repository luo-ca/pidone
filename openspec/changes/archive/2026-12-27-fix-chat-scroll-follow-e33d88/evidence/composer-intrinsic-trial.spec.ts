import { expect, test, type Page } from "@playwright/test";
import { atBottom, editor, messages, openScroll, paint, seedScroll, switchScroll } from "./chat-scroll.fixture";
import { trackChatFixtureTasks } from "./chat-task.fixture";

const track = trackChatFixtureTasks();

async function geometry(page: Page, state: string) {
  await paint(page);
  const record = await editor(page).evaluate(root => {
    const composer = root.closest(".composer")!;
    const list = document.querySelector(".workspace-chat .messages")!;
    const fileRow = composer.querySelector(".draft-files");
    const range = document.createRange();
    const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const tops = new Set<number>();
    for (let node = text.nextNode(); node; node = text.nextNode()) {
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 0) tops.add(rect.top);
    }
    const selection = getSelection();
    return {
      viewport: [innerWidth, innerHeight],
      editorWidth: root.getBoundingClientRect().width,
      editorHeight: root.getBoundingClientRect().height,
      clientWidth: root.clientWidth, clientHeight: root.clientHeight, scrollHeight: root.scrollHeight,
      innerScrollTop: root.scrollTop, inlineHeight: root.style.height,
      lines: tops.size,
      composerTop: composer.getBoundingClientRect().top, composerHeight: composer.getBoundingClientRect().height,
      listHeight: list.getBoundingClientRect().height,
      listBottomGap: list.scrollHeight - list.clientHeight - list.scrollTop,
      fileRowHeight: fileRow?.getBoundingClientRect().height ?? 0,
      sendBottom: composer.querySelector('button[type="submit"]')!.getBoundingClientRect().bottom,
      active: document.activeElement === root,
      focusOffset: selection && root.contains(selection.focusNode) ? selection.focusOffset : null,
      documentScroll: [scrollX, scrollY, document.documentElement.scrollWidth],
    };
  });
  return { state, ...record };
}

test("compare intrinsic composer with native scrollbar geometry", async ({ request, playwright, baseURL }, info) => {
  // The real desktop binary, not Playwright's default shell with hidden scrollbars.
  const browser = await playwright.chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--hide-scrollbars"] });
  const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 1000 }, locale: "zh-CN" });
  const samples: Awaited<ReturnType<typeof geometry>>[] = [];
  const sample = async (state: string) => { samples.push(await geometry(page, state)); };
  try {
    const seed = await seedScroll(request);
    track(seed.taskId);
    await openScroll(page, seed.main, true);
    await expect(messages(page)).toContainText("Scroll A 44");
    await atBottom(page);
    const input = editor(page);
    await sample("split empty");
    await input.focus();
    await page.keyboard.type("first line");
    await input.press("Shift+Enter");
    await page.keyboard.type("second line");
    await sample("split two typed lines");
    await input.press("Control+z");
    await expect(input).toBeFocused();
    await sample("split undo");
    const wrapProbe = `first line\n${"中".repeat(23)}`;
    await input.fill(wrapProbe);
    await sample("split wrap boundary");
    await page.screenshot({ path: info.outputPath("split-wrap-boundary.png") });
    const expand = page.getByRole("button", { name: "展开多行输入", exact: true });
    await expand.click();
    await expect(input).toBeFocused();
    await sample("split wrap boundary expanded");
    await page.getByRole("button", { name: "收起多行输入", exact: true }).click();
    await expect(input).toBeFocused();
    await sample("split wrap boundary collapsed");
    await expect(input).toHaveJSProperty("innerText", wrapProbe);
    await input.fill(`first line\n${"中".repeat(52)}`);
    const handle = page.locator(".chat-sidebar-resize");
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 185, y, { steps: 4 });
    await page.mouse.up();
    await sample("split widened");
    await page.mouse.move(x + 185, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.up();
    await sample("split narrowed");
    await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 720 });
      await expect(input).toBeVisible();
      await input.fill(`first line\n${"中".repeat(width === 390 ? 20 : 18)}`);
      await sample(`${width} wrap boundary`);
      await page.screenshot({ path: info.outputPath(`wrap-boundary-${width}.png`) });
    }
    await input.fill("@tracked.txt");
    await input.press("End");
    const option = page.getByRole("option", { name: /tracked\.txt/ });
    await expect(option).toHaveCount(1);
    await input.press("Enter");
    await expect(input.locator(".chat-reference")).toHaveText("@ignored-fixture/tracked.txt");
    await input.press("Shift+Enter");
    await page.keyboard.insertText("非常长的自然换行 ".repeat(340));
    await page.locator(".workspace-chat input[type=file]").setInputFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("isolated attachment") });
    await expect(page.locator(".draft-file")).toHaveCount(1);
    await sample("360 capped rich draft");
    await page.screenshot({ path: info.outputPath("capped-rich-360.png") });
    const text = await input.innerText();
    await switchScroll(page, seed.other);
    await expect(messages(page)).toContainText("Scroll B 44");
    await sample("360 other session empty");
    await switchScroll(page, seed.main);
    await expect(input).toHaveJSProperty("innerText", text);
    await expect(input.locator(".chat-reference")).toHaveText("@ignored-fixture/tracked.txt");
    await expect(page.locator(".draft-file")).toHaveCount(1);
    await sample("360 restored rich draft");
  } finally {
    console.log(JSON.stringify({ chromium: browser.version(), samples }));
    await info.attach("intrinsic-geometry.json", { body: JSON.stringify({ chromium: browser.version(), samples }, null, 2), contentType: "application/json" });
    await browser.close();
  }
});
