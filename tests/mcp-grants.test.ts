import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Role } from "../src/shared/contracts.js";
import type { McpProjectGrantUpdate } from "../src/shared/mcp-grants.js";
import type { McpServerView } from "../src/shared/mcp-servers.js";
import { registerMcpGrantRoutes } from "../src/server/mcp-grant-routes.js";
import { McpGrantAuthority } from "../src/server/mcp-grants.js";
import { McpLibrary } from "../src/server/mcp-library.js";
import { bindProjectRequests, projectApiPrefix } from "../src/server/project-request.js";
import type { ProjectAccess } from "../src/server/project-runtime.js";
import type { Runtime } from "../src/server/runtime.js";
import { AppError } from "../src/server/store.js";

const aId = "P-aaaaaaaaaaaa", bId = "P-bbbbbbbbbbbb";
const secret = "synthetic_grants_token_111";
const url = "https://example.invalid/mcp";
const config = { name: "example", url, headers: { Authorization: "Bearer ${MCP_GRANTS_TOKEN}" } };
const absent = { version: 1, scopes: [] };
const code = (code: string) => expect.objectContaining({ code });
type Change = McpProjectGrantUpdate["roles"][number]["changes"][number];
let root: string;
let library: McpLibrary;
let a: McpGrantAuthority;
let b: McpGrantAuthority;
let instances: McpGrantAuthority[];
function project(id: string) {
  const data = join(root, "projects", id);
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const authority = new McpGrantAuthority(data, library);
  instances.push(authority);
  return authority;
}
function testInventory(server: McpServerView, toolNames = ["lookup-record", "write-record"]) {
  library.finishTest(server.id, server.version, { status: "success", tools: toolNames.map(name => ({ name,
    description: `${name} returned no sensitive fields`,
  })) });
  return library.detail(server.id);
}
function set(server: McpServerView, ...toolNames: string[]): Extract<Change, { action: "set" }> {
  return { action: "set", serverId: server.id, expectedServerVersion: server.version,
    connectionVersion: server.connectionVersion, inventoryVersion: server.inventory!.version, toolNames };
}
function remove(server: McpServerView, ...toolNames: string[]): Change {
  return { action: "remove", serverId: server.id, ...(toolNames.length ? { toolNames } : {}) };
}
const patch = (role: Role, expectedVersion: number, ...changes: Change[]) => ({ role, expectedVersion, changes });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pidone-mcp-grants-"));
  vi.stubEnv("MCP_GRANTS_TOKEN", secret);
  library = new McpLibrary(root);
  instances = [];
  a = project(aId); b = project(bId);
});
afterEach(() => {
  instances.forEach(instance => instance.close());
  library.close();
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it("defaults to empty and persists role-specific, explicit and detached project choices", () => {
  const server = testInventory(library.create(config));
  expect(a.view().roles).toEqual({ main: { version: 1, assignments: [] }, taskLead: { version: 1, assignments: [] }, worker: { version: 1, assignments: [] } });
  expect(existsSync(a.path)).toBe(false);
  expect(a.update({ roles: [patch("main", 1, set(server, "lookup-record")), patch("worker", 1, set(server, ...server.inventory!.tools.map(t => t.name)))] }))
    .toEqual({ main: 2, taskLead: 1, worker: 2 });
  const ceiling = a.snapshot("main").scopes;
  expect(ceiling).toEqual([{ serverId: server.id, connectionVersion: 1, toolNames: ["lookup-record"] }]);
  expect(a.snapshot("taskLead")).toEqual(absent);
  expect(b.snapshot("worker")).toEqual(absent);
  expect(b.canCall("main", ceiling, server.id, 1, "lookup-record")).toBe(false);
  ceiling[0]!.toolNames.push("write-record");
  expect(a.canCall("main", ceiling, server.id, 1, "write-record")).toBe(false);
  a.close();
  expect(a.canCall("main", ceiling, server.id, 1, "lookup-record")).toBe(false);
  a = project(aId);
  const newer = testInventory(server, ["lookup-record", "write-record", "new-tool"]);
  expect(a.snapshot("worker").scopes).toEqual([{ serverId: newer.id, connectionVersion: 1, toolNames: ["lookup-record", "write-record"] }]);
  expect(a.snapshot("main").scopes[0]!.toolNames).toEqual(["lookup-record"]);
  expect(a.status().servers[0]).toMatchObject({ toolCount: 3, inventoryVersion: newer.inventory!.version });
  expect(JSON.stringify(a.status())).not.toContain("new-tool");
  for (const value of [secret, config.url, "MCP_GRANTS_TOKEN", "credentialFields", "Authorization"]) {
    expect(JSON.stringify(a.view())).not.toContain(value);
    expect(readFileSync(a.path).includes(value)).toBe(false);
  }
  if (process.platform !== "win32") expect(statSync(a.path).mode & 0o777).toBe(0o600);
});

it("fails stale and invalid multi-role changes atomically, without notifying or overwriting another role", () => {
  const server = testInventory(library.create(config));
  const parallel = project(aId);
  const notice = vi.fn(); parallel.subscribe(notice);
  a.update({ roles: [patch("taskLead", 1, set(server, "lookup-record"))] });
  expect(() => parallel.update({ roles: [patch("main", 1, set(server, "lookup-record")), patch("taskLead", 1, set(server, "write-record"))] }))
    .toThrow(code("MCP_GRANT_VERSION_CONFLICT"));
  expect(() => parallel.update({ roles: [patch("main", 1, set(server, "lookup-record")), patch("worker", 1, set(server, "lookup_record"))] }))
    .toThrow(code("MCP_SCOPE_UNAVAILABLE"));
  expect(() => parallel.update({ roles: [patch("main", 1, set(server, "*"))] })).toThrow(code("MCP_GRANTS_INVALID_INPUT"));
  expect(() => parallel.update({ roles: [patch("main", 1, set(server, "lookup-record")), patch("main", 1, set(server, "write-record"))] }))
    .toThrow(code("MCP_GRANTS_INVALID_INPUT"));
  expect(a.snapshot("main")).toEqual(absent);
  expect(a.snapshot("worker")).toEqual(absent);
  expect(notice).toHaveBeenCalledExactlyOnceWith({ source: "project", roles: ["taskLead"] });
  parallel.update({ roles: [patch("main", 1, set(server, "lookup-record"))] });
  expect(a.snapshot("taskLead").scopes[0]!.toolNames).toEqual(["lookup-record"]);
  expect(a.snapshot("main").version).toBe(2);
});

it("rejects changed server versions, previous inventories and a latest failed test for new grants", () => {
  const tested = testInventory(library.create(config));
  const newer = testInventory(tested);
  expect(() => a.update({ roles: [patch("main", 1, set(tested, "lookup-record"))] })).toThrow(code("MCP_SCOPE_UNAVAILABLE"));
  expect(() => a.update({ roles: [patch("main", 1, { ...set(tested, "lookup-record"), expectedServerVersion: newer.version })] }))
    .toThrow(code("MCP_SCOPE_UNAVAILABLE"));
  a.update({ roles: [patch("worker", 1, set(newer, "lookup-record"))] });
  library.finishTest(newer.id, newer.version, { status: "failed", reason: "timeout" });
  expect(a.canCall("worker", a.snapshot("worker").scopes, newer.id, 1, "lookup-record")).toBe(true);
  expect(a.view().servers[0]!.grantable).toBe(false);
  expect(() => a.update({ roles: [patch("main", 1, set(library.detail(newer.id), "lookup-record"))] }))
    .toThrow(code("MCP_SCOPE_UNAVAILABLE"));
});

it("bounds task snapshots, rejects stale drafts, and recomputes removal before the next dispatch", () => {
  const server = testInventory(library.create(config));
  a.update({ roles: [patch("worker", 1, set(server, "lookup-record"))] });
  const reviewed = a.snapshot("worker");
  const scope = reviewed.scopes[0]!;
  const ceiling = a.validateSnapshot("worker", reviewed.scopes, reviewed);
  expect(a.validateSnapshot("worker", [], reviewed)).toEqual([]);
  expect(() => a.validateSnapshot("worker", [{ ...scope, toolNames: ["write-record"] }], reviewed))
    .toThrow(code("MCP_SCOPE_UNAVAILABLE"));
  const peer = project(aId);
  const peerEvents = vi.fn(); const otherProject = vi.fn();
  peer.subscribe(event => peerEvents(event, peer.canCall("worker", ceiling, server.id, 1, "lookup-record")));
  b.subscribe(otherProject);
  a.update({ roles: [patch("worker", 2, set(server, "lookup-record", "write-record"))] });
  expect(() => a.validateSnapshot("worker", ceiling, reviewed)).toThrow(code("MCP_GRANT_VERSION_CONFLICT"));
  expect(a.effectiveScope("worker", ceiling)).toEqual(ceiling);
  expect(a.effectiveScope("worker", undefined)).toEqual([]);
  expect(a.canCall("worker", ceiling, server.id, 1, "write-record")).toBe(false);
  expect(a.canCall("main", ceiling, server.id, 1, "lookup-record")).toBe(false);
  a.update({ roles: [patch("worker", 3, remove(server, "lookup-record"))] });
  expect(a.effectiveScope("worker", ceiling)).toEqual([]);
  expect(peerEvents.mock.calls.map(call => call[1])).toEqual([true, false]);
  expect(otherProject).not.toHaveBeenCalled();
  expect(a.snapshot("worker").scopes[0]!.toolNames).toEqual(["write-record"]);
});

it("reacts to library invalidation, retains removal handles and never inherits replaced targets or names", () => {
  const server = testInventory(library.create(config));
  a.update({ roles: [patch("main", 1, set(server, "lookup-record")), patch("taskLead", 1, set(server, "lookup-record")), patch("worker", 1, set(server, "lookup-record"))] });
  b.update({ roles: [patch("worker", 1, set(server, "lookup-record"))] });
  const ceiling = a.snapshot("worker").scopes;
  const events = vi.fn();
  const off = b.subscribe(event => events(event, b.canCall("worker", ceiling, server.id, 1, "lookup-record")));
  const disabled = library.setEnabled(server.id, { expectedVersion: server.version, enabled: false });
  expect(events).toHaveBeenCalledExactlyOnceWith({ source: "library", reason: "availability", serverId: server.id }, false);
  expect(a.view().roles.main.assignments[0]!.status).toBe("disabled");
  a.update({ roles: [patch("main", 2, remove(server))] });
  off();
  const enabled = library.setEnabled(server.id, { expectedVersion: disabled.version, enabled: true });
  const renamed = library.edit(server.id, { expectedVersion: enabled.version, name: "renamed", type: "http", url, headers: { action: "retain" } });
  expect(a.canCall("worker", ceiling, server.id, 1, "lookup-record")).toBe(true);
  const moved = library.edit(server.id, { expectedVersion: renamed.version, name: renamed.name, type: "http",
    url: "https://other.invalid/mcp", headers: { action: "clear" } });
  expect(moved.connectionVersion).toBe(2);
  expect(a.effectiveScope("worker", ceiling)).toEqual([]);
  expect(a.view().roles.taskLead.assignments[0]).toMatchObject({ status: "target-changed", toolNames: [], unavailableToolCount: 1 });
  a.update({ roles: [patch("taskLead", 2, remove(server))] });
  const newInventory = testInventory(moved);
  expect(a.snapshot("worker").scopes).toEqual([]);
  library.delete(moved.id, newInventory.version);
  expect(() => a.update({ roles: [patch("main", 3, set(newInventory, "lookup-record"))] })).toThrow(code("MCP_SCOPE_UNAVAILABLE"));
  expect(a.view().roles.worker.assignments[0]!.status).toBe("deleted");
  a.update({ roles: [patch("worker", 2, remove(server))] });
  const recreated = testInventory(library.create({ ...config, name: moved.name }));
  expect(recreated.id).not.toBe(server.id);
  expect(b.canCall("worker", ceiling, recreated.id, recreated.connectionVersion, "lookup-record")).toBe(false);
  expect(b.snapshot("worker").scopes).toEqual([]);
  expect(events).toHaveBeenCalledTimes(1);
});

it("fails closed on missing tools and newly unsafe targets, but stale assignments remain removable", () => {
  const server = testInventory(library.create({ name: "stdio-example", command: "process-mcp", env: { TOKEN: "${SECOND_MCP_TOKEN}" } }));
  a.update({ roles: [patch("worker", 1, set(server, "lookup-record", "write-record"))] });
  const reviewed = a.snapshot("worker");
  testInventory(server, ["lookup-record"]);
  expect(() => a.validateSnapshot("worker", reviewed.scopes, reviewed)).toThrow(code("MCP_SCOPE_UNAVAILABLE"));
  expect(a.view().roles.worker.assignments[0]).toMatchObject({ status: "available", toolNames: ["lookup-record"], unavailableToolCount: 1 });
  expect(a.canCall("worker", reviewed.scopes, server.id, 1, "write-record")).toBe(false);
  vi.stubEnv("SECOND_MCP_TOKEN", "process-mcp");
  expect(a.effectiveScope("worker", reviewed.scopes)).toEqual([]);
  expect(a.canCall("worker", reviewed.scopes, server.id, 1, "lookup-record")).toBe(false);
  a.update({ roles: [patch("worker", 2, remove(server))] });
  expect(a.view().roles.worker.assignments).toEqual([]);
});

it.skipIf(process.platform === "win32")("does not follow grant file or project directory links", () => {
  const server = testInventory(library.create(config));
  a.update({ roles: [patch("main", 1, set(server, "lookup-record"))] });
  symlinkSync(a.path, b.path);
  expect(() => b.snapshot("main")).toThrow(code("MCP_GRANTS_UNAVAILABLE"));
  const link = join(root, "alias"); symlinkSync(join(root, "projects", aId), link);
  const linked = new McpGrantAuthority(link, library); instances.push(linked);
  expect(() => linked.view()).toThrow(code("MCP_GRANTS_UNAVAILABLE"));
});

it("registers safe project-bound read/write routes under the existing project request binder", async () => {
  const server = testInventory(library.create(config));
  const app = Fastify();
  // This fixture tests composition with the production lease binder; full app hooks are out of scope.
  const runtimeFor = new Map<string, Runtime>([[aId, {} as Runtime], [bId, {} as Runtime]]);
  const authorityFor = new Map([[runtimeFor.get(aId)!, a], [runtimeFor.get(bId)!, b]]);
  const release = vi.fn();
  const access = { acquire: (id: string) => {
    const runtime = runtimeFor.get(id);
    if (!runtime) throw new AppError(404, "PROJECT_NOT_FOUND", "项目不存在");
    return { runtime, runtimeId: id, release, onStop: () => () => {} };
  }, list: vi.fn(), get: vi.fn(), add: vi.fn(), start: vi.fn(), stop: vi.fn(), remove: vi.fn(), broadcast: vi.fn(), close: vi.fn() } satisfies ProjectAccess;
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof AppError) return reply.code(error.status).send({ code: error.code, message: error.message });
    return reply.send(error);
  });
  await app.register(async scoped => {
    bindProjectRequests(scoped, access);
    registerMcpGrantRoutes(scoped, runtime => authorityFor.get(runtime)!);
  }, { prefix: projectApiPrefix });
  const path = (id: string) => `/api/projects/${id}/agent-resources/mcp-grants`;
  try {
    const input = { roles: [patch("main", 1, set(server, "lookup-record"))] };
    const replies = await Promise.all([1, 2].map(() => app.inject({ method: "PUT", url: path(aId), payload: input })));
    expect(replies.map(result => result.statusCode).sort()).toEqual([200, 409]);
    expect(replies.find(result => result.statusCode === 200)!.json()).toEqual({ versions: { main: 2, taskLead: 1, worker: 1 } });
    const read = await app.inject({ url: path(aId) });
    expect(read.headers["cache-control"]).toBe("private, no-store");
    expect(read.json()).toEqual(a.view());
    expect(read.body).not.toContain(secret);
    expect((await app.inject({ url: path(bId) })).json().roles.main).toEqual({ assignments: [], version: 1 });
    expect((await app.inject({ url: path("P-cccccccccccc") })).statusCode).toBe(404);
    expect((await app.inject({ method: "PUT", url: path(aId), payload: input })).statusCode).toBe(409);
    const bad = await app.inject({ method: "PUT", url: path(bId), payload: { ...input, [secret]: true } });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).not.toContain(secret);
    const malformed = await app.inject({ method: "PUT", url: path(aId), headers: { "content-type": "application/json" }, payload: `{"${secret}"` });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.body).not.toContain(secret);
    expect(release).toHaveBeenCalled();
  } finally { await app.close(); }
});
