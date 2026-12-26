import { expect, test } from "@playwright/test";
import type { Attachment, Message } from "../../src/shared/contracts";
import { atBottom, chatApi, editor, latest, messages, openScroll, output, paint, position, probeScroll, readHistory, seedScroll, switchScroll } from "./chat-scroll.fixture";
import { trackChatFixtureTasks } from "./chat-task.fixture";

const track = trackChatFixtureTasks();
const baseline = process.env.PIDONE_CHAT_SCROLL_BASE === "1";

for (const layout of ["desktop", "split", "touch"] as const) {
  test.describe(layout, () => {
    if (layout === "touch") test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test("first target frame is at the end after cold and cached switches", async ({ page, request }, info) => {
      const seed = await seedScroll(request);
      track(seed.taskId);
      await page.addInitScript(() => {
        const frames: Record<string, number[]> = {};
        Object.assign(window, { scrollFirstFrames: frames });
        const frame = () => {
          const list = document.querySelector<HTMLElement>(".workspace-chat .messages");
          const label = list?.querySelector("[data-message-id]")?.textContent?.match(/Scroll [ABC] 00/)?.[0];
          if (label && list?.checkVisibility({ visibilityProperty: true })) {
            const distances = frames[label] ??= [];
            if (distances.length < 8) distances.push(list.scrollHeight - list.clientHeight - list.scrollTop);
          }
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      const frames = () => page.evaluate(() => (window as unknown as { scrollFirstFrames: Record<string, number[]> }).scrollFirstFrames);
      const reset = () => page.evaluate(() => {
        const frames = (window as unknown as { scrollFirstFrames: Record<string, number[]> }).scrollFirstFrames;
        for (const key of Object.keys(frames)) delete frames[key];
      });
      let slow = true;
      let reads = 0;
      await page.route(`**${chatApi}/sessions/${seed.other}/messages`, async route => {
        reads++;
        if (slow) await new Promise(resolve => setTimeout(resolve, 280));
        await route.continue();
      });
      await openScroll(page, seed.main, layout === "split");
      await expect(messages(page)).toContainText("Scroll A 44");
      // Normalize the starting position only when measuring the old build;
      // it can already lose the bottom on the initial composer reflow.
      if (baseline) await messages(page).evaluate(el => { el.scrollTop = el.scrollHeight; });
      await atBottom(page);
      if (layout === "touch" && !baseline) {
        const touch = await page.context().newCDPSession(page);
        const box = (await messages(page).boundingBox())!;
        const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 3);
        await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        for (let step = 1; step <= 8; step++) {
          await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + step * 30 }] });
          await paint(page);
        }
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect(latest(page)).toBeVisible();
        await page.screenshot({ path: info.outputPath("chat-scroll-touch-reading.png") });
        await latest(page).tap();
        await atBottom(page);
      }
      await readHistory(page);
      if (!baseline && layout === "desktop") await page.screenshot({ path: info.outputPath("chat-scroll-desktop-reading.png") });
      await switchScroll(page, seed.other);
      await expect(messages(page)).toContainText("Scroll B 44");
      await expect.poll(async () => (await frames())["Scroll B 00"]?.length).toBe(8);
      const cold = (await frames())["Scroll B 00"]!;
      // Warm both entries; keep the subsequent refetch delayed so the test
      // observes cached history even though the query is already stale.
      await switchScroll(page, seed.main);
      await expect(messages(page)).toContainText("Scroll A 44");
      if (baseline) await messages(page).evaluate(el => { el.scrollTop = el.scrollHeight; });
      await readHistory(page);
      await reset();
      await switchScroll(page, seed.other);
      await expect.poll(async () => (await frames())["Scroll B 00"]?.length).toBe(8);
      const warm = (await frames())["Scroll B 00"]!;
      slow = false;
      await reset();
      await switchScroll(page, seed.main);
      await expect.poll(async () => (await frames())["Scroll A 00"]?.length).toBe(8);
      const back = (await frames())["Scroll A 00"]!;
      await info.attach("switch-frames.json", { body: JSON.stringify({ layout, cold, warm, back, reads }), contentType: "application/json" });
      console.log(`scroll first frames ${layout}: ${JSON.stringify({ cold, warm, back })}`);
      if (baseline) {
        expect(Math.max(...warm, ...back)).toBeGreaterThan(100);
        return;
      }
      for (const group of [cold, warm, back]) expect(Math.max(...group)).toBeLessThanOrEqual(2);
      // The standalone transcript is shorter than the split transcript.
      // Read far enough back that switching layouts need not clamp at its end.
      await readHistory(page, layout === "split" ? -2800 : -580);
      const { top } = await position(page);
      await editor(page).fill("保留 A 草稿");
      await page.locator(".session-trigger").click();
      await page.locator(".session-trigger").click();
      await expect(editor(page)).toHaveText("保留 A 草稿");
      expect((await position(page)).top).toBeLessThan((await position(page)).end - 100);
      expect(top).toBeGreaterThan(0);
      if (layout === "split") {
        await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
        await expect(latest(page)).toBeVisible();
        await expect(editor(page)).toHaveText("保留 A 草稿");
      }
      await switchScroll(page, seed.task, "Task 会话");
      await expect(messages(page)).toContainText("Scroll C 44");
      await atBottom(page);
    });
  });
}

