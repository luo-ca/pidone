import { expect, test } from "@playwright/test";
import type { ModelSettings } from "../../src/shared/model-settings";

test.use({ locale: "en-US" });

for (const entry of ["home", "project"] as const) {
  for (const open of ["click", "Space"] as const) {
    test(`${entry} language picker consumes the first Escape when opened by ${open}`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("pidone.modelSetupSkipped", "true"));
      await page.goto(entry === "home" ? "/" : "/projects/P-000000000001");
      const trigger = page.getByRole("button", { name: entry === "home" ? "Global settings" : "Settings", exact: true });
      await trigger.click();
      if (entry === "project") await page.getByRole("button", { name: "Global settings", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("tab", { name: "Language" }).click();
      const select = dialog.getByRole("combobox", { name: "Language" });
      await select.focus();
      const opening = open === "click" ? select.click() : page.keyboard.press("Space");
      await expect.poll(() => select.evaluate(element => element.matches(":open"))).toBe(true);
      await page.keyboard.press("Escape");
      await opening;
      await expect.poll(() => select.evaluate(element => element.matches(":open"))).toBe(false);
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    });
  }
}

test("detects preferences, persists overrides and preserves a draft", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "languages", { configurable: true, get: () => ["fr-FR", "zh-TW", "en-US"] });
  });
  await page.goto("/projects/P-000000000001");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" }).click();
  const draft = page.getByRole("textbox", { name: "输入消息", exact: true });
  await draft.fill("draft 草稿");
  await page.getByLabel("选择附件", { exact: true }).setInputFiles({ name: "draft.txt", mimeType: "text/plain", buffer: Buffer.from("attachment") });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await page.getByRole("tab", { name: "语言" }).click();
  const language = page.getByRole("combobox", { name: "语言" });
  await expect(language.locator("option")).toHaveCount(3);
  await language.selectOption("en");
  await expect(page.getByRole("tab", { name: "Language" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Enter message", exact: true })).toHaveJSProperty("textContent", "draft 草稿");
  await expect(page.getByRole("button", { name: "Remove attachment draft.txt" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Global settings", exact: true }).click();
  await page.getByRole("tab", { name: "Language" }).click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("auto");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
});

test("keeps the draft while switching and supports narrow keyboard navigation", async ({ page }) => {
  const unconfigured = { configured: false, model: null, reason: null };
  const settings: ModelSettings = {
    revision: 0, context: { defaultWindow: 256000, autoCompact: true, thresholdPercent: 80 }, source: "unconfigured", models: [], defaultModelId: null,
    roles: { main: null, taskLead: null, worker: null },
    effective: { main: unconfigured, taskLead: unconfigured, worker: unconfigured },
  };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/model-settings", async (route) => {
    await gate;
    await route.fulfill({ json: settings });
  });
  await page.setViewportSize({ width: 360, height: 720 });
  const tab = page.getByRole("tab", { name: "Models", exact: true });
  try {
    await page.goto("/projects/P-000000000001");
    await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("button", { name: "Chat" }).click();
    await page.getByRole("textbox", { name: "Enter message" }).fill("unsent draft");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Global settings", exact: true }).click();
    await tab.focus();
  } finally {
    release();
  }
  // The first-model form arrives after keyboard focus has moved to the category tabs.
  await expect(page.getByRole("combobox", { name: "API type" })).toBeVisible();
  await expect(tab).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "About" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Service logs" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Language" })).toBeFocused();
  const select = page.getByRole("combobox", { name: "Language" });
  await select.focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("combobox", { name: "语言", exact: true })).toHaveValue("zh-CN");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "设置", exact: true })).toBeFocused();
  await expect(page.getByRole("textbox", { name: "输入消息" })).toHaveJSProperty("textContent", "unsent draft");
});

test("reports blocked storage without preventing a switch", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new DOMException("Blocked", "SecurityError"); } });
  });
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Global settings", exact: true }).click();
  await page.getByRole("tab", { name: "Language" }).click();
  await expect(page.getByRole("status").filter({ hasText: "could not be saved" })).toBeVisible();
  await page.getByRole("combobox", { name: "Language" }).selectOption("zh-CN");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
});

test("falls back to English for unsupported browser languages", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "languages", { configurable: true, get: () => ["fr-FR", "de-DE"] }));
  await page.goto("/projects/P-000000000001");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
