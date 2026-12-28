import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pidone.modelSetupSkipped", "true"));
});

test("pointer tip is cancelled immediately on Tab, blank and Escape", async ({ page }) => {
  await page.goto("/projects/P-000000000001");
  const brand = page.locator(".brand-home");
  const tip = brand.locator(".brand-home-tip");
  await expect(brand).toBeVisible();
  await brand.focus();
  await expect(brand).toBeFocused();
  await page.keyboard.press("Tab");
  const chat = page.getByRole("navigation", { name: "工作区导航" }).getByRole("button", { name: "Chat" });
  await chat.hover();
  await expect(chat).toHaveAttribute("data-hover-intent", "pointer");
  const pointerTip = chat.locator("+ .workspace-rail-tip");
  await expect(pointerTip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Shift+Tab");
  await expect(pointerTip).toBeHidden();
  const state = await page.evaluate(() => {
    const visible = [...document.querySelectorAll<HTMLElement>('.brand-home-tip,.workspace-rail-tip,.tool-hint')].filter(el => { const s = getComputedStyle(el); return s.visibility === 'visible' && Number(s.opacity) > 0; });
    return { count: visible.length, focused: document.activeElement?.className };
  });
  expect(state.count).toBe(1);
  await expect(brand).toBeFocused();
  await page.mouse.move(1400, 900);
  await expect(tip).toBeHidden();
  await expect(brand).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-hover-intent]')).toHaveCount(0);
});

test("clicking Messages while focus moves into the panel does not rearm on the same button", async ({ page }) => {
  await page.goto("/projects/P-000000000001");
  const bell = page.locator(".message-trigger");
  const tip = page.locator(".positioned-tool-hint");
  await page.locator(".brand-home").focus();
  await bell.hover();
  await expect(tip).toHaveText("消息");
  await bell.click();
  const panel = page.locator("#message-center-panel");
  await expect(panel.getByRole("heading")).toBeFocused();
  await expect(tip).toBeHidden();
  // A real pointer move inside the same target is not a fresh visit.
  const box = (await bell.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2);
  await page.waitForTimeout(500);
  await expect(tip).toBeHidden();
  await page.mouse.move(0, 0);
  await bell.hover();
  await expect(tip).toHaveText("消息");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(bell).toBeFocused();
  await expect(tip).toBeHidden();

  await bell.click();
  const settings = page.locator("[data-model-settings-trigger]");
  await settings.hover();
  await expect(tip).toHaveText("设置");
  await settings.click();
  await expect(page.getByRole("dialog", { name: "设置", exact: true })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(tip).toBeHidden();
});

test("a positioned hint is cleared when its visible action is hidden or removed", async ({ page }) => {
  await page.goto("/projects/P-000000000001");
  const bell = page.locator(".message-trigger");
  const tip = page.locator(".positioned-tool-hint");
  await bell.click();
  const actions = page.locator("#message-center-panel .message-header-actions");
  const close = actions.getByRole("button", { name: "关闭消息" });
  await close.hover();
  await expect(tip).toHaveText("关闭消息");
  await actions.evaluate(el => { el.style.visibility = "hidden"; });
  await expect(tip).toBeHidden();
  await actions.evaluate(el => { el.removeAttribute("style"); });
  await page.waitForTimeout(500);
  await expect(tip).toBeHidden();
  await page.mouse.move(0, 0);
  await close.hover();
  await expect(tip).toHaveText("关闭消息");
  await close.evaluate(el => el.remove());
  await expect(tip).toBeHidden();
});

test("reduced motion keeps dwell but removes fade", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/projects/P-000000000001");
  const brand = page.locator('.brand-home');
  const tip = brand.locator('.brand-home-tip');
  await brand.hover();
  await page.waitForTimeout(200);
  await expect(tip).toBeHidden();
  await expect(tip).toBeVisible();
  await expect(tip).toHaveCSS('transition-duration', '0s');
});
