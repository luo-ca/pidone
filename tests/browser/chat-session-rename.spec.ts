import { test, expect } from '@playwright/test';
import { more, openMainToolbar } from './session-toolbar.fixture.js';


async function ensureSessions(page: import("@playwright/test").Page) {
  if (!await page.locator(".session-picker").isVisible()) await page.locator(".session-trigger").click();
}

const api = '/api/projects/P-000000000001';

test('rename retains search and draft, validates and restores focus', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'rename original' } })).json();
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), session.id);
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await page.getByRole('textbox', { name: '输入消息' }).fill('draft stays');
  await ensureSessions(page);
  const search = page.getByLabel('搜索会话');
  await search.fill('rename original');
  await openMainToolbar(page.locator('.session-row').filter({ hasText: 'rename original' }));
  await page.getByRole('button', { name: '重命名 rename original' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('   ');
  await input.press('Enter');
  await expect(page.locator('.session-picker').getByRole('alert')).toContainText('1–100');
  const renameShell = page.locator('.session-rename-field');
  await expect(renameShell).toHaveAttribute('data-invalid', 'true');
  expect(await renameShell.evaluate(el => { const probe = document.createElement('i'); probe.style.color = 'var(--aw-danger)'; el.append(probe); const danger = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(el).borderTopColor === danger; })).toBe(true);
  await input.fill('renamed topic');
  await page.keyboard.press('Tab');
  await expect(renameShell).toHaveCSS('outline-style', 'none');
  await input.focus();
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  await expect(search).toHaveValue('rename original');
  await expect(search).toBeFocused();
  await search.fill('renamed topic');
  await expect(page.locator('.session-row-name')).toHaveText('renamed topic');
  await page.getByRole('button', { name: '关闭会话列表' }).click();
  await expect(page.getByRole('textbox', { name: '输入消息' })).toHaveText('draft stays');
  await expect(page.locator('.deck-context b')).toHaveText('renamed topic');
  await page.reload();
  await expect(page.locator('.deck-context b')).toHaveText('renamed topic');
});

test('cancel does not steal focus after moving away or closing', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'cancel focus boundary' } })).json();
  await page.goto(`/projects/P-000000000001?chat=${session.id}`);
  const row = page.locator(`[data-session-row="${session.id}"]`);
  const search = page.getByLabel('搜索会话');
  await search.fill('cancel focus boundary');
  await (await openMainToolbar(row)).locator('.session-row-rename').click();
  const input = row.getByRole('textbox', { name: '会话名称' });
  let writes = 0;
  page.on('request', req => { if (req.method() === 'PUT' && req.url().endsWith(`/sessions/${session.id}/name`)) writes++; });
  await expect(input).toHaveJSProperty('selectionStart', 0);
  await expect(input).toHaveJSProperty('selectionEnd', session.name.length);
  await page.keyboard.insertText('discard this title');
  await expect(input).toHaveValue('discard this title');
  await search.click();
  await expect(search).toBeFocused();
  await expect(input).toHaveValue('discard this title');
  expect(writes).toBe(0);
  await page.keyboard.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(row.locator('.session-row-name')).toHaveText(session.name);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(search).toBeFocused();
  await expect(search).toHaveValue(session.name);
  await expect(more(row)).toHaveAttribute('aria-expanded', 'false');
  await (await openMainToolbar(row)).locator('.session-row-rename').click();
  await row.getByRole('button', { name: '取消改名' }).evaluate(button => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const trigger = document.querySelector<HTMLElement>('.session-trigger')!;
    trigger.focus();
    trigger.click();
  });
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.locator('.session-trigger')).toBeFocused();
  expect(writes).toBe(0);
});

