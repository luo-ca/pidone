import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { more, openMainToolbar } from './session-toolbar.fixture.js';

const mode = process.env.PIDONE_SESSION_SOFT_SELECT_CAPTURE;
const name = '会话列表：核对超长标题在 320px 并排栏中单行显示且仍可读取名称和完整时间';

test('capture the same session row before, during and after editing', async ({ browser, baseURL }) => {
  test.skip(mode !== 'before' && mode !== 'after', 'Set PIDONE_SESSION_SOFT_SELECT_CAPTURE to before or after');
  expect(process.env.PIDONE_SESSION_PICKER_PREVIEW).toBe('1');
  const output = resolve(process.env.PIDONE_SESSION_SOFT_SELECT_OUTPUT ?? process.env.PIDONE_DELIVERY_OUTPUT_DIR ?? 'test-results/session-soft-select', mode!);
  await mkdir(output, { recursive: true });
  const evidence = [];
  for (const [scenario, language, width, touch] of [
    ['desktop-zh', 'zh', 1280, false], ['desktop-en', 'en', 1280, false],
    ['split-320-zh', 'zh', 1280, false], ['split-320-en', 'en', 1280, false],
    ['touch-360-zh', 'zh', 360, true], ['touch-390-en', 'en', 390, true],
  ] as const) {
    const context = await browser.newContext({ baseURL, hasTouch: touch, viewport: { width, height: 760 }, timezoneId: 'UTC' });
    try {
      await context.addInitScript(language => localStorage.setItem('pidone.language', language), language);
      const page = await context.newPage();
      await page.goto('/__test/session-picker/preview');
      const picker = page.locator('.session-picker');
      const sessionTrigger = page.locator('.session-trigger');
      await expect(sessionTrigger).toBeVisible();
      if (scenario.startsWith('split')) {
        await page.locator('.split-toggle').click();
        const divider = page.getByRole('separator');
        for (let i = 0; i < 3; i++) await divider.press('ArrowLeft');
        expect((await page.locator('.workspace-chat').boundingBox())!.width).toBe(320);
      }
      if (!await picker.isVisible()) await sessionTrigger.click();
      await expect(picker).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', language === 'zh' ? 'zh-CN' : 'en');
      const row = picker.locator('[data-session-row]').filter({ has: page.locator('.session-row-name').getByText(name, { exact: true }) });
      // The row locator must survive replacing its name span with the editor.
      const id = await row.getAttribute('data-session-row');
      const target = picker.locator(`[data-session-row="${id}"]`);
      const measure = () => target.evaluate(element => {
        const rect = (node: Element) => node.getBoundingClientRect().toJSON();
        const style = (node: Element) => getComputedStyle(node);
        const title = element.querySelector('.session-row-name');
        const input = element.querySelector('input');
        const field = input?.parentElement;
        const controls = field && Array.from(field.querySelectorAll('button'), button => ({
          label: button.getAttribute('aria-label'), background: style(button).backgroundColor, ...rect(button),
        }));
        const selection = input && getComputedStyle(input, '::selection');
        // An input's outer box does not account for padding or its internal scroll.
        const textX = input ? rect(input).x + parseFloat(style(input).paddingLeft) + parseFloat(style(input).borderLeftWidth) - input.scrollLeft : rect(title!).x;
        const toolbar = document.querySelector('[role="toolbar"].session-main-toolbar');
        return {
          row: rect(element), avatar: rect(element.querySelector('.session-avatar')!), textX,
          previous: rect(element.previousElementSibling!), next: rect(element.nextElementSibling!),
          listScrollTop: element.parentElement!.scrollTop, pickerWidth: rect(element.closest('.session-picker')!).width,
          pageWidth: document.documentElement.scrollWidth,
          textCenterY: input ? rect(input).y + rect(input).height / 2 : rect(title!).y + rect(title!).height / 2,
          toolbar: toolbar && { ...rect(toolbar), side: toolbar.getAttribute('data-side'), border: style(toolbar).borderColor,
            radius: style(toolbar).borderRadius, shadow: style(toolbar).boxShadow },
          field: field && { border: style(field).borderColor, outline: style(field).outline }, controls,
          selection: input && [input.selectionStart, input.selectionEnd, input.selectionDirection, input.scrollLeft, selection?.backgroundColor, selection?.color],
        };
      });
      const capture = async (stage: string) => {
        await page.screenshot({ path: join(output, `${scenario}-${stage}.png`), animations: 'disabled', caret: 'initial' });
        return measure();
      };
      const list = await capture('list');
      const toolbar = await openMainToolbar(target, touch);
      const menu = await capture('menu');
      const rename = toolbar.locator('.session-row-rename');
      if (touch) await rename.tap(); else await rename.click();
      const input = target.locator('input');
      await expect(input).toBeFocused();
      await expect(input).toHaveValue(name);
      const editor = await capture('editor');
      const cancel = target.locator('.session-rename-field button').last();
      if (touch) await cancel.tap(); else await cancel.click();
      await expect(more(target)).toBeFocused();
      await expect(target.locator('.session-row-name')).toHaveText(name);
      const restored = await capture('restored');
      for (const snapshot of [menu, editor, restored]) {
        for (const key of ['row', 'avatar', 'previous', 'next', 'listScrollTop'] as const) expect(snapshot[key]).toEqual(list[key]);
        expect(snapshot.pageWidth).toBe(width);
      }
      if (mode === 'after') {
        expect(editor.textX).toBeCloseTo(list.textX, 1);
        expect(editor.textCenterY).toBeCloseTo(list.textCenterY, 1);
        expect(editor.selection?.slice(0, 4)).toEqual([0, name.length, 'backward', 0]);
        for (const button of editor.controls!) expect(button.background).toBe('rgba(0, 0, 0, 0)');
      }
      evidence.push({ scenario, language, width, height: 760, touch, list, menu, editor, restored });
    } finally { await context.close(); }
  }
  await writeFile(join(output, 'geometry.json'), JSON.stringify({ browser: browser.version(), mode, name, evidence }, null, 2));
});
