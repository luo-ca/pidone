import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { isJsonRpcRequest, McpClient, McpSessionExpiredError, McpTimeoutError } from "@earendil-works/pi-mcp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createManagedMcpTransport, isSafeWindowsMcpExecutable, resolveMcpStdioCommand, resolveMcpStdioCwd,
  type ManagedMcpTransport, type McpTransportAccess,
} from "../src/server/mcp-transport.js";

const nativeFixture = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const argvFixture = fileURLToPath(new URL("./fixtures/mcp-transport/argv.mjs", import.meta.url));
const descendantFixture = fileURLToPath(new URL("./fixtures/mcp-transport/descendant.mjs", import.meta.url));
const marker = "fixture-secret-managed-transport";
const windows = process.platform === "win32";
const nodeCommand = windows ? process.execPath : "node";
let root: string;
let cleanup: (() => Promise<unknown>)[];
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "pidone-mcp-transport-")));
  cleanup = [];
});
afterEach(async () => {
  try {
    const results: unknown[] = [];
    for (const close of cleanup.reverse()) {
      try { await close(); } catch (error) { results.push(error); }
    }
    if (results.length) throw new AggregateError(results, "MCP transport fixture cleanup failed");
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});

const allow = () => true;
const options = () => ({ baseCwd: root, authorize: allow });
function tracked(transport: ManagedMcpTransport) {
  cleanup.push(() => transport.close());
  return transport;
}
const client = () => new McpClient({ name: "managed-transport-test", version: "1.0.0", requestTimeoutMs: 1_500 });
async function records(filename: string) {
  const data = await readFile(filename, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  return data.split("\n").filter(Boolean).map(line => JSON.parse(line) as { event: string; known?: boolean; pid?: number; code?: number });
}
async function fixtureHttp() {
  const filename = join(root, "events.jsonl");
  const child = spawn(process.execPath, [nativeFixture, "http", filename], { cwd: root, stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(child, "close");
  cleanup.push(async () => { if (child.exitCode === null && child.signalCode === null) child.kill(); await closed; });
  const lines = createInterface({ input: child.stdout });
  try {
    const [url] = await once(lines, "line", { signal: AbortSignal.timeout(2_000) }) as [string];
    return { url, events: () => records(filename) };
  } finally { lines.close(); }
}
async function listening(serve: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(serve).listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanup.push(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No fixture port");
  return `http://127.0.0.1:${address.port}/mcp`;
}

it("uses the confirmed real cwd and explicit argv with only startup and configured env", async () => {
  const cwd = join(root, "work with spaces");
  await mkdir(cwd);
  const observations = join(root, "observed.json");
  const logs = join(root, "stdio.jsonl");
  const argv = ["", "an argument with spaces", "$(not-a-command)", "quotes \" and & | ;"];
  vi.stubEnv("PATH", [".", dirname(process.execPath)].join(windows ? ";" : ":"));
  vi.stubEnv("NODE_OPTIONS", "--no-warnings");
  vi.stubEnv("MCP_TRANSPORT_HOST_CANARY", "fixture-secret-host-only");
  const conf = { command: nodeCommand, args: [argvFixture, observations, nativeFixture, logs, ...argv],
    cwd: "work with spaces", env: { MCP_FIXTURE_VALUE: "prefix:${MCP_TRANSPORT_VALUE}:suffix" } };
  expect(resolveMcpStdioCwd(root, conf.cwd)).toBe(cwd); // No credential resolution in preview.
  vi.stubEnv("MCP_TRANSPORT_VALUE", "${MCP_TRANSPORT_OTHER} $(not-a-command)");
  const transport = tracked(createManagedMcpTransport(conf, {
    ...options(), expectedCwd: cwd, expectedCommand: resolveMcpStdioCommand(conf.command, cwd),
  }));
  const mcp = client();
  await mcp.connect(transport);
  expect(await mcp.listTools()).toHaveLength(3);
  expect(JSON.parse(await readFile(observations, "utf8"))).toEqual({
    cwd, args: argv, syntheticReferenceIsLiteral: true, inheritedCanary: false, inheritedRuntimeFlags: false, hasPath: true,
  });
  expect(transport.redactText("echo: ${MCP_TRANSPORT_OTHER} $(not-a-command)")).toBe("echo: [redacted]");
  await mcp.close();
  expect(await records(logs)).toContainEqual(expect.objectContaining({ event: "exit" }));
});

it("rejects an invalid base, non-directory, changed target, and denied startup before spawning", async () => {
  const filename = join(root, "not-a-directory");
  await writeFile(filename, "synthetic");
  const config = { command: process.execPath, args: [nativeFixture, "stdio", join(root, "stdio.jsonl")] };
  expect(resolveMcpStdioCwd(root)).toBe(root);
  expect(resolveMcpStdioCwd(root, root)).toBe(root);
  for (const invalid of ["", filename, "missing-directory"]) expect(() => resolveMcpStdioCwd(root, invalid)).toThrow(/working directory/);
  expect(() => resolveMcpStdioCwd(".", root)).toThrow(/working directory/);
  expect(() => createManagedMcpTransport(config, { ...options(), expectedCwd: `${root}-old` })).toThrow(/since confirmation/);
  let permitted = true;
  const transport = tracked(createManagedMcpTransport(config, { ...options(), authorize: () => permitted }));
  permitted = false;
  await expect(client().connect(transport)).rejects.toMatchObject({ code: "denied" });
  expect(await records(config.args[2]!)).toEqual([]);
});

it.skipIf(windows)("rechecks symlink cwd between construction and spawn; refuses implicit POSIX shell fallback", async () => {
  const first = join(root, "old");
  const second = join(root, "new");
  await Promise.all([mkdir(first), mkdir(second)]);
  const alias = join(root, "alias");
  await symlink(first, alias);
  const command = join(root, "not-a-script");
  await writeFile(command, "exit 0\n", { mode: 0o700 });
  const wrongCwd = tracked(createManagedMcpTransport({ command: process.execPath, cwd: "alias" }, options()));
  await rm(alias);
  await symlink(second, alias);
  await expect(wrongCwd.start()).rejects.toThrow(/changed before start/);
  const plainText = tracked(createManagedMcpTransport({ command }, options()));
  await expect(plainText.start()).rejects.toMatchObject({ code: "configuration" });
});

it.skipIf(process.platform !== "linux")("refuses to start a different executable after confirmation", async () => {
  const first = await realpath(process.execPath);
  const second = join(root, "replacement-node");
  await cp(first, second);
  const command = join(root, "server-node");
  await symlink(first, command);
  const expectedCommand = resolveMcpStdioCommand(command, root);
  expect(expectedCommand).toBe(first);
  const file = join(root, "changed-command.jsonl");
  const transport = tracked(createManagedMcpTransport({ command, args: [nativeFixture, "stdio", file] }, {
    ...options(), expectedCwd: root, expectedCommand,
  }));
  await rm(command);
  await symlink(second, command);
  expect(resolveMcpStdioCommand(command, root)).toBe(second);
  await expect(transport.start()).rejects.toMatchObject({ code: "configuration", message: "MCP executable changed since confirmation" });
  expect(await records(file)).toEqual([]);
});

it("requires a local drive-absolute .exe on Windows, allowing spaces and case differences", () => {
  for (const candidate of [String.raw`C:\Program Files\nodejs\NODE.EXE`, "z:/other/node.exe"]) {
    expect(isSafeWindowsMcpExecutable(candidate), candidate).toBe(true);
  }
  for (const candidate of ["node.exe", "node", String.raw`C:node.exe`, String.raw`\node.exe`,
    String.raw`\\host\share\node.exe`, String.raw`\\?\C:\node.exe`, "C:/node.cmd", "C:/node.BAT", "C:/node.com",
    "C:/node.exe:stream", "C:/NUL.exe", "C:/a. /node.exe", '"C:/file.exe"', "C:/x\0.exe"]) {
    expect(isSafeWindowsMcpExecutable(candidate), candidate).toBe(false);
  }
});

it("rejects missing or whitespace variables, execution syntax, reserved headers, and target-embedded credentials", () => {
  const url = "https://example.test/mcp";
  vi.stubEnv("MCP_TRANSPORT_VALUE", undefined);
  const config = { url, headers: { Authorization: "Bearer ${MCP_TRANSPORT_VALUE}" } };
  expect(() => createManagedMcpTransport(config, options())).toThrow(/MCP_TRANSPORT_VALUE is missing or empty/);
  vi.stubEnv("MCP_TRANSPORT_VALUE", "  ");
  expect(() => createManagedMcpTransport(config, options())).toThrow(/MCP_TRANSPORT_VALUE is missing or empty/);
  vi.stubEnv("MCP_TRANSPORT_VALUE", "abc\r\ninvalid");
  expect(() => createManagedMcpTransport(config, options())).toThrow(/unsupported characters/);
  for (const value of ["!secret-command", "$(secret-command)", "${invalid-name}", "\\${VAR}"]) {
    expect(() => createManagedMcpTransport({ url, headers: { Authorization: value } }, options())).toThrow(/literal text/);
  }
  expect(() => createManagedMcpTransport({ url, headers: { Host: "other.example.test" } }, options())).toThrow(/MCP credentials/);
  expect(() => createManagedMcpTransport({ url: `${url}/${marker}`, headers: { Authorization: `Bearer ${marker}` } }, options())).toThrow(/target contains/);
  expect(() => createManagedMcpTransport({ url: `${url}/%66${marker.slice(1)}`, headers: { Authorization: `Bearer ${marker}` } }, options())).toThrow(/target contains/);
  expect(() => createManagedMcpTransport({ url: `http://user:${marker}@example.test/` }, options())).toThrow(/without credentials/);
});

it("uses Bearer references with real native HTTP and rechecks the specific POST at final dispatch; only DELETE bypasses a revoked grant", async () => {
  const f = await fixtureHttp();
  vi.stubEnv("MCP_TRANSPORT_VALUE", marker);
  let permit = true;
  const seen: McpTransportAccess[] = [];
  const transport = tracked(createManagedMcpTransport({ url: f.url, headers: { Authorization: "Bearer ${MCP_TRANSPORT_VALUE}" } }, {
    ...options(), openGetStream: false,
    authorize: access => {
      seen.push(access);
      if (access.phase === "send" && isJsonRpcRequest(access.message) && access.message.method === "tools/call" && (access.message.params as { name?: string } | undefined)?.name === "fixture_write") {
        // Native send awaits header assembly; revoke in that gap.
        queueMicrotask(() => { permit = false; });
      }
      return permit;
    },
  }));
  const mcp = client();
  const result = await mcp.connect(transport);
  expect(transport.redactText(result.instructions!)).toBe("Synthetic instruction echo: [redacted]");
  expect((await mcp.listTools()).map(tool => tool.name)).toContain("fixture_echo");
  await expect(mcp.callTool("fixture_write", {})).rejects.toMatchObject({ code: "denied" });
  expect(seen).toContainEqual(expect.objectContaining({ phase: "dispatch", method: "POST", message: expect.objectContaining({
    method: "tools/call", params: { name: "fixture_write", arguments: {} },
  }) }));
  expect(transport.close()).toBe(transport.close());
  await mcp.close();
  const events = await f.events();
  expect(events.filter(event => event.event === "tools/call" || event.event === "http-get-stream")).toEqual([]);
  expect(events.filter(event => event.event === "http-delete")).toEqual([expect.objectContaining({ known: true })]);
});

it("does not follow redirects even within the same origin, disclose response diagnostics, or initiate OAuth", async () => {
  const addresses: (string | undefined)[] = [];
  const redirected = vi.fn((_request: IncomingMessage, response: ServerResponse) => { response.end(); });
  const dest = await listening(redirected);
  const arrivals: boolean[] = [];
  const url = await listening((request, response) => {
    if (request.url === "/redirect") { redirected(request, response); return; }
    request.resume();
    arrivals.push(request.headers.authorization === `Bearer ${marker}`);
    if (addresses.length) response.writeHead(307, { Location: addresses.shift()! }).end();
    else response.writeHead(401, { "WWW-Authenticate": `Bearer resource_metadata="${dest}"` }).end(`echo: ${marker}`);
  });
  addresses.push("/redirect", dest);
  for (let i = 0; i < 3; i++) {
    const transport = tracked(createManagedMcpTransport({ url, headers: { Authorization: `Bearer ${marker}` } }, options()));
    const error = await client().connect(transport).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toContain(marker);
    expect(error).not.toHaveProperty("cause");
    expect(error).not.toHaveProperty("wwwAuthenticate");
    if (i === 2) expect(error).toMatchObject({ status: 401, body: "" });
  }
  expect(arrivals).toEqual([true, true, true]);
  expect(redirected).not.toHaveBeenCalled();
});

it.each(["session-expired", "disconnect", "unavailable"] as const)("does not duplicate an issued business POST on %s", async behavior => {
  const f = await fixtureHttp();
  const transport = tracked(createManagedMcpTransport({ url: f.url }, { ...options(), openGetStream: false }));
  const mcp = client();
  await mcp.connect(transport);
  const error = await mcp.callTool("fixture_write", { behavior }).catch((reason: unknown) => reason);
  expect(error).toMatchObject({ code: "outcome-unknown" });
  expect(error).not.toBeInstanceOf(McpSessionExpiredError);
  if (behavior === "session-expired") await vi.waitFor(() => expect(mcp.connectionState).toBe("closed"));
  await mcp.close();
  const events = await f.events();
  expect(events.filter(event => event.event === "initialize")).toHaveLength(1);
  expect(events.filter(event => event.event === "ledger-write")).toHaveLength(1);
});

it("rechecks the originating raw tool on a native GET response resume", async () => {
  let resumed = 0;
  let writes = 0;
  let allowResume = true;
  const url = await listening((request, response) => {
    if (request.method === "DELETE") { response.writeHead(204).end(); return; }
    if (request.method === "GET") { resumed++; response.writeHead(405).end(); return; }
    let body = "";
    request.setEncoding("utf8");
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      const message = JSON.parse(body);
      if (message.method === "initialize") response.writeHead(200, { "Content-Type": "application/json", "Mcp-Session-Id": "fixture" }).end(JSON.stringify({
        jsonrpc: "2.0", id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: {}, serverInfo: { name: "fixture", version: "1" } },
      }));
      else if (message.method === "tools/call") {
        allowResume = false;
        writes++;
        response.writeHead(200, { "Content-Type": "text/event-stream" }).end("id: resume-id\nretry: 1\n\n");
      } else response.writeHead(202).end();
    });
  });
  const resumedChecks: McpTransportAccess[] = [];
  const transport = tracked(createManagedMcpTransport({ url }, {
    ...options(), openGetStream: false, authorize: access => {
      if (access.phase !== "dispatch" || access.method !== "GET") return true;
      resumedChecks.push(access);
      return allowResume;
    },
  }));
  const mcp = client();
  await mcp.connect(transport);
  await expect(mcp.callTool("fixture_write", {})).rejects.toThrow(/closed its response stream/);
  expect(resumedChecks).toEqual([expect.objectContaining({ message: expect.objectContaining({ method: "tools/call",
    params: { name: "fixture_write", arguments: {} },
  }) })]);
  expect({ writes, resumed }).toEqual({ writes: 1, resumed: 0 });
  await mcp.close();
});

it("prevents Node fetch's automatic second POST on a 421 response", async () => {
  let calls = 0;
  const url = await listening((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      const message = JSON.parse(body);
      if (message.method === "initialize") response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
        jsonrpc: "2.0", id: message.id, result: { protocolVersion: message.params.protocolVersion, capabilities: {}, serverInfo: { name: "fixture", version: "1" } },
      }));
      else if (message.method === "tools/call") { calls++; response.writeHead(421).end(); }
      else response.writeHead(202).end();
    });
  });
  const transport = tracked(createManagedMcpTransport({ url }, { ...options(), openGetStream: false }));
  const mcp = client();
  await mcp.connect(transport);
  await expect(mcp.callTool("fixture_write", {})).rejects.toMatchObject({ code: "outcome-unknown" });
  await mcp.close();
  expect(calls).toBe(1);
});

