import { expect, test } from "@playwright/test";
test.afterEach(async ({request})=>{ const response=await request.post("/__test/models/reset",{data:{}}); expect(response.ok()).toBeTruthy(); });

const usage = { total: 1600, models: [
  { id: "a", modelId: "model-a", connection: "Anthropic · example", historical: false, usage: { total: 1200, cacheRead: 500, cacheWrite: 100, hitRate: 50 }, tasks: [{ id: "t", title: "Example task", usage: { total: 1000, cacheRead: 400, cacheWrite: 100, hitRate: 50 } }], main: { total: 200, cacheRead: 100, cacheWrite: 0, hitRate: 50 } },
  { id: "b", modelId: "model-b", connection: "OpenAI · example", historical: true, usage: { total: 400, cacheRead: 0, cacheWrite: 0, hitRate: null }, tasks: [], main: null },
] };

for (const narrow of [false, true]) test(`usage expands inline and preserves draft (${narrow ? "360px" : "desktop"})`, async ({ page, request }) => {
  await request.post("/__test/models/reset", { data: { unconfigured: true } });
  if (narrow) await page.setViewportSize({ width: 360, height: 720 });
  let reads = 0;
  await page.route("**/api/projects/P-000000000001/model-usage", async route => { reads++; await route.fulfill({ json: usage }); });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "设置" });
  await dialog.getByLabel("API Key", { exact: true }).fill("temporary-key");
  expect(reads).toBe(0);
  await dialog.getByRole("tab", { name: "用量", exact: true }).click();
  const row = dialog.getByRole("button", { name: /model-a/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText("50.0%");
  await row.focus(); await page.keyboard.press("Enter");
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.getByText("Example task")).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Example task/ })).toContainText("50.0%");
  await expect(dialog.getByText("Main 对话", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: /model-b/ }).click();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.getByText("仅历史记录")).toBeVisible();
  await dialog.getByRole("tab", { name: "配置", exact: true }).click();
  await expect(dialog.getByLabel("API Key", { exact: true })).toHaveValue("temporary-key");
  await dialog.getByRole("tab", { name: "语言", exact: true }).click();
  await dialog.getByRole("tab", { name: "模型", exact: true }).click();
  await dialog.getByRole("tab", { name: "用量", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /model-b/ })).toHaveAttribute("aria-expanded", "true");
  expect(reads).toBe(1);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("usage preserves scroll and expansion across views and categories", async ({ page }) => {
  const longUsage = { ...usage, models: [{ ...usage.models[0]!, tasks: Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, title: `Scrollable task ${i}`, usage: usage.models[0]!.tasks[0]!.usage })) }] };
  await page.route("**/api/projects/P-000000000001/model-usage", route => route.fulfill({ json: longUsage }));
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "设置" });
  await dialog.getByRole("tab", { name: "用量", exact: true }).click();
  await dialog.getByRole("button", { name: /model-a/ }).click();
  const panel = dialog.locator("#model-panel-usage");
  const position = await panel.evaluate(el => { el.scrollTop = 500; return el.scrollTop; });
  expect(position).toBeGreaterThan(0);
  await dialog.getByRole("tab", { name: "配置", exact: true }).click();
  await dialog.getByRole("tab", { name: "语言", exact: true }).click();
  await dialog.getByRole("tab", { name: "模型", exact: true }).click();
  await dialog.getByRole("tab", { name: "用量", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /model-a/ })).toHaveAttribute("aria-expanded", "true");
  expect(await panel.evaluate(el => el.scrollTop)).toBe(position);
});

test("configuration read failure does not block recorded usage", async ({ page }) => {
  await page.route("**/api/projects/P-000000000001/model-settings", route => route.fulfill({ status: 500, json: { message: "failed" } }));
  await page.route("**/api/projects/P-000000000001/model-usage", route => route.fulfill({ json: usage }));
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "设置" });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("tab", { name: "用量", exact: true }).click();
  await expect(dialog.getByRole("button", { name: /model-a/ })).toBeVisible();
});

test("usage error is independent and retry shows empty state", async ({ page }) => {
  let reads = 0;
  await page.route("**/api/projects/P-000000000001/model-usage", async route => {
    reads++;
    if (reads === 1) await route.fulfill({ status: 500, json: { message: "failed" } });
    else await route.fulfill({ json: { total: null, models: [] } });
  });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "设置" });
  await dialog.getByRole("tab", { name: "用量", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("无法读取");
  await dialog.getByRole("button", { name: "重试" }).click();
  await expect(dialog.getByText(/还没有用量记录/)).toBeVisible();
  await dialog.getByRole("tab", { name: "配置", exact: true }).click();
  await expect(dialog.getByText("此设备上，你的所有 PiDone 项目共用模型配置。 ", { exact: false })).toBeVisible();
});


