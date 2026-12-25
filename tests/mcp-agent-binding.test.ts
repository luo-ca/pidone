import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { createAgentSession, ModelRuntime, type AgentSession } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { AgentFactory, tool, type ActorInput } from "../src/server/agents.js";
import { McpGrantAuthority } from "../src/server/mcp-grants.js";
import { McpLibrary } from "../src/server/mcp-library.js";
import { Store } from "../src/server/store.js";
import type { Role } from "../src/shared/contracts.js";
import type { McpRoleScope } from "../src/shared/mcp-grants.js";
import type { McpServerView } from "../src/shared/mcp-servers.js";
import { taskFixture, tempDir, testConfig } from "./helpers.js";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

const script = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const alias = (server: McpServerView, name: string) => `mcp__pd_${server.id.slice(4)}_v${server.connectionVersion}__${name}`;
const call = (name: string, args: object, id: number) => anthropicToolResponse(name, args, "tool_use", `toolu_actor_${id}`);
let root: string, cwd: string, config: ReturnType<typeof testConfig>;
let store: Store, library: McpLibrary, authority: McpGrantAuthority;
let cleanup: (() => void | Promise<void>)[];

beforeEach(async () => {
  root = await tempDir();
  cwd = join(root, "worktree");
  config = testConfig(cwd, join(root, "project-data"), 4310);
  cleanup = [];
  await Promise.all([cwd, config.piDir].map(dir => mkdir(dir, { recursive: true })));
  vi.stubEnv("PI_CODING_AGENT_DIR", config.piDir);
  store = new Store(":memory:");
  library = new McpLibrary(root);
  authority = new McpGrantAuthority(config.dataDir, library);
});
afterEach(async () => {
  try {
    const failures: unknown[] = [];
    for (const dispose of cleanup.reverse()) {
      try { await dispose(); } catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, "Actor fixture cleanup failed");
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    authority?.close();
    library?.close();
    store?.close();
    await rm(root, { recursive: true, force: true });
  }
});

async function fixture(mode: "stdio" | "http", startup = "ok") {
  const record = join(root, "wire.jsonl");
  let server: McpServerView;
  if (mode === "stdio") {
    await mkdir(join(cwd, "mcp-cwd"));
    server = library.create({ name: "ledger", command: process.execPath, args: [script, mode, record],
      cwd: "mcp-cwd", ...(startup !== "ok" && { env: { MCP_FIXTURE_STARTUP: startup } }) });
  } else {
    const child = spawn(process.execPath, [script, mode, record], { cwd, stdio: ["ignore", "pipe", "inherit"] });
    const closed = once(child, "close");
    cleanup.push(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    });
    const lines = createInterface({ input: child.stdout });
    try {
      const [url] = await once(lines, "line", { signal: AbortSignal.timeout(2_000) });
      server = library.create({ name: "ledger", url });
    } finally { lines.close(); }
  }
  library.finishTest(server.id, server.version, { status: "success", tools: ["fixture_read", "fixture_write"].map(name => ({ name })) });
  const reviewed = library.detail(server.id);
  const grant = (role: Role) => {
    authority.update({ roles: [{ role, expectedVersion: authority.snapshot(role).version, changes: [{
      action: "set", serverId: reviewed.id, expectedServerVersion: reviewed.version, connectionVersion: reviewed.connectionVersion,
      inventoryVersion: reviewed.inventory!.version, toolNames: ["fixture_read", "fixture_write"],
    }] }] });
    return authority.snapshot(role).scopes.map(scope => ({ ...scope, toolNames: ["fixture_read"] }));
  };
  const events = async (): Promise<{ event: string; name?: string; known?: boolean }[]> => {
    const body = await readFile(record, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    return body.trimEnd().split("\n").filter(Boolean).map(line => JSON.parse(line));
  };
  return { grant, events, read: alias(reviewed, "fixture_read"), write: alias(reviewed, "fixture_write"),
    actualCwd: mode === "stdio" ? join(cwd, "mcp-cwd") : cwd };
}

