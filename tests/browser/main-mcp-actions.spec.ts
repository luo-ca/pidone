import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { once } from "node:events";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Runtime } from "../../src/server/runtime";
import type { MainMcpActionCard, MainMcpActionDecision } from "../../src/shared/main-mcp-actions";
import type { McpProjectGrantView } from "../../src/shared/mcp-grants";
import type { McpServerView } from "../../src/shared/mcp-servers";
import { anthropicTextResponse, anthropicToolResponse } from "../model-http";

const nativeServer = fileURLToPath(new URL("../fixtures/mcp-native/server.mjs", import.meta.url));
const command = realpathSync.native(process.execPath);
const marker = "fixture-secret-browser-main-mcp";
const secretRef = "PIDONE_BROWSER_MAIN_MCP_SECRET";
const failureRef = "PIDONE_BROWSER_MAIN_MCP_FAILURE";
const hangRef = "PIDONE_BROWSER_MAIN_MCP_HANG";
const name = `browser-mcp-${"long-server-name-".repeat(3)}`;
const reviewed = "Review the exact MCP target and tool scopes in this project.";
const decisionPath = /\/mcp-actions\/[^/]+\/decision$/;
const events = (path: string) => existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line).event as string) : [];
const handshake = ["start", "initialize", "notifications/initialized", "tools/list", "exit"];
const draft = (page: Page) => page.locator("#chat-draft");
const button = (within: Page | Locator, text: string) => within.getByRole("button", { name: text, exact: true });
const step = (card: Locator, kind: string) => card.locator(`[data-step="${kind}"]`);

function configuration(root: string, name: string, testVariable?: string) {
  return { name, command, args: [nativeServer, "stdio", join(root, `${name}.jsonl`)], env: {
    MCP_FIXTURE_SECRET: `\${${secretRef}}`, ...(testVariable && { MCP_FIXTURE_STARTUP: `\${${testVariable}}` }),
  } };
}

type Service = { url: string; base: string; id: string; sessionId: string; cwd: string; root: string; runtime(): Runtime;
  requests: unknown[]; proposals: Map<string, object>; disconnectEvents(): void };
