import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { mkdir, symlink, unlink } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { proposeMainMcpToolParameters, type MainMcpActionCard } from "../src/shared/main-mcp-actions.js";
import { MainMcpActionStore } from "../src/server/main-mcp-action-store.js";
import { MainMcpActions, type MainMcpActionsOptions } from "../src/server/main-mcp-actions.js";
import { McpGrantAuthority } from "../src/server/mcp-grants.js";
import { McpTestService } from "../src/server/mcp-test.js";
import { Store } from "../src/server/store.js";
import { tempDir } from "./helpers.js";

const fixture = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const node = realpathSync.native(process.execPath);
const projectId = "P-000000000001";
const sdkSessionFile = "private-sdk-history.jsonl";
const startupKey = "PIDONE_MAIN_MCP_TEST_STARTUP";
const secret = "fixture-secret-main-actions";
const decision = (card: MainMcpActionCard, choice: "confirm" | "cancel" = "confirm") =>
  ({ requestId: card.requestId, expectedRevision: card.revision, action: card.action, decision: choice });
const confirmGrant = (card: MainMcpActionCard) => ({ ...decision(card), selections: [
  { role: "main", toolNames: ["fixture_read"] }, { role: "worker", toolNames: ["fixture_echo"] },
] });

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  try { while (cleanups.length) await cleanups.pop()!(); }
  finally { vi.unstubAllEnvs(); vi.restoreAllMocks(); }
});

async function setup(startup = "ok") {
  const root = realpathSync.native(await tempDir());
  const cwd = join(root, "project");
  const data = join(root, "project-data");
  const record = join(root, "wire.jsonl");
  await mkdir(join(cwd, "fixture-cwd"), { recursive: true });
  await mkdir(data);
  const dbPath = join(data, "project.sqlite");
  let store = new Store(dbPath);
  const session = store.createSession("MCP Main");
  const other = store.createSession("Other Main");
  const tests = new McpTestService(root);
  const grants = new McpGrantAuthority(data, tests.library);
  const signal = new AbortController().signal;
  const anchors = new Map<string, { sessionId: string; sdkEntryId: string }>();
  const validateRequest = vi.fn((id: string, request: { requestId: string; sdkEntryId: string; sdkSessionFile: string }) =>
    request.sdkSessionFile === sdkSessionFile && anchors.get(request.requestId)?.sessionId === id &&
    anchors.get(request.requestId)?.sdkEntryId === request.sdkEntryId);
  const notify = vi.fn<(sessionId: string) => void>();
  let options: MainMcpActionsOptions = { projectId, tests, grants, store: new MainMcpActionStore(store.raw),
    validateRequest, notify, binding: { cwd, signal } };
  let actions = new MainMcpActions(options);
  cleanups.push(async () => { await actions.close(); await tests.stop(); grants.close(); tests.library.close(); store.close(); });
  vi.stubEnv(startupKey, startup);
  vi.stubEnv("PIDONE_MAIN_MCP_TEST_SECRET", secret);
  const input = (sessionId = session.id) => {
    const message = store.message(sessionId, "user", "Review MCP settings here");
    const request = { requestId: message.id, sdkEntryId: `entry-${message.id}`, sdkSessionFile };
    anchors.set(message.id, { sessionId, sdkEntryId: request.sdkEntryId });
    return () => request;
  };
  const config = { name: "fixture", command: node, args: [fixture, "stdio", record], cwd: "fixture-cwd",
    env: { MCP_FIXTURE_STARTUP: `\${${startupKey}}`, MCP_FIXTURE_SECRET: "${PIDONE_MAIN_MCP_TEST_SECRET}" } };
  const add = { operation: "add", config, test: true, roles: ["main", "worker"] };
  const propose = (body: unknown = add, origin = input()) => actions.propose(session.id, body, origin);
  const list = () => actions.list(session.id);
  const decide = (card: MainMcpActionCard, body: unknown = decision(card), requestSignal?: AbortSignal) =>
    actions.decide(session.id, card.id, body, requestSignal);
  const events = (): { event: string; cwd?: string }[] => existsSync(record)
    ? readFileSync(record, "utf8").trim().split("\n").map(line => JSON.parse(line)) : [];
  const calls = () => events().map(event => event.event);
  const restart = async () => {
    await actions.close();
    store.close();
    store = new Store(dbPath);
    options = { ...options, store: new MainMcpActionStore(store.raw) };
    actions = new MainMcpActions(options);
  };
  return { root, cwd, session, other, tests, grants, get store() { return store; }, get actions() { return actions; },
    get options() { return options; }, anchors, notify, input, config, add, propose, list, decide, events, calls, restart };
}

