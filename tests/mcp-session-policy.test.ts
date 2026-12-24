import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager, type ExtensionFactory,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { McpRoleScope } from "../src/shared/mcp-grants.js";
import type { McpServerView } from "../src/shared/mcp-servers.js";
import { McpGrantAuthority } from "../src/server/mcp-grants.js";
import { McpLibrary } from "../src/server/mcp-library.js";
import { ActorMcpSession } from "../src/server/mcp-session.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

const script = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const marker = "fixture-secret-actor-policy";
const nativeName = (server: McpServerView, raw: string) => `mcp__pd_${server.id.slice(4)}_v${server.connectionVersion}__${raw}`;
const toolReply = (name: string, args: object, id: number) => anthropicToolResponse(name, args, "tool_use", `toolu_policy_${id}`);
type Mode = "stdio" | "http";
type WireEvent = {
  event: string; name?: string; known?: boolean; cwd?: string; count?: number; at?: number; id?: number; requestId?: number;
};
let root: string, cwd: string, agentDir: string;
let library: McpLibrary, authority: McpGrantAuthority;
let cleanup: (() => Promise<unknown>)[];
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "pidone-mcp-policy-")));
  cleanup = [];
  cwd = join(root, "worktree");
  agentDir = join(root, "agent");
  const projectData = join(root, "project-data");
  await Promise.all([cwd, agentDir, projectData].map(dir => mkdir(dir)));
  vi.stubEnv("PIDONE_POLICY_MCP_TOKEN", marker);
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  library = new McpLibrary(root);
  authority = new McpGrantAuthority(projectData, library);
});
afterEach(async () => {
  try {
    const errors: unknown[] = [];
    for (const dispose of cleanup.reverse()) {
      try { await dispose(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "MCP policy fixture cleanup failed");
  } finally {
    authority?.close();
    library?.close();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

function recordStdio(recordFile: string) {
  return { command: process.execPath, args: [script, "stdio", recordFile] };
}

async function fixture(mode: Mode, startup = "ok", name = `${mode}-ledger`) {
  const recordFile = join(root, `${name}.jsonl`);
  let server: McpServerView;
  if (mode === "stdio") {
    await mkdir(join(cwd, name));
    server = library.create({ name, ...recordStdio(recordFile), cwd: name,
      env: { MCP_FIXTURE_SECRET: "${PIDONE_POLICY_MCP_TOKEN}", ...(startup !== "ok" && { MCP_FIXTURE_STARTUP: startup }) } });
  } else {
    const child = spawn(process.execPath, [script, mode, recordFile], {
      cwd, env: { MCP_FIXTURE_STARTUP: startup }, stdio: ["ignore", "pipe", "inherit"],
    });
    const closed = once(child, "close");
    cleanup.push(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    });
    const lines = createInterface({ input: child.stdout });
    try {
      const [url] = await Promise.race([
        once(lines, "line", { signal: AbortSignal.timeout(2_000) }),
        closed.then(() => { throw new Error("HTTP fixture exited before binding"); }),
      ]) as [string];
      server = library.create({ name, url, headers: { Authorization: "Bearer ${PIDONE_POLICY_MCP_TOKEN}" } });
    } finally { lines.close(); }
  }
  // Seed the reviewed inventory independently of the live listing to test their intersection.
  const inventory = (...names: string[]) => {
    library.finishTest(server.id, library.detail(server.id).version, { status: "success", tools: names.map(name => ({ name })) });
    return library.detail(server.id);
  };
  const records = async (): Promise<WireEvent[]> => {
    const body = await readFile(recordFile, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    return body.trimEnd().split("\n").filter(Boolean).map(line => JSON.parse(line));
  };
  return { server, inventory, records, calls: async () => (await records()).filter(record => record.event === "tools/call").map(record => record.name),
    events: async () => (await records()).map(record => record.event), actualCwd: mode === "stdio" ? join(cwd, name) : cwd };
}

function grant(server: McpServerView, ...toolNames: string[]) {
  authority.update({ roles: [{ role: "main", expectedVersion: authority.snapshot("main").version, changes: [{
    action: "set", serverId: server.id, expectedServerVersion: server.version, connectionVersion: server.connectionVersion,
    inventoryVersion: server.inventory!.version, toolNames,
  }] }] });
  return authority.snapshot("main").scopes;
}

async function actor(policy: ActorMcpSession, options: { additional?: ExtensionFactory[]; history?: SessionManager; inlineTools?: boolean } = {}) {
  const replies: string[] = [];
  const requests: { tools?: { name: string }[]; messages: { role: string; content: unknown }[]; system: unknown }[] = [];
  const modelServer = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    requests.push(JSON.parse(raw));
    response.writeHead(200, { "content-type": "text/event-stream" }).end(replies.shift() ?? anthropicTextResponse("Done"));
  }).listen(0, "127.0.0.1");
  await once(modelServer, "listening");
  cleanup.push(() => new Promise<void>((resolve, reject) => {
    modelServer.close(error => error ? reject(error) : resolve());
    modelServer.closeAllConnections();
  }));
  const address = modelServer.address();
  if (!address || typeof address === "string") throw new Error("No model fixture port");
  const modelRuntime = await ModelRuntime.create({ refreshOnCreate: false, authPath: join(root, "auth.json"), modelsPath: null });
  modelRuntime.registerProvider("policy-model", { api: "anthropic-messages", baseUrl: `http://127.0.0.1:${address.port}`,
    apiKey: "offline", models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
      contextWindow: 32_000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      ...(options.inlineTools && { compat: { supportsMidConvoSystemMessages: true, supportsMidConvoToolChanges: true } }) }] });
  const settingsManager = SettingsManager.inMemory();
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager,
    extensionFactories: [...(options.additional ?? []), ...policy.extensionFactories],
    noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true });
  await resourceLoader.reload();
  const model = modelRuntime.getModel("policy-model", "fixture");
  if (!model) throw new Error("No controlled model registered");
  const manager = options.history ?? SessionManager.inMemory(cwd);
  const { session } = await createAgentSession({ cwd, agentDir, modelRuntime, model, settingsManager, resourceLoader,
    sessionManager: manager });
  let closing: Promise<void> | undefined;
  const close = () => closing ??= policy.close(session).finally(() => session.dispose());
  cleanup.push(close);
  const ask = (prompt: string, ...responses: string[]) => {
    replies.push(...responses);
    return session.prompt(prompt);
  };
  return { session, manager, requests, close, ask, bind: () => session.bindExtensions({}),
    names: (index: number) => requests[index]?.tools?.map(tool => tool.name) ?? [],
    lastContext: () => JSON.stringify(requests.at(-1)) };
}