test('IME and Escape do not close the list; failed save keeps the edit', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'ime rename' } })).json();
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await ensureSessions(page);
  await page.getByLabel('搜索会话').fill('ime rename');
  await openMainToolbar(page.locator('.session-row'));
  await page.getByRole('button', { name: '重命名 ime rename' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('pending');
  let writes = 0;
  page.on('request', request => { if (request.method() === 'PUT' && request.url().endsWith(`/sessions/${session.id}/name`)) writes++; });
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await input.press('Escape');
  await expect(input).toHaveValue('pending');
  expect(writes).toBe(0);
  await input.dispatchEvent('compositionend');
  await page.route(`**/sessions/${session.id}/name`, route => route.fulfill({ status: 500, json: { message: 'save failed' } }));
  await input.press('Enter');
  await expect(page.locator('.session-picker').getByRole('alert')).toContainText('save failed');
  await expect(input).toHaveValue('pending');
  expect(writes).toBe(1);
  await input.press('Escape');
  await expect(more(page.locator('.session-row'))).toBeFocused();
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  await expect(page.locator('.session-picker')).toBeVisible();
});


test('name length counts Unicode code points', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'unicode case' } })).json();
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await ensureSessions(page);
  await page.getByLabel('搜索会话').fill('unicode case');
  await openMainToolbar(page.locator('.session-row'));
  await page.getByRole('button', { name: '重命名 unicode case' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('😀'.repeat(101));
  await input.press('Enter');
  await expect(page.locator('.session-picker').getByRole('alert')).toBeVisible();
  await input.fill('😀'.repeat(100));
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  expect((await (await request.get(`${api}/snapshot`)).json()).sessions.find((s: any) => s.id === session.id).name).toBe('😀'.repeat(100));
});

test('real SSE automatic update keeps filtered editing intact', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'sse original' } })).json();
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), session.id);
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await ensureSessions(page);
  await page.getByLabel('搜索会话').fill('sse original');
  await openMainToolbar(page.locator('.session-row'));
  await page.getByRole('button', { name: '重命名 sse original' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('manual in progress');
  const refreshed = page.waitForResponse(async response => response.url().endsWith('/snapshot') && response.ok() && (await response.json()).sessions.some((s: any) => s.id === session.id && s.name === 'automatic topic'));
  expect((await (await request.post(`/__test/session/${session.id}/automatic-name`, { data: { name: 'automatic topic' } })).json()).updated).toBe(true);
  await refreshed;
  // The selected chat title proves the SSE-triggered snapshot was applied, not merely received.
  await expect(page.locator('.deck-context b')).toHaveText('automatic topic');
  await expect(page.locator(`[data-session-row="${session.id}"]`)).toBeVisible();
  await expect(input).toHaveValue('manual in progress');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(page.getByLabel('搜索会话')).toHaveValue('sse original');
  await expect(page.getByLabel('搜索会话')).toBeFocused();
  await expect(page.locator(`[data-session-row="${session.id}"]`)).toHaveCount(0);
  await expect(page.locator('.session-row')).toHaveCount(0);
  await expect(page.locator('.deck-context b')).toHaveText('automatic topic');
  await page.getByLabel('搜索会话').fill('automatic topic');
  await expect(page.locator('.session-row-name')).toHaveText('automatic topic');
});