for (const order of ["sse-first", "http-first", "failure", "read", "switch", "source"] as const) {
  test(`confirmed composer send respects operation order: ${order}`, async ({ page, request }, info) => {
    test.skip(baseline && order !== "sse-first");
    const seed = await seedScroll(request);
    track(seed.taskId);
    const text = `accepted scroll fixture ${order}`;
    let accepted: Message | undefined;
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    let posted = false;
    const endpoint = `**${chatApi}/sessions/${seed.main}/messages`;
    await page.route(endpoint, async route => {
      if (route.request().method() !== "POST") return route.continue();
      posted = true;
      await wait;
      if (order === "failure" && !accepted) return route.fulfill({ status: 503, body: "fixture failure" });
      if (order === "http-first" && !accepted) {
        accepted = { id: "http-first-message", sessionId: seed.main, content: text, createdAt: new Date().toISOString(),
          role: "user", type: "normal", taskId: null, attachments: [], delivery: null, proposal: null, question: null, replyToQuestionId: null };
        return route.fulfill({ json: { message: accepted } });
      }
      if (accepted) return route.fulfill({ json: { message: accepted } });
      return route.continue();
    });
    if (order === "http-first") await page.addInitScript(() => {
      const Native = window.EventSource;
      window.EventSource = class extends Native {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init);
          Object.assign(window, { scrollSse: this });
        }
      };
    });
    await probeScroll(page);
    await openScroll(page, seed.main);
    await expect(messages(page)).toContainText("Scroll A 44");
    await atBottom(page);
    await readHistory(page);
    await editor(page).fill(text);
    if (order === "sse-first" || order === "failure") await page.getByRole("button", { name: "发送消息", exact: true }).click();
    else await editor(page).press("Enter");
    await expect.poll(() => posted).toBe(true);
    const submitted = await position(page);
    expect(submitted.end - submitted.top).toBeGreaterThan(100);
    if (order === "sse-first") {
      // Real runtime and native SSE in the same project, while the browser's
      // normal POST is still waiting for its response.
      const response = await request.post(`${chatApi}/sessions/${seed.main}/messages`, { data: { content: text, attachments: [], references: [] } });
      expect(response.ok()).toBeTruthy();
      accepted = (await response.json()).message as Message;
      await expect(messages(page).locator(`[data-message-id="${accepted.id}"]`)).toHaveCount(1);
      expect((await position(page)).top).toBe(submitted.top);
    } else if (order === "read") {
      await readHistory(page, -230);
    } else if (order === "switch") {
      await switchScroll(page, seed.other);
      await expect(messages(page)).toContainText("Scroll B 44");
      await editor(page).fill("B 保留草稿");
      await switchScroll(page, seed.main);
      await expect(messages(page)).toContainText("Scroll A 44");
      await atBottom(page);
      await readHistory(page);
    } else if (order === "source") {
      await page.locator(".message-trigger").click();
      await page.locator("#message-center-panel").getByRole("button").filter({ hasText: `原消息定位 ${seed.main}` }).click();
      await expect(messages(page).locator(`[data-message-id="${seed.sourceId}"]`)).toBeFocused();
    }
    const before = await position(page);
    await page.evaluate(() => { window.scrollWrites.length = 0; });
    release();
    if (order === "failure") {
      await expect(page.locator(".chat-error")).toContainText("发送状态未确认");
      await expect(editor(page)).toHaveText(text);
      expect((await position(page)).top).toBe(before.top);
      await page.unroute(endpoint);
      await editor(page).press("Enter");
      await expect(editor(page)).toBeEmpty();
      await atBottom(page);
      return;
    }
    await expect(editor(page)).toBeEmpty();
    await expect(messages(page).locator(".message.user").filter({ hasText: text })).toHaveCount(1);
    if (order === "http-first") {
      await atBottom(page);
      await readHistory(page);
      const reading = await position(page);
      // Reuse the actual application EventSource listener for an accepted
      // message that arrives after the HTTP cache insertion.
      const writes = await page.evaluate(() => window.scrollWrites.length);
      await page.evaluate(({ message }) => {
        (window as unknown as { scrollSse: EventSource }).scrollSse.dispatchEvent(new MessageEvent("change", {
          data: JSON.stringify({ seq: 100_000, kind: "message", sessionId: message.sessionId, data: { message } }),
        }));
      }, { message: accepted! });
      await output(request, seed.main, "event follows confirmation");
      await expect(messages(page)).toContainText("event follows confirmation");
      expect((await position(page)).top).toBe(reading.top);
      expect(await page.evaluate(() => window.scrollWrites.length)).toBe(writes);
    } else if (order === "sse-first") {
      const settled = await position(page);
      await info.attach("send-positions.json", { body: JSON.stringify({ before, settled }), contentType: "application/json" });
      console.log(`scroll send positions: ${JSON.stringify({ before, settled })}`);
      if (baseline) expect(settled.end - settled.top).toBeGreaterThan(100);
      else await atBottom(page);
    } else {
      await paint(page);
      expect((await position(page)).top).toBe(before.top);
      expect(await page.evaluate(() => window.scrollWrites.length)).toBe(0);
      if (order === "source") await expect(messages(page).locator(`[data-message-id="${seed.sourceId}"]`)).toBeFocused();
      if (order === "switch") {
        await switchScroll(page, seed.other);
        await expect(editor(page)).toHaveText("B 保留草稿");
      }
    }
  });
}

