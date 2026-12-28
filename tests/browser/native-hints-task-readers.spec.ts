import { expect, test } from "@playwright/test";

const project = "/projects/P-000000000001";
const api = "/api" + project;

for (const { width, locale, split } of [
  { width: 360, locale: "en", split: false },
  { width: 1440, locale: "zh-CN", split: true },
]) {
  test(`full project path hint keeps reading and pointer geometry at ${width}px`, async ({ page }) => {
    const zh = locale === "zh-CN";
    const path = `${"an-unbroken-directory-component-for-wrap-testing/".repeat(5)}search-40.txt`;
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(lang => localStorage.setItem("pidone.language", lang), locale);
    await page.route(`**${api}/project/search?*`, async route => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({ response, json: { ...data, entries: data.entries.map((entry: { name: string; path: string }) =>
        entry.name === "scroll-40.txt" ? { ...entry, path } : entry) } });
    });
    await page.route(`**${api}/project/file?*`, route => route.fulfill({ json: { text: "Controlled original file contents" } }));
    await page.goto(project);
    const nav = page.getByRole("navigation", { name: zh ? "工作区导航" : "Workspace navigation" });
    await nav.getByRole("button", { name: zh ? "项目文件" : "Project files", exact: true }).click();
    if (split) {
      await nav.getByRole("button", { name: "Chat", exact: true }).click();
      await page.getByRole("button", { name: "与项目文件并排" }).click();
      await expect(page.getByRole("textbox", { name: "输入消息" })).toBeVisible();
    }
    const treeRow = page.getByRole("button", { name: "preview-dir", exact: true });
    const hint = page.locator(".positioned-tool-hint");
    await treeRow.hover();
    await expect(hint).toHaveText("preview-dir");
    const search = page.getByRole("searchbox", { name: zh ? "搜索文件名或路径" : "Search file names or paths" });
    await search.fill("scroll-");
    const result = page.getByRole("button", { name: path, exact: true });
    await result.scrollIntoViewIfNeeded();
    const scrollport = page.locator(".project-files-results");
    const position = await scrollport.evaluate(node => node.scrollTop);
    expect(position).toBeGreaterThan(500);
    const box = await result.boundingBox();
    await result.hover();
    await expect(hint).toHaveCount(1);
    await expect(hint).toHaveText(path);
    await expect(hint).toBeInViewport({ ratio: 1 });
    await expect(hint).toHaveCSS("overflow-wrap", "anywhere");
    await expect(hint).toHaveCSS("pointer-events", "none");
    await expect(hint).toHaveCSS("animation-name", "none");
    const hit = await result.evaluate(node => {
      const box = node.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return { resultHit: hit?.closest(".project-files-result") === node, nativeHint: !!hit?.closest("[title]") };
    });
    expect(hit).toEqual({ resultHit: true, nativeHint: false });
    expect(await result.boundingBox()).toEqual(box);
    expect(await scrollport.evaluate(node => node.scrollTop)).toBe(position);
    await result.click();
    await expect(hint).toHaveCount(0);
    const heading = page.getByRole("heading", { name: path, exact: true });
    await expect(heading).toBeFocused();
    await expect(page.locator(".cm-content")).toHaveText("Controlled original file contents");
    await heading.hover();
    await expect(hint).toHaveText(path);
    await expect(heading).not.toHaveAttribute("title");
    await page.getByRole("button", { name: zh ? "返回搜索结果" : "Back to search results" }).click();
    await expect(result).toBeFocused();
    await expect(hint).toHaveCount(0);
    await expect.poll(() => scrollport.evaluate(node => node.scrollTop)).toBe(position);
  });
}