test('Task rename preserves Main draft attachment and running response', async ({ page, request }) => {
  const main = await (await request.post(`${api}/sessions`, { data: { name: 'main keep' } })).json();
  const setup = await (await request.post('/__test/live/setup')).json();
  const task = await (await request.post(`${api}/sessions`, { data: { taskId: setup.task.id } })).json();
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), main.id);
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  const draft = page.locator('#chat-draft');
  await draft.fill('keep draft ');
  await draft.pressSequentially('@READ');
  await expect(page.getByRole('listbox', { name: '输入候选' })).toContainText('README.md');
  await draft.press('Enter');
  await expect(draft.locator('.chat-reference')).toHaveText('@README.md');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '选择文件', exact: true }).click();
  await (await chooser).setFiles({ name: 'keep.txt', mimeType: 'text/plain', buffer: Buffer.from('keep') });
  await request.post(`${api}/sessions/${main.id}/messages`, { data: { content: 'fixture:chat:slow' } });
  try {
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
    await ensureSessions(page);
    await page.getByRole('tab', { name: 'Task 会话' }).click();
    await page.getByLabel('搜索会话').fill(setup.task.id);
    const row = page.locator(`[data-session-row="${task.id}"]`);
    await row.hover();
    await expect(row.locator('.session-row-suggest, .session-row-more')).toHaveCount(0);
    const inline = row.locator('.session-row-actions button');
    await expect(inline).toHaveCount(2);
    expect((await inline.first().boundingBox())!.y).toBe((await inline.last().boundingBox())!.y);
    const line = await row.locator('.session-row-line').boundingBox();
    const avatar = await row.locator('.session-avatar').boundingBox();
    const titleX = (await row.locator('.session-row-name').boundingBox())!.x;
    const pencil = row.locator('.session-row-rename');
    await pencil.click();
    const editor = page.getByLabel('会话名称');
    await expect(editor).toBeFocused();
    await expect(editor).toHaveJSProperty('selectionStart', 0);
    await expect(editor).toHaveJSProperty('selectionEnd', task.name.length);
    expect(await row.locator('.session-row-line').boundingBox()).toEqual(line);
    expect(await row.locator('.session-avatar').boundingBox()).toEqual(avatar);
    expect(await editor.evaluate((el: HTMLInputElement) => el.getBoundingClientRect().x + parseFloat(getComputedStyle(el).paddingLeft) - el.scrollLeft)).toBeCloseTo(titleX, 1);
    await editor.press('Escape');
    await expect(pencil).toBeFocused();
    await pencil.press('Enter');
    await page.getByLabel('会话名称').fill('task renamed');
    await page.getByLabel('会话名称').press('Enter');
    await expect(row.locator('.session-row-name')).toHaveText('task renamed');
    expect((await (await request.get(`${api}/tasks/${setup.task.id}`)).json()).title).toBe(setup.task.title);
    await page.getByRole('button', { name: '关闭会话列表' }).click();
    await expect(draft).toHaveText('keep draft @README.md');
    await expect(draft.locator('.chat-reference')).toHaveText('@README.md');
    await expect(page.locator('.draft-file')).toContainText('keep.txt');
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
    await expect(page.locator('.deck-context b')).toHaveText('fixture:chat:slow');
    await ensureSessions(page);
    await page.getByRole('tab', { name: 'Task 会话' }).click();
    await page.getByLabel('搜索会话').fill(setup.task.id);
    await row.locator('.session-row-open').click();
    await expect(page.locator('.deck-context b')).toHaveText('task renamed');
    await expect(page.locator('.deck-recipient')).toHaveText(`TaskLead · ${setup.task.id.slice(0, 10)}`);
    await page.getByRole('navigation').getByRole('button', { name: '任务看板', exact: true }).click();
    await expect(page.locator('.task-card').getByRole('button', { name: `查看任务 ${setup.task.title}`, exact: true })).toBeVisible();
  } finally { await request.post(`${api}/sessions/${main.id}/stop`); }
});


