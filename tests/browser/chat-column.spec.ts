import { test, expect, type Page, type APIRequestContext } from "@playwright/test";

const createdTasks = new Set<string>();
const runningTasks = new Set<string>();
test.afterEach(async ({request}) => {
  for (const id of createdTasks) {
    if (runningTasks.has(id)) {
      const paused = await request.post(`/api/projects/P-000000000001/tasks/${id}/pause`);
      expect(paused.ok()).toBeTruthy();
    }
    const removed=await request.post("/api/projects/P-000000000001/tasks/"+id+"/delete");
    expect(removed.ok()).toBeTruthy();
    const purged=await request.post("/api/projects/P-000000000001/tasks/"+id+"/purge",{data:{confirmed:true}});
    expect(purged.ok()).toBeTruthy();
  }
  createdTasks.clear();
  runningTasks.clear();
});
async function openChat(page: Page, request: APIRequestContext, target: "main" | "task", running = false) {
  let session;
  if (target === "main") {
    session = await (await request.post("/api/projects/P-000000000001/sessions", { data: { name: "阅读列验证" } })).json();
  } else if (running) {
    const { task, other } = await (await request.post("/__test/live/setup")).json();
    createdTasks.add(task.id); createdTasks.add(other.id); runningTasks.add(task.id);
    const snapshot = await (await request.get('/api/projects/P-000000000001/snapshot')).json();
    session = snapshot.sessions.find((row: { taskId?: string }) => row.taskId === task.id);
    expect(session).toBeTruthy();
  } else {
    session = (await (await request.post("/__test/chat/task", { data: { status: "paused" } })).json()).session;
  }
  if(session.taskId) createdTasks.add(session.taskId);
  await page.addInitScript(id => localStorage.setItem("pidone-ui:P-000000000001", JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), session.id);
  await page.goto("/projects/P-000000000001");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  await expect(page.getByRole("textbox", { name: "输入消息" })).toBeVisible();
  return session;
}

