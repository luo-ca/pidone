import { expect, test, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import type { Snapshot, Task } from "../../src/shared/contracts.js";

const projectId = "P-000000000001";
const project = `/projects/${projectId}`;
const fixture = "/__test/completed-board";
const api = `/api${project}`;
const detailPath = (id: string) => `${api}/tasks/${id}`;
const cardFor = (page: Page, task: Task) => page.locator(`.task-card[data-task-id="${task.id}"]`);
const taskBoard = (page: Page) => page.locator(".board");
const nav = (page: Page) => page.locator(".workspace-rail");
const boardButton = (page: Page) => nav(page).getByRole("button", { name: /^(任务看板|Task board)$/ });
const chatButton = (page: Page) => nav(page).getByRole("button", { name: "Chat", exact: true });

async function seed(request: APIRequestContext) {
  const response = await request.post(`${fixture}/inline-fill`);
  expect(response.ok()).toBe(true);
  const setup = await response.json() as { main: string; tasks: Task[] };
  expect(setup.tasks).toHaveLength(134);
  return setup;
}

async function coldChat(page: Page, main: string, locale: "zh-CN" | "en" = "zh-CN") {
  await page.addInitScript(locale => {
    localStorage.setItem("pidone.language", locale);
    localStorage.setItem("pidone.modelSetupSkipped", "true");
  }, locale);
  const connected = page.waitForResponse(res => new URL(res.url()).pathname === `${api}/events` && res.ok());
  await page.goto(`${project}?chat=${main}`);
  await connected;
  await expect(page.locator(".workspace-chat")).toBeVisible();
  await expect(taskBoard(page)).toBeHidden();
}

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

function watchDetailReads(page: Page) {
  const reads: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path.startsWith(`${api}/tasks/`) && /^T-[^/]+$/.test(path.slice(`${api}/tasks/`.length))) reads.push(path);
  });
  return reads;
}

async function sampleFrames(page: Page, ids: string[]) {
  return page.evaluateHandle((ids) => {
    let raf = 0;
    const samples: { time: number; scrollTop: number; scrollLeft: number; cards: ReturnType<typeof readCards> }[] = [];
    function readCards(board: Element) {
      return [...board.querySelectorAll<HTMLElement>(".task-card")].filter(card => ids.includes(card.dataset.taskId!)).map(card => {
        const { top, height } = card.getBoundingClientRect();
        const log = card.querySelector(".card-log");
        return { id: card.dataset.taskId!, top, height, title: card.querySelector("h2")?.textContent,
          tag: card.querySelector(".task-tags")?.textContent, meta: card.querySelector(".card-meta")?.textContent,
          log: log?.textContent ?? "", key: log?.getAttribute("data-preview-key"),
          footer: card.querySelector(".card-bottom")?.textContent ?? "",
          members: [...card.querySelectorAll(".avatar-stack [role=img]")].map(el => el.getAttribute("aria-label")),
          progress: card.querySelector(".todo-count")?.textContent,
          skeletons: card.querySelectorAll(".card-detail-placeholder").length,
          animations: card.getAnimations({ subtree: true }).flatMap(a => a instanceof CSSAnimation ? [a.animationName] : []),
        };
      });
    }
    function tick(time: number) {
      const board = document.querySelector<HTMLElement>(".board");
      if (board && board.getClientRects().length) {
        const cards = readCards(board);
        if (cards.length) samples.push({ time, scrollTop: board.scrollTop, scrollLeft: board.scrollLeft, cards });
      }
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); return samples; };
  }, ids);
}

