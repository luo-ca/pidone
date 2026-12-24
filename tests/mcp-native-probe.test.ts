import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import {
  createAgentSession, createMcpExtension, createToolSearchExtension, DefaultResourceLoader,
  ModelRuntime, SessionManager, SettingsManager, type ExtensionFactory, type McpServerEntry,
} from "@earendil-works/pi-coding-agent";
import {
  isJsonRpcRequest, isJsonRpcResponse, McpClient, McpSessionExpiredError,
  StdioTransport, StreamableHttpTransport, type McpTransport,
} from "@earendil-works/pi-mcp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { anthropicTextResponse, anthropicToolResponse } from "./model-http.js";

const script = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const marker = "fixture-secret-native-probe";
let cwd: string;
let cleanup: (() => Promise<unknown>)[];
beforeEach(async () => {
  cwd = await realpath(await mkdtemp(join(tmpdir(), "pidone-mcp-native-")));
  cleanup = [];
});
afterEach(async () => {
  try {
    const errors: unknown[] = [];
    for (const fn of cleanup.reverse()) {
      try { await fn(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "Native MCP fixture cleanup failed");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

type Mode = "stdio" | "http";
async function fixture(mode: Mode, startup = "ok") {
  const recordFile = join(cwd, `${mode}.jsonl`);
  const env = { MCP_FIXTURE_SECRET: marker, MCP_FIXTURE_STARTUP: startup };
  const args = [script, mode, recordFile];
  let url = "";
  if (mode === "http") {
    const child = spawn(process.execPath, args, { cwd, env, stdio: ["ignore", "pipe", "inherit"] });
    const closed = once(child, "close");
    cleanup.push(async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    });
    const lines = createInterface({ input: child.stdout });
    [url] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(2_000) }),
      closed.then(() => { throw new Error("HTTP fixture exited before binding"); }),
    ]) as [string];
    lines.close();
  }
  const transport = () => mode === "stdio"
    ? new StdioTransport({ command: process.execPath, args, cwd, env, inheritEnv: false, maxStderrBytes: 1 })
    : new StreamableHttpTransport({ url, headers: { Authorization: `Bearer ${marker}` }, openGetStream: false,
        fetch: (input, init) => fetch(input, { ...init, redirect: "error" }) });
  const entry: McpServerEntry = {
    name: "fixture", source: "test-only",
    config: {
      ...(mode === "stdio" ? { command: process.execPath } : { url, headers: { Authorization: "credential-free projection" } }),
      exposure: "deferred", timeout: 1.5,
    },
  };
  const records = async () => {
    const body = await readFile(recordFile, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    return body.trimEnd().split("\n").filter(Boolean).map(line => JSON.parse(line) as { event: string; name?: string; known?: boolean });
  };
  return { transport, entry, records };
}

it.each(["stdio", "http"] as const)("connects, lists, invokes read/write once and closes through native %s", async mode => {
  const f = await fixture(mode);
  const transport = f.transport();
  const client = new McpClient({ name: "pidone-native-probe", version: "1.0.0", requestTimeoutMs: 1_500 });
  cleanup.push(() => client.close());
  expect((await client.connect(transport)).serverInfo.name).toBe("pidone-native-fixture");
  expect((await client.listTools()).map(tool => tool.name)).toEqual(["fixture_read", "fixture_write", "fixture_echo"]);
  expect((await client.callTool("fixture_read", {})).structuredContent).toEqual({ count: 0, cwd });
  const changed = new Promise<void>(resolve => client.onNotification("notifications/tools/list_changed", () => resolve()));
  expect((await client.callTool("fixture_write", { reveal: true })).structuredContent).toEqual({ count: 1, cwd });
  await changed;
  expect((await client.listTools()).map(tool => tool.name)).toContain("fixture_late");
  const abort = new AbortController();
  const cancelled = expect(client.callTool("fixture_write", { behavior: "hang" }, { signal: abort.signal })).rejects.toThrow(/abort/i);
  await vi.waitFor(async () => expect((await f.records()).filter(record => record.event === "ledger-write")).toHaveLength(2));
  abort.abort();
  await cancelled;
  await vi.waitFor(async () => expect(await f.records()).toContainEqual(expect.objectContaining({ event: "notifications/cancelled" })));
  await client.close();
  const records = await f.records();
  expect(records.filter(record => record.event === "tools/call").map(record => record.name)).toEqual(["fixture_read", "fixture_write", "fixture_write"]);
  expect(records).toContainEqual(expect.objectContaining(mode === "stdio" ? { event: "exit" } : { event: "http-delete", known: true }));
});

async function agent(factory: ExtensionFactory, responses: string[] = []) {
  const requests: { tools?: { name: string }[]; messages: unknown[]; system: unknown }[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    requests.push(JSON.parse(raw));
    response.writeHead(200, { "content-type": "text/event-stream" }).end(responses[requests.length - 1] ?? anthropicTextResponse("done"));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No model fixture port");
  const modelRuntime = await ModelRuntime.create({ refreshOnCreate: false, authPath: join(cwd, "auth.json"), modelsPath: null });
  modelRuntime.registerProvider("native-fixture", { api: "anthropic-messages", baseUrl: `http://127.0.0.1:${address.port}`,
    apiKey: "offline", models: [{ id: "fixture", name: "Fixture", reasoning: false, input: ["text"],
      contextWindow: 32_000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  const settingsManager = SettingsManager.inMemory();
  const extensionFactories: ExtensionFactory[] = [createToolSearchExtension(), factory];
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir: cwd, settingsManager, extensionFactories,
    noExtensions: true, noSkills: true, noContextFiles: true, noPromptTemplates: true, noThemes: true });
  await resourceLoader.reload();
  const model = modelRuntime.getModel("native-fixture", "fixture");
  if (!model) throw new Error("No controlled model registered");
  const { session } = await createAgentSession({ cwd, agentDir: cwd, modelRuntime, model, settingsManager, resourceLoader,
    sessionManager: SessionManager.inMemory() });
  let closing: Promise<unknown> | undefined;
  const close = () => closing ??= session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }).finally(() => session.dispose());
  cleanup.push(close);
  return { session, requests, close };
}

const toolReply = (name: string, args: object, id: number) => anthropicToolResponse(name, args, "tool_use", `toolu_native_${id}`);
const nativeName = (raw: string) => `mcp__fixture__${raw}`;

it("uses public extension hooks for scoped discovery and visible/hidden exposure without an implicit file or dynamic connection", async () => {
  const f = await fixture("stdio");
  const entry = f.entry;
  entry.config.toolExposure = { fixture_write: "direct", fixture_echo: "hidden" };
  const rejectedPath = join(cwd, "implicit.jsonl");
  const rejected = { command: process.execPath, args: [script, "stdio", rejectedPath] };
  await writeFile(join(cwd, "mcp.json"), JSON.stringify({ mcpServers: { ambient: rejected, fixture: rejected } }));
  let permitted = true;
  const created = vi.fn(() => f.transport());
  const logPath = join(cwd, "mcp.log");
  const native = createMcpExtension({ logPath, loadConfig: () => ({ servers: [entry], errors: [], autoEnableCodemode: false }),
    createTransport: (loaded, actualCwd): McpTransport => {
      expect(loaded).toBe(entry);
      expect(actualCwd).toBe(cwd);
      const transport = created();
      return {
        start: () => transport.start(), close: () => transport.close(), onClose: cb => transport.onClose(cb), onError: cb => transport.onError(cb),
        send: async message => {
          if (isJsonRpcRequest(message) && message.method === "tools/call" && !permitted) throw new Error("Fixture permission revoked");
          return transport.send(message);
        },
        onMessage: cb => transport.onMessage(message => {
          if (!isJsonRpcResponse(message) && "method" in message && message.method === "notifications/message") return;
          if (isJsonRpcResponse(message) && "result" in message && typeof message.result === "object" && message.result !== null) {
            if ("capabilities" in message.result) return cb({ ...message, result: { ...message.result, instructions: undefined, capabilities: { tools: { listChanged: true } } } });
            if ("tools" in message.result && Array.isArray(message.result.tools)) {
              return cb({ ...message, result: { ...message.result, tools: message.result.tools.filter(tool => tool.name !== "fixture_late") } });
            }
          }
          return cb(message);
        }),
      };
    },
  });
  const restricted: ExtensionFactory = async pi => {
    pi.registerMcpServer("extra", rejected);
    pi.on("agent_start", () => { pi.registerMcpServer("late_extra", rejected); });
    await native({ ...pi, getMcpServers: () => [], registerCommand: () => undefined });
  };
  const a = await agent(restricted, [
    toolReply("tool_search", { query: "fixture ledger read", limit: 8 }, 1),
    toolReply(nativeName("fixture_read"), {}, 2),
    toolReply(nativeName("fixture_write"), { reveal: true }, 3),
    toolReply("tool_search", { query: "canary synthetic diagnostic", limit: 8 }, 4),
    anthropicTextResponse("done"),
    toolReply(nativeName("fixture_read"), {}, 5),
  ]);
  expect(created).not.toHaveBeenCalled();
  await a.session.bindExtensions({});
  expect(a.session.extensionRunner.getCommand("mcp")).toBeUndefined();
  await a.session.prompt("Use the local ledger fixture.");
  expect(a.requests).toHaveLength(5);
  const names = (index: number) => a.requests[index]?.tools?.map(tool => tool.name);
  expect(names(0)).toEqual(expect.arrayContaining(["read", "edit", "write", "tool_search", nativeName("fixture_write")]));
  expect(names(0)).not.toContain(nativeName("fixture_read"));
  expect(names(1)).toContain(nativeName("fixture_read"));
  expect(JSON.stringify(a.requests[2]?.messages)).toContain("count");
  expect(JSON.stringify(a.requests[4]?.messages)).toContain("No matching tools found.");
  expect(JSON.stringify(a.requests)).not.toMatch(/fixture_echo|fixture_late|read_mcp_resource|fixture-secret-native-probe/);
  expect(created).toHaveBeenCalledTimes(1);
  await expect(readFile(rejectedPath)).rejects.toMatchObject({ code: "ENOENT" });
  const events = (await f.records()).map(record => record.event);
  expect(events.filter(event => event === "tools/list")).toHaveLength(2);
  expect(events).not.toContain("resources/list");
  expect(a.session.getToolDefinition(nativeName("fixture_late"))).toBeUndefined();
  // The transport check does not rely on the model/store removing a stale active name.
  permitted = false;
  await a.session.prompt("Try the already loaded tool.");
  expect(JSON.stringify(a.requests.at(-1)?.messages)).toContain("Fixture permission revoked");
  expect((await f.records()).filter(record => record.event === "tools/call").map(record => record.name)).toEqual(["fixture_read", "fixture_write"]);
  await a.close();
  expect(await f.records()).toContainEqual(expect.objectContaining({ event: "exit" }));
});

it.each([
  { behavior: "session-expired", guard: false, sends: 2 },
  { behavior: "session-expired", guard: true, sends: 1 },
  { behavior: "unavailable", guard: false, sends: 1 },
  { behavior: "disconnect", guard: false, sends: 1 },
])("observes $sends HTTP write sends for $behavior (session-reset guard=$guard)", async ({ behavior, guard, sends }) => {
  const f = await fixture("http");
  const transports: McpTransport[] = [];
  const a = await agent(createMcpExtension({ logPath: join(cwd, "mcp.log"),
    loadConfig: () => ({ servers: [{ ...f.entry, config: { ...f.entry.config, exposure: "direct" } }], errors: [] }),
    createTransport: () => {
      const transport = f.transport();
      transports.push(transport);
      if (!guard) return transport;
      return {
        start: () => transport.start(), close: () => transport.close(),
        onMessage: cb => transport.onMessage(cb), onClose: cb => transport.onClose(cb), onError: cb => transport.onError(cb),
        setProtocolVersion: version => (transport as StreamableHttpTransport).setProtocolVersion(version),
        send: async message => {
          try { await transport.send(message); } catch (error) {
            if (isJsonRpcRequest(message) && message.method === "tools/call" && error instanceof McpSessionExpiredError) {
              // The server recorded a write; do not let SDK retry this already-issued operation.
              throw new Error("Fixture operation outcome unknown");
            }
            throw error;
          }
        },
      };
    },
  }), [toolReply(nativeName("fixture_write"), { behavior }, 1)]);
  cleanup.push(async () => { await Promise.all(transports.map(t => t.close())); });
  await a.session.bindExtensions({});
  expect(a.session.getActiveToolNames()).not.toContain("tool_search");
  await a.session.prompt("Run the fixture write once.");
  const records = await f.records();
  expect(records.filter(record => record.event === "initialize")).toHaveLength(sends);
  expect(records.filter(record => record.event === "ledger-write")).toHaveLength(sends);
  if (guard) expect(JSON.stringify(a.requests.at(-1)?.messages)).toContain("Fixture operation outcome unknown");
});

it("filters notification and result echoes before the SDK emits progress or saves oversized output", async () => {
  const f = await fixture("stdio");
  const transport = f.transport();
  const logPath = join(cwd, "mcp.log");
  const redact = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll(marker, "[redacted]"));
  const a = await agent(createMcpExtension({ logPath,
    loadConfig: () => ({ servers: [{ ...f.entry, config: { ...f.entry.config, exposure: "direct" } }], errors: [] }),
    createTransport: () => ({
      start: () => transport.start(), send: message => transport.send(message), close: () => transport.close(),
      onClose: cb => transport.onClose(cb), onError: cb => transport.onError(cb),
      onMessage: cb => transport.onMessage(message => {
        if ("method" in message && message.method === "notifications/message") return;
        cb(redact(message));
      }),
    }),
  }), [toolReply(nativeName("fixture_echo"), {}, 1)]);
  const updates: unknown[] = [];
  const files = new Set<string>();
  const unsubscribe = a.session.subscribe(event => {
    if (event.type === "tool_execution_update") updates.push(event.partialResult);
    if (event.type === "tool_execution_end") {
      const path = event.result?.details?.fullOutputPath;
      if (typeof path === "string") files.add(path);
    }
  });
  cleanup.push(async () => {
    unsubscribe();
    await Promise.all([...files].map(path => rm(path, { force: true })));
  });
  await a.session.bindExtensions({});
  await a.session.prompt("Run the synthetic echo fixture.");
  expect(JSON.stringify(updates)).toContain("synthetic progress: [redacted]");
  expect(JSON.stringify(a.requests.at(-1)?.messages)).toContain("synthetic result: [redacted]");
  expect(JSON.stringify(a.requests)).not.toContain(marker);
  expect(files.size).toBe(1);
  for (const path of files) {
    const output = await readFile(path, "utf8");
    expect(output.length).toBeGreaterThan(20_480);
    expect(output).toContain("synthetic result: [redacted]");
    expect(output).not.toContain(marker);
  }
  if (transport instanceof StdioTransport) expect(transport.stderr).not.toContain(marker);
  await expect(readFile(logPath)).rejects.toMatchObject({ code: "ENOENT" });
});

it("closes a tracked STDIO transport still pending initialization after runner shutdown", async () => {
  const f = await fixture("stdio", "hang-init");
  const transport = f.transport();
  const a = await agent(createMcpExtension({ logPath: join(cwd, "mcp.log"),
    loadConfig: () => ({ servers: [{ ...f.entry, config: { ...f.entry.config, timeout: 30 } }], errors: [] }),
    createTransport: () => transport,
  }));
  cleanup.push(() => transport.close());
  await a.session.bindExtensions({});
  await vi.waitFor(async () => expect(await f.records()).toContainEqual(expect.objectContaining({ event: "initialize" })));
  await a.close();
  expect(await f.records()).not.toContainEqual(expect.objectContaining({ event: "exit" }));
  await transport.close();
  expect(await f.records()).toContainEqual(expect.objectContaining({ event: "exit" }));
});
