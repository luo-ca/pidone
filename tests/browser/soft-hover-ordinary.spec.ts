import { test, expect } from "@playwright/test";
import { seedScroll, openScroll } from './chat-scroll.fixture';

test('split rail hint paints above chat without intercepting pointer', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const seed = await seedScroll(request);
  await openScroll(page, seed.main, true);
  const chat = page.locator('.workspace-rail-entry button').first();
  const tip = page.locator('.workspace-rail-tip').first();
  await chat.hover();
  await expect(chat).toHaveAttribute('data-hover-intent', 'pointer');
  await expect(tip).toHaveCSS('opacity', '1');
  const probe = await tip.evaluate(el => {
    const r = el.getBoundingClientRect();
    const before = getComputedStyle(el).pointerEvents;
    (el as HTMLElement).style.pointerEvents = 'auto';
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el;
    (el as HTMLElement).style.removeProperty('pointer-events');
    return { top, before };
  });
  expect(probe).toEqual({ top: true, before: 'none' });
});

test("brand and rail tips arbitrate pointer dwell and keyboard focus", async ({ page }) => {
  await page.goto("/projects/P-000000000001");
  const brand = page.locator(".brand-home");
  const tip = brand.locator(".brand-home-tip");
  const rail = page.getByRole("navigation", { name: "工作区导航" });
  const chat = rail.getByRole("button", { name: "Chat" });
  await brand.hover();
  await page.waitForTimeout(200);
  await expect(brand).not.toHaveAttribute("data-hover-intent", "pointer");
  await chat.hover();
  await page.waitForTimeout(200);
  await expect(brand).not.toHaveAttribute("data-hover-intent", "pointer");
  await expect(chat).not.toHaveAttribute("data-hover-intent", "pointer");
  await expect(chat).toHaveAttribute("data-hover-intent", "pointer");
  await brand.hover();
  await expect(brand).toHaveAttribute("data-hover-intent", "pointer");
  await expect(tip).toBeVisible();
  expect(await tip.evaluate(el => getComputedStyle(el).transitionDuration)).toContain("0.16s");
  await page.mouse.move(1400, 900);
  await expect(brand).not.toHaveAttribute("data-hover-intent", "pointer");
  await page.keyboard.press("Tab");
  await brand.focus();
  await expect(brand).toHaveAttribute("data-hover-intent", "keyboard");
  await expect(tip).toBeVisible();
  expect(await tip.evaluate(el => getComputedStyle(el).transitionDuration)).toBe("0s");
});
