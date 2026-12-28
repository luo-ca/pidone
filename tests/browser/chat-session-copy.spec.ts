import { writeFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { mainToolbar, more, openMainToolbar } from './session-toolbar.fixture.js';

const api = '/api/projects/P-000000000001';
async function open(page: Page, id: string) {
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), id);
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await expect(page.getByRole('textbox', { name: '输入消息' })).toBeVisible();
}
const row = (page: Page, id: string) => page.locator(`.session-row:has(.session-row-open[data-session-id="${id}"])`);
const copy = (page: Page, id: string) => mainToolbar(page, id).locator('.session-row-copy').or(row(page, id).locator('.session-row-copy'));
async function openSessions(page: Page) {
  if (!await page.locator('.session-picker').isVisible()) await page.locator('.session-trigger').click();
}

test('real clipboard copies Main and Task IDs without navigation, including keyboard', async ({ page, request, context }) => {
  const main = await (await request.post(`${api}/sessions`, { data: { name: 'copy main current' } })).json();
  const other = await (await request.post(`${api}/sessions`, { data: { name: 'copy main other' } })).json();
  const setup = await (await request.post('/__test/live/setup')).json();
  const task = await (await request.post(`${api}/sessions`, { data: { taskId: setup.task.id } })).json();
  const taskOther = await (await request.post(`${api}/sessions`, { data: { taskId: setup.other.id } })).json();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, main.id);
  const input = page.getByRole('textbox', { name: '输入消息' });
  await input.fill('draft stays');
  await openSessions(page);
  const picker = page.locator('.session-picker'), search = page.getByLabel('搜索会话');
  await expect(picker.locator('.session-picker-head')).not.toContainText('复制');
  await search.fill('copy main');
  await page.mouse.move(0, 0);
  await expect(copy(page, main.id)).toBeHidden();
  await expect(copy(page, other.id)).toBeHidden();
  await row(page, other.id).locator('.session-row-open').hover();
  await expect(more(row(page, other.id)).locator('svg')).toBeVisible();
  await expect(copy(page, other.id)).toBeHidden();
  await openMainToolbar(row(page, other.id));
  await expect(copy(page, other.id)).toBeVisible();
  await expect(copy(page, main.id)).toBeHidden();
  await expect(copy(page, other.id)).toHaveText('');
  await more(row(page, other.id)).click();
  await expect(copy(page, other.id)).toBeHidden();
  for (const id of [main.id, other.id]) {
    if (id === main.id) {
      await row(page, id).locator('.session-row-open').focus();
      await page.keyboard.press('Tab');
      await expect(more(row(page, id))).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(copy(page, id)).toBeFocused();
      await page.keyboard.press('Enter');
    } else {
      await openMainToolbar(row(page, id));
      await copy(page, id).click();
    }
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
    await expect(copy(page, id).locator('.lucide-check')).toBeVisible();
    await search.focus();
    await page.mouse.move(0, 0);
    await expect(copy(page, id)).toHaveCount(0);
    await openMainToolbar(row(page, id));
    await expect(copy(page, id).locator('.lucide-check')).toBeVisible();
    await more(row(page, id)).click();
    await expect(copy(page, id)).toBeHidden();
    await expect(picker.locator('.session-copy-status')).toHaveText('会话 ID 已复制');
    await expect(picker).toBeVisible();
    await expect(search).toHaveValue('copy main');
    await expect(row(page, main.id).locator('.session-row-open')).toHaveAttribute('aria-current', 'true');
  }
  await openMainToolbar(row(page, main.id));
  await expect(copy(page, main.id).locator('.lucide-copy')).toBeVisible();
  await openMainToolbar(row(page, other.id));
  await expect(copy(page, other.id).locator('.lucide-copy')).toBeVisible({ timeout: 5000 });
  await more(row(page, other.id)).click();
  await expect(copy(page, main.id)).toBeHidden();
  await expect(copy(page, other.id)).toBeHidden();
  await search.focus();
  await search.fill('');
  await page.getByRole('tab', { name: 'Task 会话' }).click();
  await page.mouse.move(0, 0);
  await expect(copy(page, task.id)).toBeHidden();
  await expect(copy(page, taskOther.id)).toBeHidden();
  await row(page, task.id).hover();
  await expect(copy(page, task.id)).toBeVisible();
  await expect(copy(page, taskOther.id)).toBeHidden();
  await copy(page, task.id).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(task.id);
  await row(page, task.id).locator('.session-row-open').click();
  await expect(input).toHaveText('');
  await input.fill('task draft');
  await openSessions(page);
  await page.mouse.move(0, 0);
  await row(page, task.id).locator('.session-row-open').focus();
  await page.keyboard.press('Tab');
  await expect(copy(page, task.id)).toBeFocused();
  await expect(copy(page, task.id)).toBeVisible();
  await expect(copy(page, task.id)).toHaveText('');
  await expect(copy(page, taskOther.id)).toBeHidden();
  expect(await copy(page, task.id).evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(task.id);
  await row(page, taskOther.id).hover();
  await copy(page, taskOther.id).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(taskOther.id);
  await expect(row(page, task.id).locator('.session-row-open')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('tab', { name: 'Task 会话' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '关闭会话列表' }).click();
  await expect(input).toHaveText('task draft');
  await openSessions(page);
  await page.getByRole('tab', { name: 'Main 讨论' }).click();
  await row(page, main.id).locator('.session-row-open').click();
  await expect(input).toHaveText('draft stays');
});

test('unavailable, rejected and pending clipboard writes report correctly and retry', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'failure case' } })).json();
  await open(page, session.id);
  await openSessions(page);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
  await openMainToolbar(row(page, session.id));
  await copy(page, session.id).click();
  const picker = page.locator('.session-picker');
  const feedback = picker.locator('.session-copy-status[role=status]');
  await expect(feedback).toContainText('复制会话 ID 失败（failure case）');
  await expect(feedback).toBeInViewport();
  expect(await feedback.evaluate(el => el.getBoundingClientRect().top >= el.parentElement!.querySelector('.session-picker-list')!.getBoundingClientRect().bottom)).toBe(true);
  await more(row(page, session.id)).click();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('denied')) } }));
  await openMainToolbar(row(page, session.id));
  await expect(feedback).toContainText('复制会话 ID 失败');
  await copy(page, session.id).click();
  await expect(feedback).toContainText('复制会话 ID 失败');
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => new Promise<void>(resolve => {
    document.body.dataset.copyValue = text;
    window.addEventListener('finish-copy', () => resolve(), { once: true });
  }) } }));
  await openMainToolbar(row(page, session.id));
  await copy(page, session.id).click();
  await expect(copy(page, session.id)).toHaveAttribute('aria-busy', 'true');
  await expect(copy(page, session.id).locator('.lucide-check')).toHaveCount(0);
  await expect(feedback).toHaveText('');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-copy')));
  await expect(copy(page, session.id).locator('.lucide-check')).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-copy-value', session.id);
});

