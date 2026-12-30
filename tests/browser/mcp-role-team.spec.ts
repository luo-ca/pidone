import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Role, Task } from "../../src/shared/contracts";
import type { McpProjectGrantView, McpProjectGrantUpdate } from "../../src/shared/mcp-grants";
import type { McpServerView, McpTestResult } from "../../src/shared/mcp-servers";
import type { Runtime } from "../../src/server/runtime";
import type { ExecutionTeamSelection, TaskMcpTeamView } from "../../src/shared/execution-presets";

const nativeServer = fileURLToPath(new URL("../fixtures/mcp-native/server.mjs", import.meta.url));
const matrixServer = fileURLToPath(new URL("./fixtures/team-mcp-server.mjs", import.meta.url));
const program = realpathSync.native(process.execPath);
const test = base.extend<{ service: { url: string; id: string; sessionId: string; record: string; runtime: Runtime } }>({
  service: async ({}, use) => {
    const { buildServer } = await import("../../src/server/app.js");
    const { serviceConfig } = await import("../../src/server/config.js");
    const { prepareServiceRoot, ProjectRegistry } = await import("../../src/server/project-registry.js");
    const { ProjectRuntimeManager } = await import("../../src/server/project-runtime.js");
    const { Runtime } = await import("../../src/server/runtime.js");
    const { AgentFactory } = await import("../../src/server/agents.js");
    const { freePort } = await import("../../src/server/preview.js");
    const { tempDir, gitProject } = await import("../helpers.js");
    const { controlledFactory } = await import("../fakes.js");
    const root = await tempDir(), repo = await gitProject(), record = join(root, "mcp.jsonl");
    let registry: InstanceType<typeof ProjectRegistry> | undefined;
    let app: Awaited<ReturnType<typeof buildServer>> | undefined;
    try {
      const config = prepareServiceRoot(serviceConfig(await freePort(), join(root, "data"), join(root, "pi")));
      registry = new ProjectRegistry(config);
      const projects = new ProjectRuntimeManager(config, registry, (cfg, store) => {
        const { factory } = controlledFactory(cfg, store, async () => "Controlled actor finished.");
        factory.resolveModel = new AgentFactory(cfg, store).resolveModel.bind(factory);
        return new Runtime(cfg, store, factory);
      });
      app = await buildServer(config, projects, { logger: false });
      const { id } = await projects.add(repo);
      const runtime = await projects.start(id);
      const model = { protocol: "anthropic" as const, modelId: "browser-mcp-fixture", baseUrl: "http://127.0.0.1:9", apiKey: "local-synthetic-key", expectedRevision: 0 };
      runtime.factory.modelSettingsStore.save(model);
      await use({ url: await app.listen({ host: config.host, port: config.port }), id, sessionId: runtime.store.sessions()[0]!.id, record, runtime });
    } finally {
      try { await app?.close(); }
      finally { registry?.close(); await Promise.all([root, repo].map(path => rm(path, { recursive: true, force: true }))); }
    }
  },
  baseURL: async ({ service }, use) => use(service.url),
});

const button = (within: Locator | Page, name: string) => within.getByRole("button", { name, exact: true });
const check = (within: Locator, name: string) => within.getByRole("checkbox", { name, exact: true });
const grantPath = (id: string) => `/api/projects/${id}/agent-resources/mcp-grants`;
const list = async (request: APIRequestContext, id: string) => (await request.get(grantPath(id))).json() as Promise<McpProjectGrantView>;
const scopeFor = (server: McpServerView, toolNames: string[]) => ({ serverId: server.id, connectionVersion: server.connectionVersion, toolNames });
const changesFor = (role: Role, version: number, server: McpServerView, ...names: string[]): McpProjectGrantUpdate["roles"][number] => ({ role, expectedVersion: version,
  changes: [{ action: "set", ...scopeFor(server, names), expectedServerVersion: server.version, inventoryVersion: server.inventory!.version }] });
async function update(request: APIRequestContext, id: string, ...roles: McpProjectGrantUpdate["roles"]) {
  const response = await request.put(grantPath(id), { data: { roles } });
  expect(response.ok(), await response.text()).toBe(true);
}
async function createServer(request: APIRequestContext, record: string, name: string, args = [nativeServer, "stdio", record]) {
  const response = await request.post("/api/mcp", { data: { name, command: program, args } });
  expect(response.status(), await response.text()).toBe(201);
  return response.json() as Promise<McpServerView>;
}
async function testServer(request: APIRequestContext, record: string, name: string, args?: string[]) {
  const row = await createServer(request, record, name, args), path = `/api/mcp/${row.id}`;
  const { testId } = await (await request.post(`${path}/test/preview`, { data: { expectedVersion: row.version } })).json();
  const response = await request.post(`${path}/test/confirm`, { data: { testId, expectedVersion: row.version, confirmed: true } });
  expect((await response.json() as McpTestResult).result.status).toBe("success");
  return (await request.get(path)).json() as Promise<McpServerView>;
}
const calls = (record: string) => existsSync(record) ? readFileSync(record, "utf8").trim().split("\n").map(line => JSON.parse(line).event) : [];
const handshake = ["start", "initialize", "notifications/initialized", "tools/list"];
const noOverflow = (dialog: Locator) => expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

