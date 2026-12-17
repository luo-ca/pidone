import { expect, test as base, type Locator } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { startSkillsFixture } from "../skills-production.js";
import { freePort } from "../../src/server/preview.js";

const test = base.extend<{ fixture: Awaited<ReturnType<typeof startSkillsFixture>> }>({
  fixture: async ({}, use) => {
    const fixture = await startSkillsFixture(await freePort());
    try { await use(fixture); } finally { await fixture.close(); }
  },
  baseURL: async ({ fixture }, use) => use(fixture.url),
});

const labels = {
  zh: { settings: "设置", global: "全局设置", search: "搜索名称、描述或路径", source: "来源", scope: "全部范围", refresh: "刷新", back: "返回 Skills 列表", info: "来源与路径", read: "文件阅读区", edit: "编辑", open: "打开", pick: "选择", clear: "清除搜索与筛选", retry: "重新读取" },
  en: { settings: "Settings", global: "Global settings", search: "Search name, description, or path", source: "Source", scope: "All scopes", refresh: "Refresh", back: "Back to Skills list", info: "Source and path", read: "File reading area", edit: "Edit", open: "Open", pick: "select", clear: "Clear search and filters", retry: "Retry" },
};

const horizontallyContained = (node: Locator) => expect(node.evaluate(el => el.scrollWidth - el.clientWidth)).resolves.toBeLessThanOrEqual(1);
async function iconHint(icon: Locator) {
  await expect(icon).toBeFocused();
  await expect(icon).toHaveText("");
  const styles = await icon.evaluate(el => {
    const focus = getComputedStyle(el), hint = getComputedStyle(el, "::after"), rect = el.getBoundingClientRect();
    return { outline: focus.outlineWidth, content: hint.content, label: el.getAttribute("aria-label"), width: rect.width, height: rect.height };
  });
  expect(styles.outline).toBe("2px");
  expect(styles.content).toContain(styles.label!);
  expect(Math.min(styles.width, styles.height)).toBeGreaterThanOrEqual(32);
}

