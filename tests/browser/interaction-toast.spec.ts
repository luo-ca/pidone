import { expect, test } from "@playwright/test";
import type { DiscoveredSkillsView } from "../../src/shared/agent-resources";

// Use the real first-model write and the isolated server's local provider fixture.
// There is no product hook to trigger a toast or inspect its state.
test("first-run feedback uses one live region and leaves Skills input and actions in place", async ({ page, request }, info) => {
  await request.post("/__test/models/reset", { data: { unconfigured: true } });
  // The full Skills workflow has a separate HOME-isolated fixture. This test
  // only needs a stable, empty discovery read to measure layout around the toast.
  await page.route("**/api/skills/discovered", route => route.fulfill({
    json: { skills: [], loadedIds: [], revision: 0, scanStatus: "ready" } satisfies DiscoveredSkillsView,
  }));
  try {
    const model = await (await request.get("/__test/models/fixture")).json();
    await page.setViewportSize({ width: 360, height: 720 });
    await page.goto("/");
    const setup = page.getByRole("dialog", { name: "欢迎使用 PiDone" });
    const skills = setup.getByRole("button", { name: "全局 Skills", exact: true });
    const search = setup.getByRole("searchbox", { name: "搜索名称或路径" });
    const load = setup.getByRole("button", { name: "加载所选" });
    await expect(search).toBeVisible();
    await search.fill("kept search");
    const boxes = () => Promise.all([setup, skills, search, load].map(locator => locator.boundingBox()));
    const before = await boxes();
    await page.screenshot({ path: info.outputPath("first-run-toast-before.png") });
    await setup.getByRole("button", { name: "连接模型", exact: true }).click();
    await setup.getByRole("combobox", { name: "接口类型" }).selectOption(model.protocol);
    await setup.getByRole("textbox", { name: "API 地址" }).fill(model.baseUrl);
    await setup.getByLabel("API Key", { exact: true }).fill(model.apiKey);
    await setup.getByRole("textbox", { name: "模型 ID" }).fill(model.modelId);
    await setup.getByRole("button", { name: "保存为默认模型" }).click();
    const toast = page.locator(".settings-toast");
    const announcer = page.locator("[data-toast-announcer]");
    await expect(toast).toHaveText("模型已保存");
    await expect(toast).toHaveAttribute("aria-hidden", "true");
    await expect(announcer).toHaveCount(1);
    await expect(setup.locator("[data-toast-announcer]")).toHaveText("模型已保存");
    expect(await announcer.evaluate(node => node.closest('[aria-hidden="true"], [inert]'))).toBeNull();
    await expect(skills).toBeFocused();
    await expect(search).toHaveValue("kept search");
    const during = await boxes();
    expect(during).toEqual(before);
    const rect = (await toast.boundingBox())!;
    expect(Math.abs(rect.x + rect.width / 2 - 180)).toBeLessThan(2);
    for (const box of during.slice(1)) {
      expect(box).toBeTruthy();
      expect(rect.x >= box!.x + box!.width || rect.x + rect.width <= box!.x || rect.y >= box!.y + box!.height || rect.y + rect.height <= box!.y).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("first-run-toast-during.png") });
    await search.press("End");
    await expect(search).toBeFocused();
    await expect(toast).toBeEmpty({ timeout: 4500 });
    await expect(announcer).toBeEmpty();
    await expect(search).toBeFocused();
    expect(await boxes()).toEqual(before);
    await page.screenshot({ path: info.outputPath("first-run-toast-after.png") });
  } finally { await request.post("/__test/models/reset", { data: {} }); }
});