const names = {
  en: { settings: "Settings", choose: (role: string) => `Select MCP for ${role}`, save: "Save role grants", cancel: "Cancel", search: "Search servers or tools",
    server: (name: string) => `Select current tools for ${name}`, tool: (name: string) => `Select tool ${name}`, back: "Back to server list", servers: "MCP servers", details: "Server details",
    workspace: "Workspace navigation", view: "View proposal", adjust: "Adjust team for this task", create: "Create and run", approval: "Require human review before merge", preset: /Execution preset:/,
    teamBack: "Back to proposal, keep this selection", team: "MCP tools for this task", backChat: "Back to chat", toggle: (role: string, name: string) => `${role}: select ${name}`,
    expand: (name: string) => `Expand ${name}`, collapse: (name: string) => `Collapse ${name}`, bulk: (role: string, name: string) => `${role}: select granted tools on ${name}` },
  "zh-CN": { settings: "设置", choose: (role: string) => `为 ${role} 选择 MCP`, save: "保存角色授权", cancel: "取消", search: "搜索服务器或工具",
    server: (name: string) => `选择 ${name} 的当前工具`, tool: (name: string) => `选择工具 ${name}`, back: "返回服务器列表", servers: "MCP 服务器", details: "服务器详情",
    workspace: "工作区导航", view: "查看提案", adjust: "调整本次执行团队", create: "创建并执行", approval: "合并前需要人工验收", preset: /执行方案：/,
    teamBack: "返回提案，保留本次选择", team: "本次任务的 MCP 工具", backChat: "返回聊天", toggle: (role: string, name: string) => `${role}：选择 ${name}`,
    expand: (name: string) => `展开 ${name}`, collapse: (name: string) => `收起 ${name}`, bulk: (role: string, name: string) => `${role}：选择 ${name} 的已授权工具` },
};
async function enter(page: Page, id: string, sessionId: string, locale: keyof typeof names, width: number) {
  await page.addInitScript(({ id, sessionId, locale }) => {
    localStorage.setItem("pidone.language", locale);
    localStorage.setItem(`pidone-ui:${id}`, JSON.stringify({ version: 0, state: { sessionId } }));
  }, { id, sessionId, locale });
  await page.setViewportSize({ width, height: 770 });
  await page.goto(`/projects/${id}`);
}
async function openAgent(page: Page, n: typeof names.en) {
  await button(page, n.settings).click();
  const dialog = page.getByRole("dialog", { name: n.settings, exact: true });
  await dialog.getByRole("tab", { name: "Agent", exact: true }).click();
  return dialog;
}