const listOnly = ["start", "initialize", "notifications/initialized", "tools/list", "exit"];

it("uses the true STDIO target and handshake/list/close, then applies exact independent role choices from the original card", async () => {
  const f = await setup();
  const card = f.propose();
  expect(card).toMatchObject({ projectId, sessionId: f.session.id, action: "save-and-test", status: "pending",
    target: { type: "stdio", command: node, actualCwd: join(f.cwd, "fixture-cwd") }, server: { id: null }, inventory: null,
    steps: { save: { status: "not-run" }, test: { status: "not-run" }, grant: { status: "not-run" } } });
  expect(f.tests.library.list()).toEqual([]);
  expect(f.calls()).toEqual([]);
  const pending = f.decide(card);
  await expect(f.decide(card)).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  const grant = await pending;
  expect(grant).toMatchObject({ id: card.id, requestId: card.requestId, status: "pending", action: "grant",
    steps: { save: { status: "success" }, test: { status: "success" }, grant: { status: "not-run" } },
    inventory: { toolNames: ["fixture_read", "fixture_write", "fixture_echo"] }, roles: [{ role: "main" }, { role: "worker" }] });
  expect(f.events()[0]?.cwd).toBe(join(f.cwd, "fixture-cwd"));
  expect(f.calls()).toEqual(listOnly);
  expect(f.tests.library.detail(grant.server.id!).inventory?.version).toBe(grant.inventory?.version);
  const status = f.actions.status(f.session.id);
  expect(status.servers[0]).toMatchObject({ name: "fixture", toolCount: 3, grantable: true });
  expect(status.roles.main.assignments).toEqual([]);
  expect(JSON.stringify(status)).not.toMatch(/fixture_read|fixture_write|fixture_echo|credentialFields|command/);
  await expect(f.decide(grant, decision(card))).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  await expect(f.decide(grant, { ...confirmGrant(grant), selections: [{ role: "taskLead", toolNames: ["fixture_read"] }] }))
    .rejects.toMatchObject({ code: "MAIN_MCP_INVALID_INPUT" });
  await expect(f.decide(grant, { ...confirmGrant(grant), selections: [{ role: "main", toolNames: ["not_listed"] }] }))
    .rejects.toMatchObject({ code: "MAIN_MCP_INVALID_INPUT" });
  const applied = f.decide(grant, confirmGrant(grant));
  await expect(f.decide(grant, confirmGrant(grant))).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  expect(await applied).toMatchObject({ status: "resolved", steps: { grant: { status: "success" } }, selections: confirmGrant(grant).selections });
  expect(f.grants.snapshot("main").scopes).toEqual([{ serverId: grant.server.id, connectionVersion: 1, toolNames: ["fixture_read"] }]);
  expect(f.grants.snapshot("worker").scopes[0]?.toolNames).toEqual(["fixture_echo"]);
  expect(f.grants.snapshot("taskLead").scopes).toEqual([]);
  expect(f.calls()).toEqual(listOnly);
  expect(f.store.raw.prepare("SELECT id FROM tasks").all()).toEqual([]);
  const persisted = JSON.stringify(f.store.raw.prepare("SELECT * FROM main_mcp_actions").all());
  expect(persisted).not.toContain(secret);
  expect(persisted).not.toContain(sdkSessionFile);
  expect(persisted).not.toContain("\"env\"");
  expect(persisted).not.toContain("Synthetic instruction");
  expect(f.notify).toHaveBeenCalledWith(f.session.id);
});

