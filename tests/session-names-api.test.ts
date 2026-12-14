import { it, expect } from "vitest";
import { buildFixtureServer, attachFixtureRuntime } from "./project-server.js";
import { Runtime } from "../src/server/runtime.js";
import { Store } from "../src/server/store.js";
import { loadSettings } from "../src/server/config.js";
import { controlledFactory } from "./fakes.js";
import { gitProject, taskFixture, tempDir, testConfig } from "./helpers.js";
import { join } from "node:path";
import { serviceConfig } from "../src/server/config.js";
import { prepareServiceRoot, ProjectRegistry } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { buildServer } from "../src/server/app.js";

it("renames visible sessions through the project API without changing messages or tasks", async () => {
  const config = testConfig(await tempDir(), await tempDir(), 4310);
  await loadSettings(config);
  const store = new Store(":memory:");
  const runtime = new Runtime(config, store, controlledFactory(config, store, async () => "Response").factory);
  const app = await buildFixtureServer(config, store, { logger: false, snapshot: () => runtime.snapshot() });
  attachFixtureRuntime(app, runtime);
  const request = (id: string, payload: unknown, project = "P-000000000001") => app.inject({ method: "PUT", url: `/api/projects/${project}/sessions/${id}/name`, payload: payload as never, headers: { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" } });
  try {
    const main = store.createSession("Main original");
    const boundaryName = "😀".repeat(100);
    const renamed = await request(main.id, { name: `  ${boundaryName}  ` });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ id: main.id, name: boundaryName, updatedAt: main.updatedAt });
    const snapshot = await app.inject({ method: "GET", url: "/api/projects/P-000000000001/snapshot", headers: { host: "127.0.0.1:4310" } });
    expect(snapshot.statusCode).toBe(200);
    expect(snapshot.json().sessions).toEqual(expect.arrayContaining([expect.objectContaining({ id: main.id, name: boundaryName, updatedAt: main.updatedAt })]));
    const task = store.insertTask(taskFixture(store, { status: "paused" }));
    const session = store.createSession(task.title, task.id);
    const before = store.task(task.id), messages = store.messages(session.id), stamp = session.updatedAt;
    const seen: string[] = [];
    store.onEvent(event => seen.push(event.kind));
    const response = await request(session.id, { name: "  新名称 😀  " });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: session.id, name: "新名称 😀", updatedAt: stamp });
    expect(seen).toContain("system");
    expect(store.task(task.id)).toEqual(before);
    expect(store.messages(session.id)).toEqual(messages);
    for (const name of [" ", "😀".repeat(101), 5]) expect((await request(session.id, { name })).statusCode).toBe(400);
    expect((await request("S-missing", { name: "x" })).statusCode).toBe(404);
    expect((await request(session.id, { name: "x" }, "P-000000000002")).statusCode).toBe(404);
    const deleted = await app.inject({ method: "POST", url: `/api/projects/P-000000000001/tasks/${task.id}/delete`, headers: { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" } });
    expect(deleted.statusCode).toBe(200);
    expect(store.task(task.id).deletedAt).not.toBeNull();
    expect((await request(session.id, { name: "x" })).statusCode).toBe(404);
  } finally { await runtime.close(); await app.close(); store.close(); }
});

it("rejects a session belonging to another accessible project without side effects", async () => {
  const root = await tempDir();
  const config = prepareServiceRoot(serviceConfig(4310, join(root, "app"), join(root, "pi")));
  const registry = new ProjectRegistry(config);
  const manager = new ProjectRuntimeManager(config, registry, (cfg, store) =>
    new Runtime(cfg, store, controlledFactory(cfg, store, async () => "Response").factory));
  const app = await buildServer(config, manager, { logger: false, onClose: async () => registry.close() });
  try {
    const a = await manager.add(await gitProject()), b = await manager.add(await gitProject());
    const ar = await manager.start(a.id), br = await manager.start(b.id);
    const session = ar.store.sessions()[0]!;
    const beforeA = ar.store.sessions(), beforeB = br.store.sessions();
    const seqA = ar.store.lastSeq, seqB = br.store.lastSeq;
    const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
    expect((await app.inject({ method: "GET", url: `/api/projects/${b.id}/snapshot`, headers })).statusCode).toBe(200);
    const response = await app.inject({ method: "PUT", url: `/api/projects/${b.id}/sessions/${session.id}/name`, headers, payload: { name: "foreign" } });
    expect(response.statusCode).toBe(404);
    expect(ar.store.sessions()).toEqual(beforeA);
    expect(br.store.sessions()).toEqual(beforeB);
    expect(ar.store.lastSeq).toBe(seqA);
    expect(br.store.lastSeq).toBe(seqB);
  } finally { await app.close(); }
});