async function saveFrames(page: Page, info: TestInfo, sampler: Awaited<ReturnType<typeof sampleFrames>>, reads: string[], name = "board-frames") {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const frames = await sampler.evaluate(stop => stop());
  await sampler.dispose();
  expect(frames.length).toBeGreaterThan(1);
  const first = frames[0]!;
  expect(frames.every(frame => frame.cards.length === first.cards.length && frame.cards.every((card, i) => card.id === first.cards[i]!.id))).toBe(true);
  const max = first.cards.map((card, i) => ({ id: card.id, top: Math.max(...frames.map(frame => Math.abs(frame.cards[i]!.top - card.top))),
    height: Math.max(...frames.map(frame => Math.abs(frame.cards[i]!.height - card.height))) }));
  const assets = await page.locator('script[src^="/assets/"],link[href^="/assets/"]').evaluateAll(els => els.map(el => el.getAttribute("src") ?? el.getAttribute("href")));
  const path = info.outputPath(`${name}.json`);
  await writeFile(path, JSON.stringify({ revision: process.env.PIDONE_BROWSER_BUILD, viewport: page.viewportSize(), assets, reads, max, frames }, null, 2));
  await info.attach(`${name}.json`, { path, contentType: "application/json" });
  return { first, frames, max };
}

test.afterEach(async ({ request }) => { await request.post(`${fixture}/cleanup`); });