it("tests a confirmed real Streamable HTTP target with a Bearer reference and closes its session", async () => {
  const f = await setup();
  expect(proposeMainMcpToolParameters).toMatchObject({ type: "object", required: ["proposal"] });
  const record = join(f.root, "http.jsonl");
  const fixtureProcess = spawn(node, [fixture, "http", record], { stdio: ["ignore", "pipe", "ignore"] });
  const exit = once(fixtureProcess, "exit");
  const lines = createInterface({ input: fixtureProcess.stdout });
  cleanups.push(async () => { lines.close(); fixtureProcess.kill(); await exit; });
  const url = await Promise.race([once(lines, "line").then(([line]) => String(line)), exit.then(() => { throw new Error("HTTP fixture exited"); })]);
  const wire = () => readFileSync(record, "utf8").trim().split("\n").map(line => JSON.parse(line));
  const card = f.propose({ operation: "add", config: { name: "http-fixture", url, headers: { Authorization: "Bearer ${PIDONE_MAIN_MCP_TEST_SECRET}" } }, test: true });
  expect(card).toMatchObject({ target: { type: "http", url }, risk: "network", credentialFields: [{ key: "authorization", variables: ["PIDONE_MAIN_MCP_TEST_SECRET"] }] });
  expect(wire().map(row => row.event)).toEqual(["start"]);
  const checked = await f.decide(card);
  expect(checked).toMatchObject({ lastTest: { status: "success", toolCount: 3 }, steps: { save: { status: "success" }, test: { status: "success" } } });
  expect(wire().map(row => row.event)).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "http-delete"]);
  expect(wire().at(-1)).toMatchObject({ known: true });
  expect(JSON.stringify(f.list())).not.toContain(secret);
});

it("rejects ambiguous/secret input and non-Main or mismatched origin, and binds a decision to project, session, request and action", async () => {
  const f = await setup();
  const origin = f.input();
  expect(() => f.propose({ operation: "grant", name: "fixture", roles: ["main"] }, origin)).toThrow(expect.objectContaining({ code: "MAIN_MCP_INVALID_INPUT" }));
  expect(() => f.propose({ ...f.add, config: { ...f.config, env: { PASSWORD: secret } } }, origin))
    .toThrow(expect.objectContaining({ code: "MAIN_MCP_INVALID_INPUT" }));
  expect(() => f.propose({ ...f.add, config: { ...f.config, args: [secret] } }, origin))
    .toThrow(expect.objectContaining({ code: "MCP_UNSAFE_TARGET" }));
  expect(() => f.actions.propose(f.session.id, f.add, () => undefined)).toThrow(expect.objectContaining({ code: "MAIN_MCP_REQUEST_REQUIRED" }));
  expect(() => f.propose(f.add, () => ({ ...origin(), sdkEntryId: "forged" }))).toThrow(expect.objectContaining({ code: "MAIN_MCP_REQUEST_REQUIRED" }));
  expect(() => f.propose(f.add, f.input(f.other.id))).toThrow(expect.objectContaining({ code: "MAIN_MCP_REQUEST_REQUIRED" }));
  const taskChat = f.store.createSession("Task Chat fixture");
  const taskOrigin = f.input(taskChat.id);
  f.store.raw.prepare("UPDATE sessions SET target = 'task' WHERE id = ?").run(taskChat.id);
  expect(() => f.actions.status(taskChat.id)).toThrow(expect.objectContaining({ code: "MAIN_REQUIRED" }));
  expect(() => f.actions.propose(taskChat.id, f.add, taskOrigin)).toThrow(expect.objectContaining({ code: "MAIN_REQUIRED" }));
  const card = f.propose(f.add, origin);
  const anotherProject = new MainMcpActions({ ...f.options, projectId: "P-000000000002" });
  await expect(anotherProject.decide(f.session.id, card.id, decision(card))).rejects.toMatchObject({ code: "MAIN_MCP_ACTION_NOT_FOUND" });
  await expect(f.actions.decide(f.other.id, card.id, decision(card))).rejects.toMatchObject({ code: "MAIN_MCP_ACTION_NOT_FOUND" });
  await expect(f.decide(card, { ...decision(card), requestId: "another" })).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  await expect(f.decide(card, { ...decision(card), action: "test" })).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  expect(() => f.propose(f.add, origin)).toThrow(expect.objectContaining({ code: "MAIN_MCP_ACTION_ALREADY_PROPOSED" }));
  f.anchors.delete(origin().requestId);
  await expect(f.decide(card)).rejects.toMatchObject({ code: "MAIN_MCP_REQUEST_REQUIRED" });
  expect(f.list()[0]).toMatchObject({ status: "expired" });
  expect(f.tests.library.list()).toEqual([]);
  expect(f.calls()).toEqual([]);
  await anotherProject.close();
});

