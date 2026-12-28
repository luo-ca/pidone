import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { seedScroll, openScroll } from './chat-scroll.fixture';

// Observational only: the same scenarios can be run against the baseline and candidate.
const out = process.env.SOFT_HOVER_EVIDENCE_DIR || '/tmp/pidone-soft-hover-evidence';
async function sample(page: Page, target: Locator, label: string, reset = true, screenshot?: string) {
  await target.scrollIntoViewIfNeeded();
  if (reset) await page.mouse.move(0, 0);
  await page.waitForTimeout(200);
  const box = (await target.boundingBox())!;
  const before = await target.evaluate(el => {
    const c = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { tag: el.tagName, className: el.className, text: el.textContent?.trim().slice(0, 150), title: el.getAttribute('title'), aria: el.getAttribute('aria-label'), rect: r.toJSON(), background: c.backgroundColor, opacity: c.opacity, radius: c.borderRadius, transition: c.transition, pseudo: { content: getComputedStyle(el, '::after').content, opacity: getComputedStyle(el, '::after').opacity, transition: getComputedStyle(el, '::after').transition }, beforeSurface: { background: getComputedStyle(el, '::before').backgroundColor, opacity: getComputedStyle(el, '::before').opacity, radius: getComputedStyle(el, '::before').borderRadius, transition: getComputedStyle(el, '::before').transition }, focus: document.activeElement?.outerHTML.slice(0, 300), scroll: { x: scrollX, y: scrollY } };
  });
  // Start clocks in the browser on the actual target events, not before Playwright moves.
  await target.evaluate(el => {
    const win = window as typeof window & { hoverCapture: { phases: Record<string, unknown>; done: Promise<void> } };
    const phases: Record<string, unknown> = {};
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    win.hoverCapture = { phases, done };
    const describe = (node: Element | null) => node ? { tag: node.tagName, className: String(node.className), aria: node.getAttribute('aria-label'), rect: node.getBoundingClientRect().toJSON() } : null;
    const style = (node: Element, pseudo?: string) => {
      const c = getComputedStyle(node, pseudo);
      let effectiveOpacity = Number(c.opacity), visible = c.display !== 'none' && c.visibility === 'visible';
      for (let parent = pseudo ? node : node.parentElement; parent; parent = parent.parentElement) {
        const p = getComputedStyle(parent); effectiveOpacity *= Number(p.opacity);
        visible &&= p.display !== 'none' && p.visibility === 'visible';
      }
      return { display: c.display, visibility: c.visibility, opacity: c.opacity, effectiveOpacity, visible: visible && effectiveOpacity > 0, content: c.content, background: c.backgroundColor, radius: c.borderRadius, transition: c.transition };
    };
    const scrollports = () => {
      const ports: unknown[] = [];
      for (let p = el.parentElement; p; p = p.parentElement) {
        const c = getComputedStyle(p);
        if (/(auto|scroll)/.test(`${c.overflowX} ${c.overflowY}`)) ports.push({ node: describe(p), left: p.scrollLeft, top: p.scrollTop, width: p.scrollWidth, height: p.scrollHeight, clientWidth: p.clientWidth, clientHeight: p.clientHeight });
      }
      return ports;
    };
    const capture = (phase: 'enter' | 'leave') => {
      const start = performance.now(), frames: unknown[] = [];
      const rect = el.getBoundingClientRect();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      const tick = () => {
        const now = performance.now();
        // Only descendants and the two known portals; portal text and geometry are
        // retained so an unrelated or stale portal is distinguishable from the target.
        const tips = [...el.querySelectorAll('.tool-hint, .ep-tooltip, [role="tooltip"]'), ...(el.parentElement?.querySelectorAll(':scope > .workspace-rail-tip') ?? []), ...document.querySelectorAll('.session-details-tip, .task-team-hint, .positioned-tool-hint')].map(tip => ({ node: describe(tip), text: tip.textContent?.trim(), ...style(tip) }));
        const pointer = phase === 'enter' ? { x, y } : { x: 0, y: 0 };
        frames.push({ t: +(now - start).toFixed(2), surface: style(el), before: style(el, '::before'), after: style(el, '::after'), tips, target: describe(el), previous: describe(el.previousElementSibling), next: describe(el.nextElementSibling), focus: describe(document.activeElement), pointer, pointerHit: describe(document.elementFromPoint(pointer.x, pointer.y)), hitAtTargetCenter: describe(document.elementFromPoint(x, y)), scrollports: scrollports(), windowScroll: { x: scrollX, y: scrollY } });
        if (now - start < 850) requestAnimationFrame(tick);
        else { phases[phase] = { eventTime: start, frames }; if (phase === 'leave') finish(); }
      };
      requestAnimationFrame(tick);
    };
    el.addEventListener('pointerenter', () => capture('enter'), { once: true });
    el.addEventListener('pointerleave', () => capture('leave'), { once: true });
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(950);
  if (screenshot) await page.screenshot({ path: `${out}/${screenshot}-tip.png` });
  const hit = await page.evaluate(({x,y}) => { const e = document.elementFromPoint(x,y); return { tag: e?.tagName, className: e?.className, outer: e?.outerHTML.slice(0,300) }; }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await page.mouse.move(0, 0);
  const phases = await page.evaluate(async () => {
    const capture = (window as typeof window & { hoverCapture: { phases: Record<string, unknown>; done: Promise<void> } }).hoverCapture;
    await capture.done;
    return capture.phases;
  });
  return { label, before, hit, phases };
}

for (const [name, width, split, locale] of [['desktop-zh',1440,false,'zh'], ['split-zh',1440,true,'zh'], ['narrow-zh',390,false,'zh'], ['narrow-en',390,false,'en']] as const) {
  test(`capture ${name}`, async ({ page, request, browser }) => {
    test.setTimeout(120000);
    await mkdir(out, { recursive: true });
    await page.setViewportSize({ width, height: 900 });
    const seed = await seedScroll(request);
    await request.post('/api/projects/P-000000000001/sessions', { data: { name: 'A deliberately long session title for comparing hover geometry and layout 中文长标题比较' } });
    await openScroll(page, seed.main, split);
    if (split) {
      await expect(page.locator('.workspace-chat')).toBeVisible();
      await expect(page.locator('.task-area')).toBeVisible();
      const chat = await page.locator('.workspace-chat').boundingBox();
      const work = await page.locator('.task-area').boundingBox();
      expect(chat!.x + chat!.width).toBeLessThanOrEqual(work!.x + 1);
    }
    await expect(page.locator('.session-trigger')).toBeVisible();
    const layout = await page.evaluate(() => Object.fromEntries(['.workspace-chat', '.task-area'].map(selector => {
      const el = document.querySelector(selector);
      return [selector, el ? { rect: el.getBoundingClientRect().toJSON(), display: getComputedStyle(el).display, hidden: (el as HTMLElement).hidden } : null];
    })));
    if (locale === 'en') {
      await page.getByRole('button', { name: '设置', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: '全局设置', exact: true }).click();
      await dialog.getByRole('tab', { name: '语言' }).click();
      await dialog.getByRole('combobox').selectOption('en');
      await page.keyboard.press('Escape');
    }
    const report: unknown[] = [];
    const nav = page.getByRole('navigation').getByRole('button').first();
    await expect(nav).toBeVisible();
    report.push(await sample(page, nav, 'navigation', true, name === 'split-zh' ? `${name}-navigation` : undefined));
    await page.screenshot({ path: `${out}/${name}-navigation.png` });
    const trigger = page.locator('.session-trigger');
    await expect(trigger).toBeVisible();
    report.push(await sample(page, trigger, 'chat-session-trigger'));
    if (!await page.locator('.session-picker').isVisible()) await trigger.click();
    const row = page.locator('[data-session-row]').filter({ hasText: 'A deliberately long session title for comparing hover geometry and layout 中文长标题比较' }).first();
    await expect(row).toBeVisible();
    report.push(await sample(page, row, 'session-row'));
    await page.screenshot({ path: `${out}/${name}-sessions.png` });
    await row.hover();
    const more = row.locator('.session-row-more');
    let action = row.locator('.session-row-actions button').first(); // baseline: the same Copy control was inline
    if (await more.count()) {
      await expect(more.locator('svg')).toBeVisible();
      report.push(await sample(page, more, 'session-action-entry', false, `${name}-session-entry`));
      await row.hover();
      await more.click();
      const toolbar = page.getByRole('toolbar', { name: /会话操作|Session actions/i });
      await expect(toolbar.getByRole('button')).toHaveCount(4);
      action = toolbar.locator('.session-row-copy');
    }
    await expect(action).toBeVisible();
    report.push(await sample(page, action, 'session-action', false, `${name}-session-action`));
    await page.keyboard.press('Escape');
    const settings = page.locator('[data-model-settings-trigger]');
    await settings.click();
    const dialog = page.getByRole('dialog');
    const close = dialog.locator('.dialog-close');
    await expect(close).toBeVisible();
    report.push(await sample(page, close, 'settings-close', true, name === 'narrow-en' ? `${name}-settings` : undefined));
    await page.screenshot({ path: `${out}/${name}-settings.png` });
    await page.keyboard.press('Escape');
    await writeFile(`${out}/${name}.json`, JSON.stringify({ sha: execFileSync('git',['rev-parse','HEAD'], {encoding:'utf8'}).trim(), browser: browser.version(), viewport: page.viewportSize(), locale, split, layout, report }, null, 2));
  });
}

test('capture team', async ({ page, request, browser }) => {
  await mkdir(out, { recursive: true });
  const seed = await (await request.post('/__test/live/team-observability')).json();
  await page.goto('/projects/P-000000000001');
  await page.locator(`[data-task-id="${seed.taskId}"]`).click();
  const drawer = page.getByRole('dialog', { name: 'Task 详情' });
  await drawer.getByRole('tab', { name: '团队', exact: true }).click();
  const member = drawer.locator('.task-team-member').first();
  await expect(member).toBeVisible();
  const report = [await sample(page, member, 'team-member')];
  await member.hover();
  const funnel = member.locator('..').getByRole('button', { name: /筛选日志/ });
  report.push(await sample(page, funnel, 'team-filter', false, 'team-filter'));
  await member.hover();
  await funnel.click();
  const log = drawer.getByRole('log');
  await expect(log).toBeVisible();
  const logRow = log.locator('.task-team-log-open').first();
  await expect(logRow).toBeVisible();
  report.push(await sample(page, logRow, 'team-log-row'));
  await page.screenshot({ path: `${out}/team.png` });
  await writeFile(`${out}/team.json`, JSON.stringify({ sha: execFileSync('git',['rev-parse','HEAD'], {encoding:'utf8'}).trim(), browser: browser.version(), viewport: page.viewportSize(), report, log: await log.evaluate(el => ({ rect: el.getBoundingClientRect().toJSON(), scrollTop: el.scrollTop, text: el.textContent?.slice(0,500) })) }, null, 2));
});
