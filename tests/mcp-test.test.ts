import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { McpTestService, type McpTestOwner } from "../src/server/mcp-test.js";
import { tempDir } from "./helpers.js";

const fixture = fileURLToPath(new URL("./fixtures/mcp-native/server.mjs", import.meta.url));
const node = realpathSync.native(process.execPath);
const globalOwner = { kind: "global" } as const;
async function setup(mode: string, timeoutMs = 4_000) {
  const root = await tempDir();
  const record = join(root, "events.jsonl");
  const service = new McpTestService(root, { timeoutMs, confirmationMs: 60_000 });
  const reference = "PIDONE_MCP_TEST_STARTUP";
  vi.stubEnv(reference, mode);
  const server = service.library.create({ name: "fixture", command: node, args: [fixture, "stdio", record],
    env: { MCP_FIXTURE_STARTUP: `\${${reference}}`, MCP_FIXTURE_SECRET: "fixture-secret-stdio-test" } });
  const events = () => existsSync(record) ? readFileSync(record, "utf8").trim().split("\n").map(line => JSON.parse(line).event as string) : [];
  const prepare = (version = server.version, owner: McpTestOwner = globalOwner) => service.prepare(server.id, version, owner);
  const close = async () => { await service.stop(); service.library.close(); vi.unstubAllEnvs(); };
  return { service, events, server, prepare, close, root, reference };
}

it("keeps the same-target success inventory separately from cancellation, failure and zero-tool success", async () => {
  const f = await setup("ok");
  try {
    const { id, version } = f.server;
    const global = globalOwner;
    const good = await f.service.confirm(id, f.prepare().testId, version, global);
    expect(good.inventory?.tools).toHaveLength(3);
    expect(f.events()).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]);
    const earlier = good.inventory!;
    vi.stubEnv(f.reference, "hang-init");
    const toCancel = f.prepare(version + 1);
    const running = f.service.confirm(id, toCancel.testId, version + 1, global);
    await vi.waitFor(() => expect(f.events().filter(x => x === "initialize")).toHaveLength(2));
    expect((await f.service.cancel(id, toCancel.testId, global))?.result.status).toBe("cancelled");
    expect((await running).inventory).toEqual(earlier);
    expect(f.events().at(-1)).toBe("exit");
    vi.stubEnv(f.reference, "fail-init");
    const fail = await f.service.confirm(id, f.prepare(version + 2).testId, version + 2, global);
    expect(fail.result).toMatchObject({ status: "failed", reason: "connection" });
    expect(fail.inventory).toEqual(earlier);
    expect(JSON.stringify(fail)).not.toContain("fixture-secret-stdio-test");
    vi.stubEnv(f.reference, "");
    const missing = await f.service.confirm(id, f.prepare(version + 3).testId, version + 3, global);
    expect(missing.result).toMatchObject({ status: "failed", reason: "configuration" });
    expect(f.events().filter(x => x === "start")).toHaveLength(3);
    vi.stubEnv(f.reference, "zero");
    const zero = await f.service.confirm(id, f.prepare(version + 4).testId, version + 4, global);
    expect(zero.result).toMatchObject({ status: "success", toolCount: 0 });
    expect(zero.inventory?.tools).toEqual([]);
    expect(f.events().filter(x => x === "exit")).toHaveLength(4);
    expect(f.events()).not.toContain("tools/call");
  } finally { await f.close(); }
});

it("bounds the whole exchange and closes a hanging initialization before returning", async () => {
  const f = await setup("hang-init", 750);
  try {
    const { id, version } = f.server;
    const result = await f.service.confirm(id, f.prepare().testId, version, globalOwner);
    expect(result.result).toMatchObject({ status: "failed", reason: "timeout" });
    expect(f.events()).toEqual(["start", "initialize", "exit"]);
  } finally { await f.close(); }
});

