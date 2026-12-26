import { expect, test } from "@playwright/test";
import { atBottom, chatApi, editor, messages, openScroll, paint, seedScroll, switchScroll } from "./chat-scroll.fixture";

import { trackChatFixtureTasks } from "./chat-task.fixture";

const realPaste = process.env.PIDONE_COMPOSER_TRUSTED_PASTE === "1";
const diagnostic = process.env.PIDONE_COMPOSER_REPORT_ONLY === "1";

const track = trackChatFixtureTasks();
const trial = process.env.PIDONE_COMPOSER_OBSERVER_TRIAL === "1";

test("trusted draft edits do not rebuild the width observer or move the transcript for a same-height edit", async ({ page, request }, info) => {
  const seed = await seedScroll(request);
  track(seed.taskId);
  await page.addInitScript(() => {
    const counts = { observe: 0, disconnect: 0, widthReads: 0, messageHeightReads: 0, writes: 0 };
    Object.assign(window, { composerCounts: counts });
    const NativeObserver = ResizeObserver;
    window.ResizeObserver = class extends NativeObserver {
      private editor = false;
      observe(node: Element, options?: ResizeObserverOptions) {
        if (node.id === "chat-draft") { this.editor = true; counts.observe++; }
        super.observe(node, options);
      }
      disconnect() {
        if (this.editor) counts.disconnect++;
        super.disconnect();
      }
    };
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      if (this.id === "chat-draft") counts.widthReads++;
      return rect.call(this);
    };
    for (const key of ["clientHeight", "scrollHeight"] as const) {
      const d = Object.getOwnPropertyDescriptor(Element.prototype, key)!;
      Object.defineProperty(Element.prototype, key, { ...d, get() {
        if (this.matches(".workbench-messages")) counts.messageHeightReads++;
        return d.get!.call(this);
      } });
    }
    const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    Object.defineProperty(Element.prototype, "scrollTop", { ...top, set(value: number) {
      if (this.matches(".workbench-messages")) counts.writes++;
      top.set!.call(this, value);
    } });
  });
  await openScroll(page, seed.main, true);
  await expect(messages(page)).toContainText("Scroll A 44");
  await atBottom(page);
  const input = editor(page);
  const count = () => page.evaluate(() => Reflect.get(window, "composerCounts") as Record<string, number>);
  const size = () => input.evaluate(node => ({ width: node.clientWidth, height: node.clientHeight }));
  await input.focus();
  await paint(page);
  const empty = await size();
  const before = await count();
  await page.keyboard.type("benchmarkdraft", { delay: 75 });
  await expect(input).toHaveText("benchmarkdraft");
  await paint(page);
  const unchanged = await size();
  const after = await count();
  const keys = Object.fromEntries(Object.keys(after).map(k => [k, after[k]! - before[k]!]));
  expect(unchanged).toEqual(empty);
  expect(keys.writes).toBe(0);
  if (trial) expect(keys).toEqual({ observe: 0, disconnect: 0, widthReads: 0, messageHeightReads: 0, writes: 0 });
  else {
    expect(keys.observe).toBe(14);
    expect(keys.disconnect).toBe(14);
    expect(keys.widthReads).toBeGreaterThanOrEqual(14);
    expect(keys.messageHeightReads).toBeGreaterThanOrEqual(14);
  }
  await input.press("Shift+Enter");
  // Read the state of the immediate next rendering opportunity, before
  // any ResizeObserver callback in that frame can repair a bad bottom.
  const paste = "Next line for a multiline paste\nThird line for a multiline paste\n" + "自然折行重排".repeat(95);
  await paint(page);
  const read = () => input.evaluate(node => {
    const list = document.querySelector(".workspace-chat .messages")!;
    return { height: node.clientHeight, cssHeight: (node as HTMLElement).style.height, top: list.scrollTop,
      end: list.scrollHeight - list.clientHeight, follow: list.hasAttribute("data-follow-bottom"),
      focus: document.activeElement?.id, scroll: node.scrollTop };
  });
  const beforePaste = await read();
  await input.evaluate(node => node.addEventListener("paste", e => {
    requestAnimationFrame(() => {
      const list = document.querySelector(".workspace-chat .messages")!;
      Object.assign(window, { pasteFrame: { trusted: e.isTrusted, height: node.clientHeight, top: list.scrollTop,
        end: list.scrollHeight - list.clientHeight, follow: list.hasAttribute("data-follow-bottom"), focus: document.activeElement?.id } });
    });
  }, { once: true, capture: true }));
  if (realPaste) {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(text => navigator.clipboard.writeText(text), paste);
    await page.keyboard.press("Control+v");
  } else await input.evaluate((node, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, paste);
  await paint(page);
  const firstPasteFrame = await page.evaluate(() => Reflect.get(window, "pasteFrame"));
  const settled = await read();
  console.log(`paste first rAF ${JSON.stringify({ keys, empty, beforePaste, firstPasteFrame, settled, postProbe: await count() })}`);
  expect(firstPasteFrame.height).toBeGreaterThan(empty.height);
  const checks = [{ stage: "paste", ...settled }];
  const checkBottom = async (stage: string) => {
    await paint(page);
    const row = { stage, ...await read() };
    checks.push(row);
    if (diagnostic && row.end - row.top > 2) await page.getByRole("button", { name: "回到最新" }).click();
    else expect(row.end - row.top, stage).toBeLessThanOrEqual(2);
  };
  await checkBottom("paste settled");
  const beforeWidth = await size();
  const divider = page.getByRole("separator", { name: "调整左侧 Chat 宽度" });
  await divider.focus();
  for (let i = 0; i < 8; i++) await divider.press("ArrowRight");
  await expect.poll(async () => (await size()).height).toBeLessThan(beforeWidth.height);
  const wider = await size();
  await checkBottom("wider split");
  const files = page.getByRole("button", { name: "移除附件 geometry.txt" });
  await page.locator(".workspace-chat input[type=file]").setInputFiles({ name: "geometry.txt", mimeType: "text/plain", buffer: Buffer.from("geometry") });
  await expect(files).toBeVisible();
  await checkBottom("attachment added");
  await files.click();
  await input.fill("");
  expect((await size()).height).toBe(empty.height);
  await checkBottom("cleared");
  await page.getByRole("button", { name: "展开多行输入" }).click();
  const expanded = (await size()).height;
  expect(expanded).toBeGreaterThan(empty.height);
  await checkBottom("expanded");
  await page.getByRole("button", { name: "收起多行输入" }).click();
  expect((await size()).height).toBe(empty.height);
  await checkBottom("collapsed");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await input.fill("自然折行重排".repeat(60));
  const mobile = await size();
  expect(mobile.height).toBeGreaterThan(empty.height);
  await checkBottom("mobile wrap");
  const result = { keys, empty, unchanged, beforePaste, firstPasteFrame, beforeWidth, wider, expanded, mobile, checks };
  console.log(JSON.stringify(result));
  await info.attach("composer-geometry.json", { body: JSON.stringify(result), contentType: "application/json" });
});

