import { expect, test } from "@playwright/test";

test("project first save stays in global models, retains draft across scopes and protects keys", async ({ page, request }) => {
  await request.post("/__test/models/reset", { data: { unconfigured: true } });
  try {
    const model = await (await request.get("/__test/models/fixture")).json();
    await page.goto("/projects/P-000000000001");
    await page.getByRole("button", { name: "配置模型", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "设置", exact: true });
    await expect(dialog.getByRole("button", { name: "稍后设置" })).toHaveCount(0);
    await dialog.getByRole("textbox", { name: "API 地址" }).fill(model.baseUrl);
    await dialog.getByLabel("API Key", { exact: true }).fill(model.apiKey);
    await dialog.getByRole("textbox", { name: "模型 ID" }).fill(model.modelId);
    await dialog.getByRole("button", { name: "项目设置", exact: true }).click();
    await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
    await expect(dialog.getByLabel("API Key", { exact: true })).toHaveValue(model.apiKey);
    await dialog.getByRole("button", { name: "保存为默认模型" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".model-settings-library-list")).toContainText(model.modelId);
    await dialog.locator(".model-settings-library-list button").first().click();
    await expect(dialog.getByLabel("API Key", { exact: true })).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "配置模型", exact: true })).toHaveCount(0);
  } finally { await request.post("/__test/models/reset", { data: {} }); }
});

for (const locale of ["zh", "en"] as const) for (const width of [1280, 360]) {
  test(`scoped settings navigation ${locale} ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    if (locale === "en") await page.addInitScript(() => localStorage.setItem("pidone-language", "en"));
    await page.goto("/projects/P-000000000001");
    // Set language through the real control; storage keys are intentionally not assumed.
    let trigger = page.getByRole("button", { name: /^(设置|Settings)$/ });
    await expect(trigger).toHaveAttribute("title", "设置");
    await expect(trigger.locator("svg")).toHaveCount(1);
    await expect(trigger).toHaveText("");
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    const global = dialog.getByRole("button", { name: /^(全局设置|Global settings)$/ });
    await expect(dialog.getByRole("tab", { name: /^(模型用量|Model usage)$/ })).toHaveAttribute("aria-selected", "true");
    await global.click();
    await dialog.getByRole("tab", { name: /^(语言|Language)$/ }).click();
    await dialog.getByRole("combobox").selectOption(locale === "en" ? "en" : "zh-CN");
    const settingsName = locale === "en" ? "Settings" : "设置";
    const closeName = locale === "en" ? "Close settings" : "关闭设置";
    await expect(page.locator("[data-model-settings-trigger]")).toHaveAttribute("title", settingsName);
    const close = dialog.getByRole("button", { name: closeName });
    await expect(close).toHaveAttribute("title", closeName);
    await expect(close.locator("svg")).toHaveCount(1);
    await expect(close).toHaveText("");
    const nav = dialog.getByRole("tablist", { name: locale === "en" ? "Settings categories" : "设置分类" });
    const headingBox = await dialog.locator(".model-settings-heading").boundingBox();
    const navBox = await nav.boundingBox();
    await expect(nav.getByRole("tab")).toHaveText(locale === "en" ? ["Models", "Skills", "Notifications", "Language", "Service logs", "About"] : ["模型", "Skills", "通知", "语言", "服务日志", "关于"]);
    await dialog.getByRole("button", { name: locale === "en" ? "Project settings" : "项目设置" }).click();
    await expect(nav.getByRole("tab")).toHaveText(locale === "en" ? ["Model usage", "Agent", "Trash", "Task execution records"] : ["模型用量", "Agent", "回收站", "任务执行记录"]);
    const newHeadingBox = await dialog.locator(".model-settings-heading").boundingBox();
    const newNavBox = await nav.boundingBox();
    expect(newHeadingBox?.x).toBe(headingBox?.x); expect(newHeadingBox?.y).toBe(headingBox?.y);
    expect(newNavBox?.x).toBe(navBox?.x); expect(newNavBox?.y).toBe(navBox?.y);
    const usage = nav.getByRole("tab").first(); await usage.focus(); await page.keyboard.press(width === 360 ? "ArrowRight" : "ArrowDown");
    await expect(nav.getByRole("tab").nth(1)).toBeFocused();
    await page.keyboard.press("End");
    const last = nav.getByRole("tab").last();
    await expect(last).toBeFocused();
    await expect(last).toHaveCSS("outline-style", /solid|auto/);
    if (width === 360) await expect.poll(() => last.evaluate(el => { const a = el.getBoundingClientRect(), b = el.parentElement!.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1; })).toBe(true);
    await page.keyboard.press("Home");
    await expect(usage).toBeFocused();
    if (width === 360) await expect.poll(() => usage.evaluate(el => { const a = el.getBoundingClientRect(), b = el.parentElement!.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1; })).toBe(true);
    await close.focus();
    await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus-visible")).toHaveCount(1);
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    trigger = page.getByRole("button", { name: locale === "en" ? "Settings" : "设置", exact: true });
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Space");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: closeName }).click();
    await expect(trigger).toBeFocused();
  });

  test(`global model layout ${locale} ${width}`, async ({ page, request }) => {
    await request.post("/__test/models/reset", { data: { unconfigured: true } });
    const model = await (await request.get("/__test/models/fixture")).json();
    await page.setViewportSize({ width, height: 720 });
    await page.goto("/projects/P-000000000001");
    await page.getByRole("button", { name: "配置模型", exact: true }).click();
    await page.getByRole("textbox", { name: "API 地址" }).fill(model.baseUrl);
    await page.getByLabel("API Key", { exact: true }).fill(model.apiKey);
    await page.getByRole("textbox", { name: "模型 ID" }).fill(model.modelId);
    await page.getByRole("button", { name: "保存为默认模型" }).click();
    await expect(page.locator(".model-settings-library")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "设置", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
    if (locale === "en") {
      await dialog.getByRole("tab", { name: "语言" }).click();
      await dialog.getByRole("combobox").selectOption("en");
      await dialog.getByRole("tab", { name: "Models" }).click();
    }
    const library = dialog.locator(".model-settings-library");
    const assignment = dialog.locator(".model-settings-assignment");
    await expect(library).toBeVisible(); await expect(assignment).toBeVisible();
    const a = (await library.boundingBox())!, b = (await assignment.boundingBox())!;
    if (width === 360) expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
    else { expect(b.x).toBeGreaterThanOrEqual(a.x + a.width - 1); expect(Math.abs(a.y - b.y)).toBeLessThan(2); }
    for (const row of await dialog.locator(".model-settings-assignment-row").all()) {
      expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  });
}
