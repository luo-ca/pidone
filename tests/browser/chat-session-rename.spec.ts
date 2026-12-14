import { test, expect } from '@playwright/test';

const api = '/api/projects/P-000000000001';

test('rename retains search and draft, validates and restores focus', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'rename original' } })).json();
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 })), session.id);
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await page.getByRole('textbox', { name: '输入消息' }).fill('draft stays');
  await page.getByRole('button', { name: '会话列表', exact: true }).click();
  const search = page.getByLabel('搜索会话');
  await search.fill('rename original');
  await page.locator('.session-row').filter({ hasText: 'rename original' }).hover();
  await page.getByRole('button', { name: '重命名 rename original' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('   ');
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('1–100');
  await input.fill('renamed topic');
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

test('IME and Escape do not close the list; failed save keeps the edit', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'ime rename' } })).json();
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await page.getByRole('button', { name: '会话列表', exact: true }).click();
  await page.getByLabel('搜索会话').fill('ime rename');
  await page.locator('.session-row').hover();
  await page.getByRole('button', { name: '重命名 ime rename' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('pending');
  await input.dispatchEvent('compositionstart');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(input).toHaveValue('pending');
  await input.dispatchEvent('compositionend');
  await page.route(`**/sessions/${session.id}/name`, route => route.fulfill({ status: 500, json: { message: 'save failed' } }));
  await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('save failed');
  await expect(input).toHaveValue('pending');
  await input.press('Escape');
  await expect(page.getByRole('button', { name: '重命名 ime rename' })).toBeFocused();
  await expect(page.locator('.session-picker')).toBeVisible();
});


test('Unicode limit and pending save preserve editor and failure focus', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'unicode case' } })).json();
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await page.getByRole('button', { name: '会话列表', exact: true }).click();
  await page.getByLabel('搜索会话').fill('unicode case');
  await page.locator('.session-row').hover();
  await page.getByRole('button', { name: '重命名 unicode case' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('😀'.repeat(101));
  await input.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await input.fill('😀'.repeat(100));
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  expect((await (await request.get(`${api}/snapshot`)).json()).sessions.find((s: any) => s.id === session.id).name).toBe('😀'.repeat(100));
});

test('real SSE automatic update keeps filtered editing intact', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'sse original' } })).json();
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await page.getByRole('button', { name: '会话列表', exact: true }).click();
  await page.getByLabel('搜索会话').fill('sse original');
  await page.locator('.session-row').hover();
  await page.getByRole('button', { name: '重命名 sse original' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('manual in progress');
  const refreshed = page.waitForResponse(async response => response.url().endsWith('/snapshot') && response.ok() && (await response.json()).sessions.some((s: any) => s.id === session.id && s.name === 'automatic topic'));
  expect((await (await request.post(`/__test/session/${session.id}/automatic-name`, { data: { name: 'automatic topic' } })).json()).updated).toBe(true);
  await refreshed;
  await expect(input).toHaveValue('manual in progress');
  await expect(input).toBeFocused();
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(page.getByLabel('搜索会话')).toHaveValue('sse original');
  await expect(page.getByLabel('搜索会话')).toBeFocused();
  await expect(page.locator('.session-row')).toHaveCount(0);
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
  await page.locator('#chat-draft').fill('keep draft');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '选择文件', exact: true }).click();
  await (await chooser).setFiles({ name: 'keep.txt', mimeType: 'text/plain', buffer: Buffer.from('keep') });
  await request.post(`${api}/sessions/${main.id}/messages`, { data: { content: 'fixture:chat:slow' } });
  try {
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '会话列表', exact: true }).click();
    await page.getByRole('tab', { name: 'Task 会话' }).click();
    await page.getByLabel('搜索会话').fill(setup.task.id);
    const row = page.locator(`.session-row:has(.session-row-open[data-session-id="${task.id}"])`);
    await row.hover();
    await row.locator('.session-row-rename').click();
    await page.getByLabel('会话名称').fill('task renamed');
    await page.getByLabel('会话名称').press('Enter');
    await expect(row.locator('.session-row-name')).toHaveText('task renamed');
    expect((await (await request.get(`${api}/tasks/${setup.task.id}`)).json()).title).toBe(setup.task.title);
    await page.getByRole('button', { name: '关闭会话列表' }).click();
    await expect(page.locator('#chat-draft')).toHaveText('keep draft');
    await expect(page.locator('.draft-file')).toContainText('keep.txt');
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
    await expect(page.locator('.deck-context b')).toHaveText('fixture:chat:slow');
    await page.getByRole('button', { name: '会话列表', exact: true }).click();
    await page.getByRole('tab', { name: 'Task 会话' }).click();
    await page.getByLabel('搜索会话').fill(setup.task.id);
    await row.locator('.session-row-open').click();
    await expect(page.locator('.deck-context b')).toHaveText('task renamed');
    await expect(page.locator('.deck-recipient')).toHaveText(`TaskLead · ${setup.task.id.slice(0, 10)}`);
    await page.getByRole('navigation').getByRole('button', { name: '任务看板', exact: true }).click();
    await expect(page.locator('.task-card').getByRole('heading', { name: setup.task.title, exact: true })).toBeVisible();
  } finally { await request.post(`${api}/sessions/${main.id}/stop`); }
});


