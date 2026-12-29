import { expect, test, type Locator } from "@playwright/test";
import type { Task } from "../../src/shared/contracts.js";

test.afterEach(async ({ request }) => {
  await request.post("/__test/completed-board/cleanup");
});

test("completed board folds delivery history without hiding filtered tasks", async ({ page, request }, info) => {
  const response = await request.post("/__test/completed-board/setup");
  expect(response.ok()).toBeTruthy();
  const { tasks } = await response.json() as { tasks: Task[] };
  expect(tasks).toHaveLength(6);
  const oldest = tasks[0]!, incoming = tasks[5]!;
  const done = page.getByRole("region", { name: "已完成", exact: true });
  const active = page.getByRole("region", { name: "进行中", exact: true });
  const card = (task: Task) => page.locator(`.task-card[data-task-id="${task.id}"]`);
  const ids = () => done.locator(".task-card").evaluateAll(els => els.map(el => el.getAttribute("data-task-id")));
  const toggle = () => page.getByRole("button", { name: "展开更早的 1 条" });
  const stats = page.locator(".task-counts b");

  await page.goto("/projects/P-000000000001");
  await expect(done.locator(".task-card")).toHaveCount(5);
  expect(await ids()).toEqual(tasks.slice(0, 5).reverse().map(task => task.id));
  await expect(toggle()).toHaveCount(0);
  await expect(active.locator(`[data-task-id="${incoming.id}"]`)).toBeVisible();
  await expect(stats.nth(2)).toHaveText("5");

  expect((await request.post(`/__test/completed-board/${incoming.id}/deliver`)).ok()).toBeTruthy();
  await expect(done.locator(`[data-task-id="${incoming.id}"]`)).toBeVisible();
  await expect(toggle()).toBeVisible();
  expect(await ids()).toEqual(tasks.slice(1).reverse().map(task => task.id));
  await expect(card(oldest)).toHaveCount(0);
  await expect(stats.nth(2)).toHaveText("6");
  await expect(toggle()).toHaveAttribute("aria-expanded", "false");
  await toggle().click();
  await expect(card(oldest)).toBeVisible();
  await expect(page.getByRole("button", { name: "收起", exact: true })).toHaveAttribute("aria-expanded", "true");
  await card(oldest).locator(".card-heading h2").click();
  await expect(page.getByRole("dialog", { name: "Task 详情" })).toContainText(oldest.title);
  await page.getByRole("button", { name: "关闭详情", exact: true }).click();
  const collapse = page.getByRole("button", { name: "收起", exact: true });
  await collapse.focus();
  await page.keyboard.press("Enter");
  await expect(card(oldest)).toHaveCount(0);
  await toggle().focus();
  await page.keyboard.press("Space");
  await expect(card(oldest)).toBeVisible();
  await page.reload();
  await expect(toggle()).toBeVisible();
  await expect(card(oldest)).toHaveCount(0);

  const search = page.getByRole("searchbox", { name: "搜索任务" });
  await search.fill(oldest.title);
  await expect(card(oldest)).toBeVisible();
  await expect(toggle()).toHaveCount(0);
  await expect(stats.nth(2)).toHaveText("6");
  await card(oldest).getByRole("button", { name: "按标签筛选：历史标签" }).click();
  await expect(card(oldest)).toBeVisible();
  await expect(done.locator(".task-card")).toHaveCount(1);
  await page.getByRole("button", { name: "清空搜索", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(done.locator(".task-card")).toHaveCount(2);
  await expect(card(oldest)).toBeVisible();
  await expect(stats.nth(2)).toHaveText("6");
  await page.getByRole("button", { name: "清除全部" }).click();

  await page.setViewportSize({ width: 360, height: 720 });
  await expect(toggle()).toBeVisible();
  await toggle().click();
  await expect(card(oldest)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: info.outputPath("completed-board-360.png") });
  await page.getByRole("button", { name: "收起", exact: true }).click();
  await expect(card(oldest)).toHaveCount(0);
});

const baselineHits = process.env.PIDONE_BOARD_HIT_BASELINE === "1";

async function cardPoints(card: Locator) {
  await card.scrollIntoViewIfNeeded();
  return card.evaluate(node => {
    const box = (el: Element) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    };
    const bounds = box(node);
    const tags = box(node.querySelector(".task-tags")!);
    const buttons = [...node.querySelectorAll("button:not(.card-open)")].map(box);
    const [first, second, ...rest] = [...node.querySelectorAll(".task-tags button")].map(box);
    if (!first || !second) throw new Error("Expected two or more tag controls");
    const tagEnd = Math.max(second.x + second.width, ...rest.map(b => b.x + b.width));
    const other = box(node.querySelector(".card-meta")!);
    const points = [
      { kind: "ordinary", x: other.x + other.width * .75, y: other.y + other.height / 2 },
      { kind: "gap", x: (first.x + first.width + second.x) / 2, y: tags.y + tags.height / 2 },
      { kind: "right", x: (tagEnd + tags.x + tags.width) / 2, y: tags.y + tags.height / 2 },
    ];
    const inside = (r: typeof bounds, x: number, y: number) => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height;
    for (const { kind, x, y } of points) {
      if (!inside(bounds, x, y) || buttons.some(b => inside(b, x, y)) || (kind !== "ordinary" && !inside(tags, x, y))
        || !document.elementFromPoint(x, y)?.closest(".task-card")?.isSameNode(node)) {
        throw new Error(`${kind} is not a non-control point inside the visible card: ${x}, ${y}`);
      }
    }
    return { bounds, tags, buttons, points };
  });
}

