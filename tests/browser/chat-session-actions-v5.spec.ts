import { writeFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { mainToolbar, more, openMainToolbar } from './session-toolbar.fixture.js';

const project = '/projects/P-000000000001';
const api = `/api${project}`;
const row = (page: Page, id: string) => page.locator(`[data-session-row="${id}"]`);
const open = (page: Page, id: string) => row(page, id).locator('.session-row-open');
const time = (page: Page, id: string) => row(page, id).locator('.session-row-time');
const expanded = (page: Page) => page.locator('[data-expanded="true"]');
const fullDate = (page: Page, id: string) => time(page, id).locator('time').evaluate(el => new Date(el.getAttribute('datetime')!).toLocaleString('zh-CN'));

test('mixed input has one owner and the time stays safe when crossing rows', async ({ browser, request, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 1280, height: 630 }, locale: 'zh-CN' });
  const page = await context.newPage();
  try {
    const sessions = [];
    for (let i = 0; i < 16; i++) sessions.push(await (await request.post(`${api}/sessions`, { data: { name: `V5 mixed input ${i}` } })).json());
    await page.goto(`${project}?chat=${sessions.at(-1).id}`);
    const picker = page.locator('.session-picker');
    const search = page.getByRole('searchbox', { name: '搜索会话' });
    await search.fill('V5 mixed input');
    await expect(page.getByRole('button', { name: '清空搜索', exact: true })).toHaveCount(1);
    const rows = picker.locator('[data-session-row]');
    const first = (await rows.nth(0).getAttribute('data-session-row'))!;
    const second = (await rows.nth(1).getAttribute('data-session-row'))!;
    const third = (await rows.nth(2).getAttribute('data-session-row'))!;
    const far = (await rows.nth(7).getAttribute('data-session-row'))!;
    const bar = (id: string) => mainToolbar(page, id);
    const entry = (id: string) => more(row(page, id));
    const initialChat = await page.locator('.session-trigger').textContent();
    const owner = (id: string) => expect(expanded(page)).toHaveAttribute('data-session-row', id);
    await page.mouse.move(0, 0);
    await expect(expanded(page)).toHaveCount(0);
    await expect(picker.locator('.session-row-actions')).toHaveCount(0);
    await open(page, first).hover();
    await owner(first);
    await expect(entry(first).locator('svg')).toBeVisible();
    await expect(entry(first).locator('.session-more-icon')).toHaveCSS('animation-duration', '0.16s');
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    const hint = page.locator('.session-details-tip');
    await entry(first).hover();
    await page.waitForTimeout(200);
    await expect(hint).toHaveCount(0);
    await expect(hint).toHaveText('更多会话操作');
    await expect(hint).toHaveAttribute('data-hover-tip-mode', 'pointer');
    await expect(hint).toHaveCSS('animation-duration', '0.16s');
    await entry(first).click();
    await expect(hint).toHaveCount(0);
    await expect(bar(first).getByRole('button')).toHaveCount(4);
    await open(page, second).hover(); // cross another row while traveling to the overlay
    await owner(first);
    const firstCopy = bar(first).locator('.session-row-copy');
    await firstCopy.hover();
    await expect(row(page, first)).toHaveAttribute('data-action-modality', 'mouse');
    await page.waitForTimeout(200);
    await expect(page.locator('.session-details-tip')).toHaveCount(0);
    await open(page, first).hover();
    await page.waitForTimeout(300);
    await expect(page.locator('.session-details-tip')).toHaveCount(0);
    await firstCopy.hover();
    await expect(page.locator('.session-details-tip')).toHaveText('复制会话 ID');
    await expect(hint).toHaveAttribute('data-hover-tip-mode', 'pointer');
    const tooltip = (await hint.boundingBox())!;
    expect(tooltip.x).toBeGreaterThanOrEqual(6);
    expect(tooltip.x + tooltip.width).toBeLessThan((await bar(first).boundingBox())!.x);
    await entry(first).click();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    // The newly exposed ellipsis uses the very same hit area as the timestamp.
    const box = (await time(page, second).boundingBox())!;
    await page.mouse.click(box.x + box.width - 5, box.y + box.height / 2);
    await owner(second);
    await expect(picker.getByText('删除会话？无法恢复。')).toHaveCount(0);
    await expect(page.locator('.session-trigger')).toHaveText(initialChat!);
    await time(page, far).tap();
    await owner(far);
    await expect(bar(second)).toHaveCount(0);
    await expect(bar(far)).toBeVisible();
    await expect(bar(far)).toHaveCSS('animation-name', 'none');
    await expect(page.locator('.session-main-toolbar-exit')).toHaveCount(0);
    await picker.locator('h2').tap();
    await expect(expanded(page)).toHaveCount(0);
    await time(page, third).tap();
    const cdp = await context.newCDPSession(page);
    const list = picker.locator('.session-picker-list');
    const listBox = (await list.boundingBox())!;
    const swipeX = listBox.x + 60, swipeY = listBox.y + 170;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: swipeX, y: swipeY }] });
    for (let delta = 20; delta <= 120; delta += 20) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: swipeX, y: swipeY - delta }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(expanded(page)).toHaveCount(0);
    await list.evaluate(el => { el.scrollTop = 0; });
    await expect(open(page, first)).toBeInViewport();

    await open(page, first).hover();
    await search.press('Tab'); // from search to clear
    await page.keyboard.press('Tab'); // to list
    await page.keyboard.press('Tab'); // to first title
    await expect(open(page, first)).toBeFocused();
    await owner(first);
    const firstDetails = `${sessions.find(session => session.id === first).name} · ${await fullDate(page, first)}`;
    await expect(open(page, first)).toHaveAccessibleName(firstDetails);
    await expect(page.locator('.tool-hint:visible')).toHaveText(firstDetails);
    await page.keyboard.press('Tab');
    await expect(entry(first)).toBeFocused();
    await expect(entry(first)).toHaveCSS('outline-style', 'solid');
    await expect(hint).toHaveText('更多会话操作');
    await expect(hint).toHaveAttribute('data-hover-tip-mode', 'keyboard');
    await expect(hint).toHaveCSS('animation-name', 'none');
    await page.keyboard.press('Control');
    await expect(hint).toHaveText('更多会话操作');
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(bar(first)).toHaveCSS('animation-name', 'none');
    const actions = bar(first).getByRole('button');
    for (const [index, label] of ['复制 ', '重命名 ', '为 ', '删除 '].entries()) {
      if (index) await page.keyboard.press('ArrowDown');
      const action = actions.nth(index);
      await expect(action).toBeFocused();
      await expect(action).toHaveAccessibleName(new RegExp(`^${label}`));
      await expect(action).toHaveCSS('outline-style', 'solid');
      expect(await hint.isVisible()).toBe(true);
      await expect(hint).toHaveText(['复制会话 ID', '重命名', '自动命名', '删除会话'][index]!);
      await expect(hint).toHaveAttribute('data-hover-tip-mode', 'keyboard');
      await expect(hint).toHaveCSS('animation-name', 'none');
      await owner(first);
    }
    await page.keyboard.press('ArrowUp');
    await expect(actions.nth(2)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(entry(first)).toBeFocused();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await expect(hint).toHaveCount(0);
    await expect(picker).toBeVisible();
    await page.keyboard.press('Space');
    await expect(actions.first()).toBeFocused();
    expect(await hint.isVisible()).toBe(true);
    await expect(hint).toHaveText('复制会话 ID');
    await expect(hint).toHaveCSS('animation-name', 'none');
    await page.keyboard.press('Shift+Tab');
    await expect(entry(first)).toBeFocused();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(actions.first()).toBeFocused();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(entry(first)).toBeFocused();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    // Chromium does not activate a native button with Ctrl+Enter.
    await page.keyboard.press('Control+Enter');
    await expect(entry(first)).toBeFocused();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await page.keyboard.press('Space');
    await expect(actions.first()).toBeFocused();
    await expect(hint).toHaveText('复制会话 ID');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await expect(open(page, second)).toBeFocused();
    await owner(second);
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    await expect(entry(first)).toBeFocused();
    await owner(first);
    await page.mouse.move(1, 1);
    await owner(first); // keyboard focus, not a CSS hover on the first row
    await open(page, second).hover();
    await owner(second);
    await expect(open(page, first)).toBeFocused(); // no focus on a hidden icon or body
    await page.mouse.move(1, 1);
    await owner(first); // actual keyboard focus is restored after hover leaves
    await time(page, second).tap();
    await owner(second);
    await expect(bar(second)).toBeVisible();

    // A true touch input, held on a title, shows the time without opening it.
    const title = open(page, third);
    const titleBox = (await title.boundingBox())!;
    const x = titleBox.x + 50, y = titleBox.y + titleBox.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    const thirdName = sessions.find(session => session.id === third).name;
    const thirdDetails = `${thirdName} · ${await fullDate(page, third)}`;
    await expect(title).toHaveAccessibleName(thirdDetails);
    await expect(page.locator('.session-details-tip')).toHaveText(thirdDetails);
    await expect(page.locator('.tool-hint:visible')).toHaveCount(1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.session-trigger')).toHaveText(initialChat!);
    // The idle title extends underneath where the icons would otherwise be.
    const collapsed = (await title.boundingBox())!;
    await page.touchscreen.tap(collapsed.x + collapsed.width - 6, collapsed.y + collapsed.height / 2);
    await expect(title).toHaveAttribute('aria-current', 'true');
    await expect(expanded(page)).toHaveCount(0);
  } finally { await context.close(); }
});