const main = (ceiling?: McpRoleScope) => ActorMcpSession.forMainRequest({ authority, library, cwd }, { mcpCeiling: ceiling });
const exposure = (_serverId: string, raw: string) => raw === "fixture_write" ? "direct" as const : raw === "fixture_echo" ? "hidden" as const : undefined;

it.each(["stdio", "http"] as const)("uses native search and exact wire tools on %s; revocation leaves other grants usable", async mode => {
  const f = await fixture(mode);
  const unused = await fixture("stdio", "ok", "ungranted");
  const reviewed = f.inventory("fixture_read", "fixture_write", "fixture_echo");
  const ceiling = grant(reviewed, "fixture_read", "fixture_write", "fixture_echo");
  const read = nativeName(reviewed, "fixture_read"), write = nativeName(reviewed, "fixture_write");
  const hidden = nativeName(reviewed, "fixture_echo"), late = nativeName(reviewed, "fixture_late");
  const ambientLog = join(root, "ambient.jsonl"), dynamicLog = join(root, "dynamic.jsonl");
  const configFile = (name: string) => JSON.stringify({ mcpServers: { [name]: recordStdio(ambientLog) } });
  await mkdir(join(cwd, ".pi"));
  await Promise.all([writeFile(join(agentDir, "mcp.json"), configFile("ambient_main")),
    writeFile(join(cwd, ".pi", "mcp.json"), configFile("ambient_project"))]);
  const dynamic: ExtensionFactory = pi => {
    pi.registerMcpServer("extra", recordStdio(dynamicLog));
    let added = false;
    pi.on("agent_start", () => {
      if (!added) { added = true; pi.registerMcpServer("late_extra", recordStdio(dynamicLog)); }
    });
  };
  const a = await actor(ActorMcpSession.forMainRequest({ cwd, library, authority, toolExposure: exposure }, { mcpCeiling: ceiling }), { additional: [dynamic] });
  expect(await f.events()).not.toContain("initialize");
  await a.bind();
  expect(a.session.extensionRunner.getCommand("mcp")).toBeUndefined();
  await a.ask("Read the ledger, then increment it.", toolReply("tool_search", { query: "read ledger" }, 1), toolReply(read, {}, 2),
    toolReply(write, { reveal: true }, 3), toolReply("tool_search", { query: "late canary synthetic diagnostics" }, 4));
  expect(a.names(0)).toEqual(expect.arrayContaining(["read", "edit", "write", "tool_search", write]));
  expect(a.names(0)).not.toContain(read);
  expect(a.names(1)).toContain(read);
  expect(a.lastContext()).toContain("No matching tools found.");
  expect(a.lastContext()).toContain(JSON.stringify(f.actualCwd).slice(1, -1));
  expect(JSON.stringify(a.requests)).not.toMatch(/fixture_echo|fixture_late|read_mcp_resource|fixture-secret-actor-policy|ambient_main|ambient_project|late_extra/);
  expect(a.session.getCallableToolNames()).not.toContain(hidden);
  expect(a.session.getCallableToolNames()).not.toContain(late);
  expect(a.session.getAllTools().map(tool => tool.name)).not.toContain(hidden);
  expect(a.session.getAllTools().map(tool => tool.name)).not.toContain(late);
  expect(a.session.getToolDefinition(read)?.label).toBe(`pd_${reviewed.id.slice(4)}_v1/fixture_read`);
  expect(await f.calls()).toEqual(["fixture_read", "fixture_write"]);
  await vi.waitFor(async () => expect((await f.events()).filter(event => event === "tools/list")).toHaveLength(2));
  expect(await f.events()).not.toContain("resources/list");
  expect(await unused.events()).toEqual([]);
  await expect(readFile(ambientLog)).rejects.toMatchObject({ code: "ENOENT" });
  await expect(readFile(dynamicLog)).rejects.toMatchObject({ code: "ENOENT" });

  // A project grant removal must disarm a loaded tool without closing the shared connection.
  authority.update({ roles: [{ role: "main", expectedVersion: authority.snapshot("main").version, changes: [{
    action: "remove", serverId: reviewed.id, toolNames: ["fixture_read"],
  }] }] });
  expect(a.session.getCallableToolNames()).not.toContain(read);
  await a.ask("Read is now unavailable; use only the remaining allowed write.", toolReply(read, {}, 5), toolReply(write, {}, 6));
  expect(a.session.getActiveToolNames()).not.toContain(read);
  expect(a.lastContext()).toContain("fixture ledger count: 2");
  expect(await f.calls()).toEqual(["fixture_read", "fixture_write", "fixture_write"]);
  expect((await f.events()).filter(event => event === "initialize")).toHaveLength(1);

  // Re-granting a revoked item and adding a newly listed item must not expand this actor.
  grant(f.inventory("fixture_read", "fixture_write", "fixture_late"), "fixture_read", "fixture_write", "fixture_late");
  expect(a.session.getCallableToolNames()).not.toContain(read);
  expect(a.session.getCallableToolNames()).not.toContain(late);
  library.setEnabled(reviewed.id, { expectedVersion: library.detail(reviewed.id).version, enabled: false });
  expect(a.session.getActiveToolNames()).not.toContain(write);
  await a.ask("Confirm the disabled tool is unavailable.", toolReply(write, {}, 7));
  expect(await f.calls()).toEqual(["fixture_read", "fixture_write", "fixture_write"]);
  await a.close();
  expect(await f.records()).toContainEqual(expect.objectContaining(mode === "stdio" ? { event: "exit" } : { event: "http-delete", known: true }));
});