test('latest row owns feedback through collapse, late writes, category changes and picker close', async ({ page, request }) => {
  const first = await (await request.post(`${api}/sessions`, { data: { name: 'copy sequence alpha' } })).json();
  const second = await (await request.post(`${api}/sessions`, { data: { name: 'copy sequence beta' } })).json();
  await open(page, first.id);
  await openSessions(page);
  const search = page.getByLabel('搜索会话');
  const picker = page.locator('.session-picker');
  const status = picker.locator('.session-copy-status');
  await search.fill('copy sequence');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: (id: string) => new Promise<void>((resolve, reject) => {
        document.body.dataset.copyWrites = `${document.body.dataset.copyWrites ?? ''}${id} `;
        window.addEventListener(`done-${id}`, event => {
          if ((event as CustomEvent<boolean>).detail) reject(new Error('denied'));
          else resolve();
        }, { once: true });
      }),
    } });
  });
  const finish = (id: string, denied = false) => page.evaluate(({ id, denied }) => {
    window.dispatchEvent(new CustomEvent(`done-${id}`, { detail: denied }));
  }, { id, denied });
  for (const id of [first.id, second.id]) {
    await openMainToolbar(row(page, id));
    await copy(page, id).click();
    await expect(copy(page, id)).toHaveAttribute('aria-busy', 'true');
  }
  await openMainToolbar(row(page, first.id));
  await expect(copy(page, first.id)).toHaveAttribute('aria-disabled', 'true');
  await copy(page, first.id).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copy-writes', `${first.id} ${second.id} `);
  await search.focus();
  await page.mouse.move(0, 0);
  await expect(picker.locator('.session-row-copy')).toHaveCount(0);
  await finish(second.id);
  await expect(status).toHaveAttribute('data-copy-feedback', 'success');
  await openMainToolbar(row(page, second.id));
  await expect(copy(page, second.id).locator('.lucide-check')).toBeVisible();
  await finish(first.id, true);
  await openMainToolbar(row(page, first.id));
  await expect(copy(page, first.id).locator('.lucide-copy')).toBeVisible();
  await expect(status).toHaveAttribute('data-copy-feedback', 'success');
  await expect(row(page, first.id).locator('.session-row-open')).toHaveAttribute('aria-current', 'true');
  await search.fill('');
  await openMainToolbar(row(page, first.id));
  await copy(page, first.id).click();
  await page.getByRole('tab', { name: 'Task 会话' }).click();
  await finish(first.id);
  await expect(status).toBeEmpty();
  await page.getByRole('tab', { name: 'Main 讨论' }).click();
  await openMainToolbar(row(page, first.id));
  await copy(page, first.id).click();
  await page.getByRole('button', { name: '关闭会话列表' }).click();
  await expect(picker).toBeHidden();
  await openSessions(page);
  await finish(first.id, true);
  await expect(status).toBeEmpty();
  await openMainToolbar(row(page, first.id));
  await expect(copy(page, first.id).locator('.lucide-copy')).toBeVisible();
});