test('first and last Main toolbars are hit-testable at actual panel widths and short heights', async ({ browser, baseURL, request }, info) => {
  const tag = 'Toolbar boundaries';
  const ids: string[] = [];
  for (let i = 0; i < 20; i++) ids.push((await (await request.post(`${api}/sessions`, { data: { name: `${tag} ${i}` } })).json()).id);
  const report = [];
  for (const [mode, width, height, touch] of [
    ['standalone', 1280, 760, false], ['split-320', 1280, 760, false],
    ['touch-360', 360, 720, true], ['touch-390', 390, 720, true],
    ['short-desktop', 1280, 285, false], ['short-touch', 390, 275, true],
  ] as const) {
    const context = await browser.newContext({ baseURL, hasTouch: touch, viewport: { width, height }, locale: 'zh-CN' });
    try {
      const page = await context.newPage();
      await page.goto(`${project}?chat=${ids.at(-1)}`);
      const picker = page.locator('.session-picker');
      const sessionTrigger = page.locator('.session-trigger');
      await expect(sessionTrigger).toBeVisible();
      if (mode === 'split-320') {
        await page.getByRole('button', { name: '与任务看板并排' }).click();
        const divider = page.getByRole('separator', { name: '调整左侧 Chat 宽度' });
        for (let i = 0; i < 3; i++) await divider.press('ArrowLeft');
        await expect(divider).toHaveAttribute('aria-valuenow', '320');
        expect((await page.locator('.workspace-chat').boundingBox())!.width).toBe(320);
      }
      if (await sessionTrigger.getAttribute('aria-expanded') === 'false') await sessionTrigger.click();
      await expect(picker).toBeVisible();
      const list = picker.locator('.session-picker-list');
      if (mode !== 'short-touch') await page.getByRole('searchbox', { name: '搜索会话' }).fill(tag, { timeout: 5000 });
      for (const end of ['first', 'last'] as const) {
        const target = list.locator('[data-session-row]')[end]();
        await list.evaluate((el, end) => { el.scrollTop = end === 'first' ? 0 : el.scrollHeight; }, end);
        await target.scrollIntoViewIfNeeded({ timeout: 5000 });
        await picker.locator('h2').click();
        await expect(page.getByRole('toolbar')).toHaveCount(0);
        const trigger = more(target);
        const anchor = (await trigger.boundingBox())!;
        const toolbar = await openMainToolbar(target, touch);
        const actions = toolbar.getByRole('button');
        await expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');
        await expect(actions).toHaveCount(4);
        const side = await toolbar.getAttribute('data-side');
        if (!mode.startsWith('short')) expect(side).toBe(end === 'first' ? 'below' : 'above');
        else if (mode === 'short-desktop' && end === 'first') expect(side, JSON.stringify({ anchor, toolbar: await toolbar.boundingBox() })).toBe('beside');
        // Move inside the same hot zone after opening, without leaving it.
        // Even past the dwell threshold, neither the click nor a tap leaves a hint over the toolbar.
        const hint = page.locator('.session-details-tip');
        if (!touch) await page.mouse.move(anchor.x + anchor.width / 2 + 1, anchor.y + anchor.height / 2);
        await expect(hint).toBeHidden();
        await page.waitForTimeout(500);
        await expect(hint).toBeHidden();
        const actionTips = ['复制会话 ID', '重命名', '自动命名', '删除会话'];
        const buttons = await actions.evaluateAll(items => items.map(button => {
          const rect = button.getBoundingClientRect();
          const [x, y] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
          return { x: rect.left, y: rect.top, width: rect.width, height: rect.height, hit: button.contains(document.elementFromPoint(x, y)) };
        }));
        for (const [index, button] of buttons.entries()) {
          expect(button).toMatchObject({ hit: true, width: touch ? 36 : 32, height: touch ? 36 : 32 });
          expect(button.x).toBe(buttons[0]!.x);
          expect(button.x).toBeGreaterThanOrEqual(0);
          expect(button.x + button.width).toBeLessThanOrEqual(width);
          expect(button.y).toBeGreaterThanOrEqual(0);
          expect(button.y + button.height).toBeLessThanOrEqual(height);
          if (index) expect(button.y).toBeGreaterThan(buttons[index - 1]!.y + buttons[index - 1]!.height);
          const action = actions.nth(index);
          if (touch) await action.tap({ trial: true });
          else {
            await action.hover();
            await expect(hint).toHaveText(actionTips[index]!);
            await expect(hint).toBeVisible();
            const tipBox = (await hint.boundingBox())!;
            expect(tipBox.x).toBeGreaterThanOrEqual(0);
            expect(tipBox.x + tipBox.width).toBeLessThanOrEqual(width);
            expect(buttons.every(({ x, width }) => tipBox.x + tipBox.width <= x || x + width <= tipBox.x)).toBe(true);
            if (side === 'beside') expect(tipBox.x + tipBox.width <= anchor.x || anchor.x + anchor.width <= tipBox.x).toBe(true);
            await action.click({ trial: true });
          }
        }
        expect(buttons[3]!.y - buttons[2]!.y).toBeGreaterThan(buttons[2]!.y - buttons[1]!.y);
        expect(await actions.last().evaluate(el => getComputedStyle(el, '::before').borderTopWidth)).toBe('1px');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.screenshot({ path: info.outputPath(`${mode}-${end}.png`) });
        report.push({ mode, width, height, end, anchor, side, buttons });
      }
    } finally { await context.close(); }
  }
  await writeFile(info.outputPath('toolbar-bounds.json'), JSON.stringify(report, null, 2));
});


