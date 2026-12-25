import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { prepareServiceRoot, ProjectRegistry } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import type { McpServerView, McpTestResult } from "../src/shared/mcp-servers.js";
import type { McpTestConfirmation } from "../src/server/mcp-test.js";
import { gitProject, tempDir } from "./helpers.js";

const fixture = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const node = realpathSync.native(process.execPath);
const names = ["fixture_read", "fixture_write", "fixture_echo"];
async function setup(root: string, logger = false) {
  const config = prepareServiceRoot(serviceConfig(4377, join(root, "app"), join(root, "pi")));
  const registry = new ProjectRegistry(config);
  const startRuntime = vi.fn(() => { throw new Error("MCP API must not start Runtime"); });
  const projects = new ProjectRuntimeManager(config, registry, startRuntime);
  const changed = vi.spyOn(projects, "broadcast");
  const app = await buildServer(config, projects, { logger, onClose: async () => registry.close() });
  const req = (url: string, method: "GET" | "POST" | "PUT" = "GET", payload?: object | string, headers?: Record<string, string>) =>
    app.inject({ url, method, payload, headers: { host: `localhost:${config.port}`, ...(payload !== undefined && { "content-type": "application/json" }), ...headers } });
  return { req, app, projects, config, startRuntime, changed };
}
const confirm = (preview: McpTestConfirmation) => ({ testId: preview.testId, expectedVersion: preview.expectedVersion, confirmed: true });
const testPath = (server: McpServerView, base = "/api/mcp") => `${base}/${server.id}/test`;
function events(path: string): Array<{ event: string; pid?: number; cwd?: string; known?: boolean }> {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
}