test('pending save locks edit and restores focus on failure', async ({ page, request }) => {
  await request.post(`${api}/sessions`, { data: { name: 'pending save' } });
  await page.goto('/projects/P-000000000001');
  await page.getByRole('navigation', { name: '工作区导航' }).getByRole('button', { name: 'Chat' }).click();
  await page.getByRole('button', { name: '会话列表', exact: true }).click();
  await page.getByLabel('搜索会话').fill('pending save');
  await page.locator('.session-row').hover();
  await page.getByRole('button', { name: '重命名 pending save' }).click();
  const input = page.getByLabel('会话名称');
  await input.fill('retain pending');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/sessions/*/name', async route => { await gate; await route.fulfill({ status: 500, json: { message: 'save failed' } }); });
  await page.getByRole('button', { name: '保存名称' }).click();
  await expect(input).toHaveAttribute('readonly', '');
  await expect(page.getByRole('tab', { name: 'Task 会话' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '关闭会话列表' })).toBeDisabled();
  await expect(page.locator('.session-list-toggle')).toBeDisabled();
  await input.press('Escape');
  await expect(input).toHaveValue('retain pending');
  release();
  await expect(page.getByRole('alert')).toContainText('save failed');
  await expect(input).toHaveValue('retain pending');
  await expect(input).toBeFocused();
});


test('rename responsive desktop, split and bilingual touch', async ({ page, request, browser }, info) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'Responsive topic — a deliberately long session name for narrow layouts and controls' } })).json();
  const initialize = async (view: import('@playwright/test').Page, language: string) => {
    await view.addInitScript(({ id, language }) => {
      localStorage.setItem('pidone.language', language);
      localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id, expanded: true, height: 520, drafts: {}, offset: { x: 0, y: 0 } }, version: 0 }));
    }, { id: session.id, language });
    await view.goto('/projects/P-000000000001');
    await view.getByRole('navigation').getByRole('button', { name: 'Chat', exact: true }).click();
    await view.locator('.deck-controls').getByRole('button', { name: language === 'en' ? 'Session list' : '会话列表', exact: true }).click();
  };
  await page.setViewportSize({ width: 1280, height: 760 });
  await initialize(page, 'zh');
  const row = page.locator(`.session-row:has(.session-row-open[data-session-id="${session.id}"])`);
  await row.locator('.session-row-open').focus();
  await expect(row.locator('.session-row-rename')).toHaveCSS('opacity', '1');
  await expect(row.locator('time')).toBeVisible();
  await row.locator('.session-row-rename').click();
  await expect(page.getByLabel('会话名称')).toBeVisible();
  await page.screenshot({ path: info.outputPath('rename-desktop-zh.png') });
  await page.getByLabel('会话名称').press('Escape');
  await page.getByRole('button', { name: '关闭会话列表' }).click();
  await page.getByRole('button', { name: '与任务看板并排' }).click();
  await page.getByRole('separator', { name: '调整左侧 Chat 宽度' }).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: '会话列表', exact: true }).click();
  expect((await page.locator('.command-deck').boundingBox())!.width).toBeGreaterThanOrEqual(319);
  expect((await page.locator('.command-deck').boundingBox())!.width).toBeLessThanOrEqual(321);
  expect((await page.locator('.workspace-chat').boundingBox())!.width).toBeGreaterThanOrEqual(319);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await row.hover(); await row.locator('.session-row-rename').click();
  await page.screenshot({ path: info.outputPath('rename-split-320-zh.png') });
  const desktop = await browser.newContext({ baseURL: page.url(), viewport: { width: 1280, height: 760 } });
  try {
    const en = await desktop.newPage(); await initialize(en, 'en');
    const enRow = en.locator(`.session-row:has(.session-row-open[data-session-id="${session.id}"])`);
    await enRow.locator('.session-row-open').focus();
    await expect(enRow.locator('.session-row-rename')).toHaveCSS('opacity', '1');
    await expect(enRow.locator('time')).toBeVisible();
    await enRow.locator('.session-row-rename').click();
    await en.screenshot({ path: info.outputPath('rename-desktop-en.png') });
    await en.locator('.session-rename-editor input').press('Escape');
    await en.getByRole('button', { name: 'Close session list' }).click();
    await en.locator('.split-toggle').click();
    await en.locator('[role=separator]').focus();
    for (let i = 0; i < 3; i++) await en.keyboard.press('ArrowLeft');
    await en.locator('.session-list-toggle').click();
    expect((await en.locator('.workspace-chat').boundingBox())!.width).toBeGreaterThanOrEqual(319);
    expect((await en.locator('.command-deck').boundingBox())!.width).toBeLessThanOrEqual(321);
    await enRow.locator('.session-row-rename').focus();
    await enRow.locator('.session-row-rename').click();
    await en.screenshot({ path: info.outputPath('rename-split-320-en.png') });
    expect(await en.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  } finally { await desktop.close(); }
  for (const language of ['zh', 'en']) {
    const context = await browser.newContext({ baseURL: page.url(), viewport: { width: 360, height: 760 }, hasTouch: true });
    try {
      const mobile = await context.newPage(); await initialize(mobile, language);
      const button = mobile.locator(`.session-row:has(.session-row-open[data-session-id="${session.id}"]) .session-row-rename`);
      await expect(button).toHaveCSS('opacity', '1'); await button.tap();
      await expect(mobile.locator('.session-rename-editor input')).toBeVisible();
      expect(await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await expect(mobile.locator('.session-rename-save')).toBeVisible();
      await expect(mobile.locator('.session-rename-editor button').last()).toBeVisible();
      await mobile.screenshot({ path: info.outputPath(`rename-mobile-360-${language}.png`) });
      await mobile.locator('.session-rename-editor button').last().tap();
    } finally { await context.close(); }
  }
});