test('mouse toolbar fades without leaving controls, hits or tips behind', async ({ page, request }) => {
  const first = await (await request.post(`${api}/sessions`, { data: { name: 'Fade boundary first' } })).json();
  const second = await (await request.post(`${api}/sessions`, { data: { name: 'Fade boundary second' } })).json();
  await page.goto(`${project}?chat=${first.id}`);
  await page.getByRole('searchbox').fill('Fade boundary');
  const firstRow = row(page, first.id), secondRow = row(page, second.id);
  const exit = page.locator('.session-main-toolbar-exit');
  const hint = page.locator('.tool-hint:visible');
  const title = firstRow.locator('.session-row-open');
  await title.hover();
  const details = `Fade boundary first · ${await fullDate(page, first.id)}`;
  await expect(title).toHaveAccessibleName(details);
  await expect(hint).toHaveText(details);
  // Hold only the visual exit so we can exercise other input inside the 140 ms window.
  const pause = await page.addStyleTag({ content: '.session-main-toolbar-exit { animation-play-state: paused !important }' });
  const bar = await openMainToolbar(firstRow);
  await expect(bar).toHaveCSS('animation-duration', '0.14s');
  await expect(bar).toHaveCSS('animation-name', 'session-toolbar-in');
  await expect(more(firstRow).locator('.session-more-icon')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await bar.locator('.session-row-rename').hover();
  await expect(hint).toHaveText('重命名');
  await more(firstRow).click();
  await expect(more(firstRow)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  await expect(hint).toHaveCount(0);
  await expect(exit).toHaveAttribute('inert', '');
  await expect(exit).toHaveAttribute('aria-hidden', 'true');
  await expect(exit).toHaveCSS('animation-duration', '0.14s');
  expect(await exit.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    (el.querySelector('button') as HTMLButtonElement).focus();
    return { hit: el.contains(hit), focused: el.contains(document.activeElement), identifiers: el.querySelectorAll('[id], [data-tip], [data-action-hint], [title]').length };
  })).toEqual({ hit: false, focused: false, identifiers: 0 });
  await more(firstRow).click();
  await expect(exit).toHaveCount(0);
  await expect(bar.getByRole('button')).toHaveCount(4);
  // Change rows using the actual stable time/ellipsis control rather than closing via the helper.
  await more(secondRow).click();
  await expect(bar).toHaveCount(0);
  const nextBar = mainToolbar(page, second.id);
  await expect(nextBar.getByRole('button')).toHaveCount(4);
  await expect(hint).toHaveCount(0);
  await expect(exit).toHaveCount(0);
  await page.locator('.session-picker-list').dispatchEvent('scroll');
  await expect(nextBar).toHaveCount(0);
  await expect(exit).toHaveCount(0);
  await (await openMainToolbar(secondRow)).locator('.session-row-rename').click();
  await expect(secondRow.locator('input')).toBeFocused();
  await expect(page.getByRole('toolbar')).toHaveCount(0);
  await expect(exit).toHaveCount(0);
  await expect(hint).toHaveCount(0);
  await secondRow.locator('input').press('Escape');
  await pause.evaluate(el => el.parentNode?.removeChild(el));
  await openMainToolbar(secondRow);
  await more(secondRow).click();
  await expect(exit).toHaveCount(0); // normal animation cleans itself up
});