it("does not rehydrate deferred tool declarations from history; a missing or stale ceiling opens no connection", async () => {
  const f = await fixture("stdio");
  const tested = f.inventory("fixture_read", "fixture_write");
  const ceiling = grant(tested, "fixture_read", "fixture_write");
  const name = nativeName(tested, "fixture_read");
  const first = await actor(main(ceiling));
  await first.bind();
  await first.ask("Find and read the ledger.", toolReply("tool_search", { query: "read ledger", limit: 1 }, 1), toolReply(name, {}, 2));
  expect(first.names(0)).not.toContain(name);
  expect(first.names(1)).toContain(name);
  const history = () => SessionManager.inMemory(cwd, undefined, first.manager.getEntries());
  await first.close();

  const resumed = await actor(main(ceiling), { history: history() });
  await resumed.bind();
  await vi.waitFor(() => expect(resumed.session.getToolDefinition(name)).toBeDefined());
  await resumed.ask("Resume without loading tools from history.", toolReply("tool_search", { query: "read ledger", limit: 1 }, 3), toolReply(name, {}, 4));
  expect(resumed.names(0)).not.toContain(name);
  expect(resumed.names(1)).toContain(name);
  await resumed.close();

  const stale = ceiling.map(scope => ({ ...scope, connectionVersion: scope.connectionVersion + 1 }));
  for (const limit of [undefined, [], stale]) {
    const denied = await actor(main(limit), { history: history(), inlineTools: true });
    await denied.bind();
    await denied.ask("Continue without any MCP tools.");
    expect(denied.names(0)).not.toContain(name);
    expect(denied.names(0)).not.toContain("tool_search");
    const request = denied.requests[0]!;
    const system = JSON.stringify([request.system, request.messages.filter(message => message.role === "system")]);
    expect(system).not.toContain("Read the native fixture ledger count and working directory.");
    expect(system).not.toContain(`mcp__pd_${tested.id.slice(4)}_v1`);
    expect(system).not.toContain("- tool_search:");
    // Old conversation remains readable; it is not an active declaration.
    expect(denied.lastContext()).toContain("Loaded 1 tool.");
    expect(denied.session.getToolDefinition(name)).toBeUndefined();
    await denied.close();
  }
  expect((await f.events()).filter(event => event === "initialize")).toHaveLength(2);
  expect(await f.calls()).toEqual(["fixture_read", "fixture_read"]);
});