test("follow writes only on growth, stops during reading, and resumes via keyboard or hand scroll", async ({ page, request }, info) => {
  const seed = await seedScroll(request);
  track(seed.taskId);
  await probeScroll(page);
  await openScroll(page, seed.main);
  await expect(messages(page)).toContainText("Scroll A 44");
  await output(request, seed.main, "steady-line: ");
  await expect(messages(page)).toContainText("steady-line:");
  await atBottom(page);
  const counts = async (action: () => Promise<void>) => {
    await paint(page);
    await page.evaluate(() => { window.scrollWrites.length = 0; });
    const before = await position(page);
    await action();
    await paint(page);
    const after = await position(page);
    return { before, after, writes: await page.evaluate(() => window.scrollWrites.length), moved: await page.evaluate(() => window.scrollWrites.filter(row => Math.abs(row.to - row.from) > 1).length) };
  };
  const stable = await counts(async () => {
    for (let i = 1; i <= 14; i++) {
      await output(request, seed.main, "x");
      await expect(messages(page).locator(".streaming .markdown")).toHaveText(`steady-line: ${"x".repeat(i)}`);
    }
  });
  const growing = await counts(async () => {
    const text = Array.from({ length: 24 }, (_, i) => `\n\nGrowth paragraph ${i}`).join("");
    await output(request, seed.main, text);
    await expect(messages(page)).toContainText("Growth paragraph 23");
    await atBottom(page);
  });
  await readHistory(page);
  const reading = await counts(async () => {
    await output(request, seed.main, "\n\n" + "阅读期间继续更新。".repeat(140) + "reading tail");
    await expect(messages(page)).toContainText("reading tail");
  });
  const background = await counts(async () => {
    for (let i = 0; i < 12; i++) await output(request, seed.other, "background ");
    await page.waitForTimeout(200);
  });
  console.log(`scroll writes: ${JSON.stringify({ stable, growing, reading, background })}`);
  await info.attach("scroll-writes.json", { body: JSON.stringify({ stable, growing, reading, background }), contentType: "application/json" });
  expect(stable.after.end).toBe(stable.before.end);
  expect(growing.after.end).toBeGreaterThan(growing.before.end);
  expect(growing.moved).toBeGreaterThan(0);
  if (baseline) { expect(stable.writes).toBeGreaterThan(0); return; }
  expect(stable.writes).toBe(0);
  expect(reading.writes).toBe(0);
  expect(reading.after.top).toBe(reading.before.top);
  expect(background.writes).toBe(0);
  await latest(page).focus();
  await expect(latest(page)).toHaveAttribute("data-tooltip", "回到最新");
  await expect.poll(() => latest(page).evaluate(el => getComputedStyle(el, "::before").content)).toContain("回到最新");
  await latest(page).press("Enter");
  await atBottom(page);
  await expect(latest(page)).toHaveCount(0);
  await expect(messages(page)).toBeFocused();
  const bottomBeforeKey = (await position(page)).top;
  await page.keyboard.press("PageUp");
  await expect(latest(page)).toBeVisible();
  // Let Chromium's native keyboard scroll settle before changing direction.
  await expect.poll(async () => (await position(page)).top).toBeLessThan(bottomBeforeKey - 400);
  await page.waitForTimeout(150);
  const box = (await messages(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 20_000);
  await atBottom(page);
  await expect(latest(page)).toHaveCount(0);
  await page.getByRole("button", { name: "展开多行输入" }).click();
  await atBottom(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await atBottom(page);
  await output(request, seed.main, "\n\nFinal resume marker");
  await expect(messages(page)).toContainText("Final resume marker");
  await atBottom(page);
});

test("trusted multiline paste and width changes keep following without stealing focus or returning from history", async ({ page, request }, info) => {
  test.skip(baseline);
  const seed = await seedScroll(request);
  track(seed.taskId);
  await openScroll(page, seed.main, true);
  await expect(messages(page)).toContainText("Scroll A 44");
  await atBottom(page);
  const input = editor(page);
  await input.focus();
  await page.keyboard.type("benchmarkdraft");
  await input.press("Shift+Enter");
  await atBottom(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const paste = "Next line for a multiline paste\nThird line for a multiline paste\n" + "自然折行重排".repeat(95);
  await page.evaluate(text => navigator.clipboard.writeText(text), paste);
  const before = await position(page);
  const inputHeight = () => input.evaluate(el => el.getBoundingClientRect().height);
  const height = await inputHeight();
  await page.keyboard.press("Control+v");
  await expect(input).toContainText("自然折行重排".repeat(95));
  await expect(input).toBeFocused();
  await paint(page);
  const after = await position(page);
  const grownHeight = await inputHeight();
  const record = { before, after, height, grownHeight, arrow: await latest(page).isVisible() };
  console.log(`trusted paste ${JSON.stringify(record)}`);
  await info.attach("trusted-paste.json", { body: JSON.stringify(record), contentType: "application/json" });
  expect(grownHeight - height).toBeGreaterThan(200);
  expect(after.end - after.top).toBeLessThanOrEqual(2);
  expect(record.arrow).toBe(false);

  const divider = page.locator(".chat-sidebar-resize");
  const box = (await divider.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 160, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(inputHeight).toBeLessThan(grownHeight - 50);
  await atBottom(page);
  await expect(input).toBeFocused();
  // Narrow mode uses standalone Chat. Switch while it is still visible so
  // the width test does not accidentally sample a hidden message viewport.
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(messages(page)).toBeVisible();
  await atBottom(page);
  // The pending draft survives; in the narrow layout neither reading nor
  // paste steals focus from the composer.
  await expect(input).toContainText("自然折行重排".repeat(95));
  await input.focus();
  await readHistory(page);
  await page.evaluate(() => navigator.clipboard.writeText("read while pasting\n".repeat(10)));
  await page.keyboard.press("Control+v");
  await expect(input).toContainText("read while pasting");
  await expect(latest(page)).toBeVisible();
  const reading = await position(page);
  expect(reading.end - reading.top).toBeGreaterThan(100);
  await expect(input).toBeFocused();
});

test("native scrollbar layout preserves following and history across divider reflow", async ({ playwright, baseURL, request }) => {
  test.skip(baseline);
  const browser = await playwright.chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 1000 } });
    const seed = await seedScroll(request);
    track(seed.taskId);
    await openScroll(page, seed.main, true);
    await expect(messages(page)).toContainText("Scroll A 44");
    const input = editor(page);
    const list = messages(page);
    expect(await list.evaluate(el => el.getBoundingClientRect().width - el.clientWidth)).toBeGreaterThan(0);
    const draft = `first line\n${"中".repeat(52)}`;
    await input.fill(draft);
    const checkpoint = async (label: string) => {
      await paint(page);
      const sample = {
        ...(await list.evaluate(el => ({ top: el.scrollTop, end: el.scrollHeight - el.clientHeight,
          viewport: el.clientHeight, following: el.hasAttribute("data-follow-bottom") }))),
        editor: await input.evaluate(el => ({ width: el.clientWidth, height: el.clientHeight })),
        arrow: await latest(page).isVisible(),
      };
      console.log(`native reflow ${label} ${JSON.stringify(sample)}`);
      expect(sample.end - sample.top, label).toBeLessThanOrEqual(2);
      expect(sample.following, label).toBe(true);
      expect(sample.arrow, label).toBe(false);
    };
    await checkpoint("draft");
    const divider = page.locator(".chat-sidebar-resize");
    const drag = async (delta: number, check?: typeof checkpoint) => {
      const box = (await divider.boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await check?.("divider down");
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(x + delta * i / 4, y);
        if (check) await check(`${delta > 0 ? "widen" : "narrow"} ${i}`);
        else await paint(page);
      }
      await page.mouse.up();
      await check?.("divider up");
    };
    await drag(185, checkpoint);
    await drag(-185, checkpoint);
    await expect(input).toBeFocused();
    await expect(input).toHaveJSProperty("innerText", draft);

    // Repeat the same reflow far enough back that neither end clamps us.
    await readHistory(page, -2600);
    await expect(latest(page)).toBeVisible();
    await drag(185);
    await paint(page);
    expect(await list.evaluate(el => el.hasAttribute("data-follow-bottom"))).toBe(false);
    const reading = await position(page);
    console.log(`native reflow reading ${JSON.stringify(reading)}`);
    expect(reading.end - reading.top).toBeGreaterThan(100);
    await expect(latest(page)).toBeVisible();
    await expect(input).toHaveJSProperty("innerText", draft);
    await expect(input).toBeFocused();
    await output(request, seed.main, "\\n\\nReply after native reflow".repeat(16));
    await expect(list).toContainText("Reply after native reflow");
    await paint(page);
    expect((await position(page)).top).toBe(reading.top);
    await latest(page).click();
    await checkpoint("return to latest");
    await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
    await page.setViewportSize({ width: 360, height: 720 });
    await checkpoint("narrow standalone");
  } finally {
    await browser.close();
  }
});