test('filtered scrolling stays fixed after copying a visible non-first row', async ({ page, request, context }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const tag = `scroll-copy-${Date.now()}`;
  const sessions = [];
  for (let i = 0; i < 20; i++) sessions.push(await (await request.post(`${api}/sessions`, { data: { name: `${tag} ${i}` } })).json());
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, sessions[0].id);
  await openSessions(page);
  const search = page.getByLabel('搜索会话'), list = page.locator('.session-picker-list');
  await search.fill(tag);
  await expect(list.locator('.session-row')).toHaveCount(20);
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await list.evaluate(el => { el.scrollTop = el.scrollHeight / 2; });
  const target = list.locator('.session-row').nth(10);
  await target.scrollIntoViewIfNeeded();
  await expect(target).toBeInViewport();
  const id = await target.locator('.session-row-open').getAttribute('data-session-id');
  const before = await list.evaluate(el => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await (await openMainToolbar(target)).locator('.session-row-copy').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
  expect(await list.evaluate(el => el.scrollTop)).toBe(before);
  await expect(search).toHaveValue(tag);
});

test('long names retain identical geometry across desktop, 320px split and 360/390px touch', async ({ page, request, context }, info) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  const name = 'Ｗ'.repeat(28);
  const session = await (await request.post(`${api}/sessions`, { data: { name } })).json();
  const neighbor = await (await request.post(`${api}/sessions`, { data: { name: 'Alignment reference' } })).json();
  await open(page, session.id);
  await request.post(`${api}/sessions/${session.id}/messages`, { data: { content: name } });
  await expect.poll(async () => (await (await request.get(`${api}/snapshot`)).json()).busySessionIds.includes(session.id)).toBe(false);
  await request.post(`${api}/sessions/${session.id}/messages`, { data: { content: 'fixture:chat:slow' } });
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
  await openSessions(page);
  const checkLayout = async (view: Page, mode: string) => {
    await expect(view.locator('.command-deck')).toBeVisible();
    const r = row(view, session.id), n = r.locator('.session-row-name'), dot = r.locator('.thinking-dot'), time = r.locator('time'), current = r.locator('.session-current');
    const neighborRow = row(view, neighbor.id);
    await expect(r).toBeVisible();
    await expect(neighborRow).toBeVisible();
    await view.mouse.move(0, 0);
    const touch = mode.startsWith('mobile');
    const trigger = more(r);
    const picker = view.locator('.session-picker');
    const geometry = async () => Object.fromEntries(await Promise.all(Object.entries({
      title: n, row: r.locator('.session-row-line'), neighbor: neighborRow, trigger, picker, chat: view.locator('.workspace-chat'),
    }).map(async ([key, value]) => [key, await value.boundingBox()])));
    const fullTime = await time.evaluate(el => new Date(el.getAttribute('datetime')!).toLocaleString('zh-CN'));
    await expect(r.locator('.session-row-open')).toHaveAccessibleName(`${name} · ${fullTime} · 回复中`);
    await expect(time).toBeVisible();
    const idle = await geometry();
    expect(idle.row?.height).toBe(touch ? 46 : 40);
    await expect(view.getByRole('toolbar')).toHaveCount(0);
    await view.screenshot({ path: info.outputPath(`${mode}-default.png`) });
    let entry;
    if (!touch) {
      await n.hover();
      await expect(view.locator('.tool-hint:visible')).toHaveText(`${name} · ${fullTime}`);
      await expect(trigger.locator('svg')).toBeVisible();
      await expect(view.getByRole('toolbar')).toHaveCount(0);
      entry = await geometry();
      expect(entry).toEqual(idle);
      await view.screenshot({ path: info.outputPath(`${mode}-entry.png`) });
    }
    const bar = await openMainToolbar(r, touch);
    const actions = bar.getByRole('button');
    await expect(time).toBeHidden();
    await expect(more(neighborRow).locator('svg')).toHaveCount(0);
    await expect(actions).toHaveCount(4);
    const opened = await geometry();
    expect(opened).toEqual(idle);
    if (mode === 'split-320') expect(opened.chat?.width).toBe(320);
    const hit = touch ? 36 : 32;
    const boxes = [];
    for (const action of await actions.all()) {
      await expect(action).toHaveText('');
      expect(await action.boundingBox()).toMatchObject({ width: hit, height: hit });
      expect(await action.locator('svg').boundingBox()).toMatchObject({ width: 14, height: 14 });
      boxes.push(await action.boundingBox());
    }
    const [nameBox, dotBox, checkBox] = await Promise.all([n, dot, current].map(el => el.boundingBox()));
    expect(nameBox!.x + nameBox!.width).toBeLessThanOrEqual(dotBox!.x);
    expect(dotBox!.x + dotBox!.width).toBeLessThanOrEqual(checkBox!.x);
    expect(checkBox!.x + checkBox!.width).toBeLessThanOrEqual(opened.trigger!.x);
    await view.screenshot({ path: info.outputPath(`${mode}-expanded.png`) });
    await writeFile(info.outputPath(`${mode}-geometry.json`), JSON.stringify({ idle, entry, opened, actions: boxes }, null, 2));
    const metrics = await n.evaluate(el => ({ overflow: el.scrollWidth > el.clientWidth, whiteSpace: getComputedStyle(el).whiteSpace, ellipsis: getComputedStyle(el).textOverflow }));
    expect(metrics.whiteSpace).toBe('nowrap');
    expect(metrics.ellipsis).toBe('ellipsis');
    expect(metrics.overflow).toBe(true);
    expect(await r.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await view.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  };
  await checkLayout(page, 'desktop');
  await page.getByRole('button', { name: '关闭会话列表' }).click();
  await page.getByRole('button', { name: '与任务看板并排' }).click();
  const separator = page.getByRole('separator', { name: '调整左侧 Chat 宽度' });
  await separator.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await openSessions(page);
  await checkLayout(page, 'split-320');
  for (const width of [360, 390]) {
    const touch = await context.browser()!.newContext({ baseURL: page.url(), viewport: { width, height: 760 }, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'], locale: 'zh-CN' });
    try {
      const mobile = await touch.newPage();
      await open(mobile, session.id);
      await openSessions(mobile);
      await checkLayout(mobile, `mobile-${width}`);
      await copy(mobile, session.id).tap();
      expect(await mobile.evaluate(() => navigator.clipboard.readText())).toBe(session.id);
    } finally { await touch.close(); }
  }
  await page.getByRole('button', { name: '返回当前对话' }).click();
  await page.getByRole('button', { name: '停止生成', exact: true }).click();
});

test('English accessible name and announcement', async ({ page, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'English copy' } })).json();
  await page.addInitScript(() => localStorage.setItem('pidone.language', 'en'));
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), session.id);
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('button', { name: 'Chat' }).click();
  await openSessions(page);
  const trigger = more(row(page, session.id));
  await row(page, session.id).locator('.session-row-open').focus();
  await page.keyboard.press('Tab');
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName(/^Show actions for English copy, updated /);
  await expect(page.locator('.session-details-tip')).toHaveText('More session actions');
  const bar = await openMainToolbar(row(page, session.id));
  await expect(bar).toHaveAccessibleName('Session actions for English copy');
  for (const [index, label] of ['Copy session ID for English copy', 'Rename English copy', 'Suggest a name for English copy', 'Delete English copy'].entries()) {
    await expect(bar.getByRole('button').nth(index)).toHaveAccessibleName(label);
  }
  await copy(page, session.id).click();
  await expect(page.locator('.session-picker .session-copy-status')).toContainText('Session ID copied');
});