it("withholds historical metadata for shortened aliases even if the version prefix was truncated", async () => {
  const namespace = `pd_${"f".repeat(32)}_v${Number.MAX_SAFE_INTEGER}`;
  const raw = "fixture_read";
  // Pi 1.0.2 shortens the native alias to 55 characters plus '_' and an eight-digit hash.
  const suffix = createHash("sha256").update(`${namespace}\0${raw}`).digest("hex").slice(0, 8);
  const alias = `${`mcp__${namespace}__${raw}`.slice(0, 55)}_${suffix}`;
  const history = SessionManager.inMemory(cwd);
  history.appendMessage({ role: "system", content: "Historical system prompt", timestamp: 1, toolsAdded: [
    { name: alias, description: "Prior fixture declaration", parameters: Type.Object({}) },
    { name: "read", description: "Read a file", parameters: Type.Object({}) },
  ] });
  const a = await actor(main(), { history, inlineTools: true });
  await a.bind();
  await a.ask("Continue without managed tools.");
  expect(a.names(0)).toContain("read");
  expect(a.lastContext()).not.toContain(alias);
  expect(a.lastContext()).not.toContain("Prior fixture declaration");
});

it("does not admit a live tool merely because its normalized alias matches a reviewed name", async () => {
  const f = await fixture("stdio");
  const tested = f.inventory("fixture-read", "fixture_write");
  const readAlias = nativeName(tested, "fixture_read"), writeAlias = nativeName(tested, "fixture_write");
  const a = await actor(main(grant(tested, "fixture-read", "fixture_write")));
  await a.bind();
  await a.ask("Find the write tool; the similarly named read tool is not available.",
    toolReply("tool_search", { query: "increment ledger" }, 1), toolReply(readAlias, {}, 2), toolReply(writeAlias, {}, 3));
  expect(a.session.getToolDefinition(readAlias)).toBeUndefined();
  expect(await f.calls()).toEqual(["fixture_write"]);
});