it("manages and independently tests both real transports with no projects or model, then reopens the same library", async () => {
  const root = await tempDir(), stdioRecord = join(root, "stdio.jsonl"), httpRecord = join(root, "http.jsonl");
  const secret = "fixture-secret-library-api", envName = "PIDONE_MCP_API_TEST_KEY";
  vi.stubEnv(envName, secret);
  const child = spawn(node, [fixture, "http", httpRecord], { stdio: ["ignore", "pipe", "ignore"] });
  const exited = once(child, "exit");
  const lines = createInterface({ input: child.stdout });
  let f: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    const url = await Promise.race([once(lines, "line").then(([line]) => String(line)), exited.then(() => { throw new Error("HTTP fixture exited"); })]);
    f = await setup(root);
    let r = f.req;
    expect((await r("/api/projects")).json()).toEqual([]);
    expect((await r("/api/mcp")).json()).toEqual([]);
    const source = JSON.stringify({ mcpServers: {
      local: { command: node, args: [fixture, "stdio", stdioRecord], env: { MCP_FIXTURE_SECRET: secret } },
      remote: { type: "streamable-http", url, headers: { Authorization: `Bearer \${${envName}}` }, enabled: false },
    } });
    const imported = await r("/api/mcp/import", "POST", { source });
    expect(imported.statusCode).toBe(201);
    expect(imported.headers["cache-control"]).toBe("private, no-store");
    expect(f.changed).toHaveBeenCalledWith("mcp");
    const [local, original] = imported.json<McpServerView[]>();
    expect(imported.body).not.toContain(secret);
    expect((await r("/api/mcp/import", "POST", { source })).json().code).toBe("MCP_NAME_CONFLICT");
    expect((await r("/api/mcp", "POST", { name: "mix", command: node, url, env: { [secret]: secret } })).json().code).toBe("MCP_INVALID_INPUT");
    expect((await r("/api/mcp", "POST", `{"${secret}":`)).body).not.toContain(secret);
    expect((await r("/api/mcp?x=" + secret)).json().code).toBe("MCP_INVALID_INPUT");
    expect((await r("/api/mcp", "GET", undefined, { host: "example.net" })).json().code).toBe("INVALID_HOST");
    expect((await r("/api/mcp", "GET", undefined, { origin: "null" })).json().code).toBe("INVALID_ORIGIN");
    expect((await r("/api/mcp", "GET", undefined, { origin: "http://localhost:4377" })).statusCode).toBe(200);
    expect((await r(`${testPath(original!)}/preview`, "POST", { expectedVersion: original!.version })).json().code).toBe("MCP_SERVER_DISABLED");
    const remote = (await r(`/api/mcp/${original!.id}/enabled`, "POST", { expectedVersion: original!.version, enabled: true })).json<McpServerView>();
    expect(existsSync(stdioRecord)).toBe(false);
    expect(events(httpRecord).map(x => x.event)).toEqual(["start"]);

    const rechecked = await Promise.all([local!, remote].map(async server => {
      const path = testPath(server);
      const preview = (await r(`${path}/preview`, "POST", { expectedVersion: server.version })).json<McpTestConfirmation>();
      expect(preview.context.kind).toBe("global");
      if (preview.target.type === "stdio") {
        expect(preview.target).toMatchObject({ command: node, args: [fixture, "stdio", stdioRecord], actualCwd: join(f!.config.root, "mcp", "test-cwd") });
        expect(existsSync(stdioRecord)).toBe(false);
      } else expect(preview.target.url).toBe(url);
      expect((await r(`${path}/confirm`, "POST", { ...confirm(preview), confirmed: false })).json().code).toBe("MCP_INVALID_INPUT");
      const result = await r(`${path}/confirm`, "POST", confirm(preview));
      expect(result.statusCode).toBe(200);
      expect(result.body).not.toContain(secret);
      const completed = result.json<McpTestResult>();
      expect(completed.result).toMatchObject({ status: "success", toolCount: 3 });
      expect(completed.inventory?.tools.map(tool => tool.name)).toEqual(names);
      expect((await r(`${path}/confirm`, "POST", confirm(preview))).json().code).toBe("MCP_TEST_UNAVAILABLE");
      return (await r(`/api/mcp/${server.id}`)).json<McpServerView>();
    }));
    expect(events(stdioRecord).map(x => x.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]);
    expect(events(httpRecord).map(x => x.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "http-delete"]);
    expect(events(httpRecord).at(-1)?.known).toBe(true);

    const renamed = (await r(`/api/mcp/${remote.id}`, "PUT", { name: "renamed", type: "http", url,
      headers: { action: "retain" }, expectedVersion: rechecked[1]!.version })).json<McpServerView>();
    expect(renamed.inventory?.tools).toHaveLength(3);
    expect((await r(`/api/mcp/${remote.id}/delete`, "POST", { expectedVersion: remote.version })).json().code).toBe("MCP_VERSION_CONFLICT");
    const neverUsed = (await r(`${testPath(renamed)}/preview`, "POST", { expectedVersion: renamed.version })).json<McpTestConfirmation>();
    expect(f.startRuntime).not.toHaveBeenCalled();
    await f.app.close();
    f = await setup(root);
    r = f.req;
    expect((await r(`/api/mcp/${local!.id}`)).json().inventory.tools).toHaveLength(3);
    expect((await r(`/api/mcp/${remote.id}`)).json()).toMatchObject({ name: "renamed", version: renamed.version });
    expect((await r(`${testPath(renamed)}/confirm`, "POST", confirm(neverUsed))).json().code).toBe("MCP_TEST_UNAVAILABLE");
    expect(events(httpRecord).map(x => x.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "http-delete"]);
    const editedStdio = (await r(`/api/mcp/${local!.id}`, "PUT", { name: "new_local", type: "stdio", command: node,
      args: [fixture, "stdio", stdioRecord], env: { action: "retain" }, expectedVersion: rechecked[0]!.version })).json<McpServerView>();
    expect(editedStdio.name).toBe("new_local");
    expect((await r(`/api/mcp/${local!.id}/delete`, "POST", { expectedVersion: editedStdio.version })).statusCode).toBe(204);
    expect((await r(`/api/mcp/${remote.id}/delete`, "POST", { expectedVersion: renamed.version })).statusCode).toBe(204);
    expect((await r("/api/mcp")).json()).toEqual([]);
    expect(f.startRuntime).not.toHaveBeenCalled();
  } finally {
    lines.close();
    child.kill();
    await exited;
    await f?.app.close();
    vi.unstubAllEnvs();
  }
});

