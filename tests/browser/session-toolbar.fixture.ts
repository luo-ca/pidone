import { expect, type Locator, type Page } from '@playwright/test';

export const mainToolbar = (page: Page, id: string) => page.locator(`#session-toolbar-${id}`);
export const more = (row: Locator) => row.locator('.session-row-more');

export async function openMainToolbar(row: Locator, touch = false) {
  const trigger = more(row);
  // Use the real input sequence; the timestamp and ellipsis share the same button.
  if (touch) await trigger.tap();
  else {
    await row.page().mouse.move(0, 0);
    const previous = row.page().locator('.session-row-more[aria-expanded="true"]');
    if (await previous.count() && !await trigger.and(previous).count()) await previous.click();
    await row.locator('.session-row-open').hover();
    await expect(trigger.locator('.lucide-ellipsis')).toBeVisible();
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  }
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  return mainToolbar(row.page(), (await row.getAttribute('data-session-row'))!);
}