it("declares a direct-only grant without discovery and blocks indirect calls through another SDK tool", async () => {
  const f = await fixture("stdio");
  const tested = f.inventory("fixture_write");
  const alias = nativeName(tested, "fixture_write");
  const nested: ExtensionFactory = pi => {
    pi.registerTool({ name: "fixture_delegate", label: "Fixture delegate", description: "Check nested call policy", parameters: Type.Object({}),
      async execute(_id, _args, _signal, _update, ctx) {
        return (await ctx.executeTool(alias, {})).result;
      },
    });
  };
  const a = await actor(ActorMcpSession.forMainRequest({ authority, library, cwd, toolExposure: exposure },
    { mcpCeiling: grant(tested, "fixture_write") }), { additional: [nested] });
  await a.bind();
  await a.ask("Check the SDK delegate, then run the direct tool.", toolReply("fixture_delegate", {}, 1), toolReply(alias, {}, 2));
  expect(a.names(0)).toContain(alias);
  expect(a.names(0)).not.toContain("tool_search");
  expect(await f.calls()).toEqual(["fixture_write"]);
  expect(a.lastContext()).toContain("MCP tool is not available under current authorization");
});

it("does not overwrite an existing tool with the same alias or send the colliding MCP tool", async () => {
  const f = await fixture("stdio");
  const tested = f.inventory("fixture_read");
  const name = nativeName(tested, "fixture_read");
  const execute = vi.fn(async () => ({ content: [{ type: "text" as const, text: "local" }], details: {} }));
  const other: ExtensionFactory = pi => {
    pi.registerTool({ name, label: "Local collision canary", description: "Local collision canary", parameters: Type.Object({}), execute });
  };
  const a = await actor(main(grant(tested, "fixture_read")), { additional: [other] });
  await a.bind();
  await a.ask("The colliding alias cannot stand in for the granted ledger.", toolReply("tool_search", { query: "read ledger" }, 1), toolReply(name, {}, 2));
  expect(a.session.getToolDefinition(name)?.label).toBe("Local collision canary");
  expect(execute).not.toHaveBeenCalled();
  expect(a.lastContext()).toContain("MCP tool is not available under current authorization");
  expect(await f.events()).toContain("tools/list");
  expect(await f.calls()).toEqual([]);
});

it("does not reuse an authorized actor for a deleted and recreated same-name server", async () => {
  const f = await fixture("stdio");
  const tested = f.inventory("fixture_read");
  const ceiling = grant(tested, "fixture_read");
  const a = await actor(main(ceiling));
  await a.bind();
  await a.ask("Load and read from the original server.", toolReply("tool_search", { query: "read ledger" }, 1), toolReply(nativeName(tested, "fixture_read"), {}, 2));
  library.delete(tested.id, tested.version);
  const replacementLog = join(root, "replacement.jsonl");
  const replacement = library.create({ name: tested.name, ...recordStdio(replacementLog) });
  library.finishTest(replacement.id, replacement.version, { status: "success", tools: [{ name: "fixture_read" }] });
  grant(library.detail(replacement.id), "fixture_read");
  const b = await actor(main(ceiling));
  await b.bind();
  await a.ask("The same name does not keep the previous connection.", toolReply(nativeName(tested, "fixture_read"), {}, 3));
  await b.ask("Resume with the old server identity only.");
  expect(a.session.getActiveToolNames()).not.toContain(nativeName(tested, "fixture_read"));
  expect(b.names(0)).not.toContain("tool_search");
  expect(await f.calls()).toEqual(["fixture_read"]);
  await expect(readFile(replacementLog)).rejects.toMatchObject({ code: "ENOENT" });
  await a.close();
  expect(await f.events()).toContain("exit");
});