test('pending save locks edit and restores focus on failure', async ({ page, request }) => {
  await request.post(`${api}/sessions`, { data: { name: 'pending save' } });
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await ensureSessions(page);
  await page.getByLabel('搜索会话').fill('pending save');
  await openMainToolbar(page.locator('.session-row'));
  await page.getByRole('button', { name: '重命名 pending save' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('retain pending');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let writes = 0;
  await page.route('**/sessions/*/name', async route => { writes++; await gate; await route.fulfill({ status: 500, json: { message: 'save failed' } }); });
  await input.evaluate(el => {
    // Two submit attempts in the same event turn, before the read-only state commits.
    for (let attempt = 0; attempt < 2; attempt++) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await expect(input).toHaveAttribute('readonly', '');
  await expect(page.locator('#session-tab-task')).toBeDisabled();
  await expect(page.getByRole('button', { name: '关闭会话列表' })).toBeDisabled();
  await expect(page.locator('.session-trigger')).toBeDisabled();
  await input.press('Escape');
  await expect(input).toHaveValue('retain pending');
  release();
  await expect(page.locator('.session-picker').getByRole('alert')).toContainText('save failed');
  expect(writes).toBe(1);
  await expect(input).toHaveValue('retain pending');
  await expect(input).toBeFocused();
});


test('keyboard and forced colors keep a visible perimeter only on the focused edit control', async ({ page, request }, info) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'Edit focus perimeter' } })).json();
  await page.goto(`/projects/P-000000000001?chat=${session.id}`);
  const row = page.locator(`[data-session-row="${session.id}"]`);
  await (await openMainToolbar(row)).locator('.session-row-rename').click();
  const field = row.locator('.session-rename-field');
  const input = field.locator('input');
  await expect(input).toBeFocused();
  await expect(input).toHaveCSS('outline-style', 'none');
  await expect(field).toHaveCSS('outline-style', 'none');
  await expect(field).toHaveCSS('border-top-width', '1px');
  const save = field.getByRole('button', { name: '保存名称' });
  const cancel = field.getByRole('button', { name: '取消改名' });
  for (const button of [save, cancel]) {
    await expect(button).toHaveAttribute('data-tip', await button.getAttribute('aria-label') ?? '');
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expect(button).toHaveCSS('outline-width', '2px');
    await expect(field).toHaveCSS('outline-style', 'none');
  }
  await expect(save).toHaveCSS('outline-style', 'none');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(input).toBeFocused();
  await expect(field).toHaveCSS('outline-width', '2px');
  await expect(input).toHaveCSS('outline-style', 'none');
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const colors = await input.evaluate(el => {
    const selection = getComputedStyle(el, '::selection');
    const swatch = document.body.appendChild(document.createElement('span'));
    swatch.style.cssText = 'forced-color-adjust:none;color:HighlightText;background-color:Highlight';
    const actual = [selection.backgroundColor, selection.color, getComputedStyle(el.parentElement!).outlineColor];
    const system = [getComputedStyle(swatch).backgroundColor, getComputedStyle(swatch).color];
    swatch.remove();
    return { actual, system };
  });
  expect(colors.actual).toEqual([colors.system[0], colors.system[1], colors.system[0]]);
  await page.screenshot({ path: info.outputPath('rename-forced-colors.png'), caret: 'initial' });
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
  await expect(save).toHaveCSS('outline-width', '2px');
  await expect(save).toHaveCSS('transition-duration', '0s');
  await expect(field).toHaveCSS('outline-style', 'none');
});

