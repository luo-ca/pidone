import { expect, test as base } from "@playwright/test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import type { Runtime } from "../../src/server/runtime.js";
import type { ProjectRegistry } from "../../src/server/project-registry.js";
import type { buildServer } from "../../src/server/app.js";

const key = "journey-fake-key-never-return";
const test = base.extend<{ service: { url: string; root: string; endpoint: string; starts: string[]; calls: string[]; runtimes: Map<string, Runtime> } }>({
  service: async ({}, use) => {
    const { buildServer } = await import("../../src/server/app.js");
    const { serviceConfig } = await import("../../src/server/config.js");
    const { ServiceLogs } = await import("../../src/server/logs.js");
    const { freePort } = await import("../../src/server/preview.js");
    const { prepareServiceRoot, ProjectRegistry } = await import("../../src/server/project-registry.js");
    const { ProjectRuntimeManager } = await import("../../src/server/project-runtime.js");
    const { Runtime } = await import("../../src/server/runtime.js");
    const { tempDir } = await import("../helpers.js");
    const root = await tempDir(), pi = join(root, "pi");
    const starts: string[] = [], calls: string[] = [], runtimes = new Map<string, Runtime>();
    const upstream = createServer((req, res) => { calls.push(req.url ?? ""); res.writeHead(500).end(); });
    let registry: ProjectRegistry | undefined, app: Awaited<ReturnType<typeof buildServer>> | undefined;
    const logs = new ServiceLogs(join(root, "log-data"));
    try {
      await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
      const address = upstream.address();
      if (!address || typeof address === "string") throw new Error("No upstream port");
      await mkdir(pi);
      await logs.init(); logs.append(Buffer.from("scope journey process output\n"));
      const config = prepareServiceRoot(serviceConfig(await freePort(), join(root, "data"), pi));
      registry = new ProjectRegistry(config);
      const manager = new ProjectRuntimeManager(config, registry, (cfg, store) => {
        starts.push(cfg.projectId!);
        const runtime = new Runtime(cfg, store); runtimes.set(cfg.projectId!, runtime); return runtime;
      });
      app = await buildServer(config, manager, { logger: false, logs });
      const url = await app.listen({ host: config.host, port: config.port });
      await use({ url, root, endpoint: `http://127.0.0.1:${address.port}`, starts, calls, runtimes });
    } finally {
      await app?.close(); registry?.close(); await logs.close();
      if (upstream.listening) await new Promise<void>(resolve => { upstream.close(() => resolve()); upstream.closeAllConnections(); });
      await rm(root, { recursive: true, force: true });
    }
  },
  baseURL: async ({ service }, use) => use(service.url),
});

async function repo(root: string, name: string) {
  const { exec } = await import("../helpers.js");
  const path = join(root, name);
  await mkdir(join(path, "openspec"), { recursive: true });
  await writeFile(join(path, "openspec", "config.yaml"), "schema: spec-driven\n");
  await exec("git", ["init", "--initial-branch=main"], { cwd: path });
  await exec("git", ["add", "."], { cwd: path });
  await exec("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", "commit", "-m", "fixture"], { cwd: path });
  return path;
}

