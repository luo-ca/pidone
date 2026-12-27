import { expect, test, type APIRequestContext } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const evidence = process.env.PIDONE_SCOPE_EVIDENCE ?? join(process.cwd(), ".pidone", "resource-scope-evidence");

async function reset(request: APIRequestContext) {
  expect((await request.post("/__test/agent-resources/reset", { data: {} })).ok()).toBeTruthy();
  const library = await (await request.get("/api/skills")).json() as { skills: { id: string; contentVersion: string }[] };
  for (const skill of library.skills) expect((await request.post(`/api/skills/${skill.id}/delete-skill`, { data: { expectedVersion: skill.contentVersion, confirmed: true } })).ok()).toBeTruthy();
}

test.afterEach(async ({ request }) => { await reset(request); });

for (const language of ["zh", "en"] as const) {
  for (const width of [1440, 360]) {
    test(`${language} ${width}: scope headers, actual migration conflict and controls`, async ({ page, request }) => {
      await reset(request);
      const created = await request.post("/api/projects/P-000000000001/agent-resources/skills", { data: { name: "conflict-kit", description: "Global content." } });
      expect(created.ok()).toBeTruthy();
      const skill = await created.json() as { id: string };
      expect((await request.post(`/api/projects/P-000000000001/agent-resources/skills/${skill.id}/files`, { data: { path: "references/notes.md", content: "example notes" } })).ok()).toBeTruthy();
      const seeded = await request.post("/__test/agent-resources/migration-conflict", { data: {} });
      const { legacy } = await seeded.json() as { legacy: string };
      const library = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
      const originalWarning = `Skill conflict-kit 与全局内容冲突，旧文件和选择保留在 ${legacy}`;
      expect(library.migrationWarnings).toContain(originalWarning);
      await page.setViewportSize({ width, height: width === 360 ? 720 : 1000 });
      await page.addInitScript((lang) => localStorage.setItem("pidone.language", lang), language);
      await page.goto("/projects/P-000000000001");
      await page.getByRole("button", { name: language === "zh" ? "设置" : "Settings", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: language === "zh" ? "设置" : "Settings", exact: true });
      const metrics = [];
      await mkdir(evidence, { recursive: true });
      for (const tab of ["Skills", "Agent"] as const) {
        await dialog.getByRole("button", { name: tab === "Skills" ? (language === "zh" ? "全局设置" : "Global settings") : (language === "zh" ? "项目设置" : "Project settings"), exact: true }).click();
        await dialog.getByRole("tab", { name: tab, exact: true }).click();
        const header = dialog.locator(".ar-page-header:visible");
        const scope = header.locator(".ar-page-scope");
        const warning = dialog.locator(".ar-migration-warnings:visible");
        await expect(scope).toBeVisible();
        if (tab === "Agent") await expect(warning).toContainText(originalWarning);
        else await expect(warning).toHaveCount(0);
        if (tab === "Skills") await expect(header.locator(".ar-page-toolbar span")).toHaveText(language === "zh" ? "1 个 Skill" : "1 Skills");
        const overflow = tab === "Agent" && await warning.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
        if (overflow) {
          await warning.focus();
          await expect(warning).toBeFocused();
          await page.keyboard.press("End");
          await expect.poll(() => warning.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
          await warning.evaluate((el) => { el.scrollTop = 0; });
        }
        // Desktop puts the visible category name in the shared settings bar.
        // The panel heading stays in the accessibility tree at both widths.
        if (width === 1440) await expect(dialog.locator(".settings-current")).toHaveText(tab);
        const layout = await header.evaluate((el, desktop) => {
          const scope = el.querySelector(".ar-page-scope")!;
          const title = desktop ? el.closest('[role="dialog"]')!.querySelector(".settings-current")! : el.querySelector("h2, h3")!;
          const titleText = document.createRange();
          titleText.selectNodeContents(title);
          const rect = titleText.getBoundingClientRect();
          const s = getComputedStyle(scope), h = getComputedStyle(el);
          return { font: s.fontSize, line: s.lineHeight, paddingLeft: h.paddingLeft, paddingRight: h.paddingRight,
            aligned: rect.width > 0 && Math.abs(scope.getBoundingClientRect().left - rect.left) < 2,
            fits: el.scrollWidth <= el.clientWidth + 1 };
        }, width === 1440);
        expect(layout.aligned).toBeTruthy();
        expect(layout.fits).toBeTruthy();
        metrics.push(layout);
        if (tab === "Agent") expect(await warning.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBeTruthy();
        await page.screenshot({ path: join(evidence, `${tab.toLowerCase()}-${language}-${width}.png`) });
      }
      expect(metrics[0]).toEqual(metrics[1]);
      for (const role of ["Main", "TaskLead", "Worker"]) await expect(dialog.getByRole("heading", { name: role, exact: true })).toBeVisible();
      const avatarRatios = await dialog.locator(".ar-team-role .pixel-avatar svg").evaluateAll(nodes => nodes.map(node => {
        const { width, height } = node.getBoundingClientRect();
        return width / height;
      }));
      expect(avatarRatios).toEqual([1, 1, 1]);
      const chooseSkills = dialog.getByRole("button", { name: language === "zh" ? "为 Worker 选择 Skills" : "Select Skills for Worker" });
      await chooseSkills.click();
      const selection = page.getByRole("dialog", { name: /Worker · Skills/ });
      const skillCheckbox = selection.getByRole("checkbox", { name: language === "zh" ? "Worker 选择 conflict-kit" : "Worker select conflict-kit" });
      await skillCheckbox.click();
      await expect(skillCheckbox).toBeChecked();
      await selection.getByRole("button", { name: language === "zh" ? "完成" : "Done", exact: true }).click();
      await expect(chooseSkills).toBeFocused({ timeout: 3000 });
      const roleInstructions = dialog.getByRole("button", { name: language === "zh" ? "编辑 Worker 角色指令" : "Edit Worker role instructions", exact: true });
      await roleInstructions.click();
      await expect(page.locator(".ar-instruction-dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(roleInstructions).toBeFocused({ timeout: 3000 });
      const projectInstructions = dialog.getByRole("button", { name: language === "zh" ? "查看项目通用指令" : "View project instructions" });
      await projectInstructions.click();
      const instructions = page.getByRole("dialog", { name: language === "zh" ? "项目通用指令" : "Project instructions" });
      await expect(instructions).toBeVisible();
      await expect(instructions.locator(".dialog-header")).toHaveCSS("height", "36px");
      await page.keyboard.press("Escape");
      await expect(projectInstructions).toBeFocused({ timeout: 3000 });
      await dialog.getByRole("button", { name: language === "zh" ? "全局设置" : "Global settings", exact: true }).click();
      await dialog.getByRole("tab", { name: "Skills", exact: true }).click();
      await expect(dialog.locator(".ar-page-scope:visible")).toBeVisible();
      const skillDirectory=dialog.locator(".ar-directory-name").filter({ hasText: "conflict-kit" });
      await skillDirectory.click();
      const referenceDirectory=dialog.getByRole("button",{name:"references",exact:true});
      await referenceDirectory.click();
      await expect(dialog.locator(".ar-file-tree:visible")).toBeVisible();
      const fileIcons = await dialog.locator(".ar-file-tree svg").evaluateAll(nodes => nodes.flatMap(node => {
        const { width, height } = node.getBoundingClientRect();
        return width && height ? [width / height] : [];
      }));
      expect(fileIcons.length).toBeGreaterThan(0);
      expect(fileIcons.every(ratio => ratio === 1)).toBe(true);
      await dialog.getByRole("button", { name: language === "zh" ? "打开 references/notes.md" : "Open references/notes.md" }).click();
      await expect(dialog.getByText("example notes", { exact: true })).toBeVisible();
      await dialog.locator(".ar-file-toolbar:visible").getByRole("button", { name: language === "zh" ? "编辑" : "Edit", exact: true }).click();
      await expect(dialog.locator(".ar-body-input:visible")).toBeVisible();
      await expect(dialog.locator(".ar-reader-impact")).toContainText(language === "zh" ? "新增、编辑或删除文件会影响所有使用此 Skill 的项目" : "Adding, editing or deleting files affects all projects using this Skill");
      await expect(dialog.getByRole("button", { name: language === "zh" ? "打开 references/notes.md" : "Open references/notes.md" })).toBeVisible();
      await dialog.getByRole("button", { name: language === "zh" ? "在 conflict-kit 新建文件" : "Create file in conflict-kit" }).click();
      await expect(dialog.getByRole("textbox", { name: language === "zh" ? "新文件名" : "New file name" })).toBeVisible();
      await expect(dialog.locator(".ar-reader-impact")).toContainText(language === "zh" ? "新增、编辑或删除文件会影响所有使用此 Skill 的项目" : "Adding, editing or deleting files affects all projects using this Skill");
    });
  }
}