const test = base.extend<{ service: Service }>({
  service: async ({}, use) => {
    const { buildServer } = await import("../../src/server/app.js");
    const { serviceConfig } = await import("../../src/server/config.js");
    const { prepareServiceRoot, ProjectRegistry } = await import("../../src/server/project-registry.js");
    const { ProjectRuntimeManager } = await import("../../src/server/project-runtime.js");
    const { freePort } = await import("../../src/server/preview.js");
    const { tempDir, gitProject } = await import("../helpers.js");
    const root = await tempDir(), cwd = await gitProject();
    const saved = new Map([secretRef, failureRef, hangRef, "PI_CODING_AGENT_DIR"].map(key => [key, process.env[key]]));
    const pi = join(root, "pi");
    Object.assign(process.env, { [secretRef]: marker, [failureRef]: "fail-init", [hangRef]: "hang-list", PI_CODING_AGENT_DIR: pi });
    const proposals = new Map<string, object>();
    const requests: unknown[] = [];
    let sequence = 0;
    const model = createServer(async (incoming, response) => {
      try {
        let raw = "";
        for await (const chunk of incoming) raw += chunk;
        const body = JSON.parse(raw) as { messages: { role: string; content: unknown }[]; system?: unknown };
        requests.push(body);
        const last = body.messages.at(-1);
        const text = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content ?? "");
        const entry = [...proposals].find(([prompt]) => text.includes(prompt));
        const answer = JSON.stringify(body.system).includes("Name the conversation") ? anthropicTextResponse("Controlled Main MCP") :
          entry ? anthropicToolResponse("propose_mcp_action", { proposal: entry[1] }, "tool_use", `toolu_mcp_${++sequence}`) : anthropicTextResponse(reviewed);
        response.writeHead(200, { "content-type": "text/event-stream" }).end(answer);
      } catch { if (!response.destroyed) response.writeHead(500).end(); }
    });
    let registry: InstanceType<typeof ProjectRegistry> | undefined;
    let app: Awaited<ReturnType<typeof buildServer>> | undefined;
    try {
      model.listen(0, "127.0.0.1");
      await once(model, "listening");
      const config = prepareServiceRoot(serviceConfig(await freePort(), join(root, "data"), pi));
      registry = new ProjectRegistry(config);
      const projects = new ProjectRuntimeManager(config, registry);
      app = await buildServer(config, projects, { logger: false });
      const streams = new Set<Socket>();
      app.server.on("request", (request, response) => {
        if (!request.url?.includes("/events?")) return;
        streams.add(request.socket);
        response.once("close", () => streams.delete(request.socket));
      });
      const { id } = await projects.add(cwd);
      const runtime = await projects.start(id);
      const sessionId = runtime.store.sessions().find(row => row.target === "main")!.id;
      runtime.store.renameSession(sessionId, "Main MCP Browser");
      runtime.factory.modelSettingsStore.save({ protocol: "anthropic", modelId: "browser-main-mcp", apiKey: "synthetic-model-key",
        baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}`, expectedRevision: 0 });
      await use({ url: await app.listen({ host: config.host, port: config.port }), base: `/api/projects/${id}`, id, sessionId, cwd, root,
        runtime: () => { const lease = projects.acquire(id, false); lease.release(); return lease.runtime; }, requests, proposals,
        disconnectEvents: () => { expect(streams.size).toBe(1); for (const stream of streams) stream.destroy(); } });
    } finally {
      try { await app?.close(); }
      finally {
        registry?.close();
        model.closeAllConnections();
        await new Promise<void>(done => model.close(() => done()));
        for (const [key, value] of saved) if (value === undefined) delete process.env[key]; else process.env[key] = value;
        await Promise.all([root, cwd].map(path => rm(path, { recursive: true, force: true })));
      }
    }
  },
  baseURL: async ({ service }, use) => use(service.url),
});

async function enter(page: Page, service: Service, locale: string, width: number) {
  await page.addInitScript(lang => localStorage.setItem("pidone.language", lang), locale);
  await page.setViewportSize({ width, height: 850 });
  await page.goto(`/projects/${service.id}`);
  await button(page.getByRole("navigation"), "Chat").click();
  await expect(draft(page)).toBeVisible();
}
async function propose(page: Page, service: Service, prompt: string, proposal: object) {
  service.proposals.set(prompt, proposal);
  const added = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith(`/sessions/${service.sessionId}/messages`));
  await draft(page).fill(prompt);
  await draft(page).press("Enter");
  const { message } = await (await added).json();
  const user = page.locator(`[data-message-id="${message.id}"]`);
  const card = user.locator("+ [data-mcp-action-id]");
  await expect(user).toContainText(prompt);
  await expect.poll(() => service.runtime().snapshot().busySessionIds).not.toContain(service.sessionId);
  await expect(card).toHaveAttribute("data-status", "pending");
  const stored = await currentCard(page, service, card);
  expect(stored.requestId).toBe(message.id);
  return card;
}
async function currentCard(page: Page, service: Service, card: Locator): Promise<MainMcpActionCard> {
  const list: MainMcpActionCard[] = await (await page.request.get(`${service.base}/sessions/${service.sessionId}/mcp-actions`)).json();
  const id = await card.getAttribute("data-mcp-action-id");
  return list.find(row => row.id === id)!;
}
function posted(page: Page) {
  const bodies: MainMcpActionDecision[] = [];
  page.on("request", request => { if (request.method() === "POST" && decisionPath.test(request.url())) bodies.push(request.postDataJSON()); });
  return bodies;
}
function decision(body: MainMcpActionCard, answer: "confirm" | "cancel") {
  return { requestId: body.requestId, expectedRevision: body.revision, action: body.action, decision: answer };
}
async function toolGrants(page: Page, service: Service) {
  const view: McpProjectGrantView = await (await page.request.get(`${service.base}/agent-resources/mcp-grants`)).json();
  return Object.values(view.roles).map(role => role.assignments.flatMap(entry => entry.toolNames));
}
const labels = {
  en: { confirm: "Confirm save and test", grant: "Confirm selected tool grants", cancel: "Cancel this step", back: "Back to roles", roles: "Roles in this request",
    role: (role: string) => `Tools for ${role}`, tool: (role: string, name: string) => `Select ${name} for ${role}`, settings: "Settings", picker: "Select MCP for Worker",
    row: (name: string) => `Select current tools for ${name}`, savedTool: (name: string) => `Select tool ${name}` },
  "zh-CN": { confirm: "确认保存并测试", grant: "确认所选工具授权", cancel: "取消此步骤", back: "返回角色列表", roles: "适用角色",
    role: (role: string) => `${role} 的工具`, tool: (role: string, name: string) => `为 ${role} 选择 ${name}`, settings: "设置", picker: "为 Worker 选择 MCP",
    row: (name: string) => `选择 ${name} 的当前工具`, savedTool: (name: string) => `选择工具 ${name}` },
};

for (const [locale, width] of [["en", 1280], ["en", 360], ["zh-CN", 1280], ["zh-CN", 360]] as const) {
  test(`${locale} ${width}px: same-message save, test, and exact role grants`, async ({ page, service }, info) => {
    const l = labels[locale];
    await enter(page, service, locale, width);
    const bodies = posted(page);
    const config = configuration(service.root, name);
    const card = await propose(page, service, "Add the named local MCP server, test it, and review grants for Main and Worker.",
      { operation: "add", config, test: true, roles: ["main", "worker"] });
    const first = await currentCard(page, service, card);
    expect(first.target).toMatchObject({ command, actualCwd: service.cwd });
    await expect(card).toContainText(service.cwd);
    await expect(card).toContainText(`\${${secretRef}}`);
    await expect(card).not.toContainText(marker);
    await expect(card.getByRole("checkbox")).toHaveCount(0);
    expect(events(config.args[2]!)).toEqual([]);
    expect(await toolGrants(page, service)).toEqual([[], [], []]);
    expect(await (await page.request.get("/api/mcp")).json()).toEqual([]);
    await draft(page).fill(`Unsaved draft ${locale}`);
    const confirm = button(card, l.confirm);
    await button(card, l.cancel).focus();
    await page.keyboard.press("Tab");
    await expect(confirm).toBeFocused();
    await expect(confirm).toHaveText("");
    await expect(confirm).toHaveCSS("outline-width", "2px");
    await expect.poll(() => confirm.evaluate(el => getComputedStyle(el, "::after").content)).toBe(JSON.stringify(l.confirm));
    expect((await confirm.boundingBox())!.width).toBeGreaterThanOrEqual(width === 360 ? 40 : 36);
    if (width > 360) await card.evaluate(el => el.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: info.outputPath("mcp-main-save-test.png"), animations: "disabled" });
    const before = service.requests.length;
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(card).toHaveAttribute("data-action", "grant");
    await expect(card).toHaveAttribute("data-status", "pending");
    expect(bodies).toEqual([decision(first, "confirm")]);
    await expect(step(card, "save")).toHaveAttribute("data-status", "success");
    await expect(step(card, "test")).toHaveAttribute("data-status", "success");
    await expect(step(card, "grant")).toHaveAttribute("data-status", "not-run");
    expect(events(config.args[2]!)).toEqual(handshake);
    expect(await toolGrants(page, service)).toEqual([[], [], []]);
    const grant = button(card, l.grant);
    await expect(grant).toBeDisabled();
    const roles = card.getByRole("list", { name: l.roles });
    async function choose(role: string, tool: string) {
      const row = button(roles, role);
      await row.scrollIntoViewIfNeeded();
      await row.focus();
      const messages = page.locator(".messages:visible");
      const scroll = await messages.evaluate(el => el.scrollTop);
      await row.press("Enter");
      const detail = card.getByRole("region", { name: l.role(role) });
      const box = detail.getByRole("checkbox", { name: l.tool(role, tool), exact: true });
      await expect(detail.getByRole("checkbox", { checked: true })).toHaveCount(0);
      if (width === 360) {
        await expect(button(detail, l.back)).toBeFocused();
        await expect(roles).toBeHidden();
      } else {
        const [left, right] = await Promise.all([roles.boundingBox(), detail.boundingBox()]);
        expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
      }
      await box.press("Space");
      await expect(box).toBeChecked();
      if (role === "Worker") await page.screenshot({ path: info.outputPath("mcp-main-role-tools.png"), animations: "disabled" });
      if (width === 360) {
        if (role === "Main") await box.press("Escape"); else await button(detail, l.back).click();
        await expect(row).toBeFocused();
        expect(await messages.evaluate(el => el.scrollTop)).toBeCloseTo(scroll, 0);
      }
    }
    await choose("Main", "fixture_read");
    await choose("Worker", "fixture_write");
    await expect(button(roles, "TaskLead")).toHaveCount(0);
    for (const node of [card, page.locator(".messages:visible"), page.locator("body")])
      expect(await node.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await grant.hover();
    await expect.poll(() => grant.evaluate(el => getComputedStyle(el, "::after").content)).toBe(JSON.stringify(l.grant));
    const second = await currentCard(page, service, card);
    expect(second.id).toBe(first.id);
    expect(second.revision).toBeGreaterThan(first.revision);
    expect(second.inventory?.toolNames).toEqual(["fixture_read", "fixture_write", "fixture_echo"]);
    await grant.press("Enter");
    await expect(step(card, "grant")).toHaveAttribute("data-status", "success");
    await expect(grant).toHaveCount(0);
    expect(bodies).toEqual([decision(first, "confirm"), { ...decision(second, "confirm"), selections: [
      { role: "main", toolNames: ["fixture_read"] }, { role: "worker", toolNames: ["fixture_write"] },
    ] }]);
    expect(events(config.args[2]!)).toEqual(handshake);
    expect(await toolGrants(page, service)).toEqual([["fixture_read"], [], ["fixture_write"]]);
    expect(service.runtime().store.listTasks()).toEqual([]);
    expect(service.requests).toHaveLength(before);
    expect(JSON.stringify(service.requests)).not.toContain(marker);
    expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toContain(marker);
    await expect(draft(page)).toHaveText(`Unsaved draft ${locale}`);
    await button(page, l.settings).click();
    const settings = page.getByRole("dialog", { name: l.settings, exact: true });
    await settings.getByRole("tab", { name: "Agent", exact: true }).click();
    await button(settings, l.picker).click();
    const picker = page.getByRole("dialog", { name: "Worker · MCP" });
    await expect(picker.getByRole("checkbox", { name: l.row(name), exact: true })).toHaveJSProperty("indeterminate", true);
    await button(picker, name).click();
    await expect(picker.getByRole("checkbox", { name: l.savedTool("fixture_write"), exact: true })).toBeChecked();
    await expect(picker.getByRole("checkbox", { name: l.savedTool("fixture_read"), exact: true })).not.toBeChecked();
    await page.reload();
    await expect(card).toHaveAttribute("data-status", "resolved");
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card).toContainText("fixture_write");
    expect(bodies).toHaveLength(2);
    await page.screenshot({ path: info.outputPath("mcp-main-history.png"), animations: "disabled" });
  });
}

test("save only, standalone test, and direct authorization use separate decisions", async ({ page, service }) => {
  await enter(page, service, "en", 1280);
  const bodies = posted(page);
  const config = configuration(service.root, "already-known");
  const saved = await propose(page, service, "Only save the named MCP server without connecting.", { operation: "add", config });
  await button(saved, "Confirm server save").click();
  await expect(step(saved, "save")).toHaveAttribute("data-status", "success");
  await expect(step(saved, "test")).toHaveCount(0);
  expect(events(config.args[2]!)).toEqual([]);
  const [server] = await (await page.request.get("/api/mcp")).json() as McpServerView[];
  const tested = await propose(page, service, "Test the saved MCP server without granting access.", { operation: "test", serverId: server!.id, expectedVersion: server!.version });
  await button(tested, "Confirm connection test").click();
  await expect(step(tested, "test")).toHaveAttribute("data-status", "success");
  await expect(step(tested, "grant")).toHaveCount(0);
  expect(events(config.args[2]!)).toEqual(handshake);
  const updated = await (await page.request.get(`/api/mcp/${server!.id}`)).json() as McpServerView;
  const direct = await propose(page, service, "Review TaskLead authorization from the existing tool list.", { operation: "grant", serverId: server!.id, expectedVersion: updated.version, roles: ["taskLead"] });
  await expect(direct.getByText("Test passed", { exact: true })).toBeVisible();
  await expect(direct.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await direct.getByRole("checkbox", { name: "Select fixture_echo for TaskLead", exact: true }).check();
  const before = service.requests.length;
  await button(direct, "Confirm selected tool grants").click();
  await expect(step(direct, "grant")).toHaveAttribute("data-status", "success");
  expect(bodies.map(body => body.action)).toEqual(["save", "test", "grant"]);
  expect(await toolGrants(page, service)).toEqual([[], ["fixture_echo"], []]);
  expect(events(config.args[2]!)).toEqual(handshake);
  expect(service.requests).toHaveLength(before);
  expect(service.runtime().store.listTasks()).toEqual([]);
});

test("initialization failure, decline, running cancel, and expiry are read-only outcomes", async ({ page, service }, info) => {
  await enter(page, service, "en", 360);
  const bodies = posted(page);
  const fail = configuration(service.root, "failing", failureRef);
  const failed = await propose(page, service, "Save and test the fixture that rejects initialization.", { operation: "add", config: fail, test: true, roles: ["main"] });
  await button(failed, "Confirm save and test").click();
  await expect(failed).toHaveAttribute("data-status", "resolved");
  await expect(step(failed, "save")).toHaveAttribute("data-status", "success");
  await expect(step(failed, "test")).toHaveAttribute("data-status", "failed");
  await expect(step(failed, "grant")).toHaveAttribute("data-status", "not-run");
  await expect(failed).toContainText("Partially completed");
  await expect(failed).not.toContainText(marker);
  expect(events(fail.args[2]!)).toEqual(["start", "initialize", "exit"]);
  await page.screenshot({ path: info.outputPath("mcp-main-failure.png"), animations: "disabled" });
  const decline = configuration(service.root, "decline");
  const declined = await propose(page, service, "Review an unsaved fixture that I may decline.", { operation: "add", config: decline });
  await button(declined, "Cancel this step").click();
  await expect(declined).toHaveAttribute("data-status", "cancelled");
  await expect(declined.getByRole("button")).toHaveCount(0);
  expect(events(decline.args[2]!)).toEqual([]);

  const hang = configuration(service.root, "hanging", hangRef);
  const running = await propose(page, service, "Save and test the fixture that waits during tool listing.", { operation: "add", config: hang, test: true, roles: ["worker"] });
  const before = service.requests.length;
  await draft(page).fill("Retain this unsent draft during cancellation");
  await button(running, "Confirm save and test").click();
  const stop = button(running, "Cancel the running test");
  await expect(stop).toBeVisible();
  await expect.poll(() => events(hang.args[2]!)).toContain("tools/list");
  const applying = await currentCard(page, service, running);
  expect(applying.steps.test).toEqual({ status: "running" });
  await stop.press("Enter");
  await expect(running).toHaveAttribute("data-status", "resolved");
  await expect(step(running, "save")).toHaveAttribute("data-status", "success");
  await expect(step(running, "test")).toHaveAttribute("data-status", "cancelled");
  await expect(step(running, "grant")).toHaveAttribute("data-status", "not-run");
  await expect(running).toContainText("Partially completed");
  expect(bodies.at(-1)).toEqual(decision(applying, "cancel"));
  expect(events(hang.args[2]!)).toEqual(handshake);
  expect(service.requests).toHaveLength(before);
  await expect(draft(page)).toHaveText("Retain this unsent draft during cancellation");
  await page.screenshot({ path: info.outputPath("mcp-main-cancelled-test.png"), animations: "disabled" });

  const pending = await propose(page, service, "Review a server before a project restart.", { operation: "add", config: configuration(service.root, "expired") });
  expect((await page.request.post(`${service.base}/stop`, { data: { confirmed: true } })).ok()).toBe(true);
  expect((await page.request.post(`${service.base}/start`, { data: {} })).ok()).toBe(true);
  await page.reload();
  await expect(pending).toHaveAttribute("data-status", "expired");
  await expect(pending.getByRole("button")).toHaveCount(0);
  await expect(running).toHaveAttribute("data-status", "resolved");
  const names = (await (await page.request.get("/api/mcp")).json() as McpServerView[]).map(row => row.name).sort();
  expect(names).toEqual(["failing", "hanging"]);
  expect(bodies).toHaveLength(4);
  expect(await toolGrants(page, service)).toEqual([[], [], []]);
  expect(service.runtime().store.listTasks()).toEqual([]);
});

test("lost responses re-read the original card without replaying a decision", async ({ page, service }) => {
  await enter(page, service, "en", 1280);
  const bodies = posted(page);
  const config = configuration(service.root, "lost-response");
  const card = await propose(page, service, "Review saving one fixture for the lost response check.", { operation: "add", config });
  const before = service.requests.length;
  await draft(page).fill("Unsent while the response is missing");
  let reads = 0;
  page.on("request", request => { if (request.method() === "GET" && request.url().endsWith("/mcp-actions")) reads += 1; });
  // Real same-origin POST reaches the service, but the response isn't available to the client.
  await page.evaluate(source => {
    const send = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await send(...args);
      if (new RegExp(source).test(response.url)) throw new TypeError("Fixture dropped the response");
      return response;
    };
  }, decisionPath.source);
  await button(card, "Confirm server save").click();
  await expect(card).toHaveAttribute("data-status", "resolved");
  await expect(step(card, "save")).toHaveAttribute("data-status", "success");
  expect(reads).toBeGreaterThan(0);
  expect(bodies).toHaveLength(1);
  expect(events(config.args[2]!)).toEqual([]);
  expect(service.requests).toHaveLength(before);
  await expect(draft(page)).toHaveText("Unsent while the response is missing");
  const none = await propose(page, service, "Review another fixture while the network is interrupted.",
    { operation: "add", config: configuration(service.root, "not-delivered") });
  await page.route("**/mcp-actions/*/decision", route => route.abort("connectionreset"), { times: 1 });
  await button(none, "Confirm server save").click();
  await expect(none).toContainText("Delivery of this decision could not be confirmed");
  const recheck = button(none, "Recheck MCP action results");
  const prior = reads;
  await recheck.click();
  await expect.poll(() => reads).toBeGreaterThan(prior);
  await expect(button(none, "Confirm server save")).toHaveCount(0);
  const beforeReconnect = reads;
  service.disconnectEvents();
  await expect(none).toContainText("Connection interrupted");
  await expect(none).not.toContainText("Connection interrupted");
  await expect.poll(() => reads).toBeGreaterThan(beforeReconnect);
  await expect(button(none, "Confirm server save")).toHaveCount(0);
  expect(bodies).toHaveLength(2);
  expect((await (await page.request.get("/api/mcp")).json() as McpServerView[]).map(row => row.name)).toEqual(["lost-response"]);
});

test("declining the second decision preserves the tested library entry without granting tools", async ({ page, service }) => {
  await enter(page, service, "en", 1280);
  const config = configuration(service.root, "tested-but-not-granted");
  const card = await propose(page, service, "Save and test this MCP fixture before considering Worker authorization.",
    { operation: "add", config, test: true, roles: ["worker"] });
  const bodies = posted(page);
  const before = service.requests.length;
  await button(card, "Confirm save and test").click();
  await expect(card).toHaveAttribute("data-action", "grant");
  await card.getByRole("checkbox", { name: "Select fixture_read for Worker", exact: true }).check();
  await button(card, "Cancel this step").click();
  await expect(card).toHaveAttribute("data-status", "cancelled");
  await expect(step(card, "grant")).toHaveAttribute("data-status", "cancelled");
  await expect(card).toContainText("Partially completed");
  await expect(card.getByRole("checkbox")).toHaveCount(0);
  expect(bodies.map(body => [body.action, body.decision])).toEqual([["save-and-test", "confirm"], ["grant", "cancel"]]);
  expect(await toolGrants(page, service)).toEqual([[], [], []]);
  expect((await (await page.request.get("/api/mcp")).json() as McpServerView[])[0]).toMatchObject({ name: config.name, lastTest: { status: "success", toolCount: 3 } });
  expect(events(config.args[2]!)).toEqual(handshake);
  expect(service.requests).toHaveLength(before);
  expect(service.runtime().store.listTasks()).toEqual([]);
});