test("one service: empty home, shared library, and isolated project settings", async ({ page, request, service }, info) => {
  test.setTimeout(120_000);
  await page.context().route(/^https?:\/\//, route => new URL(route.request().url()).origin === service.url ? route.continue() : route.abort());
  await page.goto("/");
  const home = page.getByRole("dialog", { name: "全局设置", exact: true });
  await home.getByRole("button", { name: "稍后设置", exact: true }).click();
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await home.getByRole("tab", { name: "服务日志", exact: true }).click();
  await expect(home.locator(".logs-output")).toHaveText("scope journey process output\n");
  const downloading = page.waitForEvent("download");
  await home.getByRole("button", { name: "导出完整日志" }).click();
  const log = await downloading;
  expect(log.suggestedFilename()).toMatch(/^pidone-\d{8}T\d{6}Z\.log$/);
  expect(await readFile((await log.path())!, "utf8")).toBe("scope journey process output\n");
  expect(await (await request.get("/api/projects")).json()).toEqual([]);
  expect(service.starts).toEqual([]);
  await home.getByRole("tab", { name: "模型", exact: true }).click();
  await home.getByRole("textbox", { name: "API 地址", exact: true }).fill(service.endpoint);
  await home.getByLabel("API Key", { exact: true }).fill(key);
  await home.getByRole("textbox", { name: "模型 ID", exact: true }).fill("journey-model");
  await home.getByRole("button", { name: "保存为默认模型", exact: true }).click();
  await expect(home).toHaveCount(0);
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await home.getByRole("tab", { name: "Skills", exact: true }).click();
  await home.getByRole("button", { name: "新建 Skill", exact: true }).click();
  await home.getByRole("textbox", { name: "Skill 名称" }).fill("journey-kit");
  await home.getByRole("textbox", { name: "Skill 描述" }).fill("A test skill.");
  await home.getByRole("button", { name: "创建", exact: true }).click();
  await expect(home.locator(".ar-directory-name").filter({ hasText: "journey-kit" })).toBeVisible();
  for (const [language, width] of [["zh", 1280], ["zh", 360], ["en", 1280], ["en", 360]] as const) {
    if (language === "en" && width === 1280) {
      await home.getByRole("tab", { name: /语言|Language/ }).click();
      await home.getByRole("combobox", { name: /语言|Language/ }).selectOption("en");
    }
    if (language === "zh" && width === 1280) await home.getByRole("tab", { name: "语言", exact: true }).click();
    await page.setViewportSize({ width, height: 780 });
    await page.screenshot({ path: info.outputPath(`home-${language}-${width}.png`), animations: "disabled" });
  }
  expect(await (await request.get("/api/projects")).json()).toEqual([]);
  expect(service.starts).toEqual([]);
  await page.getByRole("button", { name: "Close settings", exact: true }).click();
  await page.evaluate(() => localStorage.setItem("pidone.language", "zh-CN"));
  const paths = await Promise.all([repo(service.root, "alpha"), repo(service.root, "beta")]);
  const ids: string[] = [];
  for (const path of paths) {
    const response = await request.post("/api/projects", { data: { path } });
    expect(response.status()).toBe(201); ids.push((await response.json()).id);
  }
  const [a, b] = ids as [string, string];
  await page.goto(`/projects/${a}`);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "设置", exact: true });
  await expect(settings.getByRole("tab", { name: "模型用量", exact: true })).toHaveAttribute("aria-selected", "true");
  await settings.getByRole("button", { name: "全局设置", exact: true }).click();
  await settings.getByRole("tab", { name: "模型", exact: true }).click();
  await settings.getByRole("button", { name: "编辑上下文设置" }).click();
  await settings.getByLabel("默认上下文窗口", { exact: true }).selectOption("512000");
  await settings.getByRole("button", { name: "保存上下文设置" }).click();
  await expect(settings.getByText("512K · 全局默认")).toBeVisible();
  await settings.getByRole("button", { name: /^journey-model Anthropic/ }).click();
  await expect(settings.getByLabel("API Key", { exact: true })).toHaveValue("");
  expect(await (await request.get("/api/model-settings")).text()).not.toContain(key);
  await settings.getByRole("textbox", { name: "模型 ID", exact: true }).fill("journey-model-edited");
  await settings.getByRole("button", { name: "保存模型", exact: true }).click();
  await expect(settings.getByRole("button", { name: /^journey-model-edited Anthropic/ })).toBeVisible();
  await settings.getByRole("tab", { name: "Skills", exact: true }).click();
  await settings.locator(".ar-directory-name").filter({ hasText: "journey-kit" }).click();
  await settings.getByRole("button", { name: "打开 SKILL.md", exact: true }).click();
  await settings.getByRole("button", { name: "编辑", exact: true }).click();
  await settings.getByRole("textbox", { name: "journey-kit/SKILL.md 内容" }).fill("---\nname: journey-kit\ndescription: A test skill.\n---\n\n# Updated across entries\n");
  await settings.getByRole("button", { name: "保存", exact: true }).click();
  await expect(settings.getByText("Updated across entries")).toBeVisible();
  await settings.getByRole("button", { name: "项目设置", exact: true }).click();
  await settings.getByRole("tab", { name: "Agent", exact: true }).click();
  await settings.getByRole("button", { name: "为 Worker 选择 Skills" }).click();
  const select = page.getByRole("dialog", { name: /Worker · Skills/ });
  const journeyCheckbox = select.getByRole("checkbox", { name: "Worker 选择 journey-kit" });
  await journeyCheckbox.click();
  await expect(journeyCheckbox).toBeChecked();
  await select.getByRole("button", { name: "完成" }).click();
  await settings.getByRole("button", { name: "编辑 Worker 角色指令" }).click();
  const instruction = page.getByRole("dialog", { name: /Worker · 角色指令/ });
  await instruction.getByRole("button", { name: "编辑", exact: true }).click();
  await instruction.getByRole("textbox", { name: "Worker 角色指令" }).fill("alpha-only-instruction");
  await instruction.getByRole("button", { name: "保存", exact: true }).click();
  await instruction.getByRole("button", { name: "关闭", exact: true }).click();
  const alphaRoles = await (await request.get(`/api/projects/${a}/agent-resources`)).json();
  const worker = alphaRoles.roles.find((r: { role: string }) => r.role === "worker");
  expect(worker.instruction).toBe("alpha-only-instruction");
  expect(worker.skillIds).toHaveLength(1);
  const trigger = settings.locator('[data-role="tasklead-thinking-setting"] [data-action="open-thinking"]');
  await trigger.click();
  await page.locator('[data-role="thinking-menu"] [data-level="max"]').click();
  await expect(trigger).toContainText("最高");
  expect((await (await request.get(`/api/projects/${a}/tasklead/settings`)).json()).thinkingLevel).toBe("max");
  for (const [language, width] of [["zh", 1280], ["zh", 360], ["en", 1280], ["en", 360]] as const) {
    if (language === "en" && width === 1280) {
      await settings.getByRole("button", { name: "全局设置", exact: true }).click();
      await settings.getByRole("tab", { name: "语言", exact: true }).click();
      await settings.getByRole("combobox", { name: "语言", exact: true }).selectOption("en");
      await page.getByRole("button", { name: "Project settings", exact: true }).click();
      await page.getByRole("tab", { name: "Agent", exact: true }).click();
    }
    await page.setViewportSize({ width, height: 780 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`project-${language}-${width}.png`), animations: "disabled" });
  }
  await page.evaluate(() => localStorage.setItem("pidone.language", "zh-CN"));
  const { taskFixture } = await import("../helpers.js");
  const { recordModelUsage } = await import("../../src/server/model-usage.js");
  const runtime = service.runtimes.get(a)!;
  const kept = runtime.store.insertTask(taskFixture(runtime.store, { title: "alpha export" }));
  const deleted = runtime.store.insertTask(taskFixture(runtime.store, { title: "alpha trash" }));
  runtime.store.setTaskDeleted(deleted.id, new Date().toISOString());
  recordModelUsage(runtime.store, { provider: "journey", modelId: "journey-model", api: "anthropic-messages", baseUrl: service.endpoint, sessionId: "journey", entryId: "1", executionId: "journey", taskId: null, input: 17, output: 3, cacheRead: 0, cacheWrite: 0 });
  await page.reload(); await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(settings.getByRole("list", { name: "各模型用量" })).toContainText("journey-model");
  await settings.getByRole("tab", { name: "回收站" }).click();
  await expect(settings.getByText("alpha trash")).toBeVisible();
  await settings.getByRole("tab", { name: "任务执行记录" }).click();
  await expect(settings.getByText("alpha export")).toBeVisible();
  const zipPromise = page.waitForEvent("download");
  await settings.getByRole("button", { name: "导出 ZIP" }).click();
  const download = await zipPromise;
  expect(download.suggestedFilename()).toMatch(/^pidone-tasks-\d{8}T\d{6}Z\.zip$/);
  const zip = unzipSync(await readFile((await download.path())!));
  expect([...new Set(Object.keys(zip).map(p => p.split("/")[0]))]).toEqual([kept.id]);
  expect(JSON.parse(strFromU8(zip[`${kept.id}/task.json`]!)).title).toBe("alpha export");
  for (const content of Object.values(zip)) expect(strFromU8(content)).not.toContain(key);
  await page.goto(`/projects/${b}`);
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(settings.getByText(/当前项目还没有用量记录/)).toBeVisible();
  await settings.getByRole("tab", { name: "回收站" }).click();
  await expect(settings.getByText("alpha trash")).toHaveCount(0);
  await settings.getByRole("tab", { name: "任务执行记录" }).click();
  await expect(settings.getByText("alpha export")).toHaveCount(0);
  const roles = await (await request.get(`/api/projects/${b}/agent-resources`)).json();
  expect(roles.roles.find((r: { role: string }) => r.role === "worker")).toMatchObject({ instruction: "", skillIds: [] });
  expect((await (await request.get(`/api/projects/${b}/tasklead/settings`)).json()).thinkingLevel).not.toBe("max");
  await settings.getByRole("tab", { name: "Agent", exact: true }).click();
  await expect(settings.locator('[data-role="tasklead-thinking-setting"] [data-action="open-thinking"]')).not.toContainText("最高");
  await settings.getByRole("button", { name: "全局设置", exact: true }).click();
  await settings.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(settings.getByRole("button", { name: /^journey-model-edited Anthropic/ })).toBeVisible();
  await expect(settings.getByText("512K · 全局默认")).toBeVisible();
  await settings.getByRole("tab", { name: "Skills", exact: true }).click();
  await settings.locator(".ar-directory-name").filter({ hasText: "journey-kit" }).click();
  await settings.getByRole("button", { name: "打开 SKILL.md", exact: true }).click();
  await expect(settings.getByText("Updated across entries")).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "全局设置", exact: true }).click();
  await home.getByRole("tab", { name: "模型", exact: true }).click();
  await expect(home.getByRole("button", { name: /^journey-model-edited Anthropic/ })).toBeVisible();
  await expect(home.getByText("512K · 全局默认")).toBeVisible();
  await home.getByRole("tab", { name: "Skills", exact: true }).click();
  await home.locator(".ar-directory-name").filter({ hasText: "journey-kit" }).click();
  await home.getByRole("button", { name: "打开 SKILL.md", exact: true }).click();
  await expect(home.getByText("Updated across entries")).toBeVisible();
  await home.getByRole("button", { name: "返回 Skill 目录", exact: true }).click();
  const privateReads: string[] = [];
  page.on("request", req => { if (/\/api\/projects\/[^/]+\//.test(new URL(req.url()).pathname)) privateReads.push(req.url()); });
  await home.getByRole("button", { name: "操作 Skill journey-kit", exact: true }).click();
  await page.getByRole("menuitem", { name: "删除 Skill", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: /删除 Skill「journey-kit」/ });
  await expect(confirm.getByText(/所有项目都将无法列出或使用它/)).toBeVisible();
  expect(privateReads).toEqual([]);
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  expect(service.calls).toEqual([]);
});