it("uses the verified project base for inactive projects and binds preview to the same context", async () => {
  const root = await tempDir();
  const f = await setup(root);
  try {
    const [a, b] = await Promise.all([gitProject().then(path => f.projects.add(path)), gitProject().then(path => f.projects.add(path))]);
    const stdioRecord = join(root, "project.jsonl");
    await mkdir(join(a.path, "inner"));
    const aBase = `/api/projects/${a.id}/mcp`, bBase = `/api/projects/${b.id}/mcp`;
    expect((await f.req("/api/projects/P-000000000000/mcp")).json().code).toBe("PROJECT_NOT_FOUND");
    const created = (await f.req(aBase, "POST", { name: "project", command: node, args: [fixture, "stdio", stdioRecord], cwd: "inner" })).json<McpServerView>();
    expect((await f.req(bBase)).json()).toEqual([created]);
    expect((await f.req("/api/mcp")).json()).toEqual([created]);
    const path = testPath(created, aBase);
    const preview = (await f.req(`${path}/preview`, "POST", { expectedVersion: created.version })).json<McpTestConfirmation>();
    expect(preview.context).toEqual({ kind: "project", projectId: a.id });
    expect(preview.target).toMatchObject({ actualCwd: join(a.path, "inner") });
    expect((await f.req(`${testPath(created, bBase)}/confirm`, "POST", confirm(preview))).json().code).toBe("MCP_TEST_UNAVAILABLE");
    await rename(join(a.path, ".git"), join(root, "backup-git"));
    expect((await f.req(`${path}/confirm`, "POST", confirm(preview))).json().code).toBe("PROJECT_BINDING_CHANGED");
    await rename(join(root, "backup-git"), join(a.path, ".git"));
    const result = await f.req(`${path}/confirm`, "POST", confirm(preview));
    expect(result.json().result.status).toBe("success");
    expect(events(stdioRecord)[0]?.cwd).toBe(join(a.path, "inner"));
    expect((await f.projects.get(a.id)).status).toBe("unloaded");
    expect(f.startRuntime).not.toHaveBeenCalled();
  } finally { await f.app.close(); }
});

it("cancels an in-flight HTTP list with session cleanup and keeps the outcome available to read", async () => {
  const root = await tempDir(), record = join(root, "http.jsonl");
  const child = spawn(node, [fixture, "http", record], { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, MCP_FIXTURE_STARTUP: "hang-list" } });
  const exited = once(child, "exit");
  const lines = createInterface({ input: child.stdout });
  const f = await setup(root);
  try {
    const url = await Promise.race([once(lines, "line").then(([line]) => String(line)), exited.then(() => { throw new Error("HTTP fixture exited"); })]);
    const created = (await f.req("/api/mcp", "POST", { name: "hang", url })).json<McpServerView>();
    const { version } = created, path = testPath(created);
    const preview = (await f.req(`${path}/preview`, "POST", { expectedVersion: version })).json<McpTestConfirmation>();
    const started = f.req(`${path}/confirm`, "POST", confirm(preview)).then(reply => reply);
    await vi.waitFor(() => expect(events(record).map(x => x.event)).toContain("tools/list"));
    expect((await f.req(`${path}/confirm`, "POST", confirm(preview))).json().code).toBe("MCP_TEST_UNAVAILABLE");
    const second = (await f.req(`${path}/preview`, "POST", { expectedVersion: version })).json<McpTestConfirmation>();
    expect((await f.req(`${path}/confirm`, "POST", confirm(second))).json().code).toBe("MCP_TEST_BUSY");
    expect((await f.req(`${path}/cancel`, "POST", { testId: preview.testId })).json().result.status).toBe("cancelled");
    expect((await started).json().result.status).toBe("cancelled");
    expect((await f.req(`/api/mcp/${created.id}`)).json().lastTest.status).toBe("cancelled");
    expect(events(record).map(x => x.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "http-delete"]);
    expect(events(record).at(-1)?.known).toBe(true);
    expect((await f.req(`${path}/confirm`, "POST", confirm(preview))).json().code).toBe("MCP_TEST_UNAVAILABLE");
    expect((await f.req(`${path}/confirm`, "POST", confirm(second))).json().code).toBe("MCP_TEST_UNAVAILABLE");
  } finally {
    await f.app.close();
    lines.close(); child.kill(); await exited;
  }
});