test('rename responsive desktop, split and bilingual touch', async ({ page, request, browser }, info) => {
  const name = 'Responsive topic — a deliberately long session name for narrow layouts and controls';
  const session = await (await request.post(`${api}/sessions`, { data: { name } })).json();
  const neighbor = await (await request.post(`${api}/sessions`, { data: { name: 'Neighbor in the same list' } })).json();
  const checkEditor = async (view: import('@playwright/test').Page, image: string, touch = false) => {
    const row = view.locator(`[data-session-row="${session.id}"]`);
    const line = row.locator('.session-row-line');
    const avatar = row.locator('.session-avatar');
    const adjacent = view.locator(`[data-session-row="${neighbor.id}"]`);
    const geometry = () => Promise.all([line, avatar, adjacent].map(el => el.boundingBox()));
    const before = await geometry();
    expect(before.every(Boolean)).toBe(true);
    await expect(view.getByRole('toolbar')).toHaveCount(0);
    const rename = (await openMainToolbar(row, touch)).locator('.session-row-rename');
    await expect(rename).toBeVisible();
    if (touch) await rename.tap(); else await rename.click();
    const input = row.locator('.session-rename-field input');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(name);
    await expect(input).toHaveJSProperty('selectionStart', 0);
    await expect(input).toHaveJSProperty('selectionEnd', name.length);
    await expect(input).toHaveJSProperty('scrollLeft', 0);
    await expect(row.locator('time, .session-row-actions')).toHaveCount(0);
    expect(await geometry()).toEqual(before);
    const controls = row.locator('.session-rename-field button');
    const [field, edit, save, cancel] = await Promise.all([
      row.locator('.session-rename-field'), input, controls.first(), controls.last(),
    ].map(el => el.boundingBox()));
    expect(edit!.x + edit!.width).toBeLessThanOrEqual(save!.x);
    expect(save!.x + save!.width).toBeLessThanOrEqual(cancel!.x);
    expect(cancel!.x + cancel!.width).toBeLessThan(field!.x + field!.width);
    expect(save!.width).toBe(touch ? 36 : 28);
    expect(save!.height).toBe(cancel!.height);
    expect(await view.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    for (const button of [controls.first(), controls.last()]) await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await view.screenshot({ path: info.outputPath(image), caret: 'initial' });
    await input.press('Home');
    await input.press('ArrowRight');
    await view.keyboard.insertText('!');
    await expect(input).toHaveValue(`${name[0]}!${name.slice(1)}`);
    if (touch) await controls.last().tap(); else await input.press('Escape');
    await expect(more(row)).toBeFocused();
    await expect(view.getByRole('toolbar')).toHaveCount(0);
    await expect(row.locator('.session-row-name')).toHaveText(name);
    expect(await geometry()).toEqual(before);
  };
  const initialize = async (view: import('@playwright/test').Page, language: string) => {
    await view.addInitScript(({ id, language }) => {
      localStorage.setItem('pidone.language', language);
      localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 }));
    }, { id: session.id, language });
    await view.goto('/projects/P-000000000001');
    await view.getByRole('navigation').getByRole('button', { name: 'Chat', exact: true }).click();
    await ensureSessions(view);
  };
  await page.setViewportSize({ width: 1280, height: 760 });
  await initialize(page, 'zh');
  await checkEditor(page, 'rename-desktop-zh.png');
  await page.getByRole('button', { name: '关闭会话列表' }).click();
  await page.getByRole('button', { name: '与任务看板并排' }).click();
  await page.getByRole('separator', { name: '调整左侧 Chat 宽度' }).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await ensureSessions(page);
  expect((await page.locator('.workspace-chat').boundingBox())!.width).toBeCloseTo(320, 0);
  expect((await page.locator('.session-picker').boundingBox())!.width).toBe(319); // Chat's 1px side divider.
  await checkEditor(page, 'rename-split-320-zh.png');
  const desktop = await browser.newContext({ baseURL: page.url(), viewport: { width: 1280, height: 760 } });
  try {
    const en = await desktop.newPage(); await initialize(en, 'en');
    await checkEditor(en, 'rename-desktop-en.png');
    const bar = await openMainToolbar(en.locator(`[data-session-row="${session.id}"]`));
    await expect(bar.locator('.session-row-rename')).toHaveAttribute('data-tip', 'Rename');
    await en.getByRole('button', { name: 'Close session list' }).click();
    await en.locator('.split-toggle').click();
    await en.locator('[role=separator]').focus();
    for (let i = 0; i < 3; i++) await en.keyboard.press('ArrowLeft');
    await ensureSessions(en);
    expect((await en.locator('.workspace-chat').boundingBox())!.width).toBeCloseTo(320, 0);
    expect((await en.locator('.session-picker').boundingBox())!.width).toBe(319);
    await checkEditor(en, 'rename-split-320-en.png');
  } finally { await desktop.close(); }
  for (const [language, width] of [['zh', 360], ['en', 390]] as const) {
    const context = await browser.newContext({ baseURL: page.url(), viewport: { width, height: 760 }, hasTouch: true });
    try {
      const mobile = await context.newPage(); await initialize(mobile, language);
      await checkEditor(mobile, `rename-mobile-${width}-${language}.png`, true);
    } finally { await context.close(); }
  }
});