const contexts = [["en", 1280], ["en", 360], ["zh-CN", 1280], ["zh-CN", 360]] as const;
for (const [locale, width] of contexts) {
  test(`B v1 role picker: ${locale} ${width}px drafts, exact grants and focus`, async ({ page, request, service }, info) => {
    const n = names[locale], narrow = width === 360;
    const name = `hub-10-${"long-server-name-".repeat(3)}`;
    for (let i = 0; i < 8; i++) await createServer(request, service.record, `hub-${String(i).padStart(2, "0")}-other`);
    const tested = await testServer(request, service.record, name);
    const disabled = await testServer(request, service.record, "paused-hub");
    expect((await request.post(`/api/mcp/${disabled.id}/enabled`, { data: { expectedVersion: disabled.version, enabled: false } })).ok()).toBe(true);
    for (let i = 8; i < 16; i++) await createServer(request, service.record, `hub-${String(i).padStart(2, "0")}-other`);
    const before = calls(service.record);
    expect(before.filter(event => event !== "exit")).toEqual([...handshake, ...handshake]);
    const writes: McpProjectGrantUpdate[] = [];
    page.on("request", req => { if (req.method() === "PUT" && req.url().endsWith(grantPath(service.id))) writes.push(req.postDataJSON()); });
    await enter(page, service.id, service.sessionId, locale, width);
    const settings = await openAgent(page, n);
    const worker = button(settings, n.choose("Worker"));
    await worker.scrollIntoViewIfNeeded();
    await expect(worker).toBeInViewport({ ratio: 1 });
    await worker.hover();
    await expect(worker).toHaveText("");
    await expect(settings.locator('.positioned-tool-hint[data-hover-tip-mode="pointer"]')).toHaveText(n.choose("Worker"));
    await worker.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(worker).toBeFocused();
    await expect(worker).toHaveCSS("outline-width", "2px");
    await expect(settings.locator('.positioned-tool-hint[data-hover-tip-mode="keyboard"]')).toHaveText(n.choose("Worker"));
    expect((await worker.boundingBox())!.height).toBeGreaterThanOrEqual(narrow ? 40 : 36);
    await worker.press("Enter");
    const picker = page.getByRole("dialog", { name: "Worker · MCP" });
    const search = picker.getByRole("searchbox", { name: n.search });
    const serverList = picker.getByRole("list", { name: n.servers });
    const detail = picker.getByRole("region", { name: n.details });
    await expect(search).toBeFocused();
    const paused = check(serverList, n.server("paused-hub"));
    await expect(paused).toBeDisabled();
    await expect(check(serverList, n.server("hub-00-other"))).toBeDisabled();
    const tip = picker.locator(".positioned-tool-hint");
    const pausedLabel = paused.locator("xpath=..");
    // Disabled controls leave the original label hit area available for information only.
    await pausedLabel.scrollIntoViewIfNeeded();
    await pausedLabel.hover({ position: { x: 3, y: 3 } });
    await expect(tip).toHaveText(n.server("paused-hub"));
    await expect(pausedLabel).not.toHaveAttribute("title");
    await expect(paused).not.toBeChecked();
    await search.fill("hub-");
    const row = button(serverList, name), serverCheck = check(serverList, n.server(name));
    await row.scrollIntoViewIfNeeded();
    const top = await serverList.evaluate(el => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await row.hover();
    await expect(tip).toHaveText(name);
    await expect(row).not.toHaveAttribute("title");
    await serverCheck.hover();
    await expect(tip).toHaveText(n.server(name));
    await expect(serverCheck).not.toHaveAttribute("title");
    await serverCheck.press("Space");
    await expect(serverCheck).toBeChecked();
    await expect(serverList).toBeVisible();
    await row.press("Enter");
    await expect(detail.getByRole("heading", { name })).toBeVisible();
    if (narrow) {
      await expect(button(detail, n.back)).toBeFocused();
      await expect(serverList).toBeHidden();
    } else {
      const [left, right] = await Promise.all([serverList.boundingBox(), detail.boundingBox()]);
      expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
      await expect(row).toBeFocused();
    }
    await check(detail, n.tool("fixture_write")).press("Space");
    await expect(check(detail, n.tool("fixture_write"))).not.toBeChecked();
    await noOverflow(picker);
    await page.screenshot({ path: info.outputPath("mcp-role-worker-detail.png"), animations: "disabled" });
    if (narrow) {
      await page.keyboard.press("Escape");
      await expect(row).toBeFocused();
      await expect(search).toHaveValue("hub-");
      expect(await serverList.evaluate(el => el.scrollTop)).toBe(top);
    }
    await expect(serverCheck).toHaveJSProperty("indeterminate", true);
    await search.fill("not-a-match");
    await expect(serverList).toBeHidden();
    await search.fill("HUB-10");
    await expect(serverCheck).toHaveJSProperty("indeterminate", true);
    await page.screenshot({ path: info.outputPath("mcp-role-worker-selection.png"), animations: "disabled" });
    expect(writes).toHaveLength(0);
    const authResult = locale === "en" ? "MCP grants saved for Worker." : "Worker 的 MCP 授权已保存。";
    const toast = page.locator(".settings-toast"), announcer = page.locator("[data-toast-announcer]");
    await button(picker, n.save).press("Enter");
    await expect(picker).toHaveCount(0);
    await expect(worker).toBeFocused();
    await expect(settings.locator("[data-toast-announcer]")).toHaveText(authResult);
    await expect(announcer).toHaveCount(1);
    await expect(toast).toHaveText(authResult);
    expect(writes).toEqual([{ roles: [changesFor("worker", 1, tested, "fixture_read", "fixture_echo")] }]);
    await worker.click();
    await expect(picker.locator("[data-toast-announcer]")).toBeEmpty();
    await expect(announcer).toHaveCount(1);
    await expect(toast).toHaveText(authResult);
    await expect(check(serverList, n.server(name))).toHaveJSProperty("indeterminate", true);
    await check(serverList, n.server(name)).check();
    await button(picker, n.cancel).press("Enter");
    await expect(picker).toHaveCount(0);
    expect(writes).toHaveLength(1);

    for (const [role, tool] of [["Main", "fixture_write"], ["TaskLead", "fixture_read"]] as const) {
      await button(settings, n.choose(role)).click();
      const other = page.getByRole("dialog", { name: `${role} · MCP` });
      const collection = other.getByRole("list", { name: n.servers });
      await expect(check(collection, n.server(name))).not.toBeChecked();
      await button(collection, name).click();
      await check(other.getByRole("region", { name: n.details }), n.tool(tool)).check();
      await button(other, n.save).click();
      await expect(other).toHaveCount(0);
    }
    const saved = await list(request, service.id);
    expect(saved.roles).toMatchObject({ main: { assignments: [scopeFor(tested, ["fixture_write"])] }, taskLead: { assignments: [scopeFor(tested, ["fixture_read"])] }, worker: { assignments: [scopeFor(tested, ["fixture_read", "fixture_echo"])] } });
    expect(writes).toHaveLength(3);
    expect(calls(service.record)).toEqual(before);
    await page.screenshot({ path: info.outputPath("mcp-role-project-agent.png"), animations: "disabled" });
  });
}

test("keeps the role draft on a real version conflict and can remove an unavailable reference", async ({ page, request, service }) => {
  const n = names.en, tested = await testServer(request, service.record, "local-ledger");
  await enter(page, service.id, service.sessionId, "en", 1280);
  const settings = await openAgent(page, n), choose = button(settings, n.choose("Worker"));
  await choose.click();
  const picker = page.getByRole("dialog", { name: "Worker · MCP" });
  const search = picker.getByRole("searchbox", { name: n.search });
  await search.fill(tested.name);
  const read = check(picker, n.tool("fixture_read")), write = check(picker, n.tool("fixture_write"));
  await read.check();
  const held = gate(), release = gate();
  let paused = false;
  // Allow the concurrent PUT to win, then let the real stale browser PUT reach production.
  await page.route(`**${grantPath(service.id)}`, async route => {
    if (route.request().method() === "PUT" && !paused) { paused = true; held.resolve(); await release.promise; }
    await route.continue();
  });
  const response = page.waitForResponse(res => res.request().method() === "PUT" && res.url().endsWith(grantPath(service.id)));
  await button(picker, n.save).click();
  await held.promise;
  try { await update(request, service.id, changesFor("worker", 1, tested, "fixture_write")); }
  finally { release.resolve(); }
  expect(await (await response).json()).toMatchObject({ code: "MCP_GRANT_VERSION_CONFLICT" });
  await expect(picker.getByRole("alert")).toContainText("Your draft is still here");
  await expect(read).toBeChecked();
  await expect(write).not.toBeChecked();
  await expect(button(picker, n.save)).toBeDisabled();
  await button(picker, "Reload").click();
  await expect(picker.getByText("Currently saved: fixture_write")).toBeVisible();
  await expect(search).toHaveValue(tested.name);
  await expect(read).toBeChecked();
  await button(picker, n.save).click();
  await expect(picker).toHaveCount(0);
  expect((await list(request, service.id)).roles.worker.assignments).toMatchObject([scopeFor(tested, ["fixture_read"])]);
  expect((await request.post(`/api/mcp/${tested.id}/delete`, { data: { expectedVersion: tested.version } })).status()).toBe(204);
  await expect(button(settings, `${tested.id} Unavailable`)).toBeVisible(); // Live invalidation; no page reload.
  await button(settings, `${tested.id} Unavailable`).click();
  await expect(picker.getByText("This server was deleted. You can remove the old grant.")).toBeVisible();
  await button(picker, `Remove old grant for ${tested.id}`).click();
  await button(picker, n.save).click();
  await expect(picker).toHaveCount(0);
  await expect(choose).toBeFocused();
  expect((await list(request, service.id)).roles.worker.assignments).toEqual([]);
  expect(calls(service.record).filter(event => event !== "exit")).toEqual(handshake);
});

test("Agent summarizes unequal saved grants and excludes tools removed from the current inventory", async ({ page, request, service }, info) => {
  const n = names.en;
  const reference = await testServer(request, service.record, "reference-index-for-component-accessibility-and-design");
  const notes = await testServer(request, service.record, "project-notes");
  const layout = await testServer(request, service.record, "layout-catalog");
  const help = await testServer(request, service.record, "workspace-help");
  const servers = [reference, notes, layout, help];
  const workerChanges = servers.flatMap(server => changesFor("worker", 1, server, "fixture_read", "fixture_echo").changes);
  await update(request, service.id, { role: "worker", expectedVersion: 1, changes: workerChanges }, changesFor("taskLead", 1, notes, "fixture_read"));
  // Simulate a later test returning a smaller inventory on the same connection;
  // the actual grant view filters obsolete names before the UI renders counts.
  service.runtime.config.mcpTests!.library.finishTest(reference.id, reference.version, {
    status: "success", tools: [{ name: "fixture_read" }, { name: "fixture_write" }],
  });
  expect((await list(request, service.id)).roles.worker.assignments).toContainEqual(expect.objectContaining({
    serverId: reference.id, status: "available", toolNames: ["fixture_read"], unavailableToolCount: 1,
  }));
  expect((await request.post(`/api/mcp/${help.id}/enabled`, { data: { expectedVersion: help.version, enabled: false } })).ok()).toBe(true);
  await enter(page, service.id, service.sessionId, "en", 1280);
  const settings = await openAgent(page, n);
  const main = settings.getByRole("region", { name: "Main", exact: true });
  const taskLead = settings.getByRole("region", { name: "TaskLead", exact: true });
  const worker = settings.getByRole("region", { name: "Worker", exact: true });
  await expect(main.getByText("Not assigned", { exact: true })).toBeVisible();
  await expect(taskLead.getByText("1 server", { exact: true })).toBeVisible();
  await expect(worker.getByText("4 servers", { exact: true })).toBeVisible();
  const longRow = button(worker, `${reference.name} 1 / 2`);
  await expect(longRow).toHaveAccessibleDescription("Unavailable saved tools: 1");
  await expect(button(worker, `${notes.name} 2 / 3`)).toBeVisible();
  await expect(button(worker, `${layout.name} 2 / 3`)).toBeVisible();
  const disabled = button(worker, `${help.name} Unavailable`);
  await disabled.scrollIntoViewIfNeeded();
  await expect(disabled).toBeInViewport({ ratio: 1 });
  await longRow.scrollIntoViewIfNeeded();
  await expect(longRow).toBeInViewport({ ratio: 1 });
  await longRow.hover();
  await expect(settings.locator(".positioned-tool-hint")).toContainText(reference.name);
  await page.mouse.move(0, 0);
  const rows = await settings.locator('[data-field="instructions"]').evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().top));
  expect(rows).toEqual([rows[0], rows[0], rows[0]]);
  await page.screenshot({ path: info.outputPath("agent-multiple-mcp.png") });
  await longRow.press("Enter");
  const picker = page.getByRole("dialog", { name: "Worker · MCP" });
  await expect(picker.getByText("Unavailable saved tools: 1", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(longRow).toBeFocused();
  await expect(longRow).toBeInViewport({ ratio: 1 });
  // A confirmed change from another client can retire the entry after focus returns.
  await update(request, service.id, { role: "worker", expectedVersion: 2,
    changes: [{ action: "remove", serverId: reference.id }] });
  await expect(longRow).toHaveCount(0);
  const selector = button(worker, n.choose("Worker"));
  await expect(selector).toBeFocused();
  await expect(selector).toBeInViewport({ ratio: 1 });
  await expect(worker.getByText("3 servers", { exact: true })).toBeVisible();
  await expect(taskLead.getByText("1 server", { exact: true })).toBeVisible();
});

async function publish(runtime: Runtime, sessionId: string, title: string) {
  const { reviewedProposalFixture } = await import("../helpers.js");
  return reviewedProposalFixture(runtime, sessionId, { title, goal: "Review the file and tool access.", criteria: ["Verify the implementation"] });
}
async function openProposal(page: Page, n: typeof names.en, id: string, title: string) {
  await button(page.getByRole("navigation", { name: n.workspace }), "Chat").click();
  const entry = button(page.locator(`[data-proposal-id="${id}"]`), n.view);
  await entry.click();
  return { entry, dialog: page.getByRole("dialog", { name: title, exact: true }) };
}
const confirmPath = (id: string, sessionId: string) => `/api/projects/${id}/sessions/${sessionId}/confirm`;
const confirm = (page: Page, path: string, create: Locator) => Promise.all([
  page.waitForResponse(res => res.request().method() === "POST" && res.url().endsWith(path)), create.click(),
]).then(([res]) => res);

for (const [locale, width] of contexts) {
  test(`Matrix v1 proposal MCP: ${locale} ${width}px independent limit survives presets, back and confirmation`, async ({ page, request, service }, info) => {
    const n = names[locale];
    const tested = await testServer(request, service.record, "team-mcp-ledger");
    await update(request, service.id, changesFor("taskLead", 1, tested, "fixture_read", "fixture_echo"), changesFor("worker", 1, tested, "fixture_read", "fixture_write"));
    const title = "Review task MCP scope";
    const { proposalId } = await publish(service.runtime, service.sessionId, title);
    const path = confirmPath(service.id, service.sessionId);
    await enter(page, service.id, service.sessionId, locale, width);
    const { dialog, entry } = await openProposal(page, n, proposalId, title);
    const tune = button(dialog, n.adjust), create = button(dialog, n.create);
    await expect(create).toBeEnabled();
    await check(dialog, n.approval).check();
    await tune.click();
    const editor = dialog.locator(".ep-editor");
    const team = editor.getByRole("region", { name: n.team });
    const server = button(team, n.expand(tested.name));
    await server.click();
    const bulk = (role: string) => check(team, n.bulk(role, tested.name));
    const read = check(team, n.toggle("TaskLead", "fixture_read")), write = check(team, n.toggle("Worker", "fixture_write"));
    await expect(read).toBeChecked();
    await expect(check(team, n.toggle("Worker", "fixture_echo"))).toHaveCount(0);
    await expect(check(team, n.toggle("TaskLead", "fixture_write"))).toHaveCount(0);
    await write.press("Space");
    await expect(write).not.toBeChecked();
    await expect(read).toBeChecked();
    await noOverflow(dialog);
    await page.screenshot({ path: info.outputPath("mcp-task-team-tools.png"), animations: "disabled" });
    await expect(bulk("Worker")).toHaveJSProperty("indeterminate", true);
    // Explicitly reduce Worker to zero, then save and use a personal model-only preset.
    await bulk("Worker").check();
    await bulk("Worker").uncheck();
    await button(editor, n.teamBack).click();
    await expect(tune).toBeFocused();
    await button(dialog, locale === "en" ? "Save as execution preset" : "另存为执行方案").click();
    const form = dialog.locator(".ep-form");
    await form.getByRole("textbox").fill("MCP-free personal preset");
    await form.getByRole("checkbox", { name: locale === "en" ? /Save models only/ : /只保存模型/ }).check();
    const presetPath = `/api/projects/${service.id}/execution-presets`;
    const presetSave = page.waitForResponse(res => res.request().method() === "POST" && res.url().endsWith(presetPath));
    await button(form, locale === "en" ? "Save and use for this task" : "保存并用于本次").click();
    const preset = await presetSave;
    expect(preset.status(), await preset.text()).toBe(201);
    expect(preset.request().postDataJSON()).not.toHaveProperty("mcp");
    expect(await preset.json()).not.toHaveProperty("mcp");
    const trigger = dialog.getByRole("button", { name: n.preset });
    await trigger.click();
    await dialog.locator(".ep-plan-choice").filter({ hasText: locale === "en" ? "Default configuration" : "默认配置" }).click();
    await button(dialog, n.backChat).click();
    await expect(entry).toBeFocused();
    await entry.click();
    await expect(check(dialog, n.approval)).toBeChecked();
    await tune.click();
    await expect(bulk("Worker")).not.toBeChecked();
    await expect(bulk("TaskLead")).toBeChecked();
    await button(editor, n.teamBack).click();
    expect((await list(request, service.id)).roles.worker.assignments).toMatchObject([scopeFor(tested, ["fixture_read", "fixture_write"])]);
    // MCP tools are not executed by reviewing, adjusting, or switching presets.
    expect(calls(service.record).filter(event => event !== "exit")).toEqual(handshake);
    const response = await confirm(page, path, create);
    expect(response.status(), await response.text()).toBe(202);
    const expected = { taskLead: [scopeFor(tested, ["fixture_read", "fixture_echo"])], worker: [] };
    expect(response.request().postDataJSON()).toMatchObject({ proposalId, approval: "human", team: { mcp: expected } });
    const task = await response.json() as Task;
    expect(service.runtime.store.taskExecutionTeam(task.id)?.mcp).toEqual(expected);
    expect(calls(service.record).filter(event => event !== "exit")).toEqual(handshake);
  });
}

test("newly granted tools stay off the proposal, but reviewed choices can be restored and confirmed", async ({ page, request, service }) => {
  const n = names.en, tested = await testServer(request, service.record, "changed-ledger");
  await update(request, service.id, changesFor("taskLead", 1, tested, "fixture_read"), changesFor("worker", 1, tested, "fixture_read"));
  const title = "Fixed review ceiling";
  const { proposalId } = await publish(service.runtime, service.sessionId, title);
  await update(request, service.id, changesFor("worker", 2, tested, "fixture_read", "fixture_echo"));
  await enter(page, service.id, service.sessionId, "en", 1280);
  const { dialog } = await openProposal(page, n, proposalId, title);
  await button(dialog, n.adjust).click();
  const team = dialog.getByRole("region", { name: n.team });
  await button(team, n.expand(tested.name)).click();
  const read = check(team, n.toggle("Worker", "fixture_read"));
  const restore = button(team, "Restore available tools from this proposal");
  await expect(read).toBeChecked();
  await read.uncheck();
  await restore.click();
  await expect(read).toBeChecked();
  await expect(team.getByText("fixture_echo", { exact: true })).toHaveCount(0);
  await expect(check(team, n.toggle("TaskLead", "fixture_read"))).toBeChecked();

  const path = confirmPath(service.id, service.sessionId), create = button(dialog, n.create);
  const held = gate(), release = gate();
  await page.route(`**${path}`, async route => { held.resolve(); await release.promise; await route.continue(); }, { times: 1 });
  const browserRequest = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith(path));
  const pending = confirm(page, path, create);
  await held.promise;
  try {
    const body = (await browserRequest).postDataJSON();
    body.team.mcp.worker = [scopeFor(tested, ["fixture_read", "fixture_echo"])];
    const injected = await request.post(path, { data: body });
    expect(injected.status()).toBe(409);
    expect(await injected.json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", issues: [
      { role: "worker", serverId: tested.id, code: "not-reviewed", toolNames: ["fixture_echo"] },
    ] });
  } finally { release.resolve(); }
  const accepted = await pending;
  expect(accepted.status(), await accepted.text()).toBe(202);
  const expected = { taskLead: [scopeFor(tested, ["fixture_read"])], worker: [scopeFor(tested, ["fixture_read"])] };
  expect(accepted.request().postDataJSON()).toMatchObject({ proposalId, team: { mcp: expected } });
  expect(service.runtime.store.taskMcpTeam((await accepted.json() as Task).id).mcp).toEqual(expected);
});

