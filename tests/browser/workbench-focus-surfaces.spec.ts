import { expect, test, type Locator } from '@playwright/test';

async function edge(target: Locator) {
  return target.evaluate(el => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return { width: s.outlineWidth, style: s.outlineStyle, color: s.outlineColor, offset: parseFloat(s.outlineOffset), shadow: s.boxShadow, rect: { x: r.x, y: r.y, width: r.width, height: r.height } };
  });
}

function visibleOutline(value: Awaited<ReturnType<typeof edge>>) {
  expect(value.width).toBe('2px');
  expect(value.style).toBe('solid');
  expect(value.color).not.toMatch(/^(transparent|rgba\([^)]*,\s*0\))$/);
  expect(value.shadow).toBe('none');
}

test('narrow navigation receives immediate keyboard focus without moving, including forced colors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/projects/P-000000000001');
  const nav = page.getByRole('navigation', { name: '工作区导航' });
  const buttons = nav.getByRole('button');
  const first = buttons.first(), next = buttons.nth(1);
  await first.click();
  const before = await edge(next);
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  const focused = await edge(next);
  visibleOutline(focused);
  expect(focused.rect).toEqual(before.rect);
  await page.emulateMedia({ forcedColors: 'active' });
  visibleOutline(await edge(next));
});

test('reader control at scroll boundary retains its complete keyboard outline', async ({ page, request }) => {
  const setup = await request.post('/__test/change/setup');
  expect(setup.ok()).toBeTruthy();
  const { worktree } = await setup.json();
  try {
    await page.setViewportSize({ width: 390, height: 400 });
    await page.goto('/projects/P-000000000001');
    await page.locator(`.task-card[data-task-id="${worktree.task.id}"]`).click();
    const detail = page.getByRole('dialog', { name: 'Task 详情' });
    await detail.getByRole('button', { name: '查看 OpenSpec Change' }).click();
    const toggle = detail.locator('[data-change-directory-toggle]');
    await toggle.click();
    const directory = detail.getByRole('navigation', { name: 'Change 文件目录' });
    const entry = directory.locator('[data-change-file-path=".openspec.yaml"]');
    await expect(entry).toBeVisible();
    await entry.scrollIntoViewIfNeeded();
    // Put this entry at the top of the scrollport without changing focus.
    await directory.evaluate((el) => { el.scrollTop = 80; });
    // Start from the preceding keyboard target and let the browser move focus.
    await entry.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(entry).toBeFocused();
    const outline = await edge(entry);
    visibleOutline(outline);
    const clip = await entry.evaluate(el => {
      const ancestors: { left: number; right: number; top: number; bottom: number }[] = [];
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(`${s.overflowX} ${s.overflowY}`)) {
          const r = p.getBoundingClientRect();
          ancestors.push({ left: r.left + p.clientLeft, top: r.top + p.clientTop, right: r.left + p.clientLeft + p.clientWidth, bottom: r.top + p.clientTop + p.clientHeight });
        }
      }
      return ancestors;
    });
    expect(clip.length).toBeGreaterThan(0);
    // The first directory entry sits at the top edge of its scrollable list.
    expect(Math.min(...clip.map(r => Math.abs(outline.rect.y - r.top)))).toBeLessThan(40);
    const extent = Math.max(0, 2 + outline.offset);
    for (const r of clip) {
      expect(outline.rect.x - extent).toBeGreaterThanOrEqual(r.left - 0.5);
      expect(outline.rect.y - extent).toBeGreaterThanOrEqual(r.top - 0.5);
      expect(outline.rect.x + outline.rect.width + extent).toBeLessThanOrEqual(r.right + 0.5);
      expect(outline.rect.y + outline.rect.height + extent).toBeLessThanOrEqual(r.bottom + 0.5);
    }
  } finally {
    await request.post('/__test/change/cleanup');
  }
});
