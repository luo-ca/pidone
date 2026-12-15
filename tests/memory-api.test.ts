import { expect, it, vi } from "vitest";
import { join } from "node:path";
import { buildFixtureServer as buildServer } from "./project-server.js";
import { attachFixtureRuntime as registerRuntimeRoutes } from "./project-server.js";
import { Runtime } from "../src/server/runtime.js";
import { Store } from "../src/server/store.js";
import { testConfig, tempDir, taskFixture } from "./helpers.js";

it("enforces CRUD and session-bound single-use proposal decisions over HTTP", async () => {
  const config = testConfig(await tempDir(), await tempDir(), 4310);
  config.globalMemoryFile = join(config.dataDir, "global-memory.sqlite");
  const store = new Store(join(config.dataDir, "test.sqlite"));
  const runtime = new Runtime(config, store);
  const app = await buildServer(config, store, { logger: false });
  registerRuntimeRoutes(app, runtime);
  const request = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) => app.inject({ method, url, payload: payload as never, headers: { host: "127.0.0.1:4310" } });
  const fields = { role: "worker" as const, scope: "project" as const, type: "fact" as const, title: "old", content: "body" };
  try {
    const created = await request("POST", "/api/projects/P-000000000001/memory", fields);
    expect(created.statusCode).toBe(201);
    const entry = created.json();
    expect((await request("GET", "/api/projects/P-000000000001/memory?role=worker&q=body")).json()).toHaveLength(1);
    expect((await request("PUT", `/api/projects/P-000000000001/memory/${entry.id}`, { ...fields, expectedVersion: 1 })).statusCode).toBe(400);
    const session = store.sessions().find(s => s.target === "main")!;
    const other = store.createSession("other");
    const after = { ...fields, title: "changed" };
    const proposal = runtime.memory.propose(session.id, "update", entry, after, new Date(Date.now() + 60000).toISOString());
    const url = (id: string, p = proposal.id) => `/api/projects/P-000000000001/sessions/${id}/memory-proposals/${p}/decision`;
    expect((await request("POST", url(other.id), { accept: true })).statusCode).toBe(409);
    expect((await request("POST", url(session.id), { accept: false })).statusCode).toBe(200);
    expect((await request("POST", url(session.id), { accept: true })).statusCode).toBe(409);
    const stale = runtime.memory.propose(session.id, "update", entry, after, new Date(Date.now() + 60000).toISOString());
    expect((await request("PUT", `/api/projects/P-000000000001/memory/${entry.id}`, { title: "human", content: "new", type: "fact", expectedVersion: 1 })).statusCode).toBe(200);
    expect((await request("POST", url(session.id, stale.id), { accept: true })).statusCode).toBe(409);
    expect((await request("GET", `/api/projects/P-000000000001/memory/${entry.id}`)).json().title).toBe("human");
    const current = runtime.memory.get(entry.id);
    const expired = runtime.memory.propose(session.id, "delete", current, null, new Date(Date.now() + 1000).toISOString());
    const future = Date.now() + 2000;
    vi.spyOn(Date, "now").mockReturnValue(future);
    expect((await request("POST", url(session.id, expired.id), { accept: true })).statusCode).toBe(409);
    vi.restoreAllMocks();
    expect((await request("DELETE", `/api/projects/P-000000000001/memory/${entry.id}`, { expectedVersion: 2 })).statusCode).toBe(204);
  } finally { vi.restoreAllMocks(); await runtime.close(); await app.close(); store.close(); }
});

it("serves scoped evidence without inventing coverage or changing the legacy snapshot response", async () => {
  const config = testConfig(await tempDir(), await tempDir(), 4310);
  const store = new Store(":memory:"),
    runtime = new Runtime(config, store);
  const app = await buildServer(config, store, { logger: false });
  registerRuntimeRoutes(app, runtime);
  const get = (path: string, project = "P-000000000001", host = "127.0.0.1:4310") =>
    app.inject({ method: "GET", url: "/api/projects/" + project + path, headers: { host } });
  try {
    const main = store.sessions()[0]!,
      task = store.insertTask(taskFixture(store));
    const lead = store.createSession("Lead", task.id);
    const mainUrl = "/sessions/" + main.id + "/memory",
      taskUrl = "/tasks/" + task.id + "/memory";
    const entry = runtime.memory.create({
      role: "taskLead",
      scope: "project",
      type: "preference",
      title: "old",
      content: "private body",
    });
    runtime.memory.recordRead(task.id, lead.id, "legacy", entry);
    const records = async () => (await get(taskUrl + "?view=records")).json();
    expect(await records()).toMatchObject({ collections: [], records: [{ source: "read", executionId: null }] });
    const actor = { role: "taskLead", taskId: task.id, sessionId: lead.id, id: "L-1", name: "Lead" } as const;
    store.memoryHistory.record(actor, { status: "loaded", selection: runtime.memory.selectForRequest("taskLead") });
    store.memoryHistory.record(
      { ...actor, id: "M-1", role: "main", taskId: null, sessionId: main.id },
      { status: "empty" },
    );
    runtime.memory.delete(entry.id, 1);
    const response = await get(mainUrl);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({ records: [], collections: [{ status: "empty" }] });
    expect((await get(taskUrl)).json()).toHaveLength(2);
    const result = await records();
    expect(result.records).toHaveLength(2);
    expect(result.records).toContainEqual(expect.objectContaining({ source: "automatic", available: false, entry }));
    expect((await get("/sessions/" + lead.id + "/memory")).statusCode).toBe(403);
    expect((await get(mainUrl, "P-000000000002")).statusCode).toBe(404);
    expect((await get(mainUrl, undefined, "untrusted.example")).statusCode).toBe(403);
    expect((await get(taskUrl + "?view=all")).statusCode).toBe(400);
    expect((await get(mainUrl + "?role=worker")).statusCode).toBe(400);
    expect(JSON.stringify([runtime.snapshot(), store.taskExportEvents(task.id)])).not.toContain(entry.content);
  } finally {
    await runtime.close();
    await app.close();
    store.close();
  }
});