test("a revoke during proposal confirmation only blocks the revoked selection", async ({ page, request, service }, info) => {
  const n = names.en, tested = await testServer(request, service.record, "changed-ledger");
  await update(request, service.id, changesFor("taskLead", 1, tested, "fixture_read"), changesFor("worker", 1, tested, "fixture_read", "fixture_write"));
  const title = "Review after revocation";
  const { proposalId } = await publish(service.runtime, service.sessionId, title);
  await enter(page, service.id, service.sessionId, "en", 390);
  const { dialog } = await openProposal(page, n, proposalId, title);
  const path = confirmPath(service.id, service.sessionId), create = button(dialog, n.create);
  const held = gate(), release = gate();
  await page.route(`**${path}`, async route => { held.resolve(); await release.promise; await route.continue(); }, { times: 1 });
  const editor = dialog.locator(".ep-editor"), team = editor.getByRole("region", { name: n.team });
  const revoked = check(team, n.toggle("Worker", "fixture_write"));
  await button(dialog, n.adjust).click();
  await button(team, n.expand(tested.name)).click();
  await expect(revoked).toBeChecked();
  await expect(create).toBeEnabled();
  await revoked.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("proposal-before-revocation.png"), animations: "disabled" });
  await button(team, "Collapse changed-ledger").click();
  await button(editor, n.teamBack).click();
  const pending = confirm(page, path, create);
  await held.promise;
  try { await update(request, service.id, changesFor("worker", 2, tested, "fixture_read", "fixture_echo")); }
  finally { release.resolve(); }
  const rejected = await pending;
  expect(rejected.status()).toBe(409);
  expect(await rejected.json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", issues: [
    { role: "worker", serverId: tested.id, code: "not-authorized", toolNames: ["fixture_write"] },
  ] });
  expect(service.runtime.store.listTasks()).toHaveLength(0);
  expect(service.runtime.store.session(service.sessionId).pendingProposal?.id).toBe(proposalId);
  await expect(editor.getByRole("alert")).toContainText("Worker: changed-ledger / fixture_write (Not granted in this project)");
  await expect(revoked).toBeChecked();
  await expect(revoked).toHaveAttribute("aria-invalid", "true");
  await expect(create).toBeDisabled();
  await expect(team.getByText("fixture_echo", { exact: true })).toHaveCount(0);
  await noOverflow(dialog);
  await revoked.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("proposal-revoked-selection.png"), animations: "disabled" });
  await revoked.press("Space"); // The unavailable checkbox is removed from the row when unchecked.
  await expect(check(team, n.toggle("TaskLead", "fixture_read"))).toBeChecked();
  await expect(check(team, n.toggle("Worker", "fixture_read"))).toBeChecked();
  await expect(revoked).toHaveCount(0);
  await expect(editor.getByRole("alert")).toHaveCount(0);
  const accepted = await confirm(page, path, create);
  expect(accepted.status(), await accepted.text()).toBe(202);
  const expected = { taskLead: [scopeFor(tested, ["fixture_read"])], worker: [scopeFor(tested, ["fixture_read"])] };
  expect(accepted.request().postDataJSON()).toMatchObject({ proposalId, team: { mcp: expected } });
  expect(service.runtime.store.taskMcpTeam((await accepted.json() as Task).id).mcp).toEqual(expected);
});