it("records only save when requested, refuses a raced duplicate save, and runs already-reviewed grants without reconnecting", async () => {
  const f = await setup();
  const save = f.propose({ operation: "add", config: f.config });
  const duplicate = f.propose();
  const saved = await f.decide(save);
  expect(saved).toMatchObject({ action: "save", steps: { save: { status: "success" } }, status: "resolved" });
  expect(saved.steps.test).toBeUndefined();
  expect(await f.decide(duplicate)).toMatchObject({ steps: { save: { status: "failed", reason: "conflict" }, test: { status: "not-run" } } });
  expect(f.calls()).toEqual([]);
  const { id, version } = f.tests.library.list()[0]!;
  const test = f.propose({ operation: "test", serverId: id, expectedVersion: version });
  expect(await f.decide(test)).toMatchObject({ status: "resolved", steps: { test: { status: "success" } } });
  const checked = f.tests.library.detail(id);
  f.grants.update({ roles: [{ role: "main", expectedVersion: 1, changes: [{ action: "set", serverId: id,
    expectedServerVersion: checked.version, connectionVersion: checked.connectionVersion,
    inventoryVersion: checked.inventory!.version, toolNames: ["fixture_write"] }] }] });
  const grant = f.propose({ operation: "grant", serverId: id, expectedVersion: checked.version, roles: ["main", "worker"] });
  expect(grant).toMatchObject({ action: "grant", roles: [{ role: "main", previousToolNames: ["fixture_write"] }, { role: "worker" }] });
  expect((await f.decide(grant, confirmGrant(grant))).steps).toEqual({ grant: { status: "success" } });
  expect(f.calls()).toEqual(listOnly);
});

it("rejects stale role or server versions without a partial grant", async () => {
  const f = await setup();
  const grant = await f.decide(f.propose());
  const { server, inventory } = grant;
  f.grants.update({ roles: [{ role: "worker", expectedVersion: 1, changes: [{ action: "set", serverId: server.id,
    connectionVersion: server.connectionVersion, expectedServerVersion: server.version,
    inventoryVersion: inventory!.version, toolNames: ["fixture_write"] }] }] });
  expect(await f.decide(grant, confirmGrant(grant))).toMatchObject({ steps: { grant: { status: "failed", reason: "stale" } } });
  expect(f.grants.snapshot("main").scopes).toEqual([]);
  expect(f.grants.snapshot("worker").scopes[0]?.toolNames).toEqual(["fixture_write"]);
  const next = f.propose({ operation: "grant", serverId: server.id, expectedVersion: server.version, roles: ["main", "worker"] });
  f.tests.library.setEnabled(server.id!, { expectedVersion: server.version, enabled: false });
  expect(await f.decide(next, confirmGrant(next))).toMatchObject({ steps: { grant: { status: "failed", reason: "stale" } } });
  expect(f.calls()).toEqual(listOnly);
});