it("drains a project-owned STDIO test on project stop without starting a Runtime", async () => {
  const root = await tempDir(), record = join(root, "project-stop.jsonl");
  const f = await setup(root);
  try {
    const { id } = await f.projects.add(await gitProject());
    const base = `/api/projects/${id}/mcp`;
    const created = (await f.req(base, "POST", { name: "hang", command: node, args: [fixture, "stdio", record],
      env: { MCP_FIXTURE_STARTUP: "hang-list" } })).json<McpServerView>();
    const path = testPath(created, base);
    const prepare = async () => (await f.req(`${path}/preview`, "POST", { expectedVersion: created.version })).json<McpTestConfirmation>();
    const preview = await prepare(), pending = await prepare();
    const running = f.req(`${path}/confirm`, "POST", confirm(preview)).then(reply => reply);
    await vi.waitFor(() => expect(events(record).map(x => x.event)).toContain("tools/list"));
    expect((await f.req(`/api/projects/${id}/stop`, "POST", { confirmed: true })).json().status).toBe("stopped");
    expect(events(record).map(x => x.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]);
    expect((await running).json().result.status).toBe("cancelled");
    expect((await f.req(`${path}/confirm`, "POST", confirm(pending))).json().code).toBe("MCP_TEST_UNAVAILABLE");
    expect(f.startRuntime).not.toHaveBeenCalled();
  } finally { await f.app.close(); }
});

it("drains an independent test on an actual client disconnect and does not replay it", async () => {
  const root = await tempDir(), record = join(root, "client-close.jsonl");
  const f = await setup(root);
  try {
    await f.app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = f.app.server.address() as AddressInfo;
    const created = (await f.req("/api/mcp", "POST", { name: "hang", command: node, args: [fixture, "stdio", record],
      env: { MCP_FIXTURE_STARTUP: "hang-list" } })).json<McpServerView>();
    const path = testPath(created);
    const preview = (await f.req(`${path}/preview`, "POST", { expectedVersion: created.version })).json<McpTestConfirmation>();
    const body = JSON.stringify(confirm(preview));
    const client = request({ hostname: "127.0.0.1", port, path: `${path}/confirm`, method: "POST",
      headers: { Host: `localhost:${f.config.port}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } });
    client.on("error", () => {}); // the socket is intentionally destroyed below
    client.end(body);
    try { await vi.waitFor(() => expect(events(record).map(x => x.event)).toContain("tools/list")); }
    finally { client.destroy(); }
    await vi.waitFor(async () => expect((await f.req(`/api/mcp/${created.id}`)).json().lastTest.status).toBe("cancelled"));
    expect(events(record).map(x => x.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]);
    expect((await f.req(`${path}/confirm`, "POST", confirm(preview))).json().code).toBe("MCP_TEST_UNAVAILABLE");
  } finally { await f.app.close(); }
});

it("keeps credentials and raw MCP URLs out of API responses and production logging", async () => {
  const root = await tempDir(), record = join(root, "secret-log.jsonl");
  const secret = "fixture-secret-api-log", reference = "PIDONE_MCP_API_LOG_KEY";
  vi.stubEnv(reference, secret);
  const output = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  let f: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    f = await setup(root, true);
    const created = await f.req("/api/mcp", "POST", { name: "broken", command: node, args: [fixture, "stdio", record],
      env: { MCP_FIXTURE_STARTUP: "fail-init", MCP_FIXTURE_SECRET: `\${${reference}}` } });
    expect(created.statusCode).toBe(201);
    const server = created.json<McpServerView>();
    const path = testPath(server);
    const preview = await f.req(`${path}/preview`, "POST", { expectedVersion: server.version });
    const failed = await f.req(`${path}/confirm`, "POST", confirm(preview.json<McpTestConfirmation>()));
    expect(failed.json().result).toMatchObject({ status: "failed", reason: "connection" });
    const malformed = await f.req(`/api/mcp?token=${secret}`, "POST", `{"${secret}":`);
    const notFound = await f.req(`/api/mcp/unknown/${secret}?token=${secret}`);
    expect(notFound.statusCode).toBe(404);
    const badUrl = await f.req(`/api/mcp/%zz${secret}`);
    expect(badUrl.statusCode).toBe(400);
    expect(badUrl.json().code).toBe("MCP_INVALID_INPUT");
    const detail = await f.req(`/api/mcp/${server.id}`);
    for (const reply of [created, preview, failed, malformed, notFound, badUrl, detail]) {
      expect(reply.headers["cache-control"]).toBe("private, no-store");
      expect(reply.body).not.toContain(secret);
    }
    await f.req("/api/health"); // prove the normal request logger is enabled
    const logged = output.mock.calls.map(([text]) => String(text)).join("");
    expect(logged).toContain("/api/health");
    expect(logged).not.toContain(secret);
    expect(events(record).map(x => x.event)).toEqual(["start", "initialize", "exit"]);
  } finally {
    try { await f?.app.close(); }
    finally { output.mockRestore(); vi.unstubAllEnvs(); }
  }
});