const matrixWords = {
  en: { search: "Search Skills, servers or tools", only: "Only selected", open: "Execution preset", adjust: "Adjust team for this task", back: "Back to presets, keep this selection",
    plan: "Models and Skills", applyPlan: "Apply to this task", applyOnlyPlan: "Apply only Models and Skills to this task", applyMcp: "Apply only MCP to this task", team: "Team",
    legacy: "MCP has never been saved for this task. It has no access by default.", empty: "Neither role has MCP grants", changes: "Changes to apply", saveAs: "Save as execution preset", save: "Save execution preset", reopen: "Switch execution preset" },
  "zh-CN": { search: "搜索 Skills、服务器或工具", only: "只看已选", open: "执行方案", adjust: "调整本次执行团队", back: "返回方案列表，保留选择",
    plan: "模型与 Skills", applyPlan: "应用到本任务", applyOnlyPlan: "仅应用 模型与 Skills 到本任务", applyMcp: "仅应用 MCP 到本任务", team: "团队",
    legacy: "此任务未保存过 MCP，默认无权限。", empty: "本项目尚未向这两个角色授权 MCP 工具", changes: "待应用变化", saveAs: "另存为执行方案", save: "保存执行方案", reopen: "切换执行方案" },
};
const screenshotTool = "browser_take_screenshot", snapshotTool = "page_snapshot", skillName = "web-testing";
const grantableTools = [screenshotTool, snapshotTool, ...Array.from({ length: 24 }, (_, index) => `fixture_capability_with_a_long_name_${index}`)];
async function matrixSetup(request: APIRequestContext, service: { id: string; record: string; runtime: Runtime }) {
  const server = await testServer(request, service.record, "capture-tools", [matrixServer, service.record]);
  const skill = await service.runtime.factory.resources.createSkill({ name: skillName, description: "浏览器测试 / Browser testing" });
  await update(request, service.id, changesFor("taskLead", 1, server, snapshotTool), changesFor("worker", 1, server, ...grantableTools));
  return { server, skill };
}
const savedMcp = async (request: APIRequestContext, path: string) => {
  const response = await request.get(path);
  expect(response.ok(), await response.text()).toBe(true);
  return response.json() as Promise<TaskMcpTeamView>;
};
const savedModelTeam = async (request: APIRequestContext, path: string) => {
  const response = await request.get(path);
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json() as { team: ExecutionTeamSelection | null }).team;
};
function observeWrite(page: Page, path: string, submit: Locator) {
  return Promise.all([page.waitForResponse(res => res.request().method() === "POST" && res.url().endsWith(path)), submit.click()]).then(([response]) => response);
}
async function openTaskMatrix(page: Page, id: string, taskId: string, locale: keyof typeof names) {
  await page.goto(`/projects/${id}?task=${taskId}`);
  const sheet = page.locator(".task-details-sheet");
  await sheet.getByRole("tab", { name: matrixWords[locale].team, exact: true }).click();
  const trigger = button(sheet, matrixWords[locale].reopen);
  await trigger.click();
  return { sheet, trigger, picker: page.locator("dialog.ep-task-picker") };
}

