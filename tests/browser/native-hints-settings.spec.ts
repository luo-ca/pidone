import { expect, test, type Locator, type Page } from "@playwright/test";

const project = "/projects/P-000000000001";
const resources = `/api${project}/agent-resources`;
const markup = [
  '[Guide](#fixture-section "Read <guide>") and [Plain](#fixture-section)',
  '![Diagram](/src/web/assets/pidone-logo.png "Diagram details")',
].join("\n\n");

async function expectPointerHint(page: Page, target: Locator, text: string) {
  await target.hover();
  await expect(page.locator('.positioned-tool-hint[data-hover-tip-mode="pointer"]')).toHaveText(text);
  const nativeSources = await target.evaluate(el => {
    const box = el.getBoundingClientRect();
    let hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const sources: string[] = [];
    while (hit) {
      if (hit.hasAttribute("title") || hit.querySelector(":scope > svg > title, :scope:is(svg) > title")) sources.push(hit.outerHTML.slice(0, 160));
      hit = hit.parentElement;
    }
    return sources;
  });
  expect(nativeSources).toEqual([]);
}

test.beforeEach(async ({ request }) => { await request.post("/__test/agent-resources/reset", { data: {} }); });
test.afterEach(async ({ request }) => { await request.post("/__test/agent-resources/reset", { data: {} }); });

test("resource readers use plain-text hints with the original Markdown semantics", async ({ page, request }) => {
    const response = await request.post(`${resources}/skills`, { data: { name: "hint-reader", description: "Fixture Skill description" } });
    expect(response.ok()).toBeTruthy();
    const { id } = await response.json();
    expect((await request.post(`${resources}/skills/${id}/files`, { data: { path: "notes.md", content: markup } })).ok()).toBeTruthy();
    await page.route(`**${resources}`, async route => {
      const response = await route.fetch();
      const fixture = await response.json();
      fixture.projectInstructions = { ...fixture.projectInstructions, path: "AGENTS.md", content: markup };
      await route.fulfill({ response, json: fixture });
    });
    await page.route("**/src/web/assets/pidone-logo.png", route => route.fulfill({
      contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="gray"/></svg>',
    }));
    await page.goto(project);
    await page.getByRole("button", { name: "设置", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "设置", exact: true });
    const verify = async (reader: Locator) => {
      const link = reader.getByRole("link", { name: "Guide", exact: true });
      await expect(link).toHaveAttribute("href", "#fixture-section");
      await expect(link).toHaveAccessibleDescription("Read <guide>");
      await expectPointerHint(page, link, "Read <guide>");
      const diagram = reader.getByRole("img", { name: "Diagram" });
      await expect(diagram).toHaveAttribute("alt", "Diagram");
      await expectPointerHint(page, diagram, "Diagram details");
      const plain = reader.getByRole("link", { name: "Plain", exact: true });
      await plain.hover();
      await expect(page.locator('.positioned-tool-hint[data-hover-tip-mode="pointer"]')).toHaveCount(0);
      await expect(plain).not.toHaveAttribute("data-action-hint");
      await expect(plain).not.toHaveAttribute("title");
    };

    await settings.getByRole("tab", { name: "Agent", exact: true }).click();
    await settings.getByRole("button", { name: "查看项目通用指令", exact: true }).click();
    const projectReader = page.getByRole("dialog", { name: "项目通用指令" });
    await verify(projectReader);
    await projectReader.getByRole("button", { name: "关闭", exact: true }).click();

    await settings.getByRole("button", { name: "编辑 Worker 角色指令" }).click();
    const roleReader = page.getByRole("dialog", { name: /Worker · 角色指令/ });
    await roleReader.getByRole("button", { name: "编辑", exact: true }).click();
    await roleReader.getByRole("textbox", { name: "Worker 角色指令" }).fill(markup);
    await roleReader.getByRole("button", { name: "保存", exact: true }).click();
    await verify(roleReader);
    await roleReader.getByRole("button", { name: "关闭", exact: true }).click();

    await settings.getByRole("button", { name: "全局设置", exact: true }).click();
    await settings.getByRole("tab", { name: "Skills", exact: true }).click();
    const skill = settings.locator(".ar-directory-name").filter({ hasText: "hint-reader" });
    await expect(skill).toHaveAccessibleDescription("Fixture Skill description");
    await expectPointerHint(page, skill, "Fixture Skill description");
    await skill.click();
    const file = settings.getByRole("button", { name: "打开 notes.md", exact: true });
    await expectPointerHint(page, file, "notes.md");
    await file.click();
    const reader = settings.getByRole("region", { name: "文件阅读区" });
    await expectPointerHint(page, reader.locator(".ar-file-path"), "notes.md");
    await verify(reader);
});
