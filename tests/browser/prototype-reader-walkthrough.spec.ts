import { expect, test } from "@playwright/test";

const project = "/projects/P-000000000001";
const api = "/api/projects/P-000000000001";
test.skip(process.env.PIDONE_PROTOTYPE_READER_PREVIEW !== "1", "Requires the isolated prototype reader preview seed");

function observeMutations(page: import("@playwright/test").Page) {
  const writes: string[] = [];
  page.on("request", request => {
    if (request.url().includes(api) && ["POST", "PUT", "PATCH", "DELETE"].includes(request.method())) writes.push(request.url());
  });
  return writes;
}

test("seeded task materials, desktop Chinese", async ({ page, request }, info) => {
  const response = await request.get("/__test/prototype-reader/preview");
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${project}?task=${fixture.task.id}`);
  const detail = page.getByRole("dialog", { name: "Task 详情" });
  await detail.locator(".task-material-row-prototype .task-material-button").first().click();
  const attachment = detail.locator(".prototype-attachment");
  await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
  const frame = attachment.frameLocator("iframe");
  const writes = observeMutations(page);
  await frame.locator("#reader-input").fill("走查中的未提交输入");
  await frame.locator("#reader-toggle").click();
  await expect(frame.locator("#reader-view")).toHaveAttribute("data-view", "details");
  await page.screenshot({ path: info.outputPath("task.png") });
  expect(writes).toEqual([]);
});

test("seeded pending proposal, independent English Chat at 390px", async ({ page, request }, info) => {
  const response = await request.get("/__test/prototype-reader/preview");
  expect(response.ok()).toBeTruthy();
  const fixture = await response.json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("pidone.language", "en"));
  await page.goto(`${project}?chat=${fixture.session.id}`);
  const card = page.locator(`.question-card.goal-question[data-proposal-id="${fixture.pending.proposalId}"]`);
  await card.getByRole("button", { name: "View proposal", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: fixture.pending.title });
  const row = dialog.locator(".proposal-prototype-button").first();
  if (!await row.isVisible()) await dialog.locator("[data-change-directory-toggle]").click();
  await row.click();
  const attachment = dialog.locator(".prototype-attachment");
  await expect(attachment.locator(".prototype-render")).toHaveAttribute("data-state", "ready");
  const frame = attachment.frameLocator("iframe");
  const writes = observeMutations(page);
  await frame.locator("#reader-input").fill("Unsubmitted walkthrough input");
  await frame.locator("#reader-toggle").click();
  await expect(frame.locator("#reader-view")).toHaveAttribute("data-view", "details");
  await expect(dialog.locator(".proposal-footer")).toBeVisible();
  await page.screenshot({ path: info.outputPath("proposal.png") });
  expect(writes).toEqual([]);
});

test("new Main message card in split Chat", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const created = await request.post(`${api}/sessions`, { data: { name: "隔离原型走查" } });
  expect(created.ok()).toBeTruthy();
  const session = await created.json();
  await page.goto(`${project}?chat=${session.id}`);
  await page.getByRole("button", { name: "与任务看板并排" }).click();
  const input = page.getByRole("textbox", { name: "输入消息" });
  await input.fill("fixture:visual-preview");
  await page.getByRole("button", { name: "发送消息", exact: true }).click();
  const card = page.locator(".vp-html-card");
  const frame = card.frameLocator("iframe");
  await expect(frame.locator("#reader-input")).toBeVisible();
  const writes = observeMutations(page);
  await frame.locator("#reader-input").fill("未提交的原型输入");
  await frame.getByRole("button", { name: "查看日志" }).click();
  await expect(frame.getByText("测试已通过")).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("chat.png") });
  await expect(page.locator('.question-card[aria-label="待回答的问题"]')).toBeVisible();
  await expect(page.locator('.message.user', { hasText: "fixture:visual-preview" })).toHaveCount(1);
  expect(writes).toEqual([]);
});