test("Chinese proposal: search both groups and change only Worker before one real confirmation", async ({ page, request, service }, info) => {
  const { server, skill } = await matrixSetup(request, service);
  const { proposalId } = await publish(service.runtime, service.sessionId, "浏览器回归提案");
  const n = names["zh-CN"], w = matrixWords["zh-CN"];
  await enter(page, service.id, service.sessionId, "zh-CN", 390);
  const { dialog, entry } = await openProposal(page, n, proposalId, "浏览器回归提案");
  await button(dialog, n.adjust).click();
  const editor = dialog.locator(".ep-editor"), search = editor.getByRole("searchbox", { name: w.search });
  const workerSkill = check(editor, `Worker：${skillName}`), leadSkill = check(editor, `TaskLead：${skillName}`);
  const workerShot = check(editor, n.toggle("Worker", screenshotTool));
  await search.fill("浏览器");
  await expect(workerShot).toBeChecked();
  await expect(check(editor, n.toggle("TaskLead", screenshotTool))).toHaveCount(0);
  await expect(check(editor, n.toggle("Worker", snapshotTool))).toHaveCount(0);
  await expect(check(editor, n.bulk("Worker", server.name))).toHaveCount(0);
  await expect(leadSkill).not.toBeChecked();
  await workerSkill.press("Space");
  await workerShot.uncheck();
  await check(editor, w.only).check();
  await expect(workerShot).toHaveCount(0);
  await expect(workerSkill).toBeChecked();
  await noOverflow(dialog);
  await page.screenshot({ path: info.outputPath("proposal-matrix-zh-390.png"), animations: "disabled" });
  await button(editor, n.teamBack).click();
  await expect(button(dialog, n.adjust)).toBeFocused();
  await button(dialog, n.backChat).click();
  await expect(entry).toBeFocused();
  await entry.click();
  await button(dialog, n.adjust).click();
  await expect(search).toHaveValue("浏览器");
  await expect(check(editor, w.only)).toBeChecked();
  await search.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.press("Escape");
  await expect(check(editor, w.only)).not.toBeChecked();
  await search.press("Escape");
  await expect(button(dialog, n.adjust)).toBeFocused();
  const response = await confirm(page, confirmPath(service.id, service.sessionId), button(dialog, n.create));
  expect(response.status(), await response.text()).toBe(202);
  const task = await response.json() as Task;
  expect(service.runtime.store.taskExecutionSelection(task.id)).toMatchObject({ taskLead: { skillIds: [] }, worker: { skillIds: [skill.id] } });
  expect(service.runtime.store.taskMcpTeam(task.id).mcp).toEqual({ taskLead: [scopeFor(server, [snapshotTool])], worker: [scopeFor(server, grantableTools.slice(1))] });
  expect(calls(service.record)).toEqual(handshake.slice(1));
});

