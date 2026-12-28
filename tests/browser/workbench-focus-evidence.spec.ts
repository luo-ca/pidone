import { test, expect, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { seedScroll, openScroll } from './chat-scroll.fixture';

// Observational capture only; use a fresh isolated server for each run.
const out = process.env.PIDONE_DELIVERY_OUTPUT_DIR || '/tmp/pidone-focus-evidence';
async function capture(page: Page, name: string, steps: string) {
  await mkdir(out, { recursive: true });
  await page.screenshot({ path: `${out}/${name}.png` });
  const measurements = await page.evaluate(() => {
    const style = (el: Element, pseudo?: string) => {
      const s = getComputedStyle(el, pseudo);
      return { outline: s.outline, outlineOffset: s.outlineOffset, border: s.border, shadow: s.boxShadow, display: s.display, content: s.content };
    };
    const describe = (el: Element) => ({
      tag: el.tagName, className: el.getAttribute('class'), aria: el.getAttribute('aria-label'),
      pressed: el.getAttribute('aria-pressed'), text: el.textContent?.trim().slice(0, 100),
      rect: el.getBoundingClientRect().toJSON(), style: style(el), before: style(el, '::before'), after: style(el, '::after'),
    });
    const selectors = ['.card-open', '.task-card', '.task-tag[aria-pressed]', '.task-search', '.session-search', '.composer', '.memory-code'];
    const searchParts = [...document.querySelectorAll('.task-search, .session-search')].map(el => ({
      container: describe(el), parts: [...el.querySelectorAll('input, svg, button, kbd')].map(describe),
    }));
    return { viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY, coarsePointer: matchMedia('(pointer: coarse)').matches, maxTouchPoints: navigator.maxTouchPoints, forcedColors: matchMedia('(forced-colors: active)').matches }, documentWidth: document.documentElement.scrollWidth, active: document.activeElement ? describe(document.activeElement) : null, objects: Object.fromEntries(selectors.map(selector => [selector, [...document.querySelectorAll(selector)].map(describe)])), searchParts, surfaces: [...document.querySelectorAll('input:focus, textarea:focus, [contenteditable]:focus, .task-card:focus-within, .session-picker, .workspace-chat, .task-area')].map(describe), scrollports: [...document.querySelectorAll('*')].filter(el => el.scrollHeight > el.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)).map(el => ({ ...describe(el), top: el.scrollTop, height: el.scrollHeight, client: el.clientHeight })) };
  });
  await writeFile(`${out}/${name}.json`, JSON.stringify({ sha: process.env.FOCUS_EVIDENCE_SHA || 'candidate (set FOCUS_EVIDENCE_SHA)', steps, measurements }, null, 2));
}

test('desktop board and split chat', async ({ page, request }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const tags = await (await request.post('/__test/tags/setup', { data: { suffix: 'Evidence' } })).json();
  const seed = await seedScroll(request);
  await request.post('/api/projects/P-000000000001/sessions', { data: { name: 'A deliberately long session title for comparing focus geometry 中文长标题比较' } });
  await openScroll(page, seed.main, true);
  await expect(page.locator('.workspace-chat')).toBeVisible();
  await expect(page.locator('.task-area')).toBeVisible();
  const card = page.locator(`.task-card[data-task-id="${tags.five.id}"]`);
  await expect(card).toBeVisible();
  await card.locator('.task-tag').first().click();
  await capture(page, 'desktop-zh-selected-tags', 'Split chat and board; click shared first tag.');
  const cardButton = card.locator('.card-heading button').first();
  await page.keyboard.press('Tab');
  await cardButton.focus();
  await capture(page, 'desktop-zh-card-keyboard', 'Keyboard modality, focus task entry.');
  await page.locator('.session-trigger').click();
  const picker = page.locator('.session-picker');
  const search = picker.locator('input').first();
  await search.click();
  await capture(page, 'desktop-zh-session-search', 'Open session picker, click search; long title in list.');
  await page.keyboard.press('Escape');
  await page.locator('#chat-draft').click();
  await capture(page, 'desktop-zh-chat-edit', 'Click actual chat composer alongside board.');
  const messages = page.locator('.workspace-chat .messages');
  await messages.evaluate(el => { el.scrollTop = 0; });
  await capture(page, 'desktop-zh-chat-scroll-top', 'Chat message scrollport at top edge.');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.keyboard.press('Tab');
  await capture(page, 'desktop-zh-forced-colors', 'Forced colors active after keyboard Tab.');
});

for (const [name, width, touch, locale] of [['360-en-mouse', 360, false, 'en'], ['390-zh-touch', 390, true, 'zh']] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height: 800 }, hasTouch: touch, isMobile: touch });
    test('board and memory', async ({ page, request }) => {
      test.setTimeout(120000);
      if (locale === 'en') await page.addInitScript(() => localStorage.setItem('pidone.language', 'en'));
      await request.post('/__test/tags/setup', { data: { suffix: `Evidence${width}` } });
      await page.goto('/projects/P-000000000001');
      await page.getByRole('button', { name: locale === 'en' ? 'Open task search' : '展开任务搜索' }).click();
      const search = page.getByRole('searchbox', { name: locale === 'en' ? 'Search tasks' : '搜索任务' });
      await expect(search).toBeVisible();
      if (touch) await search.tap(); else await search.click();
      await capture(page, `${name}-board-search`, `${touch ? 'Simulated touch tap' : 'Mouse click'} board search.`);
      await page.keyboard.press('Escape');
      await page.getByRole('navigation').getByRole('button', { name: locale === 'en' ? 'Memory library' : '记忆库', exact: true }).click();
      await page.getByRole('button', { name: locale === 'en' ? 'New memory' : '新建记忆' }).click();
      const title = page.getByLabel(locale === 'en' ? 'Title' : '标题', { exact: true });
      await title.fill('Long title for evidence 中文长标题');
      await capture(page, `${name}-memory-title`, 'Create memory and focus title.');
      const body = page.getByRole('textbox', { name: locale === 'en' ? 'Content' : '正文' });
      await body.fill(Array.from({ length: 40 }, (_, i) => `Evidence line ${i}`).join('\n'));
      await capture(page, `${name}-memory-body`, 'Edit long memory body, retaining scroll position.');
    });
  });
}