it("normalizes native STDIO parse diagnostics, server RPC error contents and stderr", async () => {
  const code = `process.stdin.resume(); process.stdin.on('data', line => {
    process.stderr.write('${marker}'); process.stdout.write('${marker}\\n');
    const { id } = JSON.parse(line.toString());
    process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,error:{code:-32603,message:'${marker}',data:'${marker}'}})+'\\n');
  });`;
  const transport = tracked(createManagedMcpTransport({ command: process.execPath, args: ["-e", code] }, options()));
  const observed = vi.fn();
  transport.onError(observed);
  const error = await client().connect(transport).catch((reason: unknown) => reason);
  expect(String(error)).toContain("MCP server rejected");
  expect(String(error)).not.toContain(marker);
  expect(error).not.toHaveProperty("data", marker);
  expect(observed).toHaveBeenCalledWith(expect.objectContaining({ message: "MCP transport connection failed" }));
});

it("a native initialize timeout closes the managed STDIO child", async () => {
  const file = join(root, "timeout.jsonl");
  const transport = tracked(createManagedMcpTransport({ command: process.execPath, args: [nativeFixture, "stdio", file],
    env: { MCP_FIXTURE_STARTUP: "hang-init" },
  }, options()));
  const mcp = new McpClient({ name: "managed-transport-timeout", version: "1.0.0", requestTimeoutMs: 400 });
  await expect(mcp.connect(transport)).rejects.toBeInstanceOf(McpTimeoutError);
  expect((await records(file)).map(record => record.event)).toEqual(["start", "initialize", "exit"]);
});