test("English narrow usage is accessible", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.route("**/api/projects/P-000000000001/model-usage", route => route.fulfill({ json: usage }));
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("tab", { name: "语言", exact: true }).click();
  await page.getByRole("combobox", { name: "语言" }).selectOption("en");
  await page.getByRole("tab", { name: "Models", exact: true }).click();
  await page.getByRole("tab", { name: "Usage", exact: true }).click();
  await page.getByRole("button", { name: /model-a/ }).click();
  await expect(page.getByRole("rowheader", { name: "Main conversation" })).toBeVisible();
  await expect(page.getByText("Cache write:").first()).toBeVisible();
  const detail = page.getByRole("row", { name: /Example task/ });
  const geometry = await detail.evaluate(row => {
    const cells = Array.from(row.children, el => el.getBoundingClientRect());
    return { name: cells[0]!.toJSON(), total: cells[1]!.toJSON(), read: cells[2]!.toJSON(), write: cells[3]!.toJSON(), rate: cells[4]!.toJSON() };
  });
  expect(geometry.name.y).toBe(geometry.total.y);
  expect(geometry.name.width).toBeGreaterThan(geometry.total.width);
  expect(geometry.total.right).toBeGreaterThan(geometry.name.right);
  expect(geometry.read.y).toBeGreaterThan(geometry.name.y);
  expect(geometry.read.y).toBe(geometry.write.y);
  expect(geometry.write.y).toBe(geometry.rate.y);
});


for (const locale of ["zh", "en"] as const) for (const width of [1440, 360]) test(`raw share, keyboard and long identifiers (${locale}, ${width}px)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 720 });
  const longName = "model-" + "longidentifier".repeat(12);
  const longConnection = "connection-" + "longidentifier".repeat(12);
  const data = { total: 9999, models: [
    { ...usage.models[1]!, modelId: "smaller", usage: { ...usage.models[1]!.usage, total: 1234 } },
    { ...usage.models[0]!, modelId: longName, connection: longConnection, usage: { ...usage.models[0]!.usage, total: 5555, hitRate: 42.3 } },
  ] };
  await page.route("**/api/projects/P-000000000001/model-usage", route => route.fulfill({ json: data }));
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog");
  if (locale === "en") {
    await dialog.getByRole("tab", { name: "语言", exact: true }).click();
    await dialog.getByRole("combobox", { name: "语言" }).selectOption("en");
    await dialog.getByRole("tab", { name: "Models", exact: true }).click();
  }
  const initialBox = await dialog.boundingBox();
  await dialog.getByRole("tab", { name: locale === "en" ? "Usage" : "用量", exact: true }).click();
  const panel = dialog.locator("#model-panel-usage");
  const rows = panel.locator(".usage-row");
  await expect(rows).toHaveCount(2);
  const row = rows.first();
  await expect(row).toContainText(longName);
  await expect(row).toContainText(longConnection);
  await expect(row).toContainText("55.6%");
  await expect(row).toContainText("42.3%");
  await expect(rows.nth(1)).toContainText("12.3%");
  await expect(row.locator(".usage-share-track i")).toHaveAttribute("style", /55\.55/);
  await panel.getByRole("button", { name: locale === "en" ? "Refresh" : "刷新" }).focus();
  await page.keyboard.press("Tab");
  await expect(row).toBeFocused();
  expect(await row.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
  await page.keyboard.press("Space");
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(panel.getByRole("rowheader", { name: "Example task" })).toBeVisible();
  await expect(panel.getByRole("rowheader", { name: locale === "en" ? "Main conversation" : "Main 对话" })).toBeVisible();
  await panel.locator("summary").click();
  await expect(panel.locator(".usage-method p")).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box?.width).toBe(initialBox?.width);
  expect(box?.height).toBe(initialBox?.height);
  for (const element of [dialog, panel, panel.locator(".usage-list"), panel.locator(".usage-detail-table").first()]) {
    expect(await element.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

for (const total of [0, null]) test(`no share for ${total} project total`, async ({ page }) => {
  await page.route("**/api/projects/P-000000000001/model-usage", route => route.fulfill({ json: { ...usage, total } }));
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("tab", { name: "用量", exact: true }).click();
  const panel = page.locator("#model-panel-usage");
  await expect(panel.locator(".usage-row")).toHaveCount(2);
  await expect(panel.locator(".usage-share-track")).toHaveCount(0);
  await expect(panel.locator(".usage-share").first()).toBeEmpty();
  if (total === null) await expect(panel.locator(".usage-project-total")).toHaveCount(0);
});

test("loading, retry and refresh show the actual response", async ({ page }) => {
  let reads = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/projects/P-000000000001/model-usage", async route => {
    reads++;
    if (reads === 1) { await gate; await route.fulfill({ status: 500, json: { message: "failed" } }); }
    else if (reads === 2) await route.fulfill({ json: usage });
    else await route.fulfill({ json: { total: null, models: [] } });
  });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("tab", { name: "用量", exact: true }).click();
  const panel = page.locator("#model-panel-usage");
  await expect(panel.getByRole("status")).toContainText("正在读取");
  release();
  await expect(panel.getByRole("alert")).toBeVisible();
  await panel.getByRole("button", { name: "重试" }).click();
  await expect(panel.getByRole("button", { name: /model-a/ })).toBeVisible();
  await panel.getByRole("button", { name: "刷新" }).click();
  await expect(panel.getByRole("status")).toContainText("还没有用量记录");
  expect(reads).toBe(3);
});