test('reduced motion removes the Main hover fades but not the dwell', async ({ page, request }) => {
  const { id } = await (await request.post(`${api}/sessions`, { data: { name: 'Reduced motion session' } })).json();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${project}?chat=${id}`);
  const entry = more(row(page, id));
  const hint = page.locator('.session-details-tip');
  await open(page, id).hover();
  await expect(entry.locator('.session-more-icon')).toHaveCSS('animation-name', 'none');
  await expect(entry).toHaveCSS('transition-duration', '0s');
  await entry.hover();
  await page.waitForTimeout(200);
  await expect(hint).toHaveCount(0);
  await expect(hint).toHaveText('更多会话操作');
  await expect(hint).toHaveCSS('animation-name', 'none');
  await entry.click();
  await expect(hint).toHaveCount(0);
  await expect(mainToolbar(page, id)).toHaveCSS('animation-name', 'none');
  await entry.click();
  await expect(page.locator('.session-main-toolbar-exit, [role="toolbar"]')).toHaveCount(0);
  await entry.click();
  const copy = mainToolbar(page, id).getByRole('button', { name: /^复制 / });
  await copy.hover();
  await page.waitForTimeout(200);
  await expect(hint).toHaveCount(0);
  await expect(hint).toHaveText('复制会话 ID');
  await expect(hint).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');
  await expect(mainToolbar(page, id)).toHaveCount(0);
  await expect(hint.filter({ hasText: '复制会话 ID' })).toHaveCount(0);
});

test('row dates match native formatting after language changes', async ({ page, request }) => {
  const session = await (await request.post(`${api}/sessions`, { data: { name: 'Date comparison' } })).json();
  const task = await (await request.post('/__test/chat/task', { data: { status: 'paused' } })).json();
  await page.addInitScript(id => localStorage.setItem('pidone-ui:P-000000000001', JSON.stringify({ state: { sessionId: id }, version: 0 })), session.id);
  await page.goto(project);
  await page.getByRole('navigation').getByRole('button', { name: 'Chat', exact: true }).click();
  for (const [language, locale] of [['zh', 'zh-CN'], ['en', 'en']] as const) {
    if (language === 'en') {
      await page.getByRole('button', { name: '设置', exact: true }).click();
      await page.getByRole('button', { name: '全局设置', exact: true }).click();
      await page.getByRole('tab', { name: '语言' }).click();
      await page.getByRole('combobox', { name: '语言' }).selectOption('en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await page.keyboard.press('Escape');
    }
    if (!await page.locator('.session-picker').isVisible()) await page.locator('.session-trigger').click();
    await page.getByRole('tab', { name: language === 'zh' ? 'Main 讨论' : 'Main conversations' }).click();
    const title = open(page, session.id);
    const timestamp = time(page, session.id).locator('time');
    const value = (await timestamp.getAttribute('datetime'))!;
    const expected = await page.evaluate(({value, locale}) => {
      const date = new Date(value);
      return { full: date.toLocaleString(locale), short: date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false }) };
    }, {value, locale});
    const hint = page.locator('.tool-hint:visible');
    await expect(title).toHaveAccessibleName(`Date comparison · ${expected.full}`);
    await expect(timestamp).toHaveText(expected.short);
    await time(page, session.id).hover();
    await expect(hint).toHaveText(expected.full);
    await title.locator('.session-row-name').hover();
    await expect(hint).toHaveText(`Date comparison · ${expected.full}`);
    await expect(hint).toHaveCount(1);
    await expect(time(page, session.id)).toHaveAccessibleName(language === 'zh'
      ? `显示 Date comparison 的操作，更新于 ${expected.full}`
      : `Show actions for Date comparison, updated ${expected.full}`);
    await page.getByRole('tab', { name: language === 'zh' ? 'Task 会话' : 'Task sessions' }).click();
    await page.mouse.move(0, 0);
    await expect(page.locator('.session-row-actions')).toHaveCount(0);
    await open(page, task.session.id).hover();
    await expect(row(page, task.session.id).locator('.session-row-actions button')).toHaveCount(2);
    await expect(page.locator('.session-row-actions')).toHaveCount(1);
  }
});