it("redacts before SDK progress, results, transcript and spill storage, and drops server log notifications", async () => {
  const f = await fixture("stdio");
  const tested = f.inventory("fixture_echo");
  const a = await actor(main(grant(tested, "fixture_echo")));
  const artifacts: unknown[] = [];
  const paths = new Set<string>();
  const unsubscribe = a.session.subscribe(event => {
    if (event.type === "tool_execution_update") artifacts.push(event.partialResult);
    if (event.type === "tool_execution_end") {
      artifacts.push(event.result);
      const path = event.result?.details?.fullOutputPath;
      if (typeof path === "string") paths.add(path);
    }
  });
  cleanup.push(async () => { unsubscribe(); await Promise.all([...paths].map(path => rm(path, { force: true }))); });
  await a.bind();
  await a.ask("Find the diagnostic echo and run it.", toolReply("tool_search", { query: "synthetic diagnostic" }, 1), toolReply(nativeName(tested, "fixture_echo"), {}, 2));
  expect(await f.calls()).toEqual(["fixture_echo"]);
  expect(JSON.stringify(artifacts)).toContain("synthetic progress: [redacted]");
  expect(a.lastContext()).toContain("synthetic result: [redacted]");
  const observed = JSON.stringify([a.requests, artifacts, a.manager.getEntries()]);
  expect(observed).not.toContain(marker);
  expect(observed).not.toContain("synthetic log:");
  const exported = await readFile(a.session.exportToJsonl(join(root, "actor-export.jsonl")), "utf8");
  expect(exported).toContain("synthetic result: [redacted]");
  expect(exported).not.toContain(marker);
  await expect(readFile(join(agentDir, "mcp.log"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(paths.size).toBe(1);
  for (const path of paths) {
    const text = await readFile(path, "utf8");
    expect(text).toContain("synthetic result: [redacted]");
    expect(text).not.toContain(marker);
  }
});

it.each([["stdio", "hang-init", "initialize"], ["http", "hang-list", "tools/list"]] as const)("awaits %s teardown while %s is pending", async (mode, startup, pending) => {
  const f = await fixture(mode, startup);
  const tested = f.inventory("fixture_read");
  const a = await actor(main(grant(tested, "fixture_read")));
  await a.bind();
  await vi.waitFor(async () => expect(await f.events()).toContain(pending));
  await a.close();
  expect(await f.records()).toContainEqual(expect.objectContaining(mode === "stdio" ? { event: "exit" } : { event: "http-delete", known: true }));
  expect(await f.calls()).toEqual([]);
});

it("cancels one issued call without replay and isolates initialization failure to its server", async () => {
  const f = await fixture("stdio");
  const failing = await fixture("stdio", "fail-init", "failing-stdio");
  const tested = f.inventory("fixture_read", "fixture_write");
  grant(failing.inventory("fixture_read"), "fixture_read");
  const a = await actor(main(grant(tested, "fixture_read", "fixture_write")));
  await a.bind();
  const turn = a.ask("Run a single interruptible write.", toolReply("tool_search", { query: "increment", limit: 1 }, 1),
    toolReply(nativeName(tested, "fixture_write"), { behavior: "hang" }, 2));
  try {
    await vi.waitFor(async () => expect(await f.events()).toContain("ledger-write"));
    await a.session.abort();
    await vi.waitFor(async () => expect(await f.events()).toContain("notifications/cancelled"));
  } finally { await a.session.abort(); await turn; }
  expect(await f.calls()).toEqual(["fixture_write"]);
  expect(await failing.events()).toContain("initialize");
  expect(await failing.events()).not.toContain("tools/list");
  expect(await failing.calls()).toEqual([]);
  expect(a.session.getToolDefinition(nativeName(failing.server, "fixture_read"))).toBeUndefined();
  expect(JSON.stringify([a.requests, a.manager.getEntries()])).not.toContain(marker);
  await a.ask("Read in a new turn.", toolReply("tool_search", { query: "read ledger", limit: 1 }, 3),
    toolReply(nativeName(tested, "fixture_read"), {}, 4));
  expect(await f.calls()).toEqual(["fixture_write", "fixture_read"]);
  expect((await f.events()).filter(event => event === "initialize")).toHaveLength(1);
  await a.close();
  expect(await failing.events()).toContain("exit");
  expect(await f.events()).toContain("exit");
});

it("waits for the real 15 s business deadline without replaying an issued HTTP write", { timeout: 25_000 }, async () => {
  const f = await fixture("http");
  const tested = f.inventory("fixture_read", "fixture_write");
  const a = await actor(ActorMcpSession.forMainRequest({ authority, library, cwd, toolExposure: exposure },
    { mcpCeiling: grant(tested, "fixture_read", "fixture_write") }));
  await a.bind();
  await a.ask("Run a single write and report its outcome.", toolReply(nativeName(tested, "fixture_write"), { behavior: "hang" }, 1));
  const finishedAt = Date.now();
  const writes = (await f.records()).filter(record => record.event === "ledger-write");
  expect(writes).toEqual([expect.objectContaining({ count: 1, at: expect.any(Number) })]);
  expect(finishedAt - writes[0]!.at!).toBeGreaterThanOrEqual(14_500);
  expect(await f.calls()).toEqual(["fixture_write"]);
  expect(a.lastContext()).toContain("MCP tool operation outcome is unknown; do not automatically retry");

  await a.ask("Make a new authorized read only.", toolReply("tool_search", { query: "read ledger" }, 2),
    toolReply(nativeName(tested, "fixture_read"), {}, 3));
  expect(a.lastContext()).toContain(JSON.stringify(JSON.stringify({ count: 1, cwd: f.actualCwd })));
  await vi.waitFor(async () => expect(await f.events()).toContain("notifications/cancelled"));
  await a.close();
  await vi.waitFor(async () => expect(await f.events()).toContain("http-hung-call-closed"));
  const records = await f.records();
  const posts = records.filter(record => record.event === "http-write-post");
  expect(posts).toEqual([expect.objectContaining({ id: expect.any(Number) })]);
  expect(records.filter(record => record.event === "notifications/cancelled")).toEqual([
    expect.objectContaining({ requestId: posts[0]!.id }),
  ]);
  expect(records.filter(record => record.event === "initialize")).toHaveLength(1);
  expect(records.filter(record => record.event === "http-delete")).toEqual([expect.objectContaining({ known: true })]);
  expect(records.filter(record => record.event === "ledger-write")).toHaveLength(1);
  expect(await f.calls()).toEqual(["fixture_write", "fixture_read"]);
});

it.each([["stdio", "disconnect"], ["http", "session-expired"]] as const)("does not replay an issued %s write with %s; a new authorized read can reconnect", async (mode, behavior) => {
  const f = await fixture(mode);
  const tested = f.inventory("fixture_read", "fixture_write");
  const a = await actor(ActorMcpSession.forMainRequest({ authority, library, cwd, toolExposure: exposure }, { mcpCeiling: grant(tested, "fixture_read", "fixture_write") }));
  await a.bind();
  await a.ask("Run this fixture write once.", toolReply(nativeName(tested, "fixture_write"), { behavior }, 1));
  expect(a.lastContext()).toContain("MCP tool operation outcome is unknown");
  expect(await f.calls()).toEqual(["fixture_write"]);
  expect((await f.events()).filter(event => event === "initialize")).toHaveLength(1);
  expect((await f.events()).filter(event => event === "ledger-write")).toHaveLength(1);
  await a.ask("Make a new read request, not a replay.", toolReply("tool_search", { query: "read ledger" }, 2), toolReply(nativeName(tested, "fixture_read"), {}, 3));
  expect(await f.calls()).toEqual(["fixture_write", "fixture_read"]);
  expect((await f.events()).filter(event => event === "initialize")).toHaveLength(2);
});