it.each(["fail-init", "zero", "missing"])("preserves a successful save but never grants after %s", async startup => {
  const f = await setup(startup === "missing" ? "" : startup);
  const resolved = await f.decide(f.propose());
  expect(resolved).toMatchObject({ status: "resolved", action: "save-and-test", steps: { save: { status: "success" } } });
  expect(resolved.steps.grant).toEqual(startup === "zero" ? { status: "failed", reason: "no-tools" } : { status: "not-run" });
  expect(resolved.steps.test).toEqual(startup === "zero" ? { status: "success" } :
    { status: "failed", reason: startup === "missing" ? "configuration" : "connection" });
  expect(f.grants.snapshot("main").scopes).toEqual([]);
  expect(f.tests.library.detail(resolved.server.id!).lastTest).toEqual(resolved.lastTest);
  expect(f.calls()).toEqual(startup === "zero" ? listOnly : startup === "missing" ? [] : ["start", "initialize", "exit"]);
  expect(JSON.stringify(f.list())).not.toContain(secret);
  expect(JSON.stringify(f.store.raw.prepare("SELECT card FROM main_mcp_actions").all())).not.toContain(secret);
});

it("cancels both pending phases and drains an actively running test without rollback or replay", async () => {
  const f = await setup("hang-list");
  const first = f.propose();
  expect(await f.decide(first, decision(first, "cancel"))).toMatchObject({ status: "cancelled", steps: { save: { status: "cancelled" } } });
  expect(f.tests.library.list()).toEqual([]);
  const saving = f.propose();
  const testing = f.decide(saving);
  await vi.waitFor(() => expect(f.calls()).toContain("tools/list"));
  const running = f.list().find(card => card.id === saving.id)!;
  expect(running).toMatchObject({ status: "applying", steps: { save: { status: "success" }, test: { status: "running" } } });
  const cancelling = f.decide(running, decision(running, "cancel"));
  await expect(f.decide(running, decision(running, "cancel"))).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  expect(await testing).toEqual(await cancelling);
  expect(f.list().find(card => card.id === saving.id)).toMatchObject({ status: "resolved", steps: { test: { status: "cancelled" }, grant: { status: "not-run" } } });
  expect(f.calls()).toEqual(listOnly);
  vi.stubEnv(startupKey, "ok");
  const { id, version } = f.tests.library.list()[0]!;
  const again = f.propose({ operation: "test", serverId: id, expectedVersion: version, roles: ["worker"] });
  const grant = await f.decide(again);
  expect(await f.decide(grant, decision(grant, "cancel"))).toMatchObject({ status: "cancelled", steps: { test: { status: "success" }, grant: { status: "cancelled" } } });
  expect(f.grants.snapshot("worker").scopes).toEqual([]);
  expect(f.calls()).toEqual([...listOnly, ...listOnly]);
});