it("rejects edited stale previews and aborts running tests without committing to a changed version", async () => {
  const f = await setup("hang-list");
  try {
    const { id, version } = f.server;
    const old = f.prepare();
    const started = f.service.confirm(id, f.prepare().testId, version, globalOwner);
    // Attach the rejection before mutating the record.
    const error = started.catch(err => err);
    await vi.waitFor(() => expect(f.events()).toContain("tools/list"));
    const changed = f.service.library.setEnabled(id, { enabled: false, expectedVersion: version });
    expect(await error).toMatchObject({ code: "MCP_VERSION_CONFLICT" });
    await expect(f.service.confirm(id, old.testId, version, globalOwner)).rejects.toMatchObject({ code: "MCP_VERSION_CONFLICT" });
    expect(f.service.library.detail(id)).toEqual(changed);
    expect(f.events()).toEqual(["start", "initialize", "notifications/initialized", "tools/list", "exit"]);
  } finally { await f.close(); }
});

it("binds Main to request, session and project lifetime; no replay after cancellation or shutdown", async () => {
  const f = await setup("hang-init");
  try {
    const { id, version } = f.server;
    const cwd = realpathSync.native(f.root);
    const controller = new AbortController();
    const owner = { kind: "main", projectId: "P-000000000001", sessionId: "S-1", requestId: "request-1", binding: { cwd, signal: controller.signal } } as const;
    const preview = f.prepare(version, owner);
    await expect(f.service.confirm(id, preview.testId, version, { ...owner, requestId: "request-2" })).rejects.toMatchObject({ code: "MCP_TEST_UNAVAILABLE" });
    await expect(f.service.cancel(id, preview.testId, { ...owner, sessionId: "S-2" })).rejects.toMatchObject({ code: "MCP_TEST_UNAVAILABLE" });
    const result = f.service.confirm(id, preview.testId, version, owner);
    await vi.waitFor(() => expect(f.events()).toContain("initialize"));
    controller.abort();
    await f.service.drain(controller.signal);
    expect((await result).result.status).toBe("cancelled");
    expect(f.events()).toEqual(["start", "initialize", "exit"]);
    const toDrop = f.prepare(version + 1);
    expect(await f.service.cancel(id, toDrop.testId, globalOwner)).toBeNull();
    expect(f.service.library.detail(id).version).toBe(version + 1);
    const shutdown = f.service.confirm(id, f.prepare(version + 1).testId, version + 1, globalOwner);
    await vi.waitFor(() => expect(f.events().filter(x => x === "initialize")).toHaveLength(2));
    await f.service.stop();
    expect((await shutdown).result.status).toBe("cancelled");
    expect(f.events().filter(x => x === "exit")).toHaveLength(2);
    expect(() => f.prepare(version + 2)).toThrow();
  } finally { await f.close(); }
});

it.skipIf(process.platform === "win32")("refuses an executable or relative cwd symlink that points somewhere else after preview", async () => {
  const f = await setup("ok");
  try {
    const { unlink } = await import("node:fs/promises");
    const cwd = realpathSync.native(f.root);
    const owner = { kind: "project", projectId: "P-000000000001", binding: { cwd, signal: new AbortController().signal } } as const;
    const one = join(cwd, "one"), two = join(cwd, "two"), link = join(cwd, "linked"), command = join(cwd, "runner");
    await mkdir(one); await mkdir(two); await symlink(one, link); await symlink(node, command);
    const server = f.service.library.create({ name: "drift", cwd: "linked", command, args: [fixture, "stdio", join(cwd, "drift.jsonl")] });
    const prepare = () => f.service.prepare(server.id, server.version, owner);
    const first = prepare();
    await unlink(link); await symlink(two, link);
    await expect(f.service.confirm(server.id, first.testId, server.version, owner)).rejects.toMatchObject({ code: "MCP_TEST_TARGET_CHANGED" });
    const second = prepare();
    await unlink(command); await symlink("/bin/sh", command);
    await expect(f.service.confirm(server.id, second.testId, server.version, owner)).rejects.toMatchObject({ code: "MCP_TEST_TARGET_CHANGED" });
    expect(existsSync(join(cwd, "drift.jsonl"))).toBe(false);
  } finally { await f.close(); }
});
