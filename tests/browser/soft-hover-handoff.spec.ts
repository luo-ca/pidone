import { expect, test } from "@playwright/test";

test("pointer tip is cancelled immediately on Tab, blank and Escape", async ({ page }) => {
  await page.goto("/projects/P-000000000001");
  const brand = page.locator(".brand-home");
  const tip = brand.locator(".brand-home-tip");
  await page.keyboard.press("Tab");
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