test("review status removes and remounts the same Task's draft editor", async ({ page, request }, info) => {
  test.skip(!trial, "observer lifecycle checked on the trial");
  const seed = await seedScroll(request);
  track(seed.taskId);
  await page.addInitScript(() => {
    let observations = 0, disconnections = 0;
    const stream = EventSource;
    window.EventSource = class extends stream {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        Object.assign(window, { composerTestSse: this });
      }
    };
    const Native = ResizeObserver;
    window.ResizeObserver = class extends Native {
      private editor = false;
      observe(node: Element, options?: ResizeObserverOptions) {
        if (node.id === "chat-draft") { this.editor = true; observations++; }
        super.observe(node, options);
      }
      disconnect() {
        if (this.editor) disconnections++;
        super.disconnect();
      }
    };
    Object.assign(window, { observerCounts: () => ({ observations, disconnections }) });
  });
  const snapshot = await (await request.get(`${chatApi}/snapshot`)).json();
  let status = "paused";
  // Route only the snapshot to exercise a real re-render of the same Chat
  // when the task status changes; native workbench actions below refresh it.
  await page.route(`**${chatApi}/snapshot`, route => route.fulfill({ json: {
    ...snapshot, tasks: snapshot.tasks.map((row: { id: string }) => row.id === seed.taskId ? { ...row, status } : row),
  } }));
  await openScroll(page, seed.task, true);
  const input = editor(page);
  const draft = "自然折行重排".repeat(25);
  await input.fill(draft);
  await atBottom(page);
  const before = await page.evaluate(() => Reflect.get(window, "observerCounts")());
  const height = await input.evaluate(node => node.clientHeight);
  const refreshSnapshot = async () => {
    // Explicitly reconnect the actual browser SSE listener; its open path
    // reconciles the snapshot rather than switching or remounting Chat.
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "composerTestSse").readyState)).toBe(1);
    await request.post("/__test/evolution/connection", { data: { blocked: true } });
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "composerTestSse").readyState)).toBe(0);
    const reconnected = page.waitForResponse(response => new URL(response.url()).pathname === `${chatApi}/events` && response.status() === 200, { timeout: 30_000 });
    await request.post("/__test/evolution/connection", { data: { blocked: false } });
    await reconnected;
  };
  status = "pending_review";
  await refreshSnapshot();
  await expect(page.getByRole("button", { name: "进入验收" })).toBeVisible();
  await expect(input).toHaveCount(0);
  const gone = await page.evaluate(() => Reflect.get(window, "observerCounts")());
  expect(gone).toEqual({ observations: before.observations, disconnections: before.disconnections + 1 });
  status = "paused";
  await refreshSnapshot();
  await expect(input).toHaveText(draft);
  expect(await input.evaluate(node => node.clientHeight)).toBe(height);
  const restored = await page.evaluate(() => Reflect.get(window, "observerCounts")());
  expect(restored).toEqual({ observations: before.observations + 1, disconnections: gone.disconnections });
  await atBottom(page);
  await switchScroll(page, seed.main);
  await expect(messages(page)).toContainText("Scroll A 44");
  await switchScroll(page, seed.task, "Task 会话");
  await expect(input).toHaveText(draft);
  await atBottom(page);
  const result = { before, gone, restored, height };
  console.log(JSON.stringify(result));
  await info.attach("composer-remount.json", { body: JSON.stringify(result), contentType: "application/json" });
});
