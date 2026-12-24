import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Role, Task } from "../../src/shared/contracts";
import type { McpProjectGrantView, McpProjectGrantUpdate } from "../../src/shared/mcp-grants";
import type { McpServerView, McpTestResult } from "../../src/shared/mcp-servers";
import type { Runtime } from "../../src/server/runtime";

const nativeServer = fileURLToPath(new URL("../fixtures/mcp-native/server.mjs", import.meta.url));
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
async function createServer(request: APIRequestContext, record: string, name: string) {
  const response = await request.post("/api/mcp", { data: { name, command: program, args: [nativeServer, "stdio", record] } });
  expect(response.status(), await response.text()).toBe(201);
  return response.json() as Promise<McpServerView>;
}
async function testServer(request: APIRequestContext, record: string, name: string) {
  const row = await createServer(request, record, name), path = `/api/mcp/${row.id}`;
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
    teamBack: "Back to proposal, keep this selection", team: "MCP tools for this task", backChat: "Back to chat", toggle: (role: string, name: string) => `${role}: select ${name}` },
  "zh-CN": { settings: "设置", choose: (role: string) => `为 ${role} 选择 MCP`, save: "保存角色授权", cancel: "取消", search: "搜索服务器或工具",
    server: (name: string) => `选择 ${name} 的当前工具`, tool: (name: string) => `选择工具 ${name}`, back: "返回服务器列表", servers: "MCP 服务器", details: "服务器详情",
    workspace: "工作区导航", view: "查看提案", adjust: "调整本次执行团队", create: "创建并执行", approval: "合并前需要人工验收", preset: /执行方案：/,
    teamBack: "返回提案，保留本次选择", team: "本次任务的 MCP 工具", backChat: "返回聊天", toggle: (role: string, name: string) => `${role}：选择 ${name}` },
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
    await worker.hover();
    await expect(worker).toHaveText("");
    await expect.poll(() => worker.evaluate(el => getComputedStyle(el, "::after").content)).toBe(JSON.stringify(n.choose("Worker")));
    await worker.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(worker).toBeFocused();
    await expect(worker).toHaveCSS("outline-width", "2px");
    expect((await worker.boundingBox())!.height).toBeGreaterThanOrEqual(narrow ? 40 : 36);
    await worker.press("Enter");
    const picker = page.getByRole("dialog", { name: "Worker · MCP" });
    const search = picker.getByRole("searchbox", { name: n.search });
    const serverList = picker.getByRole("list", { name: n.servers });
    const detail = picker.getByRole("region", { name: n.details });
    await expect(search).toBeFocused();
    await expect(check(serverList, n.server("paused-hub"))).toBeDisabled();
    await expect(check(serverList, n.server("hub-00-other"))).toBeDisabled();
    await search.fill("hub-");
    const row = button(serverList, name), serverCheck = check(serverList, n.server(name));
    await row.scrollIntoViewIfNeeded();
    const top = await serverList.evaluate(el => el.scrollTop);
    expect(top).toBeGreaterThan(0);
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
    await button(picker, n.save).press("Enter");
    await expect(picker).toHaveCount(0);
    await expect(worker).toBeFocused();
    expect(writes).toEqual([{ roles: [changesFor("worker", 1, tested, "fixture_read", "fixture_echo")] }]);
    await worker.click();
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
  test(`B v1 task MCP: ${locale} ${width}px independent limit survives presets, back and confirmation`, async ({ page, request, service }, info) => {
    const n = names[locale], narrow = width === 360;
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
    const server = button(team, tested.name);
    await server.scrollIntoViewIfNeeded();
    const scroll = await editor.locator(".ep-scroll").evaluate(el => el.scrollTop);
    await server.press("Enter");
    const read = check(team, n.toggle("TaskLead", "fixture_read")), write = check(team, n.toggle("Worker", "fixture_write"));
    await expect(read).toBeChecked();
    await expect(check(team, n.toggle("Worker", "fixture_echo"))).toHaveCount(0);
    await expect(check(team, n.toggle("TaskLead", "fixture_write"))).toHaveCount(0);
    await write.press("Space");
    await expect(write).not.toBeChecked();
    await expect(read).toBeChecked();
    await noOverflow(dialog);
    if (narrow) await expect(button(team, n.back)).toBeVisible();
    await page.screenshot({ path: info.outputPath("mcp-task-team-tools.png"), animations: "disabled" });
    if (narrow) {
      await page.keyboard.press("Escape");
      await expect(server).toBeFocused();
      await expect.poll(() => editor.locator(".ep-scroll").evaluate(el => el.scrollTop)).toBe(scroll);
    }
    await expect(check(team, n.toggle("Worker", tested.name))).toHaveJSProperty("indeterminate", true);
    // Explicitly reduce Worker to zero, then save and use a personal model-only preset.
    await check(team, n.toggle("Worker", tested.name)).check();
    await check(team, n.toggle("Worker", tested.name)).uncheck();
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
    await expect(check(team, n.toggle("Worker", tested.name))).not.toBeChecked();
    await expect(check(team, n.toggle("TaskLead", tested.name))).toBeChecked();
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

test("newly granted tools never enter an old proposal, and a stale role can be cleared", async ({ page, request, service }) => {
  const n = names.en, tested = await testServer(request, service.record, "changed-ledger");
  await update(request, service.id, changesFor("taskLead", 1, tested, "fixture_read"), changesFor("worker", 1, tested, "fixture_read"));
  const title = "Fixed review ceiling";
  const { proposalId } = await publish(service.runtime, service.sessionId, title);
  await enter(page, service.id, service.sessionId, "en", 1280);
  const { dialog } = await openProposal(page, n, proposalId, title);
  const path = confirmPath(service.id, service.sessionId), create = button(dialog, n.create);
  const held = gate(), release = gate();
  await page.route(`**${path}`, async route => { held.resolve(); await release.promise; await route.continue(); });
  const pending = confirm(page, path, create);
  await held.promise;
  try { await update(request, service.id, changesFor("worker", 2, tested, "fixture_read", "fixture_echo")); }
  finally { release.resolve(); }
  const rejected = await pending;
  expect(rejected.status()).toBe(409);
  expect(await rejected.json()).toMatchObject({ code: "MCP_GRANT_VERSION_CONFLICT" });
  expect(rejected.request().postDataJSON().team.mcp).toEqual({ taskLead: [scopeFor(tested, ["fixture_read"])], worker: [scopeFor(tested, ["fixture_read"])] });
  const team = dialog.getByRole("region", { name: n.team });
  await expect(team.getByRole("alert")).toContainText("The project grants for Worker changed");
  await expect(create).toBeDisabled();
  await button(team, "Clear MCP tools for Worker").click();
  await button(team, "Restore available tools from this proposal").click();
  await button(team, tested.name).click();
  await expect(team.getByText("fixture_echo", { exact: true })).toHaveCount(0);
  await expect(check(team, n.toggle("TaskLead", "fixture_read"))).toBeChecked();
  await expect(check(team, n.toggle("Worker", "fixture_read"))).toHaveCount(0);
  const accepted = await confirm(page, path, create);
  expect(accepted.status(), await accepted.text()).toBe(202);
  expect(accepted.request().postDataJSON().team.mcp).toEqual({ taskLead: [scopeFor(tested, ["fixture_read"])], worker: [] });
});