test("native scrollbar drag stops following and protects against later reply growth", async ({ playwright, baseURL, request }) => {
  test.skip(baseline);
  // Full Chromium exposes a native thumb; the default headless shell doesn't.
  const browser = await playwright.chromium.launch({ channel: "chromium", ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ baseURL, locale: "zh-CN", viewport: { width: 1440, height: 1000 } });
    const seed = await seedScroll(request);
    track(seed.taskId);
    await probeScroll(page);
    await openScroll(page, seed.main, true);
    await expect(messages(page)).toContainText("Scroll A 44");
    await atBottom(page);
    const list = messages(page);
    const { x, y, gutter } = await list.evaluate(el => {
      const box = el.getBoundingClientRect();
      const gutter = box.width - el.clientWidth;
      return { x: box.right - gutter / 2, y: box.bottom - 20, gutter };
    });
    expect(gutter).toBeGreaterThan(0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 100, { steps: 5 });
    await expect(latest(page)).toBeVisible();
    const reading = await position(page);
    expect(reading.end - reading.top).toBeGreaterThan(100);
    await page.evaluate(() => { window.scrollWrites.length = 0; });
    await output(request, seed.main, Array.from({ length: 24 }, (_, i) => `\n\nScrollbar growth ${i}`).join(""));
    await expect(messages(page)).toContainText("Scrollbar growth 23");
    await paint(page);
    expect((await position(page)).top).toBe(reading.top);
    expect(await page.evaluate(() => window.scrollWrites.length)).toBe(0);
    await page.mouse.up();
    await latest(page).click();
    await atBottom(page);
    console.log(`scrollbar drag paused at ${JSON.stringify(reading)}; growth wrote 0 positions`);
  } finally {
    await browser.close();
  }
});