it("does not resume a decision after request disconnect, expiry or restart; interrupted writes stay unknown", async () => {
  const f = await setup("hang-init");
  const card = f.propose();
  const request = new AbortController();
  const testing = f.decide(card, decision(card), request.signal);
  await vi.waitFor(() => expect(f.calls()).toContain("initialize"));
  request.abort();
  const partial = await testing;
  expect(partial.steps).toEqual({ save: { status: "success" }, test: { status: "cancelled" }, grant: { status: "not-run" } });
  expect(f.calls()).toEqual(["start", "initialize", "exit"]);
  const { id, version } = f.tests.library.list()[0]!;
  vi.stubEnv(startupKey, "ok");
  const pending = f.propose({ operation: "test", serverId: id, expectedVersion: version, roles: ["main"] });
  const grant = await f.decide(pending);
  const expire = f.propose({ operation: "test", serverId: id, expectedVersion: grant.server.version });
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(expire.expiresAt));
  await expect(f.decide(expire)).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  clock.mockRestore();
  // Simulate durable state at the crash boundary, without invoking the test or fabricating a result.
  f.options.store.move(expire, { status: "applying", steps: { test: { status: "running" } } });
  const calls = f.calls();
  await f.restart();
  expect(f.list()).toEqual(expect.arrayContaining([
    partial,
    expect.objectContaining({ id: grant.id, status: "expired", steps: { test: { status: "success" }, grant: { status: "not-run" } } }),
    expect.objectContaining({ id: expire.id, status: "resolved", steps: { test: { status: "unknown" } } }),
  ]));
  await expect(f.decide(grant, { ...decision(grant), selections: [{ role: "main", toolNames: ["fixture_read"] }] })).rejects.toThrow();
  expect(f.grants.snapshot("main").scopes).toEqual([]);
  expect(f.calls()).toEqual(calls);
});

it("invalidates a just-published second phase when the confirming client disconnects", async () => {
  const f = await setup();
  const request = new AbortController();
  const initial = f.propose();
  f.notify.mockImplementation(() => {
    const card = f.list()[0];
    if (card?.status === "pending" && card.action === "grant") request.abort();
  });
  const tested = await f.decide(initial, decision(initial), request.signal);
  const grant = f.list()[0]!;
  expect(grant).toMatchObject({ status: "expired", steps: { save: { status: "success" }, test: { status: "success" }, grant: { status: "not-run" } } });
  await expect(f.decide(tested, confirmGrant(tested))).rejects.toMatchObject({ code: "MAIN_MCP_DECISION_UNAVAILABLE" });
  expect(f.calls()).toEqual(listOnly);
});

it.skipIf(process.platform === "win32")("refuses moved executable and cwd targets before save, test or grant", async () => {
  const f = await setup();
  const command = join(f.cwd, "runner");
  await symlink(node, command);
  const card = f.propose({ ...f.add, config: { ...f.config, command } });
  await unlink(command);
  await symlink("/bin/sh", command);
  expect(await f.decide(card)).toMatchObject({ steps: { save: { status: "failed", reason: "stale" } } });
  expect(f.tests.library.list()).toEqual([]);
  const one = join(f.cwd, "fixture-cwd"), two = join(f.cwd, "new-cwd"), link = join(f.cwd, "current-cwd");
  await mkdir(two);
  await symlink(one, link);
  const candidate = f.propose({ ...f.add, config: { ...f.config, cwd: "current-cwd" } });
  const stop = f.tests.library.subscribe(change => {
    if (change.reason === "create") {
      // A post-commit subscriber can invalidate the saved target before test prepare.
      unlinkSync(link);
      symlinkSync(two, link);
    }
  });
  try {
    expect(await f.decide(candidate)).toMatchObject({ steps: { save: { status: "success" }, test: { status: "failed", reason: "stale" } } });
    expect(f.tests.library.list()).toHaveLength(1);
    expect(f.calls()).toEqual([]);
  } finally { stop(); }
  const saved = f.tests.library.list()[0]!;
  const test = f.propose({ operation: "test", serverId: saved.id, expectedVersion: saved.version, roles: ["main"] });
  const grant = await f.decide(test);
  expect(grant).toMatchObject({ action: "grant", status: "pending", target: { actualCwd: two } });
  await unlink(link);
  await symlink(one, link);
  expect(await f.decide(grant, { ...decision(grant), selections: [{ role: "main", toolNames: ["fixture_read"] }] }))
    .toMatchObject({ steps: { test: { status: "success" }, grant: { status: "failed", reason: "stale" } } });
  expect(f.grants.snapshot("main").scopes).toEqual([]);
  expect(f.calls()).toEqual(listOnly);
});
