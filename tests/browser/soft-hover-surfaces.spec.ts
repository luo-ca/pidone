import { test, expect, type Locator, type Page } from '@playwright/test';
import { seedScroll, openScroll } from './chat-scroll.fixture';

async function colors(page: Page, target: Locator, pseudo?: string) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(220);
  const before = await target.evaluate((el, p) => getComputedStyle(el, p).backgroundColor, pseudo);
  await target.hover();
  await page.waitForTimeout(65);
  const middle = await target.evaluate((el, p) => getComputedStyle(el, p).backgroundColor, pseudo);
  await page.waitForTimeout(200);
  const after = await target.evaluate((el, p) => getComputedStyle(el, p).backgroundColor, pseudo);
  expect(middle).not.toBe(before);
  expect(middle).not.toBe(after);
  expect(await target.evaluate((el, p) => getComputedStyle(el, p).transitionDuration, pseudo)).toContain('0.18s');
  await page.mouse.move(0, 0);
  expect(await target.evaluate((el, p) => getComputedStyle(el, p).transitionDuration, pseudo)).toContain('0.14s');
}

test('navigation and button animate actual colors, focus and reduced motion are immediate', async ({ page, request }) => {
  const seed = await seedScroll(request);
  await openScroll(page, seed.main, false);
  const nav = page.getByRole('navigation').getByRole('button').nth(1);
  await colors(page, nav);
  expect(await nav.evaluate(el => getComputedStyle(el).borderRadius)).toBe('7px');
  await nav.hover();
  await page.mouse.down();
  expect(await nav.evaluate(el => getComputedStyle(el).transitionDuration)).toContain('0s');
  await page.mouse.up();
  const trigger = page.locator('[data-model-settings-trigger]');
  await colors(page, trigger);
  await page.keyboard.press('Tab');
  await trigger.focus();
  expect(await trigger.evaluate(el => getComputedStyle(el).transitionDuration)).toContain('0s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(0, 0);
  await nav.hover();
  expect(await nav.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
});

test('project directory surface animates pointer hover and responds immediately to keyboard', async ({ page, request }) => {
  const repos = await (await request.post('/__test/multi-project/repositories')).json() as { invalid: string };
  await page.route('**/api/project-directories', route => route.continue({ url: route.request().url() + '?path=' + encodeURIComponent(repos.invalid) }));
  await page.addInitScript(() => { localStorage.setItem('pidone.language', 'en'); localStorage.setItem('pidone.modelSetupSkipped', 'true'); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add local project' }).click();
  const row = page.locator('.project-directory-entries > button').first();
  await expect(row).toBeVisible();
  await colors(page, row);
  expect(await row.evaluate(el => getComputedStyle(el).borderRadius)).toBe('7px');
  await page.keyboard.press('Tab');
  await row.focus();
  expect(await row.evaluate(el => getComputedStyle(el).transitionDuration)).toContain('0s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await row.hover();
  expect(await row.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
});

test('disabled directory parent keeps its surface on pointer and press', async ({ page }) => {
  await page.route('**/api/project-directories*', route => route.continue({ url: new URL('/api/project-directories?path=%2F', route.request().url()).toString() }));
  await page.addInitScript(() => { localStorage.setItem('pidone.language', 'en'); localStorage.setItem('pidone.modelSetupSkipped', 'true'); });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add local project' }).click();
  const parent = page.locator('.project-directory-location button:disabled').first();
  await expect(parent).toBeVisible();
  const sample = () => parent.evaluate(el => ({ background: getComputedStyle(el).backgroundColor, radius: getComputedStyle(el).borderRadius }));
  await page.mouse.move(0, 0);
  await page.waitForTimeout(220);
  const before = await sample();
  const box = (await parent.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(220);
  const hover = await sample();
  await page.mouse.down();
  const active = await sample();
  await page.mouse.up();
  expect(before.radius).toBe('7px');
  expect(hover).toEqual(before);
  expect(active).toEqual(before);
});

test('project menu keyboard highlight and pointer transition', async ({ page, request }) => {
  await seedScroll(request);
  await page.addInitScript(() => { localStorage.setItem('pidone.language', 'en'); localStorage.setItem('pidone.modelSetupSkipped', 'true'); });
  await page.goto('/');
  const trigger = page.locator('.project-table-row .project-row-actions button').last();
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const item = page.locator('.project-context-menu [role=menuitem]');
  await expect(item).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(item).toHaveAttribute('data-highlighted', '');
  const keyboard = await item.evaluate(el => ({ color: getComputedStyle(el).backgroundColor, duration: getComputedStyle(el).transitionDuration }));
  expect(keyboard.duration).toContain('0s');
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  await trigger.click();
  await expect(item).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
  const before = await item.evaluate(el => getComputedStyle(el).backgroundColor);
  await item.hover();
  await page.waitForTimeout(65);
  const pointer = await item.evaluate(el => ({ color: getComputedStyle(el).backgroundColor, duration: getComputedStyle(el).transitionDuration, highlighted: el.hasAttribute('data-highlighted'), focusVisible: el.matches(':focus-visible'), mode: el.closest('.project-context-menu')?.getAttribute('data-input-mode') }));
  await page.waitForTimeout(200);
  const after = await item.evaluate(el => getComputedStyle(el).backgroundColor);
  expect(pointer.highlighted).toBe(true);
  expect(pointer.mode).toBe('pointer');
  expect(pointer.duration).toBe('0.18s');
  expect(pointer.color).not.toBe(before);
  expect(pointer.color).not.toBe(after);
  await page.mouse.move(0, 0);
  expect(await item.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0.14s');
  await page.waitForTimeout(200);
  await item.hover();
  await page.keyboard.press('ArrowDown');
  expect(await item.evaluate(el => ({ duration: getComputedStyle(el).transitionDuration, mode: el.closest('.project-context-menu')?.getAttribute('data-input-mode') }))).toEqual({ duration: '0s', mode: 'keyboard' });
  await page.keyboard.press('Escape');
  await expect(item).toBeHidden();
});

test('team log pseudo-surface and funnel preserve immediate keyboard and reduced motion', async ({ page, request }) => {
  const seed = await (await request.post('/__test/live/team-observability')).json();
  await page.goto('/projects/P-000000000001');
  await page.locator(`[data-task-id="${seed.taskId}"]`).click();
  const drawer = page.getByRole('dialog', { name: 'Task 详情' });
  await drawer.getByRole('tab', { name: '团队', exact: true }).click();
  const member = drawer.locator('.task-team-member').first();
  await member.hover();
  const funnel = member.locator('..').getByRole('button', { name: /筛选日志/ });
  await expect(funnel).toBeVisible();
  await funnel.click();
  const row = drawer.getByRole('log').locator('.task-team-log-open').first();
  await expect(row).toBeVisible();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
  await row.hover();
  await page.waitForTimeout(60);
  const opacity = Number(await row.evaluate(el => getComputedStyle(el, '::before').opacity));
  expect(opacity).toBeGreaterThan(0);
  expect(opacity).toBeLessThan(1);
  expect(await row.evaluate(el => getComputedStyle(el, '::before').borderRadius)).toBe('7px');
  expect(await row.evaluate(el => getComputedStyle(el, '::before').transitionDuration)).toBe('0.18s');
  await expect.poll(() => row.evaluate(el => getComputedStyle(el, '::before').opacity)).toBe('1');
  await page.mouse.move(0, 0);
  const exit = await row.evaluate(el => {
    const hover = getComputedStyle(el, '::before');
    return { duration: hover.transitionDuration, opacity: Number(hover.opacity) };
  });
  expect(exit.duration).toBe('0.14s');
  expect(exit.opacity).toBeGreaterThan(0);
  await expect.poll(() => row.evaluate(el => getComputedStyle(el, '::before').opacity)).toBe('0');
  await page.keyboard.press('Tab');
  await row.focus();
  expect(await row.evaluate(el => ({
    hoverDuration: getComputedStyle(el, '::before').transitionDuration,
    hoverOpacity: getComputedStyle(el, '::before').opacity,
    focusDuration: getComputedStyle(el, '::after').transitionDuration,
    focusOutline: getComputedStyle(el, '::after').outlineWidth,
  }))).toEqual({ hoverDuration: '0s', hoverOpacity: '0', focusDuration: '0s', focusOutline: '2px' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await row.evaluate(el => (el as HTMLElement).blur());
  await row.hover();
  expect(await row.evaluate(el => getComputedStyle(el, '::before').transitionDuration)).toBe('0s');
});