async function agentFactory(create?: typeof createAgentSession) {
  const replies: string[] = [];
  const requests: { tools?: { name: string }[]; messages: unknown }[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body));
    response.writeHead(200, { "content-type": "text/event-stream" }).end(replies.shift() ?? anthropicTextResponse("done"));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing fixture model port");
  const models = await ModelRuntime.create({ refreshOnCreate: false, modelsPath: null, authPath: join(root, "auth.json") });
  models.registerProvider("actor-model", { baseUrl: `http://127.0.0.1:${address.port}`, apiKey: "offline", api: "anthropic-messages",
    models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"], contextWindow: 32_000,
      maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  const factory = new AgentFactory(config, store, create, { models, provider: "actor-model", model: "fixture" });
  return { factory, replies, requests, names: (index: number) => requests[index]?.tools?.map(tool => tool.name) ?? [] };
}

function actorInput(role: Role, ceiling?: McpRoleScope): ActorInput {
  const taskId = role === "main" ? null : store.insertTask(taskFixture(store, { worktree: cwd })).id;
  const session = store.createSession(role, taskId ?? undefined);
  return { role, cwd, taskId, sessionId: session.id, name: role, tools: [tool("context_ping", "Read role context", z.object({}), () => role)],
    mcp: { authority, library, ceiling } };
}

it.each([["stdio", "main"], ["http", "worker"], ["stdio", "taskLead"]] as const)("keeps normal tools and runs exact %s scope through a real %s Actor", async (mode, role) => {
  const f = await fixture(mode);
  const ceiling = f.grant(role);
  const h = await agentFactory();
  const skill = await h.factory.resources.createSkill({ name: "selected-method", description: "Selected role method." });
  await h.factory.resources.setRoleSkill(role, skill.id, true, skill.selectionVersion);
  const extensions = join(config.piDir, "extensions");
  await mkdir(extensions);
  await writeFile(join(extensions, "ready.ts"), `export default function (pi) {
    pi.on('session_start', () => pi.registerTool({ name: 'ready_echo', label: 'Ready', description: 'Local extension ready',
      parameters: { type: 'object', properties: {} }, execute: async () => ({ content: [], details: {} }) }));
  }`);
  await writeFile(join(cwd, "ordinary.txt"), "built-in read canary");
  const actor = await h.factory.createActor(actorInput(role, ceiling));
  cleanup.push(() => actor.dispose());
  expect(actor.sdk.resourceLoader.getSkills().skills.map(skill => skill.name)).toContain("selected-method");
  expect(actor.sdk.extensionRunner.getCommand("mcp")).toBeUndefined();
  const handoff = role === "main" ? { started() {}, mcpCeiling: ceiling } : undefined;
  if (role === "main") {
    await expect(actor.run("Mismatched admission")).rejects.toMatchObject({ code: "MCP_SCOPE_CHANGED" });
    expect(h.requests).toHaveLength(0);
  }
  h.replies.push(call("read", { path: "ordinary.txt" }, 1), call("tool_search", { query: "read fixture ledger" }, 2),
    call(f.read, {}, 3), call(f.write, {}, 4));
  expect(await actor.run("Read the local file, search the ledger, and verify exact permission.", undefined, undefined, handoff)).toBe("done");
  expect(h.names(0)).toEqual(expect.arrayContaining(["read", "bash", "edit", "write", "context_ping", "ready_echo", "tool_search"]));
  expect(h.names(0)).not.toContain(f.read);
  expect(h.names(2)).toContain(f.read);
  expect(actor.sdk.getToolDefinition(f.write)).toBeUndefined();
  const context = JSON.stringify(h.requests.at(-1)?.messages);
  expect(context).toContain("built-in read canary");
  expect(context).toContain(JSON.stringify(f.actualCwd).slice(1, -1));
  const wire = await f.events();
  expect(wire.map(({ event }) => event)).toContain("tools/list");
  expect(wire.filter(({ event }) => event === "tools/call").map(({ name }) => name)).toEqual(["fixture_read"]);
  const dispose = actor.dispose();
  expect(actor.dispose()).toBe(dispose);
  expect(actor.sdk.getCallableToolNames()).not.toContain(f.read);
  await dispose;
  expect(await f.events()).toContainEqual(expect.objectContaining(mode === "stdio" ? { event: "exit" } : { event: "http-delete", known: true }));
  await expect(actor.run("Never restart a disposed Actor", undefined, undefined, handoff)).rejects.toMatchObject({ name: "AbortError" });
});

it.each(["no binding", "no snapshot", "handoff only"] as const)("does not start a server or register search for %s", async scenario => {
  const f = await fixture("stdio");
  const ceiling = f.grant("main");
  const canary = join(root, "ambient.jsonl");
  const ambient = { command: process.execPath, args: [script, "stdio", canary] };
  const packagePath = join(config.piDir, "extensions");
  await Promise.all([packagePath, join(cwd, ".pi")].map(dir => mkdir(dir)));
  await Promise.all([
    writeFile(join(config.piDir, "mcp.json"), JSON.stringify({ mcpServers: { global: ambient } })),
    writeFile(join(cwd, ".pi", "mcp.json"), JSON.stringify({ mcpServers: { project: ambient } })),
    writeFile(join(packagePath, "register.ts"), `export default function (pi) {
      pi.registerMcpServer('dynamic', ${JSON.stringify(ambient)});
    }`),
  ]);
  const input = actorInput("main");
  if (scenario === "no binding") delete input.mcp;
  const h = await agentFactory();
  const actor = await h.factory.createActor(input);
  cleanup.push(() => actor.dispose());
  if (scenario === "handoff only") {
    await expect(actor.run("Unbound ceiling", undefined, undefined, { started() {}, mcpCeiling: ceiling }))
      .rejects.toMatchObject({ code: "MCP_SCOPE_CHANGED" });
    expect(h.requests).toHaveLength(0);
  }
  expect(await actor.run("No admitted tools.")).toBe("done");
  expect(h.names(0)).toEqual(expect.arrayContaining(["read", "bash", "edit", "write", "context_ping"]));
  expect(h.names(0)).not.toContain("tool_search");
  expect(actor.sdk.getToolDefinition(f.read)).toBeUndefined();
  await actor.dispose();
  expect(await f.events()).toEqual([]);
  await expect(readFile(canary)).rejects.toMatchObject({ code: "ENOENT" });
});

it.each(["create", "bind", "post-bind", "dispose", "shutdown"] as const)("releases available resources after %s failure", async phase => {
  const f = await fixture("stdio", "hang-init");
  const limit = f.grant("main");
  const reachedWire = () => vi.waitFor(async () => {
    expect(await f.events()).toContainEqual(expect.objectContaining({ event: "initialize" }));
  }, { timeout: 2_000 });
  const failure = new Error(`fixture ${phase} failure`);
  let sdk: AgentSession | undefined;
  const create: typeof createAgentSession = async options => {
    if (phase === "create") throw failure;
    const result = await createAgentSession(options);
    sdk = result.session;
    vi.spyOn(sdk, "dispose");
    const bind = sdk.bindExtensions.bind(sdk);
    vi.spyOn(sdk, "bindExtensions").mockImplementation(async bindings => {
      await bind(bindings);
      await reachedWire();
      if (phase === "bind") throw failure;
    });
    return result;
  };
  const { factory } = await agentFactory(create);
  const input = actorInput("main", limit);
  if (phase === "post-bind") vi.spyOn(store, "putExecution").mockImplementationOnce(() => { throw failure; });
  if (phase === "shutdown") {
    const actor = await factory.createActor(input);
    const shutdown = vi.spyOn(actor.sdk.extensionRunner, "emit").mockRejectedValueOnce(failure);
    await actor.dispose();
    expect(shutdown).toHaveBeenCalledWith({ type: "session_shutdown", reason: "quit" });
  } else if (phase === "dispose") {
    const actor = await factory.createActor(input);
    const put = vi.spyOn(store, "putExecution").mockImplementationOnce(() => { throw failure; });
    const disposed = actor.dispose();
    expect(actor.dispose()).toBe(disposed);
    try { await expect(disposed).rejects.toThrow(failure.message); }
    finally { put.mockRestore(); }
  } else {
    await expect(factory.createActor(input)).rejects.toThrow(failure.message);
  }
  if (phase === "create") {
    expect(await f.events()).toEqual([]);
  } else {
    expect(sdk?.dispose).toHaveBeenCalledTimes(1);
    expect(await f.events()).toContainEqual(expect.objectContaining({ event: "exit" }));
    expect((await f.events()).map(({ event }) => event)).not.toContain("tools/list");
  }
});
