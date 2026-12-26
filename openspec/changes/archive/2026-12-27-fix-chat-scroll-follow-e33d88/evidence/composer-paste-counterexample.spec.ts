import { expect, test } from "@playwright/test";
import { atBottom, editor, latest, messages, openScroll, paint, position, seedScroll } from "./chat-scroll.fixture";
import { trackChatFixtureTasks } from "./chat-task.fixture";

const track = trackChatFixtureTasks();

test("trusted multiline paste at latest keeps following", async ({ page, request }, info) => {
  const seed = await seedScroll(request);
  track(seed.taskId);
  await openScroll(page, seed.main, true);
  await expect(messages(page)).toContainText("Scroll A 44");
  await atBottom(page);
  const input = editor(page);
  await input.focus();
  await page.keyboard.type("benchmarkdraft");
  await input.press("Shift+Enter");
  await atBottom(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const paste = "Next line for a multiline paste\nThird line for a multiline paste\n" + "自然折行重排".repeat(95);
  await page.evaluate(text => navigator.clipboard.writeText(text), paste);
  const before = await position(page);
  await page.keyboard.press("Control+v");
  await expect(input).toContainText("自然折行重排".repeat(95));
  await expect(input).toBeFocused();
  await paint(page);
  const after = await position(page);
  const arrow = await latest(page).isVisible();
  const record = { before, after, arrow, cssHeight: await input.evaluate(el => el.style.height) };
  console.log(`paste without prototype probes ${JSON.stringify(record)}`);
  await info.attach("paste-without-prototype-probes.json", { body: JSON.stringify(record), contentType: "application/json" });
  expect(after.end - after.top).toBeLessThanOrEqual(2);
  expect(arrow).toBe(false);
});
