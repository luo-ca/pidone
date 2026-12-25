import { mkdtempSync, rmSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { McpLibrary } from "../src/server/mcp-library.js";

const http = { name: "dev-http", url: "https://EXAMPLE.invalid:443/api/mcp" };
const tool = { name: "lookup-record", description: "A test tool." };
const code = (code: string) => expect.objectContaining({ code });

let root: string;
let library: McpLibrary;
let instances: McpLibrary[];
function open(dir = root) {
  const instance = new McpLibrary(dir);
  instances.push(instance);
  return instance;
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pidone-mcp-library-"));
  instances = [];
  library = open();
});
afterEach(() => {
  instances.forEach(instance => instance.close());
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("MCP user library", () => {
  it("imports mixed transports and persists a safe view across service reads and restarts", () => {
    const marker = join(root, "must-not-run");
    const imported = library.importJson({ source: JSON.stringify({ mcpServers: {
      "tools-cli": { command: "node", args: ["-e", `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran')`],
        cwd: "./tools", env: { AUTH_TOKEN: "${MCPLIB_TEST_TOKEN}" } },
      "tools-web": { type: "streamable-http", url: http.url, headers: { Authorization: "Bearer ${MCPLIB_TEST_TOKEN}" }, enabled: false },
    } }) });
    expect(imported[0]).toMatchObject({ version: 1, connectionVersion: 1, lastTest: null, inventory: null,
      enabled: true, type: "stdio", credentialFields: [{ key: "AUTH_TOKEN", variables: ["MCPLIB_TEST_TOKEN"] }] });
    expect(imported[1]).toMatchObject({ enabled: false, type: "http", target: { url: "https://example.invalid/api/mcp" },
      credentialFields: [{ key: "authorization", variables: ["MCPLIB_TEST_TOKEN"] }] });
    expect(JSON.stringify(imported)).not.toContain("${MCPLIB_TEST_TOKEN}");
    const enabled = library.setEnabled(imported[1]!.id, { expectedVersion: 1, enabled: true });
    library.close();
    expect(open().list()).toEqual([imported[0], enabled]);
    expect(open(join(root, "other-service")).list()).toEqual([]);
    expect(existsSync(marker)).toBe(false);
    if (process.platform !== "win32") {
      expect(statSync(join(root, "mcp")).mode & 0o777).toBe(0o700);
      expect(statSync(library.path).mode & 0o777).toBe(0o600);
    }
  });

  it.each([
    { ...http, command: "node" }, { ...http, type: "stdio" }, { ...http, type: "sse" },
    { ...http, url: "https://user:pass@example.invalid" }, { ...http, url: "https://example.invalid/mcp?token=private" },
    { ...http, url: "https://example.invalid/mcp#secret" }, { ...http, url: "http:/example.invalid" },
    { ...http, auth: { type: "oauth" } }, { ...http, exposure: "direct" }, { ...http, roles: ["main"] },
    { ...http, headers: { Host: "other.invalid" } }, { ...http, headers: { MCP_SESSION: "foo\r\nbar" } },
    { ...http, headers: { Foo: "first", foo: "second" } }, { ...http, headers: { Token: 2 } }, { ...http, name: "constructor" },
    { name: "stdio", command: "", args: [] }, { name: "stdio", command: "node", args: "cli" },
    { name: "stdio", command: "!run" }, { name: "stdio", command: "node", args: ["${HOME}"] },
    { name: "stdio", command: "node", env: { TOKEN: "!command" } },
    { name: "stdio", command: "node", env: { TOKEN: "$(command)" } },
    { name: "stdio", command: "node", env: { TOKEN: "`command`" } },
    { name: "stdio", command: "node", env: { TOKEN: "${NAME:-default}" } },
    { name: "stdio", command: "node", env: { TOKEN: "\\${NAME}" } },
    { name: "stdio", command: "node", env: { A: "x", a: "y" } },
  ])("strictly rejects invalid fields and values %#", input => {
    expect(() => library.create(input)).toThrow(code("MCP_INVALID_INPUT"));
    expect(library.list()).toEqual([]);
  });

  it("rejects exact decoded JSON duplicates, malformed and normalized collisions atomically", () => {
    const saved = library.create(http);
    const other = open();
    const event = vi.fn();
    other.subscribe(event);
    for (const source of ['{"mcpServers":',
      '{"mcpServers":{"valid":{"command":"node"},"valid":{"command":"other"}}}',
      '{"mcpServers":{"valid":{"command":"node","\\u0063ommand":"replacement"}}}',
      '{"mcpServers":{"valid":{"command":"node"},"invalid":{"url":"https://example.invalid","command":"node"}}}',
      '{"mcpServers":{"__proto__":{"command":"node"}}}']) {
      expect(() => library.importJson({ source })).toThrow(code("MCP_INVALID_INPUT"));
    }
    expect(() => other.create({ name: " DEV_HTTP ", command: "node" })).toThrow(code("MCP_NAME_CONFLICT"));
    expect(() => other.importJson({ source: '{"mcpServers":{"valid":{"command":"node"},"dev_http":{"command":"npx"}}}' }))
      .toThrow(code("MCP_NAME_CONFLICT"));
    expect(() => other.importJson({ source: '{"mcpServers":{"unrelated-one":{"command":"node"},"UNRELATED_one":{"command":"npx"}}}' }))
      .toThrow(code("MCP_NAME_CONFLICT"));
    expect(() => other.importJson({ source: '{"mcpServers":{"unrelated":{"command":"node"}," unrelated ":{"command":"npx"}}}' }))
      .toThrow(code("MCP_INVALID_INPUT"));
    expect(event).not.toHaveBeenCalled();
    expect(other.list()).toEqual([saved]);
  });

  it("rechecks versions across open database instances and synchronously notifies only committed changes", () => {
    const saved = library.create(http);
    const other = open();
    const received: unknown[] = [];
    const stop = other.subscribe(event => received.push({ ...event, enabled: other.detail(event.serverId).enabled }));
    other.subscribe(() => { throw Error("listener failure"); });
    const disabled = library.setEnabled(saved.id, { expectedVersion: 1, enabled: false });
    expect(received).toEqual([{ serverId: saved.id, reason: "availability", enabled: false }]);
    expect(disabled).toMatchObject({ version: 2, connectionVersion: 1 });
    expect(() => other.setEnabled(saved.id, { expectedVersion: 1, enabled: true })).toThrow(code("MCP_VERSION_CONFLICT"));
    expect(() => other.delete(saved.id, 1)).toThrow(code("MCP_VERSION_CONFLICT"));
    expect(() => other.edit(saved.id, { ...http, type: "http", expectedVersion: 1, headers: { action: "retain" } }))
      .toThrow(code("MCP_VERSION_CONFLICT"));
    stop();
    library.delete(saved.id, disabled.version);
    const replacement = other.create(http);
    expect(replacement.id).not.toBe(saved.id);
    expect(received).toHaveLength(1);
    expect(() => library.detail(saved.id)).toThrow(code("MCP_SERVER_NOT_FOUND"));
  });

  it("edits without reading back secrets, keeps versions separate, and demands credential disposition on target changes", () => {
    vi.stubEnv("MCPLIB_TEST_TOKEN", "a-testing-bearer-value");
    const saved = library.create({ ...http, headers: { Authorization: "Bearer ${MCPLIB_TEST_TOKEN}" } });
    const tested = library.finishTest(saved.id, 1, { status: "success", tools: [tool] });
    const renamed = library.edit(saved.id, { ...http, name: "new-label", type: "http", expectedVersion: 2, headers: { action: "retain" } });
    expect(renamed).toMatchObject({ id: saved.id, version: 3, connectionVersion: 1, inventory: { version: tested.inventory!.version } });
    expect(library.connectionForTest(saved.id, 3).config).toMatchObject({ headers: { authorization: "Bearer ${MCPLIB_TEST_TOKEN}" } });
    const changed = { ...http, name: "new-label", url: "https://different.invalid/mcp", type: "http", expectedVersion: 3 };
    expect(() => library.edit(saved.id, { ...changed, headers: { action: "retain" } })).toThrow(code("MCP_CREDENTIAL_DISPOSITION"));
    expect(() => library.edit(saved.id, { ...changed, headers: { action: "replace", values: { "X-New": "[REDACTED]" } } }))
      .toThrow(code("MCP_INVALID_INPUT"));
    const edited = library.edit(saved.id, { ...changed, headers: { action: "replace", values: { "X-New": "local-opaque-test-key" } } });
    expect(edited).toMatchObject({ id: saved.id, version: 4, connectionVersion: 2, lastTest: null, inventory: null,
      credentialFields: [{ key: "x-new", variables: [] }] });
    expect(library.connectionForTest(saved.id, 4).config).toMatchObject({ headers: { "x-new": "local-opaque-test-key" } });
    expect(() => library.finishTest(saved.id, 3, { status: "success", tools: [tool] })).toThrow(code("MCP_VERSION_CONFLICT"));
    const cleared = library.edit(saved.id, { name: changed.name, type: "stdio", command: "node", expectedVersion: 4, env: { action: "clear" } });
    expect(cleared).toMatchObject({ version: 5, connectionVersion: 3, credentialFields: [] });
  });

  it("keeps hints, public fields and tool summaries free of known literal and resolved values", () => {
    const secret = "z-test secret/for credentials";
    const resolved = "sdk-test-resolved-sentinel";
    vi.stubEnv("MCPLIB_TEST_TOKEN", resolved);
    const saved = library.create({ name: "safe-cli", command: "node", cwd: "local", env: {
      SECRET_VALUE: secret, EXTERNAL: "prefix:${MCPLIB_TEST_TOKEN}",
    } });
    expect(() => library.create({ ...http, url: `https://example.invalid/${encodeURIComponent(secret)}` })).toThrow(code("MCP_UNSAFE_TARGET"));
    expect(() => library.create({ ...http, headers: { [resolved]: "new-test-value" } })).toThrow(code("MCP_UNSAFE_TARGET"));
    expect(() => library.create({ name: "bad-args", command: "node", args: [`prefix:${resolved}`] })).toThrow(code("MCP_UNSAFE_TARGET"));
    expect(() => library.testPreview(saved.id, 1, join(root, resolved))).toThrow(code("MCP_UNSAFE_TARGET"));
    const actualCwd = join(root, "local");
    const preview = library.testPreview(saved.id, 1, actualCwd);
    expect(preview).toMatchObject({ risk: "local-program", target: { command: "node", args: [], cwd: "local", actualCwd } });
    expect(() => library.testPreview(saved.id, 1, "relative")).toThrow(code("MCP_INVALID_INPUT"));
    const result = library.finishTest(saved.id, 1, { status: "success", tools: [{ ...tool, description: `token is ${resolved}` }] });
    expect(result.inventory!.tools).toEqual([{ name: tool.name }]);
    const failure = library.finishTest(saved.id, 2, { status: "success", tools: [{ name: resolved }] });
    expect(failure.result).toMatchObject({ status: "failed", reason: "invalid-tools" });
    for (const value of [secret, resolved]) expect(JSON.stringify({ list: library.list(), preview, result, failure })).not.toContain(value);
    expect(library.redact(`stderr: ${secret}, ${resolved}`)).toBe("stderr: [REDACTED], [REDACTED]");
    const unknown = `unknown-${resolved}`;
    expect(() => library.create({ ...http, [unknown]: secret })).toThrow(expect.objectContaining({ message: expect.not.stringContaining(resolved) }));

    const existing = library.create({ ...http, url: "http://example.invalid/later-credential" });
    vi.stubEnv("MCPLIB_TEST_TOKEN", "later-credential");
    expect(library.detail(existing.id).target).toBeNull();
    expect(() => library.connectionForTest(existing.id, 1)).toThrow(code("MCP_UNSAFE_TARGET"));
  });

  it("separates availability, test revisions and the exact set of tools for new and existing grants", () => {
    const saved = library.create(http);
    const other = open();
    const { id: serverId, connectionVersion } = saved;
    const scope = { serverId, connectionVersion, toolNames: [tool.name] };
    const gate = () => other.canCall(serverId, connectionVersion, tool.name);
    expect(gate()).toBe(false);
    expect(library.testPreview(serverId, 1)).toMatchObject({ risk: "network", target: { url: "https://example.invalid/api/mcp" } });
    const success = library.finishTest(serverId, 1, { status: "success", tools: [tool, { name: "get_second" }] });
    const inventoryVersion = success.inventory!.version;
    expect(library.validateGrant({ ...scope, inventoryVersion })).toEqual(scope);
    expect(() => library.validateGrant({ ...scope, inventoryVersion, toolNames: ["lookup_record"] })).toThrow(code("MCP_SCOPE_UNAVAILABLE"));
    expect(other.connectionForScope({ ...scope, toolNames: [tool.name, "not-listed"] })?.toolNames).toEqual([tool.name]);
    expect(gate()).toBe(true);
    const failed = library.finishTest(serverId, 2, { status: "failed", reason: "timeout" });
    expect(failed.inventory?.version).toBe(inventoryVersion);
    expect(() => library.validateGrant({ ...scope, inventoryVersion })).toThrow(code("MCP_SCOPE_UNAVAILABLE"));
    expect(gate()).toBe(true);
    library.setEnabled(serverId, { expectedVersion: 3, enabled: false });
    expect(gate()).toBe(false);
    expect(() => other.connectionForTest(serverId, 4)).toThrow(code("MCP_SERVER_DISABLED"));
    expect(() => other.finishTest(serverId, 3, { status: "success", tools: [] })).toThrow(code("MCP_VERSION_CONFLICT"));
    library.setEnabled(serverId, { expectedVersion: 4, enabled: true });
    expect(gate()).toBe(true);
    const cancelled = other.finishTest(serverId, 5, { status: "cancelled" });
    expect(cancelled.result.status).toBe("cancelled");
    expect(gate()).toBe(true);
    const zero = other.finishTest(serverId, 6, { status: "success", tools: [] });
    expect(zero.result).toMatchObject({ status: "success", toolCount: 0 });
    expect(zero.inventory).toMatchObject({ version: 7, tools: [] });
    expect(gate()).toBe(false);
    expect(() => library.finishTest(serverId, 6, { status: "success", tools: [tool] })).toThrow(code("MCP_VERSION_CONFLICT"));
    library.delete(serverId, 7);
    library.create(http);
    expect(gate()).toBe(false);
  });

  it("publishes distinct exact tool names, but never a duplicate inventory", () => {
    const { id: serverId } = library.create(http);
    const tools = [tool, { name: "lookup_record" }];
    const success = library.finishTest(serverId, 1, { status: "success", tools });
    expect(success.inventory?.tools).toEqual(tools);
    const failure = library.finishTest(serverId, 2, { status: "success", tools: [tool, tool] });
    expect(failure.result).toMatchObject({ status: "failed", reason: "invalid-tools" });
    expect(failure.inventory?.version).toBe(2);
  });
});