for (const [locale, width, first] of [["zh-CN", 1280, "mcp"], ["en", 390, "plan"], ["en", 360, "mcp"]] as const) {
  test(`existing task ${locale} ${width}px: apply ${first} first and keep the other group`, async ({ page, request, service }, info) => {
    const { taskFixture } = await import("../helpers.js");
    const { server, skill } = await matrixSetup(request, service);
    const task = service.runtime.store.insertTask(taskFixture(service.runtime.store, { title: "Matrix · Historic task", status: "paused" }));
    const path = `/api/projects/${service.id}/tasks/${task.id}`, mcpPath = `${path}/mcp-team`, planPath = `${path}/execution-team`;
    const w = matrixWords[locale], n = names[locale];
    await enter(page, service.id, service.sessionId, locale, width);
    const { sheet, trigger, picker } = await openTaskMatrix(page, service.id, task.id, locale);
    await expect(picker.getByText(w.legacy)).toBeVisible();
    expect((await savedMcp(request, mcpPath)).version).toBeNull();
    expect(await savedModelTeam(request, planPath)).toBeNull();
    // Sample focus on the panel commit, without waiting for a late focus handoff before pressing Enter.
    const entryFocus = await picker.evaluateHandle(dialog => {
      const snapshot = { label: null as string | null };
      const observer = new MutationObserver(() => {
        snapshot.label = document.activeElement?.getAttribute("aria-label") ?? null;
        observer.disconnect();
      });
      observer.observe(dialog, { attributeFilter: ["data-page"] });
      return snapshot;
    });
    await button(picker, w.adjust).click();
    await button(picker, n.expand(server.name)).press("Enter");
    expect(await entryFocus.jsonValue()).toEqual({ label: locale === "en" ? "TaskLead model" : "TaskLead 模型" });
    await entryFocus.dispose();
    const collapse = button(picker, n.collapse(server.name));
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await expect(collapse).toBeFocused();
    const search = picker.getByRole("searchbox", { name: w.search });
    const workerSkill = check(picker, `${locale === "en" ? "Worker: " : "Worker："}${skillName}`);
    const leadSkill = check(picker, `${locale === "en" ? "TaskLead: " : "TaskLead："}${skillName}`);
    const shot = check(picker, n.toggle("Worker", screenshotTool));
    const scroller = picker.locator(".ep-menu-body");
    await expect.poll(() => scroller.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(300);
    if (width === 1280) {
      await page.keyboard.press("PageDown");
      await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(300);
      await expect(collapse).toBeFocused();
    }
    if (width === 360) {
      await check(picker, n.toggle("Worker", grantableTools.at(-1)!)).scrollIntoViewIfNeeded();
      const scrollTop = await scroller.evaluate(el => el.scrollTop);
      expect(scrollTop).toBeGreaterThan(300);
      await button(picker, w.back).click();
      await expect(button(picker, w.adjust)).toBeFocused();
      await button(picker, w.adjust).click();
      await expect(button(picker, w.back)).toBeFocused();
      await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBe(scrollTop);
    }
    await search.fill(locale === "en" ? "browser" : "浏览器");
    await expect(check(picker, n.bulk("Worker", server.name))).toHaveCount(0);
    await expect(check(picker, n.toggle("Worker", snapshotTool))).toHaveCount(0);
    await workerSkill.press("Space");
    await shot.check();
    await expect(leadSkill).not.toBeChecked();
    await expect(check(picker, n.toggle("TaskLead", screenshotTool))).toHaveCount(0);
    await expect(button(picker, w.applyPlan)).toBeDisabled();
    await check(picker, w.only).check();
    await button(picker, w.back).click();
    await expect(button(picker, w.adjust)).toBeFocused();
    await button(picker, w.adjust).click();
    await expect(search).toHaveValue(locale === "en" ? "browser" : "浏览器");
    await expect(check(picker, w.only)).toBeChecked();
    await expect(shot).toBeChecked();
    await expect(workerSkill).toBeChecked();
    if (locale === "en" && width === 390) {
      await button(picker, w.saveAs).click();
      await picker.getByRole("textbox", { name: "Preset name" }).fill("Browser testing preset");
      const saved = await observeWrite(page, `/api/projects/${service.id}/execution-presets`, button(picker, w.save));
      expect(saved.status(), await saved.text()).toBe(201);
      expect(saved.request().postDataJSON()).not.toHaveProperty("mcp");
      await expect(button(picker, w.saveAs)).toBeFocused();
      await expect(shot).toBeChecked();
      expect(await savedModelTeam(request, planPath)).toBeNull();
      expect((await savedMcp(request, mcpPath)).version).toBeNull();
      await button(picker, w.back).click();
      await picker.locator(".ep-plan-choice").filter({ hasText: "Default configuration" }).click();
      await expect(button(picker, w.applyMcp)).toBeEnabled();
      await button(picker, "Undo switch and restore adjustments").click();
      await button(picker, w.adjust).click();
      await expect(shot).toBeChecked();
      await expect(workerSkill).toBeChecked();
    }
    const choose = (group: string) => picker.getByRole("radio", { name: new RegExp(`^${group}`) });
    const changes = picker.getByRole("list", { name: w.changes });
    await choose(first === "mcp" ? "MCP" : w.plan).check();
    await expect(changes).toContainText(first === "mcp" ? screenshotTool : skillName);
    await expect(changes).not.toContainText(first === "mcp" ? skillName : screenshotTool);
    await noOverflow(picker);
    await page.screenshot({ path: info.outputPath(`task-matrix-${locale}-${width}-mixed.png`), animations: "disabled" });
    const firstResponse = await observeWrite(page, first === "mcp" ? mcpPath : planPath, button(picker, first === "mcp" ? w.applyMcp : w.applyOnlyPlan));
    expect(firstResponse.ok(), await firstResponse.text()).toBe(true);
    await expect(picker).toBeVisible();
    await expect(picker.getByRole("status").filter({ hasText: first === "mcp" ? /模型与 Skills 保留为未提交草稿|Models and Skills remains an unapplied draft/ : /MCP remains an unapplied draft/ })).toHaveCount(1);
    await expect(page.locator(".settings-toast")).toBeEmpty();
    const expectedMcp = { taskLead: [], worker: [scopeFor(server, [screenshotTool])] };
    if (first === "mcp") {
      expect(firstResponse.request().postDataJSON()).toEqual({ expectedVersion: null, mcp: expectedMcp });
      expect(await savedModelTeam(request, planPath)).toBeNull();
      await expect(workerSkill).toBeChecked();
    } else {
      expect(firstResponse.request().postDataJSON().team).not.toHaveProperty("mcp");
      expect((await savedMcp(request, mcpPath)).version).toBeNull();
      await expect(shot).toBeChecked();
    }
    const secondResponse = await observeWrite(page, first === "mcp" ? planPath : mcpPath, button(picker, first === "mcp" ? w.applyPlan : w.applyMcp));
    expect(secondResponse.ok(), await secondResponse.text()).toBe(true);
    await expect(picker).toHaveCount(0);
    await expect(trigger).toBeFocused();
    const result = first === "plan" ? /Updated this task’s MCP.*Removals block new calls immediately/ :
      locale === "en" ? /Updated Models and Skills.*Running and queued work is unchanged/ : /本任务的模型与 Skills 已更新.*执行中和已排队的工作不变/;
    await expect(page.locator(".settings-toast")).toHaveText(result);
    await expect(sheet.locator("[data-toast-announcer]")).toHaveText(result);
    expect((await savedMcp(request, mcpPath)).mcp).toEqual(expectedMcp);
    expect(await savedModelTeam(request, planPath)).toMatchObject({ taskLead: { skillIds: [] }, worker: { skillIds: [skill.id] } });
    await trigger.click();
    await expect(picker.getByText(locale === "en" ? "MCP: 1 tools" : "MCP：1 个工具")).toBeVisible();
    await button(picker, w.adjust).click();
    await search.fill(locale === "en" ? "browser" : "浏览器");
    await expect(shot).toBeChecked();
    await shot.uncheck();
    await button(picker, w.back).click();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    expect((await savedMcp(request, mcpPath)).mcp).toEqual(expectedMcp);
    if (width === 360) {
      await trigger.click();
      await button(picker, w.adjust).click();
      await search.fill("browser");
      await shot.uncheck();
      const cleared = await observeWrite(page, mcpPath, button(picker, w.applyMcp));
      expect(cleared.ok(), await cleared.text()).toBe(true);
      expect((await savedMcp(request, mcpPath)).mcp).toEqual({ taskLead: [], worker: [] });
      expect(await savedModelTeam(request, planPath)).toMatchObject({ worker: { skillIds: [skill.id] } });
      await expect(trigger).toBeFocused();
    }
    expect(calls(service.record)).toEqual(handshake.slice(1));
  });
}

test("MCP version conflict and concurrent project revocation require manual review and preserve the other draft", async ({ page, request, service }, info) => {
  const { taskFixture } = await import("../helpers.js");
  const { server, skill } = await matrixSetup(request, service);
  const task = service.runtime.store.insertTask(taskFixture(service.runtime.store, { title: "Recover team MCP", status: "paused" }));
  const n = names.en, w = matrixWords.en;
  const path = `/api/projects/${service.id}/tasks/${task.id}`, mcpPath = `${path}/mcp-team`, planPath = `${path}/execution-team`;
  await enter(page, service.id, service.sessionId, "en", 1280);
  const { picker } = await openTaskMatrix(page, service.id, task.id, "en");
  await expect(picker.getByText(w.legacy)).toBeVisible();
  await button(picker, w.adjust).click();
  const lead = check(picker, n.toggle("TaskLead", snapshotTool));
  const shot = check(picker, n.toggle("Worker", screenshotTool));
  const workerSnapshot = check(picker, n.toggle("Worker", snapshotTool));
  const workerSkill = check(picker, `Worker: ${skillName}`);
  const scope = picker.getByRole("radio", { name: /^MCP/ });
  await button(picker, n.expand(server.name)).click();
  await shot.check();
  await workerSnapshot.check();
  await workerSkill.check();
  await scope.check();
  const concurrent = { taskLead: [scopeFor(server, [snapshotTool])], worker: [] };
  const external = await request.post(mcpPath, { data: { expectedVersion: null, mcp: concurrent } });
  expect(external.ok(), await external.text()).toBe(true);
  const attempts: unknown[] = [];
  page.on("request", req => { if (req.method() === "POST" && req.url().endsWith(mcpPath)) attempts.push(req.postDataJSON()); });
  const rejected = await observeWrite(page, mcpPath, button(picker, w.applyMcp));
  expect(await rejected.json()).toMatchObject({ code: "TASK_MCP_TEAM_CHANGED" });
  await expect(picker.getByRole("alert")).toContainText("changed elsewhere");
  await expect(button(picker, w.applyMcp)).toBeDisabled();
  await button(picker, "Reload this task’s MCP").click();
  await expect(lead).toBeChecked();
  await expect(shot).toBeChecked();
  await expect(workerSkill).toBeChecked();
  expect(attempts).toHaveLength(1);
  const held = gate(), release = gate();
  await page.route(`**${mcpPath}`, async route => {
    if (route.request().method() === "POST") { held.resolve(); await release.promise; }
    await route.continue();
  });
  const pending = observeWrite(page, mcpPath, button(picker, w.applyMcp));
  await held.promise;
  try { await update(request, service.id, changesFor("worker", 2, server, snapshotTool)); }
  finally { release.resolve(); }
  expect(await (await pending).json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", issues: [{ role: "worker", code: "not-authorized", toolNames: [screenshotTool] }] });
  await page.unroute(`**${mcpPath}`);
  await expect(picker.getByRole("alert")).toContainText(screenshotTool);
  await expect(button(picker, w.applyMcp)).toBeDisabled();
  await page.screenshot({ path: info.outputPath("task-matrix-revoked.png"), animations: "disabled" });
  await button(picker, "Reload this task’s MCP").click();
  await expect(shot).toHaveAttribute("aria-invalid", "true");
  await shot.press("Space");
  await expect(shot).toHaveCount(0);
  await expect(workerSkill).toBeChecked();
  expect(attempts).toHaveLength(2);
  const resolved = await observeWrite(page, mcpPath, button(picker, w.applyMcp));
  expect(resolved.ok(), await resolved.text()).toBe(true);
  expect(await savedModelTeam(request, planPath)).toBeNull();
  await expect(workerSkill).toBeChecked();
  expect((await savedMcp(request, mcpPath)).mcp).toEqual({ ...concurrent, worker: [scopeFor(server, [snapshotTool])] });
  await observeWrite(page, planPath, button(picker, w.applyPlan));
  expect(await savedModelTeam(request, planPath)).toMatchObject({ worker: { skillIds: [skill.id] } });
  expect(calls(service.record)).toEqual(handshake.slice(1));
});