for (const lang of ["zh", "en"] as const) for (const width of [1280, 360, 390]) {
  test(`production Skills journey ${lang} at ${width}px`, async ({ page, fixture, request }, info) => {
    const l = labels[lang];
    await page.setViewportSize({ width, height: 780 });
    await page.addInitScript(lang => localStorage.setItem("pidone.language", lang === "zh" ? "zh-CN" : lang), lang);
    await page.goto(`/projects/${fixture.id}`);
    const settingsOpener = page.getByRole("button", { name: l.settings, exact: true });
    await settingsOpener.click();
    const dialog = page.getByRole("dialog", { name: l.settings, exact: true });
    await dialog.getByRole("button", { name: l.global, exact: true }).click();
    await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
    const panel = dialog.getByRole("tabpanel", { name: "Skills" });
    const list = panel.getByRole("list", { name: "Skills" });
    const reader = panel.getByRole("region", { name: l.read });
    const search = panel.getByRole("textbox", { name: l.search });
    const scope = panel.getByRole("combobox", { name: l.scope });
    const source = panel.getByRole("combobox", { name: l.source });
    const name = list.getByRole("button", { name: /field-guide-14/ });
    await expect(panel.locator(".ar-page-scope")).toContainText("skills-demo");
    await expect(list.getByRole("listitem")).toHaveCount(15);
    await search.fill("no matching query");
    await panel.getByRole("button", { name: l.clear }).click();
    await expect(search).toBeFocused();
    await search.fill("delivery manual"); // Description, not the name or path.
    await source.selectOption("pidone");
    await scope.selectOption("global");
    await expect(list.getByRole("listitem")).toHaveCount(14);
    await scope.focus();
    if (await scope.evaluate(el => getComputedStyle(el).appearance === "base-select")) {
      await page.keyboard.press("Space");
      await expect.poll(() => scope.evaluate(el => el.matches(":open"))).toBe(true);
      await page.keyboard.press("Escape");
      await expect.poll(() => scope.evaluate(el => el.matches(":open"))).toBe(false);
      await expect(scope).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await iconHint(panel.getByRole("button", { name: l.refresh, exact: true }));
    await expect(panel.locator(".ar-list-actions button")).toHaveCount(4);
    const worker = list.getByRole("checkbox", { name: new RegExp(`worker ${l.pick} field-guide-14`, "i") });
    await worker.focus();
    await page.keyboard.press("Space");
    await expect(worker).toBeChecked();
    await expect(reader).toHaveCount(0);
    await name.focus();
    const before = await list.evaluate(el => el.scrollTop);
    expect(before).toBeGreaterThan(0);
    await horizontallyContained(list);
    await horizontallyContained(panel);
    if (width < 700) for (const role of ["Main", "TaskLead", "Worker"]) await expect(name.locator("..").getByText(role, { exact: true })).toBeInViewport();
    const saveShot = async (stage: string) => {
      const dir = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
      if (dir) await mkdir(dir, { recursive: true });
      await page.screenshot({ path: dir ? join(dir, `skills-${lang}-${width}-${stage}.png`) : info.outputPath(`${stage}.png`), animations: "disabled" });
    };
    await saveShot("list");
    await page.keyboard.press("Enter");
    await expect(reader).toBeVisible();
    await expect(reader.locator(".ar-file-path")).toHaveText("SKILL.md");
    await expect(reader.getByRole("heading", { name: "field-guide-14", level: 1 })).toBeVisible();
    await expect(list).toBeHidden();
    await iconHint(panel.getByRole("button", { name: l.back }));
    await page.keyboard.press("Tab");
    await iconHint(panel.getByRole("button", { name: l.info }));
    await page.keyboard.press("Enter");
    await expect(panel.locator(".ar-origin")).toContainText("field-guide-14");
    await page.keyboard.press("Enter");
    const folder = panel.getByRole("button", { name: "references", exact: true });
    await folder.focus();
    await page.keyboard.press("Space");
    await panel.getByRole("button", { name: `${l.open} references/checklist.md` }).click();
    await expect(reader.getByRole("heading", { name: "Release checklist" })).toBeVisible();
    await horizontallyContained(panel);
    await horizontallyContained(panel.locator(".ar-reader-tree"));
    await horizontallyContained(reader);
    await saveShot("reader");
    await reader.getByRole("button", { name: l.edit, exact: true }).press("Enter");
    await expect(reader.getByRole("textbox")).toHaveValue(/Review the release notes/);
    await page.keyboard.press("Escape");
    await expect(name).toBeFocused();
    await expect(search).toHaveValue("delivery manual");
    await expect(scope).toHaveValue("global");
    await expect(source).toHaveValue("pidone");
    expect(await list.evaluate(el => el.scrollTop)).toBe(before);
    await expect(worker).toBeChecked();
    const roles = await (await request.get(`/api/projects/${fixture.id}/agent-resources`)).json();
    expect(roles.skills.find((skill: { id: string }) => skill.id === fixture.skillId).roles).toEqual(["worker"]);
    await page.keyboard.press("Escape");
    await expect(settingsOpener).toBeFocused();
  });
}

test("production home maintenance works without a model, reading no project assignments", async ({ page, request, fixture }, info) => {
  const requests: string[] = [];
  page.on("request", req => { if (/\/api\/projects\/[^/]+\//.test(new URL(req.url()).pathname)) requests.push(req.url()); });
  const models = await (await request.get("/api/model-settings")).json();
  await page.goto("/");
  await page.getByRole("button", { name: "稍后设置", exact: true }).click();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "全局设置", exact: true });
  await panel.getByRole("tab", { name: "Skills", exact: true }).click();
  const manage = panel.getByRole("button", { name: "管理全局加载" });
  await manage.click();
  const external = panel.getByRole("checkbox", { name: /external-guide/ });
  await external.click();
  await page.keyboard.press("Escape");
  await expect(manage).toBeFocused();
  expect((await (await request.get("/api/skills/discovered")).json()).loadedIds).toEqual([]);
  await manage.click();
  await external.click();
  await panel.getByRole("button", { name: "保存更改" }).click();
  await expect(manage).toBeFocused();
  const source = panel.getByRole("combobox", { name: "来源" });
  await source.selectOption("claude");
  const field = panel.getByRole("button", { name: /external-guide/ });
  await expect(field).toHaveCount(1);
  await expect(field).toContainText("Claude + Shared (.agents)");
  await panel.getByRole("textbox", { name: labels.zh.search }).fill(fixture.external);
  await source.selectOption("shared");
  await expect(field).toHaveCount(1);
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  await field.click();
  await expect(panel.getByRole("heading", { name: "External field guide" })).toBeVisible();
  await panel.getByRole("button", { name: "来源与路径" }).click();
  await expect(panel.locator(".ar-origin")).toContainText(fixture.external);
  await panel.getByRole("button", { name: "references", exact: true }).click();
  await panel.getByRole("button", { name: "打开 references/notes.md" }).click();
  await expect(panel.getByRole("heading", { name: "External notes" })).toBeVisible();
  await expect(panel.getByRole("button", { name: /编辑|操作 Skill|新建文件/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await source.selectOption("");
  await panel.getByRole("textbox", { name: labels.zh.search }).clear();
  const picker = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: "选择 Skill 目录导入" }).click();
  await (await picker).setFiles(fixture.importDir);
  await expect(panel.getByText("directory-import 已导入，未分配给角色。")).toBeVisible();
  await panel.getByRole("button", { name: "新建 Skill", exact: true }).click();
  await panel.getByRole("textbox", { name: "Skill 名称" }).fill("created-at-home");
  await panel.getByRole("textbox", { name: "Skill 描述" }).fill("Created without a model.");
  await panel.getByRole("button", { name: "创建", exact: true }).click();
  await expect(panel.getByRole("button", { name: /created-at-home/ })).toBeVisible();
  const dir = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
  if (dir) await mkdir(dir, { recursive: true });
  await page.screenshot({ path: dir ? join(dir, "skills-home-maintenance.png") : info.outputPath("home-maintenance.png") });
  expect(await (await request.get("/api/model-settings")).json()).toEqual(models);
  expect(requests).toEqual([]);
  const project = await (await request.get(`/api/projects/${fixture.id}/agent-resources`)).json();
  expect(project.skills.filter((s: { name: string }) => ["created-at-home", "directory-import"].includes(s.name))
    .map((s: { roles: string[] }) => s.roles)).toEqual([[], []]);
});

test("production reader can return after failure, retry, and recover focus after deletion", async ({ page, fixture }) => {
  await page.goto(`/projects/${fixture.id}`);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "设置", exact: true });
  await dialog.getByRole("button", { name: "全局设置", exact: true }).click();
  await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
  const url = `**/api/skills/${fixture.skillId}/file?**`;
  const fail = () => page.route(url, route => route.fulfill({ status: 500, json: { message: "fixture read failed" } }));
  await fail();
  const search = dialog.getByRole("textbox", { name: labels.zh.search });
  await search.fill("field-guide-14");
  const row = dialog.getByRole("button", { name: /查看 field-guide-14/ });
  await row.click();
  await expect(dialog.getByRole("alert")).toContainText("fixture read failed");
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  await row.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("fixture read failed");
  await page.unroute(url);
  await dialog.getByRole("button", { name: labels.zh.retry }).click();
  await expect(dialog.getByRole("region", { name: labels.zh.read }).getByRole("heading", { name: "field-guide-14", level: 1 })).toBeVisible();
  await dialog.getByRole("button", { name: "操作 Skill field-guide-14" }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  await page.getByRole("dialog", { name: /删除 Skill「field-guide-14」/ }).getByRole("button", { name: "删除 Skill", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("field-guide-14");
  await expect(row).toHaveCount(0);
});