for (const width of [1440, 360]) {
  test(`single coordinate clicks open the corresponding completed card at ${width}px`, async ({ page, request, browser }, info) => {
    const setup = await request.post("/__test/completed-board/hit-samples");
    expect(setup.ok()).toBe(true);
    const { tasks } = await setup.json() as { tasks: Task[] };
    const viewport = { width, height: width === 360 ? 800 : 1000 };
    await page.setViewportSize(viewport);
    await page.goto("/projects/P-000000000001");
    const done = page.getByRole("region", { name: "已完成", exact: true });
    const detail = page.getByRole("dialog", { name: "Task 详情" });
    const samples = [];
    for (const task of tasks) {
      const card = done.locator(`[data-task-id="${task.id}"]`);
      const opener = card.locator(".card-open");
      await expect(opener).toHaveText(task.title);
      await expect(card.locator(".todo-count")).toHaveText("1 / 1");
      await expect(card.locator(".task-tags")).toHaveText(task.tags!.slice(0, 2).join("") + (task.tags!.length > 2 ? "+1" : ""));
      const { points, ...geometry } = await cardPoints(card);
      const file = task.title.includes("README") ? "readme" : "summary";
      await page.screenshot({ path: info.outputPath(`${file}-${width}-card.png`) });
      for (const point of points) {
        const { x, y } = point;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, point);
        const countOpenings = await page.evaluateHandle(() => {
          let count = 0;
          const observer = new MutationObserver(records => {
            for (const record of records) for (const node of record.addedNodes) {
              if (node instanceof Element && (node.matches('.task-details-sheet[role="dialog"]') || node.querySelector('.task-details-sheet[role="dialog"]'))) count++;
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          return () => { observer.disconnect(); return count; };
        });
        await page.mouse.click(x, y);
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        const opened = !baselineHits || point.kind === "ordinary";
        const openings = await countOpenings.evaluate(finish => finish());
        await countOpenings.dispose();
        expect(openings, `${task.title}: ${point.kind} hit ${hit} at (${x}, ${y})`).toBe(opened ? 1 : 0);
        if (opened) {
          await expect(detail.locator(".drawer-heading h2")).toHaveText(task.title);
          await expect(detail.locator(".task-identifiers code")).toHaveText(task.id);
          await expect(detail.locator("#task-detail-tab-task")).toHaveAttribute("aria-selected", "true");
          await expect(detail.locator("#task-goal-text")).toHaveText(task.confirmedGoal);
          if (point.kind === (baselineHits ? "ordinary" : "right")) {
            await page.screenshot({ path: info.outputPath(`${file}-${width}-detail.png`) });
          }
          await detail.getByRole("button", { name: "关闭详情", exact: true }).click();
          await expect(opener).toBeFocused();
        }
        await expect(detail).toHaveCount(0);
        await expect(page.locator('.task-tag-filter[aria-pressed="true"]')).toHaveCount(0);
        await expect(card.locator('.task-tags-more[aria-expanded="true"]')).toHaveCount(0);
        await expect(card.locator(".identity-feedback")).toHaveText("");
        samples.push({ id: task.id, title: task.title, ...point, hit, openings, geometry });
      }
    }
    const assets = await page.evaluate(() => [...document.querySelectorAll('script[src^="/assets/"],link[href^="/assets/"]')]
      .map(element => element.getAttribute("src") ?? element.getAttribute("href")));
    expect(assets).toEqual(expect.arrayContaining([expect.stringMatching(/\.js$/), expect.stringMatching(/\.css$/)]));
    await info.attach("board-hit-coordinates.json", { body: JSON.stringify({
      baseline: baselineHits, revision: process.env.PIDONE_BROWSER_BUILD, assets, chromium: browser.version(), viewport, samples,
    }, null, 2), contentType: "application/json" });
  });
}

test("the completed-card controls and the bound review entry stay independent", async ({ page, request, context }) => {
  const { tasks } = await (await request.post("/__test/completed-board/hit-samples")).json() as { tasks: Task[] };
  const { tasks: identifiers } = await (await request.post("/__test/task-identifiers/setup")).json() as { tasks: Task[] };
  const readme = tasks.find(task => task.title.includes("README"))!;
  const summary = tasks.find(task => !task.title.includes("README"))!;
  const review = identifiers.find(task => task.id.startsWith("T-review-exported-rows"))!;
  const cardFor = (task: Task) => page.locator(`.task-card[data-task-id="${task.id}"]`);
  const card = cardFor(readme);
  const detail = page.getByRole("dialog", { name: "Task 详情" });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/projects/P-000000000001");
  const expand = card.locator(".task-tags-more");
  const third = card.locator('[data-tag="界面"]');
  await expand.click();
  await expect(expand).toHaveAttribute("aria-expanded", "true");
  await expect(third).toBeVisible();
  await expect(detail).toHaveCount(0);
  await expand.press("Space");
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect(third).toHaveCount(0);
  await expect(detail).toHaveCount(0);

  const tag = card.getByRole("button", { name: "按标签筛选：文档" });
  await tag.click();
  const selectedTag = card.locator('[data-tag="文档"]');
  await expect(selectedTag).toHaveAttribute("aria-pressed", "true");
  await expect(cardFor(summary)).toHaveCount(0);
  await expect(detail).toHaveCount(0);
  await selectedTag.press("Enter");
  await expect(cardFor(summary)).toBeVisible();
  await expect(selectedTag).toHaveAttribute("aria-pressed", "false");
  await expect(detail).toHaveCount(0);

  const copy = card.getByRole("button", { name: "复制 Task ID", exact: true });
  await expect(copy).toHaveText("");
  await expect(copy.locator("svg")).toBeVisible();
  for (const activate of [() => copy.click(), () => copy.press("Enter")]) {
    await page.evaluate(() => navigator.clipboard.writeText("previous clipboard value"));
    await activate();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(readme.id);
    await expect(detail).toHaveCount(0);
  }

  const opener = card.locator(".card-open");
  for (const key of ["Enter", "Space"]) {
    await opener.press(key);
    await expect(detail.locator(".task-identifiers code")).toHaveText(readme.id);
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }

  const reviewCard = cardFor(review);
  await expect(reviewCard.locator(".card-review-summary")).toHaveText(review.deliverySummary!.summary);
  await expect(reviewCard.locator(".card-review-meta")).toContainText(`${review.deliverySummary!.evidenceCount} 份证据`);
  await expect(reviewCard.locator(".card-review-meta time")).toHaveAttribute("datetime", review.deliverySummary!.submittedAt);
  await expect(reviewCard.locator(".card-log-line, .card-bottom")).toHaveCount(0);
  const point = (await cardPoints(reviewCard)).points.find(p => p.kind === "right")!;
  await page.mouse.click(point.x, point.y);
  await expect(detail.locator(".task-identifiers code")).toHaveText(review.id);
  await expect(detail.locator("#task-detail-tab-review")).toHaveAttribute("aria-selected", "true");
  await expect(detail.locator("[data-delivery-review]")).toHaveAttribute("data-version", String(review.deliverySummary!.revision));
  await page.keyboard.press("Escape");
  await expect(reviewCard.locator(".card-open")).toBeFocused();
});