async function aligned(page: Page, selector: string) {
  const composer = (await page.locator(".composer").boundingBox())!;
  const message = (await page.locator(selector).first().boundingBox())!;
  const deck = (await page.locator(".chat-body").boundingBox())!;
  expect(composer.width).toBeLessThanOrEqual(769);
  expect(Math.abs(composer.x - message.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(composer.x + composer.width - message.x - message.width)).toBeLessThanOrEqual(1);
  expect(Math.abs((composer.x + composer.width / 2) - (deck.x + deck.width / 2))).toBeLessThanOrEqual(1);
}

for (const target of ["main", "task"] as const) {
  test(`${target} standalone reading column aligns history, cards and streaming`, async ({ page, request }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const session = await openChat(page, request, target, target === "task");
    const input = page.getByRole("textbox", { name: "输入消息" });
    await input.fill("历史用户消息");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await expect(page.locator(".message.user").filter({ hasText: "历史用户消息" })).toBeVisible();
    await expect(page.getByRole("button", { name: "停止生成" })).toHaveCount(0);
    await request.post(`/__test/messages/${session.id}`, { data: { type: "normal", content: "历史助手消息" } });
    await expect(page.locator(".message.assistant").filter({ hasText: "历史助手消息" })).toBeVisible();
    const composerBox = (await page.locator(".composer").boundingBox())!;
    const userBox = (await page.locator(".message.user").first().boundingBox())!;
    expect(userBox.x).toBeGreaterThanOrEqual(composerBox.x - 1);
    expect(Math.abs(userBox.x + userBox.width - composerBox.x - composerBox.width)).toBeLessThanOrEqual(1);
    await aligned(page, ".message.assistant:not(.streaming)");
    expect(await page.locator(".message.assistant .markdown").first().evaluate(el => getComputedStyle(el).textAlign)).toBe("left");
    await expect.poll(async () => (await (await request.get('/api/projects/P-000000000001/snapshot')).json()).busySessionIds.includes(session.id)).toBe(false);
    const questionResponse = await request.post(`/api/projects/P-000000000001/sessions/${session.id}/messages`, { data: { content: "fixture:question:single" } });
    expect(questionResponse.ok()).toBeTruthy();
    const card = page.locator(".question-card").last();
    await expect(card).toBeVisible();
    const c = (await page.locator(".composer").boundingBox())!, b = (await card.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(c.x - 1);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x + c.width + 1);
    await page.screenshot({ path: info.outputPath(`${target}-wide.png`) });
    await request.post(`/__test/messages/${session.id}/delta`, { data: { text: "流式回复验证" } });
    await expect(page.locator(".message.streaming")).toContainText("流式回复验证");
    await aligned(page, ".message.streaming");
  });

  test(`${target} narrow reading column confines overflow and keeps input reachable`, async ({ page, request }, info) => {
    await page.setViewportSize({ width: 360, height: 720 });
    const session = await openChat(page, request, target);
    const headers = Array.from({ length: 24 }, (_, i) => `列${i + 1}`);
    const text = `${headers.join(" | ")}\n${headers.map(() => "---").join(" | ")}\n\n\`\`\`\n${"unbroken-code-".repeat(80)}\n\`\`\``;
    for (let i = 0; i < 12; i++) await request.post(`/__test/messages/${session.id}`, { data: { type: "normal", content: i === 11 ? text : `历史消息 ${i}` } });
    const message = page.locator(".message.assistant").filter({ hasText: "列24" });
    await expect(message).toBeVisible();
    const composer = (await page.locator(".composer").boundingBox())!;
    const deck = (await page.locator(".command-deck").boundingBox())!;
    expect(composer.x - deck.x).toBeGreaterThanOrEqual(10);
    expect(composer.x - deck.x).toBeLessThanOrEqual(12);
    const bounds = (await message.boundingBox())!;
    expect(Math.abs(composer.x - bounds.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(composer.x + composer.width - bounds.x - bounds.width)).toBeLessThanOrEqual(1);
    for (const selector of [".markdown-table-scroll", "pre"]) {
      const element = message.locator(selector);
      expect(await element.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
      await element.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      expect(await element.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    }
    const metrics = await page.locator(".messages").evaluate(el => ({ x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight }));
    expect(metrics.x).toBe(0);
    expect(metrics.y).toBeGreaterThan(0);
    await page.locator(".messages").evaluate(el => { el.scrollTop = 0; });
    await expect(page.locator(".message.assistant").filter({ hasText: "历史消息 0" })).toBeInViewport();
    await page.locator(".messages").evaluate(el => { el.scrollTop = el.scrollHeight; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const input = page.getByRole("textbox", { name: "输入消息" });
    await input.fill("窄屏输入");
    await expect(input).toBeInViewport();
    await expect(page.getByRole("button", { name: "发送消息" })).toBeInViewport();
    await page.screenshot({ path: info.outputPath(`${target}-360.png`) });
  });

  test(`${target} ordinary user bubbles fit and preserve Markdown`, async ({ page, request }, info) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const session = await openChat(page, request, target);
    const input = page.getByRole("textbox", { name: "输入消息" });
    const send = async (content: string) => {
      await input.fill(content);
      await page.getByRole("button", { name: "发送消息", exact: true }).click();
      await expect(page.getByRole("button", { name: "停止生成" })).toHaveCount(0);
    };
    await send("fixture:chat 短句");
    const short = page.locator(".message.ordinary-user").filter({ hasText: "fixture:chat 短句" });
    await expect(short).toBeVisible();
    const composer = (await page.locator(".composer").boundingBox())!;
    const box = (await short.boundingBox())!;
    expect(box.width).toBeLessThan(composer.width / 2);
    expect(Math.abs(box.x + box.width - composer.x - composer.width)).toBeLessThanOrEqual(1);
    await expect(short.locator('.message-by')).toBeVisible();
    await expect(short.locator('time')).toBeVisible();
    for (const selector of ['.message-by', 'time']) {
      const element = short.locator(selector);
      expect((await element.textContent())?.trim()).toBeTruthy();
      expect(await element.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    }
    const long = `fixture:chat $product-design-pro $gemini-frontend-design $grill-with-prototype

Task: Refactor Piwork Frontend UI into a Linear-like Desktop-Grade Architecture

请彻底重构 Piwork 的前端 UI 原型，将其从当前的“居中网页 + 巨型 Modal”结构改造为 **Linear-like 极简高密度工作台风格**。保持现有核心业务概念（Workspaces, Services, Files, Agent Chat, Work Settings, Global Settings: Runtime / Model library / Library / New Work defaults）和数据流不变，重点重构布局骨架、信息架构与交互体验。

0\\. 架构基线与清理原则 (Hard Rules)

- **唯一设计基线**：本次重构后的 App Shell、路由结构、交互范式与组件体系将作为 Piwork 前端的**唯一基准（Single Source of Truth）**。后续所有功能扩展与 UI 迭代都必须严格建立在本次调整后的架构之上，严禁回退或混用旧版布局模式。

- **彻底清理冗余（Clean Removal）**：不要为了兼容旧界面而保留任何废弃的壳子或过渡代码。重构过程中，凡是已被新架构替代的多余组件、旧版顶栏 Tab、巨型 Settings Modal 容器、重复的空态组件、冗余表单包装器及对应的无用样式/路由，**请直接删除**，保持代码库干净。`;
    await send(long);
    const longMessage = page.locator('.message.ordinary-user').filter({ hasText: '$product-design-pro' });
    await expect(longMessage).toBeVisible();
    const measured = await longMessage.evaluate(el => {
      const md = el.querySelector('.markdown') as HTMLElement;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:72ch;position:absolute';
      md.append(probe); const ch = probe.getBoundingClientRect().width; probe.remove();
      const rect = el.getBoundingClientRect(), body = md.getBoundingClientRect(), style = getComputedStyle(el);
      const blocks = [...md.children] as HTMLElement[];
      const gap = (a: Element, b: Element) => b.getBoundingClientRect().top - a.getBoundingClientRect().bottom;
      const items = md.querySelectorAll('li');
      return { bubble: rect.width, markdown: body.width, ch, padding: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight), gaps: blocks.slice(1).map((b, i) => gap(blocks[i]!, b)), listGap: gap(items[0]!, items[1]!), line: parseFloat(getComputedStyle(md).lineHeight), align: getComputedStyle(md).textAlign };
    });
    expect(Math.abs(measured.markdown - measured.ch)).toBeLessThan(1);
    expect(Math.abs(measured.bubble - measured.markdown - measured.padding)).toBeLessThan(1);
    expect(measured.align).toBe('left');
    for (const gap of [...measured.gaps, measured.listGap]) expect(gap).toBeLessThan(measured.line);
    console.log(target, 'B long measurements', measured);
    await longMessage.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`${target}-B-long.png`) });
    const text = `fixture:chat 先看两个入口：\n工作区设置\n全局设置\n\n暂时不要改代码。\n\n0. 架构基线与清理原则 (Hard Rules)\n\n- **唯一设计基线**：保持核心业务概念。\n- **彻底清理冗余**：保持代码库干净。\n\n- 父项第一行\n  父项第二行\n  - 子项\n\n${Array.from({ length: 24 }, (_, i) => `列${i}`).join(" | ")}\n${Array(24).fill("---").join(" | ")}\n${Array(24).fill("内容").join(" | ")}\n\n\`\`\`js\n  ${"unbroken-code-".repeat(30)}\n\`\`\``;
    await send(text);
    const message = page.locator(".message.ordinary-user").filter({ hasText: "先看两个入口" });
    await expect(message).toBeVisible();
    expect(await message.locator(".markdown p").first().locator("br").count()).toBe(2);
    expect(await message.locator("li").count()).toBe(5);
    expect(await message.locator("li").first().evaluate(el => getComputedStyle(el).listStyleType)).not.toBe("none");
    expect(await message.locator("li").filter({ hasText: "父项第一行" }).locator("br").count()).toBe(1);
    expect(await message.locator("strong").count()).toBe(2);
    expect(await message.locator("pre code").textContent()).toContain("  unbroken-code-");
    expect(await message.locator('th').count()).toBe(24);
    expect(await message.locator('td').count()).toBe(24);
    const word = 'fixture:chat ' + 'longword'.repeat(90);
    await send(word);
    const wordMessage = page.locator('.message.ordinary-user').filter({ hasText: word });
    await expect(wordMessage).toBeVisible();
    const response = await request.get(`/api/projects/P-000000000001/sessions/${session.id}/messages`);
    const messages = await response.json();
    expect(messages.some((item: { content: string }) => item.content === text)).toBe(true);
    expect(messages.some((item: { content: string }) => item.content === long)).toBe(true);
    const check = async (layout: string) => {
      const wrapped = await wordMessage.locator('p').evaluate(el => ({ height: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight), overflow: el.scrollWidth - el.clientWidth }));
      expect(wrapped.height).toBeGreaterThan(wrapped.line * 2);
      expect(wrapped.overflow).toBe(0);
      const c = (await page.locator(".composer").boundingBox())!;
      const b = (await message.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(c.x - 1);
      const split = await page.locator('.workbench-split').count();
      const right = split ? await page.locator('.messages').evaluate(el => el.getBoundingClientRect().left + el.clientLeft + el.clientWidth - parseFloat(getComputedStyle(el).paddingRight)) : c.x + c.width;
      expect(Math.abs(b.x + b.width - right)).toBeLessThanOrEqual(1);
      const shortBox = (await short.boundingBox())!;
      const longBox = (await longMessage.boundingBox())!;
      console.log(target, layout, { short: shortBox.width, long: longBox.width, reading: c.width, rightError: b.x + b.width - right, longRightError: longBox.x + longBox.width - right });
      expect(Math.abs(longBox.x + longBox.width - right)).toBeLessThanOrEqual(1);
      expect(await message.locator('.markdown').evaluate(el => getComputedStyle(el).textAlign)).toBe('left');
      for (const selector of [".markdown-table-scroll", "pre"]) {
        const el = message.locator(selector);
        expect(await el.evaluate(e => e.scrollWidth > e.clientWidth)).toBe(true);
        await el.evaluate(e => { e.scrollLeft = e.scrollWidth; });
        expect(await el.evaluate(e => e.scrollLeft)).toBeGreaterThan(0);
      }
      expect(await page.locator(".messages").evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    };
    await check('wide');
    await message.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`${target}-user-wide.png`) });
    await page.setViewportSize({ width: 360, height: 720 });
    // Wait for the responsive session picker to switch from the desktop grid
    // to its temporary overlay before measuring the reading column.
    await expect(page.locator('.docked-chat')).toHaveClass(/sessions-temporary/);
    await check('360');
    await page.screenshot({ path: info.outputPath(`${target}-user-360.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "与任务看板并排" }).click();
    const divider = page.getByRole("separator", { name: "调整左侧 Chat 宽度" });
    await divider.focus();
    for (let i = 0; i < 40; i++) await divider.press("ArrowLeft");
    expect(Number(await divider.getAttribute('aria-valuenow'))).toBe(320);
    await check('split-320');
    await page.screenshot({ path: info.outputPath(`${target}-user-split.png`) });
    await expect(page.getByText("原样对照")).toHaveCount(0);
  });

  test(`${target} split resizing and viewport changes preserve draft attachment and generation`, async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const session = await openChat(page, request, target);
    await request.post(`/api/projects/P-000000000001/sessions/${session.id}/messages`, { data: { content: target === "main" ? "fixture:chat:slow" : "fixture:conversation:slow" } });
    try {
      await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible();
      const input = page.getByRole("textbox", { name: "输入消息" });
      await input.fill("保留的草稿");
      const picker = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "选择文件", exact: true }).click();
      await (await picker).setFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("draft attachment") });
      const check = async () => {
        await expect(input).toHaveJSProperty("innerText", "保留的草稿");
        await expect(page.getByRole("button", { name: "移除附件 draft.txt" })).toBeVisible();
        await expect(page.getByRole("button", { name: "停止生成" })).toBeVisible();
      };
      await page.getByRole("button", { name: "与任务看板并排" }).click();
      const divider = page.getByRole("separator", { name: "调整左侧 Chat 宽度" });
      const before = Number(await divider.getAttribute("aria-valuenow"));
      await divider.focus(); await divider.press("ArrowRight");
      expect(Number(await divider.getAttribute("aria-valuenow"))).toBeGreaterThan(before);
      await check();
      const splitWidth = (await page.locator(".command-deck").boundingBox())!.width;
      expect((await page.locator(".composer").boundingBox())!.width).toBeGreaterThan(splitWidth - 40);
      await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "项目文件" }).click();
      await expect(divider).toBeVisible(); await check();
      await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
      await check();
      await page.setViewportSize({ width: 360, height: 720 }); await check();
      await page.setViewportSize({ width: 1440, height: 900 }); await check();
    } finally { await request.post(`/api/projects/P-000000000001/sessions/${session.id}/stop`); }
  });
}