for (const scenario of [
  { name: "desktop split batches", locale: "zh-CN", width: 1440, batches: [[1, 3], [0], [2, 4]] },
  { name: "narrow reduced-motion fast", locale: "en", width: 390, batches: [] },
] as const) {
  test(`Chat to board fills five cards without moving them: ${scenario.name}`, async ({ page, request }, info) => {
    const { main, tasks } = await seed(request);
    const recent = tasks.slice(0, 5);
    const ids = recent.map(task => task.id);
    const board = taskBoard(page);
    const done = board.locator(".column").last();
    await page.setViewportSize({ width: scenario.width, height: scenario.width === 1440 ? 1320 : 1000 });
    if (scenario.locale === "en") await page.emulateMedia({ reducedMotion: "reduce" });
    const reads = watchDetailReads(page);
    const gates = recent.map(() => gate());
    const arrivals = new Set<string>();
    if (scenario.batches.length) {
      await page.route(url => ids.some(id => url.pathname === detailPath(id)), async route => {
        const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
        const response = await route.fetch();
        arrivals.add(id);
        await gates[ids.indexOf(id)]!.wait;
        await route.fulfill({ response });
      });
    }
    await coldChat(page, main, scenario.locale);
    expect(reads).toEqual([]);
    const sampler = await sampleFrames(page, ids);
    try {
      await boardButton(page).click();
      await expect(done.locator(".task-card")).toHaveCount(5);
      await expect(done.locator(".column-head small")).toHaveText("134");
      await expect(board.locator(".column")).toHaveCount(4);
      if (scenario.batches.length) {
        await expect.poll(() => [...arrivals].sort()).toEqual([...ids].sort());
        await page.screenshot({ path: info.outputPath("first-read.png") });
      }
      for (const batch of scenario.batches.length ? scenario.batches : [[0, 1, 2, 3, 4]]) {
        if (scenario.batches.length) {
          const responses = batch.map(i => page.waitForResponse(response => new URL(response.url()).pathname === detailPath(ids[i]!) && response.ok()));
          for (const i of batch) gates[i]!.release();
          await Promise.all(responses);
        }
        for (const i of batch) {
          const card = cardFor(page, recent[i]!);
          if (i === 4) await expect(card.locator(".todo-count")).toHaveText(scenario.locale === "en" ? "Planning" : "计划整理中");
          else {
            await expect(card.getByTestId("card-log")).toContainText(`BOARD-OUTPUT-${i + 1}`);
            await expect(card.locator(".avatar-stack .pixel-avatar")).toHaveCount(Math.min(3, i + 1));
            await expect(card.locator(".todo-count")).toHaveText("1 / 1");
          }
        }
        if (batch.length === 2 && batch[0] === 1) await page.screenshot({ path: info.outputPath("first-batch.png") });
      }
      const { first, frames, max } = await saveFrames(page, info, sampler, reads);
      if (scenario.locale === "en") {
        await expect(board).toBeVisible();
        expect(await board.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
        await board.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      }
      await page.screenshot({ path: info.outputPath("details-ready.png") });
      expect.soft(first.cards.map(card => card.id)).toEqual(ids);
      expect.soft(first.cards.map(card => card.title)).toEqual(recent.map(task => task.title));
      expect.soft(first.cards.every(card => card.tag?.includes("board-sample") && card.meta?.includes("Board fixture phase") && card.meta.includes(scenario.locale === "en" ? "Completed" : "已完成") && card.meta.includes("12"))).toBe(true);
      expect.soft(first.cards[0]!.height).toBeGreaterThan(first.cards[1]!.height);
      if (scenario.batches.length) expect.soft(first.cards.map(card => [card.skeletons, card.log, card.footer])).toEqual(ids.map(() => [3, "", ""]));
      expect.soft(frames.every(frame => frame.cards.slice(0, 4).every(card => card.key || (card.skeletons === 3 && !card.log && !card.footer)))).toBe(true);
      expect.soft(max.map(row => [row.top, row.height])).toEqual(ids.map(() => [0, 0]));
      expect.soft(frames.every(frame => frame.scrollTop === first.scrollTop && frame.scrollLeft === first.scrollLeft)).toBe(true);
      expect.soft(frames.some(frame => frame.cards.some(card => card.animations.includes("card-log-rise")))).toBe(false);
      if (scenario.locale === "en") expect.soft(frames.flatMap(frame => frame.cards.flatMap(card => card.animations))).toEqual([]);
      if (scenario.locale === "zh-CN") expect.soft(frames.some(frame => frame.cards.map(card => Boolean(card.key)).join() === "false,true,false,true,false")).toBe(true);
      const empty = cardFor(page, recent[4]!);
      await expect(empty.getByTestId("card-log")).toHaveText(scenario.locale === "en" ? "No execution output yet" : "暂无执行输出");
      await expect(empty.locator(".avatar-stack")).toHaveText(scenario.locale === "en" ? "Waiting for team" : "等待团队就绪");
      expect([...reads].sort()).toEqual(ids.map(detailPath).sort());
      const snapshot = await (await request.get(`${api}/snapshot`)).json() as Snapshot;
      expect(snapshot.tasks.filter(task => task.status === "completed")).toHaveLength(134);
      expect(snapshot.tasks.every(task => !("events" in task || "executions" in task || "todos" in task))).toBe(true);
    } finally { gates.forEach(gate => gate.release()); }
  });
}

for (const locale of ["zh-CN", "en"] as const) {
  test(`a failed first read is local and recovers through the detail entry (${locale})`, async ({ page, request }, info) => {
    const { main, tasks } = await seed(request);
    const [target, other] = tasks as [Task, Task, ...Task[]];
    const card = cardFor(page, target);
    const sibling = cardFor(page, other);
    const released = gate();
    const bad = { status: 503, json: { error: "synthetic read failure" } };
    let fail = true;
    await page.route(url => url.pathname === detailPath(target.id), async route => {
      await released.wait;
      if (fail) await route.fulfill(bad);
      else await route.continue();
    });
    await coldChat(page, main, locale);
    const sampler = await sampleFrames(page, [target.id, other.id]);
    const reads = watchDetailReads(page);
    try {
      await boardButton(page).click();
      await expect(card.locator(".card-detail-placeholder")).toHaveCount(3);
      const drawer = page.getByRole("dialog");
      await card.locator(".card-open").press("Space");
      await expect(drawer).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(card.locator(".card-open")).toBeFocused();
      await expect(sibling.getByTestId("card-log")).toContainText("BOARD-OUTPUT-2");
      const scroll = await taskBoard(page).evaluate(el => el.scrollTop);
      released.release();
      await expect(card.locator(".card-detail-error")).toHaveText(locale === "en" ? "Could not load task details" : "未能加载任务详情");
      await expect(card.locator(".card-detail-placeholder")).toHaveCount(0);
      await expect(card.locator(".badge")).toHaveText(locale === "en" ? "Completed" : "已完成");
      expect(reads.filter(path => path === detailPath(target.id))).toHaveLength(2); // existing retry, no extra loop
      await page.screenshot({ path: info.outputPath("failed-detail.png") });
      fail = false;
      await card.locator(".card-open").press("Enter");
      await expect(drawer.locator(".task-identifiers code")).toHaveText(target.id);
      await expect(drawer.getByRole("heading", { name: target.title })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(card.locator(".card-open")).toBeFocused();
      await expect(card.getByTestId("card-log")).toContainText("BOARD-OUTPUT-1");
      await expect(card.locator(".card-detail-error")).toHaveCount(0);
      const { max, frames } = await saveFrames(page, info, sampler, reads);
      expect(max.map(row => [row.top, row.height])).toEqual([[0, 0], [0, 0]]);
      expect(frames.every(frame => frame.scrollTop === scroll && frame.scrollLeft === 0)).toBe(true);
      expect(frames.some(frame => frame.cards[0]!.log === (locale === "en" ? "Could not load task details" : "未能加载任务详情"))).toBe(true);
    } finally { released.release(); }
  });
}

test("cached card readouts survive a held and failing refresh, then show actual live changes", async ({ page, request }, info) => {
  const { main, tasks } = await seed(request);
  const [target, other] = tasks as [Task, Task, ...Task[]];
  const card = cardFor(page, target);
  const board = taskBoard(page);
  const path = detailPath(target.id);
  const reads = watchDetailReads(page);
  await coldChat(page, main);
  await boardButton(page).click();
  await expect(card.getByTestId("card-log")).toContainText("BOARD-OUTPUT-1");
  await card.locator('[data-tag="board-sample"]').click();
  await expect(board.locator(".task-card")).toHaveCount(5);
  const search = page.getByRole("searchbox", { name: "搜索任务" });
  await search.fill("board-sample");
  await expect(card.locator('[data-tag="board-sample"]')).toHaveAttribute("aria-pressed", "true");
  const scroll = await board.evaluate(el => { el.scrollTop = 130; return el.scrollTop; });
  expect(scroll).toBe(130);
  const held = gate();
  let refreshCount = 0;
  let fail = true;
  await page.route(url => url.pathname === path, async route => {
    refreshCount++;
    await held.wait;
    if (fail) await route.fulfill({ status: 503, json: { error: "synthetic re-read failure" } });
    else await route.continue();
  });
  await chatButton(page).click();
  await expect(board).toBeHidden();
  await expect(card.getByTestId("card-log")).toHaveCount(0);
  const start = reads.length;
  const worker = `${target.id}-worker-0`;
  const sendLog = async (task: Task, label: string) => expect((await request.post(`/__test/live/${task.id}/event`, {
    data: { actorId: `${task.id}-worker-0`, role: "worker", label },
  })).ok()).toBe(true);
  const changeChecklist = async (task: Task) => expect((await request.post(`${fixture}/inline-fill/${task.id}/checklist`)).ok()).toBe(true);
  const noReads = async (from: number) => {
    // Exceed the real 120 ms scheduling window, not the held response delay.
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 350)));
    expect(reads.slice(from)).toEqual([]);
  };
  // A check event requires a read for the changed checklist, but must
  // not fetch any card while hidden, even if it has cached data.
  await changeChecklist(other);
  await noReads(start);
  const sampler = await sampleFrames(page, [target.id, other.id]);
  try {
    await boardButton(page).click();
    await expect.poll(() => refreshCount).toBe(1);
    await expect(card.getByTestId("card-log")).toContainText("BOARD-OUTPUT-1");
    await expect(search).toHaveValue("board-sample");
    await expect(card.locator('[data-tag="board-sample"]')).toHaveAttribute("aria-pressed", "true");
    await expect(board.locator(".task-card")).toHaveCount(5);
    expect(await board.evaluate(el => el.scrollTop)).toBe(scroll);
    await page.screenshot({ path: info.outputPath("cached-during-refresh.png") });
    const failedRetry = page.waitForResponse(response => new URL(response.url()).pathname === path && response.status() === 503 && refreshCount === 2);
    held.release();
    await failedRetry;
    await expect(card.getByTestId("card-log")).toContainText("BOARD-OUTPUT-1");
    await expect(card.locator(".card-detail-error")).toHaveCount(0);
    const { first, frames, max } = await saveFrames(page, info, sampler, reads.slice(start));
    expect(first.cards[0]!.key).toBeTruthy();
    expect(frames.every(frame => frame.scrollTop === scroll && frame.cards[0]!.key === first.cards[0]!.key &&
      frame.cards[0]!.members[0]?.includes("Board worker 1") && frame.cards[0]!.progress === "1 / 1" &&
      !frame.cards[0]!.skeletons && !frame.cards[0]!.animations.includes("card-log-rise"))).toBe(true);
    expect(max.map(row => [row.top, row.height])).toEqual([[0, 0], [0, 0]]);

    fail = false;
    await chatButton(page).click();
    const hidden = reads.length;
    await sendLog(target, "BOARD-HIDDEN-OUTPUT");
    await noReads(hidden);
    // Inactive cache can accept public events without mounting the readout.
    const splitSampler = await sampleFrames(page, [target.id]);
    await page.getByRole("button", { name: "与任务看板并排" }).click();
    await expect(page.locator(".workspace-chat")).toBeVisible();
    await expect(card.getByTestId("card-log")).toContainText("BOARD-HIDDEN-OUTPUT");
    await expect(cardFor(page, other).locator(".todo-count")).toHaveText("1 / 2");
    expect(await board.evaluate(el => el.scrollTop)).toBe(scroll);
    await page.screenshot({ path: info.outputPath("cached-split.png") });
    const { frames: splitFrames } = await saveFrames(page, info, splitSampler, reads.slice(hidden), "split-frames");
    expect(splitFrames.every(frame => frame.cards[0]!.log.includes("BOARD-HIDDEN-OUTPUT") &&
      !frame.cards[0]!.animations.includes("card-log-rise"))).toBe(true);
    await changeChecklist(target);
    await expect(card.locator(".todo-count")).toHaveText("1 / 2");
    await sendLog(target, "BOARD-VISIBLE-OUTPUT");
    await expect(card.getByTestId("card-log")).toContainText("BOARD-VISIBLE-OUTPUT");
    await expect(card.locator(".card-log.entering")).toHaveCount(1);
    expect((await request.post(`/__test/live/${target.id}/identity`, { data: { id: worker, name: "Updated board worker", role: "worker",
      status: "completed", createdAt: target.createdAt } })).ok()).toBe(true);
    await expect(card.locator(".avatar-stack").getByRole("img", { name: /Updated board worker/ })).toBeVisible();
    await page.getByRole("button", { name: "退出并排" }).click();
    await expect(page.locator(".workspace-chat")).toBeHidden();
    await expect(search).toHaveValue("board-sample");
    await page.getByRole("button", { name: "清除全部", exact: true }).click();
    // Expansion is independent of filtering, which presents every match.
    const historyToggle = page.getByRole("button", { name: "展开更早的 129 条" });
    await historyToggle.click();
    await expect(board.locator(".task-card")).toHaveCount(134);
    const expandedScroll = await board.evaluate(el => { el.scrollTop = 520; return el.scrollTop; });
    expect(expandedScroll).toBe(520);
    await chatButton(page).click();
    await expect(board).toBeHidden();
    await boardButton(page).click();
    await expect(page.getByRole("button", { name: "收起", exact: true })).toHaveAttribute("aria-expanded", "true");
    expect(await board.evaluate(el => el.scrollTop)).toBe(expandedScroll);

    // With no board shown, a deep-linked detail alone reads and receives live
    // events. Reload here deliberately creates a fresh project query cache.
    await chatButton(page).click();
    const beforeLink = reads.length;
    await page.goto(`${project}?chat=${main}&task=${target.id}`);
    const drawer = page.getByRole("dialog", { name: "Task 详情" });
    await expect(board).toBeHidden();
    await expect(drawer.locator(".task-identifiers code")).toHaveText(target.id);
    await drawer.getByRole("tab", { name: "团队", exact: true }).click();
    expect([...new Set(reads.slice(beforeLink))]).toEqual([path]);
    const direct = reads.length;
    await sendLog(target, "BOARD-EXPLICIT-OUTPUT");
    await expect(drawer.getByRole("log")).toContainText("BOARD-EXPLICIT-OUTPUT");
    await noReads(direct);
  } finally { held.release(); }
});