test("a late image load adjusts the message viewport without losing composer focus", async ({ page, request }) => {
  test.skip(baseline);
  const seed = await seedScroll(request);
  track(seed.taskId);
  // BMP is easy to generate; serve it as a browser-decoded 96 x 120 bitmap.
  const width = 96, height = 120;
  const image = Buffer.alloc(54 + width * height * 3, 0);
  image.write("BM");
  image.writeUInt32LE(image.length, 2);
  image.writeUInt32LE(54, 10);
  image.writeUInt32LE(40, 14);
  image.writeInt32LE(width, 18);
  image.writeInt32LE(height, 22);
  image.writeUInt16LE(1, 26);
  image.writeUInt16LE(24, 28);
  image.fill(190, 54);
  let allowImage!: () => void;
  const pendingImage = new Promise<void>(resolve => { allowImage = resolve; });
  const attachment: Omit<Attachment, "messageId"> = { id: "scroll-fixture-image", sessionId: seed.main, name: "Late image.png", mimeType: "image/png", size: image.length };
  await page.route(`**${chatApi}/sessions/${seed.main}/attachments/${attachment.id}`, async route => {
    await pendingImage;
    await route.fulfill({ body: image, contentType: "image/bmp" });
  });
  await page.route(`**${chatApi}/sessions/${seed.main}/messages`, async route => {
    const response = await route.fetch();
    const rows = await response.json() as Message[];
    const tail = rows.at(-1)!;
    await route.fulfill({ response, json: [...rows.slice(0, -1), { ...tail, role: "user", attachments: [{ ...attachment, messageId: tail.id }] }] });
  });
  await openScroll(page, seed.main);
  await expect(messages(page)).toContainText("Scroll A 44");
  const img = messages(page).getByRole("img", { name: attachment.name });
  await expect(img).toBeAttached();
  // Production thumbnails reserve space. Simulate an attachment that acquires
  // intrinsic dimensions after the transcript has already painted.
  await page.addStyleTag({ content: ".sent-image img { height: auto; }" });
  await atBottom(page);
  await editor(page).focus();
  const { end } = await position(page);
  allowImage();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBe(height);
  expect((await position(page)).end).toBeGreaterThan(end);
  await atBottom(page);
  await expect(editor(page)).toBeFocused();
});
