import { expect, type Locator, type Page } from "@playwright/test";
import { test, expectBrowserZoom } from "./task-detail-zoom.fixture";

const project = "/projects/P-000000000001";
const toast = (page: Page) => page.locator(".settings-toast");

async function rect(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function clearOf(overlay: Locator, controls: Locator[]) {
  const { x, y, width, height } = await rect(overlay);
  for (const control of controls) {
    const box = await rect(control);
    const overlap = x < box.x + box.width && x + width > box.x && y < box.y + box.height && y + height > box.y;
    expect(overlap, `Feedback intersects ${control}`).toBe(false);
    expect(await control.evaluate(node => {
      const r = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
  }
}

const paint = (page: Page) => page.evaluate(() => new Promise<void>(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

test("long Chat heading and reading pane stay put during keyboard hints at browser zoom", async ({ page, request }) => {
  const response = await request.post("/__test/chat-scroll/seed");
  expect(response.ok()).toBe(true);
  const seed = await response.json();
  const title = "A long English Main conversation title stays available at native zoom and in a narrow split";
  expect((await request.put(`/api${project}/sessions/${seed.main}/name`, { data: { name: title } })).ok()).toBe(true);
  await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  await page.goto(`${project}?chat=${seed.main}`);
  await expectBrowserZoom(page);
  const messages = page.locator(".messages");
  await expect(messages).toContainText("Scroll A 44");

  const split = page.getByRole("button", { name: "Split with task board" });
  // 125% leaves 1152 CSS px and supports actual split. At 150%, 960 CSS px
  // is below the product's split breakpoint; measure actual standalone Chat.
  const splitAvailable = await page.evaluate(() => innerWidth >= 970 && innerHeight >= 360);
  if (splitAvailable) {
    await split.click();
    const divider = page.getByRole("separator", { name: "Adjust left chat width" });
    for (let i = 0; i < 6 && await divider.getAttribute("aria-valuenow") !== "320"; i++) await divider.press("ArrowLeft");
    await expect(divider).toHaveAttribute("aria-valuenow", "320");
    await expect(page.locator(".board")).toBeVisible();
    expect((await rect(page.locator(".command-deck"))).width).toBeCloseTo(320, 0);
  } else await expect(split).toHaveCount(0);

  const draft = page.locator("#chat-draft");
  await draft.fill("Draft at browser zoom");
  await messages.hover();
  const bottom = await messages.evaluate(node => node.scrollTop);
  await page.mouse.wheel(0, -620);
  await expect.poll(() => messages.evaluate(node => node.scrollTop)).toBeLessThan(bottom - 50);
  await paint(page);

  const header = page.locator(".deck-head");
  const session = header.getByRole("button", { name: new RegExp(title) });
  const newMain = header.getByRole("button", { name: "New Main conversation", exact: true });
  const hint = session.locator(".tool-hint");
  const measure = async () => ({
    boxes: await Promise.all([header, session, newMain, messages, draft].map(rect)),
    reading: await messages.evaluate(node => {
      const top = node.getBoundingClientRect().top;
      const first = [...node.querySelectorAll(".message")].find(message => message.getBoundingClientRect().bottom > top);
      return { y: node.scrollTop, first: first?.textContent, offset: first && first.getBoundingClientRect().top - top };
    }),
  });
  await draft.focus();
  await expect(hint).toBeHidden();
  const before = await measure();
  await page.keyboard.press("Tab"); // Leave pointer modality before testing focus-visible.
  await session.focus();
  await expect(hint).toContainText(title);
  await expect(hint).toBeInViewport({ ratio: 1 });
  await expect(header.locator(".tool-hint:visible")).toHaveCount(1);
  await clearOf(hint, [session, newMain, draft]);
  expect(await measure()).toEqual(before);
  await draft.focus();
  await expect(hint).toBeHidden();
  expect(await measure()).toEqual(before);
  await expect(draft).toBeFocused();
  await expect(draft).toHaveText("Draft at browser zoom");
});

test("a delayed restore toast does not cover a different row's active confirmation", async ({ page, request }, info) => {
  test.skip(!!process.env.PIDONE_DETAIL_REAL_ZOOM, "Run this narrow confirmation check at a 390px CSS viewport");
  const setup = await request.post("/__test/trash/setup");
  expect(setup.ok()).toBe(true);
  const { first, other } = await setup.json();
  for (const { id } of [first, other]) {
    expect((await request.post(`/api${project}/tasks/${id}/delete`, { data: {} })).ok()).toBe(true);
  }
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api${project}/tasks/${first.id}/restore`, async route => { await gate; await route.continue(); });

  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto(project);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "设置", exact: true });
  await settings.getByRole("tab", { name: "回收站", exact: true }).click();
  const row = (id: string) => settings.locator(`[data-trash-row="${id}"]`);
  const restore = row(first.id).getByRole("button", { name: "恢复", exact: true });
  try {
    await restore.click();
    await expect(restore).toHaveAttribute("aria-busy", "true");
    await row(other.id).getByRole("button", { name: "彻底删除", exact: true }).click();
    const confirm = row(other.id).getByRole("group", { name: "永久删除确认" });
    const cancel = confirm.getByRole("button", { name: "取消", exact: true });
    const purge = confirm.getByRole("button", { name: "永久删除", exact: true });
    await expect(confirm).toContainText(other.title);
    await expect(cancel).toBeFocused();
    await expect(toast(page)).toBeHidden();
    const boxes = () => Promise.all([settings, confirm, cancel, purge].map(rect));
    const before = await boxes();
    release();
    await expect(row(first.id)).toHaveCount(0);
    await expect(settings.locator("[data-toast-announcer]")).toContainText(`「${first.title}」已恢复`);
    await expect(toast(page)).toBeInViewport({ ratio: 1 });
    await expect(cancel).toBeFocused();
    await paint(page);
    const shown = await boxes();
    const overlay = await rect(toast(page));
    // A real removal can move the next row; it cannot move the dialog, and
    // notice expiry cannot move either the dialog or the remaining decision.
    expect(shown[0]).toEqual(before[0]);
    await clearOf(toast(page), [cancel, purge]);
    await page.screenshot({ path: info.outputPath("restore-with-active-confirmation.png") });
    await expect(toast(page)).toBeHidden({ timeout: 5000 });
    await expect(cancel).toBeFocused();
    const after = await boxes();
    expect(after).toEqual(shown);
    await info.attach("confirmation-geometry", { contentType: "application/json", body: JSON.stringify({
      viewport: page.viewportSize(), columns: ["settings", "confirmation", "cancel", "permanent delete"],
      before, shown, after, overlay, focused: "取消", hitChecks: "Both confirmation buttons hit their own center while the toast was visible",
    }, null, 2) });
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(row(other.id).getByRole("button", { name: "彻底删除", exact: true })).toBeFocused();
    await expect(settings).toBeVisible();
  } finally { release(); }
});
