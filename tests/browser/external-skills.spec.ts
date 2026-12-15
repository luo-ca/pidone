import { expect, test } from "@playwright/test";

// Uses the existing isolated e2e-server project and its production resource
// routes. Self-managed resources exercise the same role matrix as external ones.
test("project Skills matrix and Agent selection share role state", async ({ page, request }, info) => {
  await request.post("/__test/agent-resources/reset", { data: {} });
  const created = await request.post("/api/projects/P-000000000001/agent-resources/skills", { data: { name: "matrix-browser-kit", description: "Matrix browser fixture" } });
  expect(created.ok()).toBeTruthy();
  try {
    await page.goto("/projects/P-000000000001");
    await page.getByRole("button", { name: "设置", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "设置", exact: true });
    await settings.getByRole("button", { name: "全局设置", exact: true }).click();
    await settings.getByRole("tab", { name: "Skills", exact: true }).click();
    await expect(settings.locator(".ar-page-scope").filter({ hasText: "项目：" })).toContainText("项目：");
    const row = settings.locator(".ar-directory-heading").filter({ hasText: "matrix-browser-kit" });
    await expect(row.getByRole("checkbox")).toHaveCount(3);
    await row.getByRole("checkbox").nth(2).click();
    await expect(row.getByRole("checkbox").nth(2)).toBeChecked();
    await expect.poll(async () => {
      const view = await (await request.get("/api/projects/P-000000000001/agent-resources")).json();
      return view.skills.find((skill: { name: string }) => skill.name === "matrix-browser-kit")?.roles;
    }).toContain("worker");
    const headers = settings.locator(".ar-matrix-head span");
    for (let i = 0; i < 3; i++) {
      const header = await headers.nth(i + 1).boundingBox();
      const check = await row.getByRole("checkbox").nth(i).boundingBox();
      expect(header && check && Math.abs(header.x + header.width / 2 - check.x - check.width / 2)).toBeLessThan(2);
    }
    await page.screenshot({ path: info.outputPath("matrix-desktop.png") });
    await settings.getByRole("button", { name: "项目设置", exact: true }).click();
    await settings.getByRole("tab", { name: "Agent", exact: true }).click();
    await expect(settings.getByRole("button", { name: "matrix-browser-kit", exact: true })).toBeVisible();
    await settings.getByRole("button", { name: "全局设置", exact: true }).click();
    await settings.getByRole("tab", { name: "Skills", exact: true }).click();
    await expect(row.getByRole("checkbox").nth(2)).toBeChecked();
    await page.setViewportSize({ width: 360, height: 780 });
    await row.evaluate(el => el.scrollIntoView({ block: "center", inline: "nearest" }));
    for (const role of ["main", "taskLead", "worker"]) {
      const label = row.getByText(role, { exact: true });
      await expect(label).toBeInViewport({ ratio: 1 });
    }
    await expect(row.getByRole("checkbox").nth(2)).toBeInViewport({ ratio: 1 });
    expect(await settings.locator(".ar-explorer-list").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: info.outputPath("matrix-360.png") });
    const directory = await row.locator(".ar-directory-path").innerText();
    const filter = settings.getByRole("textbox", { name: "搜索全局 Skills" });
    await filter.fill("matrix-browser");
    const openPreview = row.getByRole("button", { name: "查看 matrix-browser-kit", exact: true });
    await openPreview.press("Enter");
    await expect(settings.locator(".ar-file-path")).toHaveText("SKILL.md");
    await settings.locator('summary[aria-label="Skill 详情"]').press("Enter", { timeout: 5000 });
    await expect(settings.locator(".ar-info dd").first()).toBeVisible();
    await expect(settings.locator(".ar-info dd").first()).toContainText(directory);
    await settings.getByRole("button", { name: "返回 Skill 目录", exact: true }).click();
    await expect(openPreview).toBeFocused();
    await expect(filter).toHaveValue("matrix-browser");
    await expect(row.getByRole("checkbox").nth(2)).toBeChecked();
  } finally { await request.post("/__test/agent-resources/reset", { data: {} }); }
});
