import { expect, test, type Page } from "@playwright/test";
import type { ModelSettings } from "../../src/shared/model-settings";

test.use({ locale: "en-US" });

async function openModelDraft(page: Page) {
  await page.goto("/projects/P-000000000001");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^(Settings|设置)$/ });
  // The e2e service shares its synthetic model library across specs. Use the
  // actual read to choose between first setup and adding to an existing library.
  const [read] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "GET" && new URL(response.url()).pathname === "/api/model-settings"),
    dialog.getByRole("button", { name: "Global settings", exact: true }).click(),
  ]);
  expect(read.ok(), "Read shared model settings").toBe(true);
  const { source }: ModelSettings = await read.json();
  const panel = dialog.getByRole("tabpanel", { name: /^(Models|模型)$/ });
  if (source !== "unconfigured") {
    await panel.getByRole("button", { name: "Add model", exact: true }).click();
  }
  await panel.getByRole("textbox", { name: "API address", exact: true }).fill("https://draft.example");
  return panel;
}

test("settings switch language without losing a model draft", async ({ page }) => {
  const panel = await openModelDraft(page);
  await page.getByRole("tab", { name: "Notifications", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Task alerts" })).toBeVisible();
  await page.getByRole("button", { name: "Project settings", exact: true }).click();
  await page.getByRole("tab", { name: "Trash", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Trash", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Global settings", exact: true }).click();
  await page.getByRole("tab", { name: "Language" }).click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("zh-CN");
  await page.getByRole("tab", { name: "通知", exact: true }).click();
  await expect(page.getByRole("switch", { name: "任务提醒" })).toBeVisible();
  await page.getByRole("button", { name: "项目设置", exact: true }).click();
  await page.getByRole("tab", { name: "回收站", exact: true }).click();
  await expect(page.getByRole("heading", { name: "回收站", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await page.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(panel.getByRole("textbox", { name: "API 地址" })).toHaveValue("https://draft.example");
});

test("an existing model failure follows the selected language and retains its diagnostic", async ({ page }) => {
  const panel = await openModelDraft(page);
  await panel.getByLabel("API Key", { exact: true }).fill("test-key");
  await panel.getByRole("textbox", { name: "Model ID" }).fill("draft-model");
  await page.route("**/api/models", route => route.request().method() === "POST"
    ? route.fulfill({ status: 503, json: { code: "MODEL_SETTINGS_UNAVAILABLE", message: "original diagnostic" } })
    : route.continue());
  await panel.getByRole("button", { name: /Save (as )?(default )?model/i }).click();
  const alert = panel.getByRole("alert");
  await expect(alert).toContainText("Could not read or save model settings");
  await expect(alert).toContainText("original diagnostic");
  await page.getByRole("tab", { name: "Language" }).click();
  await page.getByRole("combobox", { name: "Language" }).selectOption("zh-CN");
  await page.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(alert).toContainText("无法读取或保存模型配置");
  await expect(alert).toContainText("original diagnostic");
  await expect(panel.getByRole("textbox", { name: "模型 ID" })).toHaveValue("draft-model");
});
