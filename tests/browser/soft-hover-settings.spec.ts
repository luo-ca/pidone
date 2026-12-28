import { writeFile } from 'node:fs/promises';
import { test, expect, type TestInfo } from '@playwright/test';

const gear = '[data-model-settings-trigger]';
const closeSelector = '.model-settings-heading .dialog-close';
const hintSelector = '.positioned-tool-hint';

async function saveEvidence(info: TestInfo, name: string, data: unknown) {
  const path = info.outputPath(`${name}.json`);
  await writeFile(path, JSON.stringify(data, null, 2));
  await info.attach(name, { path, contentType: 'application/json' });
}

test('settings close surface and hint honor pointer, keyboard and reduced motion', async ({ page }, info) => {
  await page.goto('/projects/P-000000000001');
  await page.locator(gear).click();
  const close = page.locator(closeSelector);
  const hint = page.locator(hintSelector);
  await expect(close).toBeVisible();
  const surface = () => close.evaluate(el => ({ radius: getComputedStyle(el).borderRadius, color: getComputedStyle(el).backgroundColor, duration: getComputedStyle(el).transitionDuration }));
  await page.mouse.move(0, 0);
  const before = await surface();
  expect(before.radius).toBe('7px');

  // Sample against the actual browser pointer event and animation frames.
  const timing = () => close.evaluate((el, selector) => {
    const button = el as HTMLElement & { hintFrames?: Promise<{ t: number; color: string; opacity: number; fade: string }[]> };
    button.hintFrames = new Promise(resolve => el.addEventListener('pointerenter', () => {
      const start = performance.now();
      const frames: { t: number; color: string; opacity: number; fade: string }[] = [];
      function frame(now: number) {
        const tip = document.querySelector(selector);
        const css = tip && getComputedStyle(tip);
        frames.push({ t: now - start, color: getComputedStyle(el).backgroundColor, opacity: css ? Number(css.opacity) : 0, fade: css?.animationDuration ?? '' });
        if (now - start < 740) requestAnimationFrame(frame);
        else resolve(frames);
      }
      requestAnimationFrame(frame);
    }, { once: true }));
  }, hintSelector);
  await timing();
  await close.hover();
  expect((await surface()).duration).toBe('0.18s');
  const frames = (await close.evaluate(el => (el as HTMLElement & { hintFrames: Promise<{ t: number; color: string; opacity: number; fade: string }[]> }).hintFrames));
  const first = frames.find(frame => frame.opacity > 0)!;
  const end = frames.at(-1)!;
  expect(frames.some(frame => frame.t < 180 && frame.color !== before.color && frame.color !== end.color)).toBe(true);
  expect(first.t).toBeGreaterThanOrEqual(440);
  expect(first.t).toBeLessThan(565);
  expect(first.fade).toBe('0.16s');
  expect(frames.some(frame => frame.opacity > 0 && frame.opacity < 1)).toBe(true);
  expect(end.opacity).toBe(1);
  await expect(hint).toHaveText('关闭设置');
  await expect(hint).toBeVisible();
  await saveEvidence(info, 'settings-close-timing', { before, frames });
  await page.screenshot({ path: info.outputPath('settings-close-hover.png') });

  await page.mouse.move(0, 0);
  expect((await surface()).duration).toBe('0.14s');
  await expect(hint).toHaveCount(0);
  await page.keyboard.press('Tab');
  await close.focus();
  expect((await surface()).duration).toBe('0s');
  expect(await hint.evaluate(el => ({ opacity: getComputedStyle(el).opacity, duration: getComputedStyle(el).animationDuration }))).toEqual({ opacity: '1', duration: '0s' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(0, 0);
  await timing();
  await close.hover();
  expect((await surface()).duration).toBe('0s');
  const reduced = await close.evaluate(el => (el as HTMLElement & { hintFrames: Promise<{ t: number; opacity: number; fade: string }[]> }).hintFrames);
  const visible = reduced.find(frame => frame.opacity > 0)!;
  expect(visible.t).toBeGreaterThanOrEqual(440);
  expect(visible).toMatchObject({ opacity: 1, fade: '0s' });
  await saveEvidence(info, 'settings-close-reduced-motion', reduced);
});

test('narrow settings close hint clears category labels and stays inside dialog', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto('/projects/P-000000000001');
  await page.locator(gear).click();
  const close = page.locator(closeSelector);
  const hint = page.locator(hintSelector);
  await close.hover();
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('关闭设置');
  const geometry = await hint.evaluate(el => ({
    tip: el.getBoundingClientRect().toJSON(),
    dialog: el.closest('.model-settings-dialog')!.getBoundingClientRect().toJSON(),
    labels: [...document.querySelectorAll('.settings-nav > button')].map(e => e.getBoundingClientRect().toJSON()),
    pointerEvents: getComputedStyle(el).pointerEvents,
  }));
  const { tip, dialog, labels } = geometry;
  expect(geometry.pointerEvents).toBe('none');
  expect(tip.left).toBeGreaterThanOrEqual(dialog.left);
  expect(tip.right).toBeLessThanOrEqual(dialog.right);
  expect(tip.top).toBeGreaterThanOrEqual(dialog.top);
  expect(tip.bottom).toBeLessThanOrEqual(dialog.bottom);
  for (const label of labels) expect(tip.top >= label.bottom || tip.bottom <= label.top || tip.left >= label.right || tip.right <= label.left).toBe(true);
  await saveEvidence(info, 'narrow-settings-close-geometry', geometry);
  await close.click();
  await expect(page.locator('.model-settings-dialog')).toHaveCount(0);
  await expect(page.locator(gear)).toBeFocused();
});