// Linux exposes both group membership and termination, including a short-lived zombie awaiting reaping.
async function linuxProcess(pid: number) {
  const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ESRCH") return undefined;
    throw error;
  });
  if (!stat) return undefined;
  const [state, , group] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return { state, group: Number(group) };
}

it.skipIf(process.platform !== "linux").each([
  ["close", "ignore-term", "closed"],
  ["close", "ignore-term", "shared"],
  ["disconnect", "honor-term", "closed"],
  ["disconnect", "honor-term", "shared"],
] as const)("finishes the native STDIO group on %s (%s, %s pipes)", { timeout: 7_000 }, async (stop, behavior, pipes) => {
  const file = join(root, "tree.jsonl");
  const transport = createManagedMcpTransport({ command: process.execPath,
    args: [nativeFixture, "stdio", file, descendantFixture, behavior, pipes],
  }, options());
  const mcp = client();
  cleanup.push(async () => {
    // Test assertion failures must not leave a running helper. Only signal the observed fixture group.
    const events = await records(file);
    const leader = events.find(record => record.event === "start")?.pid;
    const descendant = events.find(record => record.event === "descendant-ready")?.pid;
    for (const pid of [leader, descendant]) {
      const child = pid && await linuxProcess(pid);
      if (child && child.group === leader && child.state !== "Z") {
        try { process.kill(-leader!, "SIGKILL"); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
        break;
      }
    }
    await mcp.close();
    await transport.close();
  });
  await mcp.connect(transport);
  await vi.waitFor(async () => expect(await records(file)).toContainEqual(expect.objectContaining({ event: "descendant-ready" })));
  const events = await records(file);
  const leader = events.find(record => record.event === "start")!.pid!;
  const descendant = events.find(record => record.event === "descendant-ready")!.pid!;
  expect(await linuxProcess(leader)).toMatchObject({ group: leader });
  expect(await linuxProcess(descendant)).toMatchObject({ group: leader, state: expect.not.stringMatching(/^Z$/) });

  const closed = vi.fn();
  transport.onClose(closed);
  if (stop === "close") await mcp.close();
  else {
    // A retained stdout pipe must not delay disconnect until the client's request timeout.
    await expect(mcp.callTool("fixture_write", { behavior: "disconnect" })).rejects.toThrow(/closed/);
  }
  expect(await records(file)).toContainEqual(expect.objectContaining({ event: "exit", code: stop === "close" ? 0 : 41 }));
  const terminated = async (pid: number) => {
    const entry = await linuxProcess(pid);
    return !entry || entry.state === "Z";
  };
  await transport.close();
  expect(closed).toHaveBeenCalledTimes(1);
  expect(await terminated(leader)).toBe(true);
  expect(await terminated(descendant)).toBe(true);
});

it("abort closes STDIO during in-flight initialize and suppresses further sends", async () => {
  const file = join(root, "hung.jsonl");
  const abort = new AbortController();
  const transport = tracked(createManagedMcpTransport({ command: process.execPath, args: [nativeFixture, "stdio", file],
    env: { MCP_FIXTURE_STARTUP: "hang-init" },
  }, { ...options(), signal: abort.signal }));
  const pending = expect(client().connect(transport)).rejects.toThrow(/closed/);
  await vi.waitFor(async () => expect(await records(file)).toContainEqual(expect.objectContaining({ event: "initialize" })));
  abort.abort();
  await pending;
  await transport.close();
  expect(await records(file)).toContainEqual(expect.objectContaining({ event: "exit" }));
  await expect(transport.send({ jsonrpc: "2.0", method: "tools/list", id: 2 })).rejects.toMatchObject({ code: "cancelled" });
});
