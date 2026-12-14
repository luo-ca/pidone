import { expect, it, vi } from "vitest";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { buildServer } from "../src/server/app.js";
import { serviceConfig, serviceModelSettingsFile } from "../src/server/config.js";
import { ProjectRegistry, prepareServiceRoot } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { Runtime } from "../src/server/runtime.js";
import { ModelSettingsStore } from "../src/server/model-settings.js";
import * as modelTransport from "../src/server/model-transport.js";
import type { ModelSettings } from "../src/shared/model-settings.js";
import { gitProject, tempDir } from "./helpers.js";
import { waitFor } from "./fakes.js";
import { anthropicTextResponse } from "./model-http.js";

const legacyKey = "fixture-pi-private-key";
const input = { protocol: "anthropic", baseUrl: "http://127.0.0.1:9", modelId: "test-model", apiKey: "fixture-managed-private-key" };
const headers = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310" };
const roles = ["main", "taskLead", "worker"] as const;
const path = "/api/model-settings";
async function fixture() {
  const root = await tempDir();
  const config = prepareServiceRoot(serviceConfig(4310, join(root, "app"), join(root, "pi")));
  const registry = new ProjectRegistry(config);
  const openRuntime = vi.fn((...args: ConstructorParameters<typeof Runtime>) => new Runtime(...args));
  const projects = new ProjectRuntimeManager(config, registry, openRuntime);
  const app = await buildServer(config, projects, { logger: false, onClose: async () => registry.close() });
  const get = (url = path) => app.inject({ url, headers });
  const post = (url: string, payload: object) => app.inject({ url, method: "POST", headers, payload });
  return { app, config, projects, openRuntime, get, post, close: () => app.close() };
}

it("distinguishes an empty service, private project profiles, and offline Pi defaults", async () => {
  const f = await fixture();
  const { config, get, post } = f;
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("readiness must not probe upstream"));
  const auth = join(config.piDir, "auth.json");
  const models = join(config.piDir, "models.json");
  const settings = join(config.piDir, "settings.json");
  try {
    const empty = await get();
    expect(empty.statusCode).toBe(200);
    expect(empty.headers["cache-control"]).toBe("no-store");
    expect(empty.json()).toMatchObject({ source: "unconfigured", revision: 0, models: [] });
    expect((await get("/api/projects")).json()).toEqual([]);
    await expect(readFile(auth)).rejects.toMatchObject({ code: "ENOENT" });

    await mkdir(config.piDir, { recursive: true });
    await writeFile(models, JSON.stringify({ providers: { "legacy-gateway": {
      api: "anthropic-messages", baseUrl: input.baseUrl, models: [{ id: "pi-default" }],
    } } }));
    await writeFile(settings, JSON.stringify({ defaultProvider: "legacy-gateway", defaultModel: "pi-default" }));
    expect((await get()).json()).toMatchObject({ source: "unconfigured", effective: { main: { configured: false, model: null } } });
    await writeFile(auth, JSON.stringify({ "legacy-gateway": { type: "api_key", key: legacyKey } }));
    const legacy = await get();
    expect(legacy.statusCode).toBe(200);
    expect(legacy.body).not.toContain(legacyKey);
    expect(legacy.json()).toMatchObject({ source: "legacy", revision: 0, models: [], defaultModelId: null });
    for (const readiness of Object.values(legacy.json<ModelSettings>().effective)) {
      expect(readiness).toEqual({ configured: true, model: "legacy-gateway/pi-default", reason: null });
    }
    expect((await get("/api/projects")).json()).toEqual([]);
    expect(f.openRuntime).not.toHaveBeenCalled();

    const patch = { expectedRevision: 0, context: { autoCompact: false, thresholdPercent: 85 } };
    const validSettings = await readFile(settings);
    await writeFile(settings, "{");
    const failed = await post(path, patch);
    expect(failed.statusCode).toBe(503);
    expect(failed.body).not.toContain(legacyKey);
    await writeFile(settings, validSettings);
    expect((await get()).json()).toEqual(legacy.json());

    const changed = await post(path, patch);
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({ revision: 1, source: "legacy", effective: legacy.json().effective, context: patch.context });
    expect((await post(path, patch)).statusCode).toBe(409);
    expect((await get()).json()).toEqual(changed.json());
    expect(changed.body).not.toContain(legacyKey);
    await rm(settings);
    const { id } = (await post("/api/projects", { path: await gitProject() })).json();
    const privateDir = join(config.root, "projects", id);
    const privateConfig = { roles: { main: { provider: "legacy-gateway", model: "pi-default" }, taskLead: {}, worker: {} } };
    await mkdir(privateDir, { recursive: true });
    await writeFile(join(privateDir, "config.json"), JSON.stringify(privateConfig));
    expect((await get()).json().source).toBe("unconfigured");
    expect(f.openRuntime).not.toHaveBeenCalled();
    const runtime = await f.projects.start(id);
    expect((await runtime.factory.modelSettings()).source).toBe("legacy");
    expect((await get()).json().source).toBe("unconfigured");
    await f.projects.stop(id, true);
    expect((await get(`/api/projects/${id}`)).json().status).toBe("stopped");
    expect(f.openRuntime).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); await f.close(); }
});

it("rejects unreadable Pi settings before either context write while preserving project readiness reads", async () => {
  const { config, projects, get, post, close } = await fixture();
  try {
    const { id } = await projects.add(await gitProject());
    const projectPath = `/api/projects/${id}/model-settings`;
    const projectDir = join(config.root, "projects", id);
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, "config.json"), JSON.stringify({
      roles: { main: { provider: "gateway", model: "private-model" }, taskLead: {}, worker: {} },
    }));
    const pi = config.piDir;
    await mkdir(pi, { recursive: true });
    await writeFile(join(pi, "settings.json"), JSON.stringify({ defaultProvider: "gateway", defaultModel: "default-model" }));
    await writeFile(join(pi, "models.json"), JSON.stringify({ providers: { gateway: {
      api: "anthropic-messages", baseUrl: input.baseUrl, models: [{ id: "default-model" }, { id: "private-model" }],
    } } }));
    await writeFile(join(pi, "auth.json"), JSON.stringify({ gateway: { type: "api_key", key: legacyKey } }));
    const runtime = await projects.start(id);
    const before = (await get(projectPath)).json<ModelSettings>();
    expect(before).toMatchObject({ source: "legacy", revision: 0, effective: { main: { model: "gateway/private-model" } } });
    const patch = { expectedRevision: before.revision, context: { autoCompact: false } };
    for (const file of ["settings.json", "models.json", "auth.json", "models-store.json"]) {
      const target = join(pi, file);
      const original = file === "models-store.json" ? undefined : await readFile(target);
      await writeFile(target, "{" + legacyKey);
      if (file === "settings.json") {
        const display = await get(projectPath);
        expect(display.statusCode).toBe(200);
        expect(display.json().effective.main.configured).toBe(false);
      }
      for (const url of [path, projectPath]) {
        const failed = await post(url, patch);
        expect(failed.statusCode, `${file} at ${url}`).toBe(503);
        expect(failed.json().code).toBe("MODEL_SETTINGS_UNAVAILABLE");
        expect(failed.body).not.toContain(legacyKey);
        expect(runtime.factory.modelSettingsStore.read()).toMatchObject({ revision: 0, context: before.context });
      }
      if (original) await writeFile(target, original);
      else await rm(target);
    }
    const saved = await post(projectPath, patch);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ source: "legacy", revision: 1, effective: before.effective, context: patch.context });
    expect(saved.body).not.toContain(legacyKey);
    expect((await get()).json()).toMatchObject({ revision: 1, context: patch.context, effective: { main: { model: "gateway/default-model" } } });
    expect((await post(projectPath, patch)).statusCode).toBe(409);
  } finally { await close(); }
});

it("restores a locally cached Pi model without refreshing upstream or persisting credentials", async () => {
  const f = await fixture();
  const dir = f.config.piDir;
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(Error("readiness must not use the network"));
  try {
    const model = { id: "cached-gateway-model", provider: "openai", name: "Cached Model", api: "openai-responses",
      baseUrl: input.baseUrl, reasoning: false, input: ["text"], contextWindow: 8192, maxTokens: 128,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
    const cachePath = join(dir, "models-store.json");
    const cache = JSON.stringify({ openai: { models: [model], lastModified: Date.now() + 86_400_000 } });
    const auth = JSON.stringify({ openai: { type: "api_key", key: legacyKey } });
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "settings.json"), JSON.stringify({ defaultProvider: model.provider, defaultModel: model.id }));
    await writeFile(join(dir, "auth.json"), auth);
    expect((await f.get()).json().source).toBe("unconfigured");
    await writeFile(cachePath, cache);
    const read = await f.get();
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ source: "legacy", effective: { main: { model: `${model.provider}/${model.id}` } } });
    expect(await readFile(cachePath, "utf8")).toBe(cache);
    expect(await readFile(join(dir, "auth.json"), "utf8")).toBe(auth);
    expect(fetch).not.toHaveBeenCalled();
    expect(f.openRuntime).not.toHaveBeenCalled();
  } finally { fetch.mockRestore(); await f.close(); }
});

it("returns non-success for corrupt Pi defaults, catalog or auth and recovers after repair", async () => {
  const f = await fixture();
  const piDir = f.config.piDir;
  const diagnostics = vi.spyOn(f.app.log, "error");
  try {
    await mkdir(piDir, { recursive: true });
    for (const [file, value] of [
      ["settings.json", `{\"defaultModel\": ${legacyKey}}`],
      ["settings.json", JSON.stringify({ defaultModel: { key: legacyKey } })],
      ["models.json", JSON.stringify({ providers: [legacyKey] })],
      ["models-store.json", JSON.stringify({ test: { models: [legacyKey] } })],
      ["models.json", JSON.stringify({ providers: { broken: { models: [{ id: legacyKey }] } } })],
      ["auth.json", JSON.stringify({ test: { type: "invalid", key: legacyKey } })],
    ]) {
      const target = join(piDir, file!);
      await writeFile(target, value!);
      const failed = await f.get();
      expect(failed.statusCode).toBe(503);
      expect(failed.json().code).toBe("MODEL_SETTINGS_UNAVAILABLE");
      expect(failed.body).not.toContain(legacyKey);
      expect(await readFile(target, "utf8")).toBe(value);
      await rm(target);
      expect((await f.get()).json().source).toBe("unconfigured");
    }
    expect(diagnostics).not.toHaveBeenCalled();
    expect(f.openRuntime).not.toHaveBeenCalled();
    await writeFile(join(piDir, "settings.json"), "bad Pi settings");
    expect((await f.post("/api/models", { ...input, expectedRevision: 0 })).statusCode).toBe(200);
    expect((await f.get()).json().source).toBe("global");
  } finally { diagnostics.mockRestore(); await f.close(); }
});

it("does not read through or overwrite a corrupt user model library", async () => {
  const f = await fixture();
  const db = serviceModelSettingsFile(f.config);
  const bytes = "broken PiDone SQLite fixture";
  try {
    await writeFile(db, bytes);
    for (const response of [await f.get(), await f.post("/api/models", { ...input, expectedRevision: 0 })]) {
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: "MODEL_SETTINGS_UNAVAILABLE" });
    }
    expect(await readFile(db, "utf8")).toBe(bytes);
    await rm(db);
    expect((await f.get()).json().source).toBe("unconfigured");
    expect(f.openRuntime).not.toHaveBeenCalled();
  } finally { await f.close(); }
});

it("shares saves and assignments across the home and projects without waking stopped projects", async () => {
  const f = await fixture();
  const { app, get, post, projects } = f;
  const create = (payload: object) => post("/api/models", { ...input, expectedRevision: 0, ...payload });
  try {
    for (const [url, method] of [[path, "GET"], [path, "POST"], ["/api/models", "POST"], ["/api/models/test", "POST"]] as const) {
      for (const override of [{ host: "outside.test:4310" }, { origin: "https://outside.test" }]) {
        expect((await app.inject({ url, method, headers: { ...headers, ...override }, ...(method === "POST" ? { payload: input } : {}) })).statusCode).toBe(403);
      }
    }
    expect((await get(`${path}?projectId=P-000000000001`)).statusCode).toBe(400);
    expect((await create({ path: "/tmp/other" })).statusCode).toBe(400);
    expect((await create({ apiKey: "  " })).statusCode).toBe(400);
    expect((await create({ apiKey: undefined })).statusCode).toBe(400);
    const response = await create({});
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain(input.apiKey);
    const saved = response.json<ModelSettings>();
    const defaultModelId = saved.defaultModelId!;
    expect(saved).toMatchObject({ revision: 1, source: "global", defaultModelId: saved.models[0]!.id,
      roles: { main: null, taskLead: null, worker: null }, models: [{ hasApiKey: true }] });
    for (const role of roles) {
      expect(saved.effective[role]).toEqual({ configured: true, model: "anthropic/test-model", reason: null });
    }
    expect((await get()).json()).toEqual(saved);
    expect((await get("/api/projects")).json()).toEqual([]);
    expect(f.openRuntime).not.toHaveBeenCalled();

    const [a, b, c] = await Promise.all([0, 1, 2].map(async () => projects.add(await gitProject())));
    const ar = await projects.start(a!.id), br = await projects.start(b!.id), cr = await projects.start(c!.id);
    await projects.stop(c!.id, true);
    expect(cr.store.raw.open).toBe(false);
    const stoppedDb = join(cr.config.dataDir, "pidone.sqlite");
    const before = await readFile(stoppedDb);
    const apiA = `/api/projects/${a!.id}`, apiB = `/api/projects/${b!.id}`;
    for (const role of roles) {
      expect((await ar.factory.resolveModel(role)).connection?.id).toBe(defaultModelId);
    }
    expect((await get(`${apiA}/model-settings`)).json()).toEqual(saved);

    const edit = await post(`${apiA}/models`, { id: defaultModelId, expectedRevision: 1,
      protocol: input.protocol, baseUrl: input.baseUrl, modelId: "edited-in-project" });
    expect(edit.statusCode).toBe(200);
    expect(edit.body).not.toContain(input.apiKey);
    expect((await get()).json()).toEqual(edit.json());
    expect(ar.factory.modelSettingsStore.read().models[0]!.apiKey).toBe(input.apiKey);

    const staleKey = "stale-test-replacement";
    const stale = await create({ id: defaultModelId, expectedRevision: 1, apiKey: staleKey });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("MODEL_SETTINGS_CONFLICT");
    expect(stale.body).not.toContain(staleKey);
    expect((await post(path, { expectedRevision: 2, defaultModelId: "unknown" })).statusCode).toBe(400);
    expect((await get()).json()).toEqual(edit.json());
    expect(ar.factory.modelSettingsStore.read().models[0]!.apiKey).toBe(input.apiKey);

    const add = await create({ expectedRevision: 2, modelId: "new-default", protocol: "openai", assignTo: "worker" });
    expect(add.statusCode).toBe(200);
    const workerModelId = add.json<ModelSettings>().roles.worker;
    expect(workerModelId).toBe(add.json<ModelSettings>().models[1]!.id);
    const assign = await post(path, { expectedRevision: 3, defaultModelId: workerModelId });
    expect(assign.statusCode).toBe(200);
    expect((await get(`${apiB}/model-settings`)).json()).toEqual(assign.json());
    const reset = await post(`${apiB}/model-settings`, { expectedRevision: 4, roles: { worker: null } });
    expect(reset.statusCode).toBe(200);
    expect((await get()).json()).toEqual(reset.json());
    expect(reset.json()).toMatchObject({ revision: 5, defaultModelId: workerModelId, roles: { worker: null } });

    for (const runtime of [ar, br]) {
      const events = runtime.store.eventList().filter(event => event.data.modelSettings === true);
      expect(events).toHaveLength(4);
      expect(events.every(event => event.data.mainSettings === true)).toBe(true);
      expect(JSON.stringify(events)).not.toContain(input.apiKey);
    }
    expect((await get(`/api/projects/${c!.id}`)).json().status).toBe("stopped");
    expect(await readFile(stoppedDb)).toEqual(before);
    expect(f.openRuntime).toHaveBeenCalledTimes(3);
    expect((await get(`${apiB}/model-usage`)).json()).toEqual({ total: null, models: [] });
  } finally { await f.close(); }
});

async function controlledUpstream() {
  const calls: { authorization?: string; body: string; url?: string }[] = [];
  let mode: "success" | "unauthorized" | "hold" = "success";
  let failure = "unauthorized";
  let disconnected = false;
  const server = createServer(async (request, response) => {
    if (mode === "hold") response.once("close", () => { disconnected = true; });
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      calls.push({ authorization: request.headers["x-api-key"] as string | undefined, body: Buffer.concat(chunks).toString(), url: request.url });
      if (mode === "hold") return;
      if (mode === "unauthorized") {
        response.writeHead(401, { "content-type": "application/json" });
        response.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: failure } }));
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(anthropicTextResponse());
    } catch (error) {
      response.destroy(error as Error);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls,
    reject(message: string) { mode = "unauthorized"; failure = message; },
    hold() {
      mode = "hold";
      return {
        waitStarted: () => waitFor(() => calls.length > 0),
        waitClosed: () => waitFor(() => disconnected),
      };
    },
    close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

it("tests a draft once, preserves the saved Key and redacts failure without project activity", async () => {
  const f = await fixture();
  const upstream = await controlledUpstream();
  const url = "/api/models/test";
  const draft = { ...input, baseUrl: upstream.baseUrl };
  try {
    const empty = await f.get();
    const success = await f.post(url, draft);
    expect(success.statusCode).toBe(200);
    expect(success.json()).toMatchObject({ success: true });
    expect(success.body).not.toContain(input.apiKey);
    expect(upstream.calls).toHaveLength(1);
    expect(upstream.calls[0]).toMatchObject({ authorization: input.apiKey, url: expect.stringMatching(/^\/v1\/messages/) });
    expect(JSON.parse(upstream.calls[0]!.body)).toMatchObject({ model: input.modelId, max_tokens: 32 });
    expect((await f.get()).json()).toEqual(empty.json());
    expect((await f.get("/api/projects")).json()).toEqual([]);
    expect(f.openRuntime).not.toHaveBeenCalled();

    const saved = (await f.post("/api/models", { ...draft, expectedRevision: 0 })).json<ModelSettings>();
    const runtime = await f.projects.start((await f.projects.add(await gitProject())).id);
    const counts = () => [runtime.store.eventList().length, runtime.store.sessions().length, runtime.store.executions().length];
    const before = counts();
    const existing = { ...draft, id: saved.defaultModelId, modelId: "edited-model", apiKey: undefined };
    expect((await f.post(url, existing)).statusCode).toBe(200);
    expect(upstream.calls[1]?.authorization).toBe(input.apiKey);
    const replacement = "replacement-draft-secret";
    upstream.reject(`unauthorized ${input.apiKey} ${replacement}`);
    const failure = await f.post(url, { ...existing, apiKey: replacement });
    expect(failure.statusCode).toBe(502);
    expect(failure.json()).toMatchObject({ code: "MODEL_TEST_AUTH" });
    expect(failure.body).not.toContain(input.apiKey);
    expect(failure.body).not.toContain(replacement);
    expect(upstream.calls).toHaveLength(3);
    expect(upstream.calls[2]?.authorization).toBe(replacement);
    expect((await f.get()).json()).toEqual(saved);
    expect(counts()).toEqual(before);
  } finally { await f.close(); await upstream.close(); }
});

it("cancels a draft on client disconnect with no save or Runtime startup", async () => {
  const f = await fixture();
  const upstream = await controlledUpstream();
  const pending = upstream.hold();
  try {
    const base = await f.app.listen({ port: 0, host: "127.0.0.1" });
    const body = JSON.stringify({ ...input, baseUrl: upstream.baseUrl });
    const request = httpRequest(base + "/api/models/test", { method: "POST", headers: {
      ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(body),
    } });
    request.on("error", () => {});
    request.end(body);
    try {
      await pending.waitStarted();
      request.destroy();
      await pending.waitClosed();
      expect(upstream.calls).toHaveLength(1);
      expect((await f.get()).json()).toMatchObject({ source: "unconfigured", revision: 0, models: [] });
      expect(f.openRuntime).not.toHaveBeenCalled();
    } finally { request.destroy(); }
  } finally { await f.close(); await upstream.close(); }
});

it("aborts and drains a pending service test before closing its transport and library", async () => {
  const upstream = await controlledUpstream();
  const pending = upstream.hold();
  const actualTransport = modelTransport.createModelTransport();
  const close = vi.spyOn(actualTransport, "close");
  const transportFetch = vi.fn<typeof fetch>((request, init) => fetch(request, init));
  const fetchFor = vi.spyOn(actualTransport, "fetchFor").mockReturnValue(transportFetch);
  const transportFactory = vi.spyOn(modelTransport, "createModelTransport").mockReturnValue(actualTransport);
  const storeClose = vi.spyOn(ModelSettingsStore.prototype, "close");
  const f = await fixture();
  try {
    expect((await f.get()).statusCode).toBe(200);
    const base = await f.app.listen({ port: 0, host: "127.0.0.1" });
    const body = JSON.stringify({ ...input, baseUrl: upstream.baseUrl });
    const active = new Promise<{ status?: number; body: string }>((resolve, reject) => {
      const request = httpRequest(base + "/api/models/test", { method: "POST", headers: {
        ...headers, "content-type": "application/json", "content-length": Buffer.byteLength(body),
      }, signal: AbortSignal.timeout(4_000) }, async response => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of response) chunks.push(chunk);
          resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString() });
        } catch (error) { reject(error); }
      });
      request.on("error", reject);
      request.end(body);
    });
    await Promise.race([pending.waitStarted(), active.then(result => { throw Error(`Test already responded with ${result.status}`); })]);
    expect(fetchFor).toHaveBeenCalledTimes(1);
    expect(transportFetch).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    expect(storeClose).not.toHaveBeenCalled();
    const shutdown = f.close();
    const result = await active;
    expect(result.status).toBe(499);
    expect(JSON.parse(result.body)).toMatchObject({ code: "MODEL_TEST_CANCELLED" });
    await Promise.all([shutdown, pending.waitClosed()]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(storeClose).toHaveBeenCalledTimes(1);
    expect(transportFetch).toHaveBeenCalledTimes(1);
    expect(upstream.calls).toHaveLength(1);
    expect(f.openRuntime).not.toHaveBeenCalled();
  } finally {
    if (f.app.server.listening) await f.close();
    await upstream.close();
    storeClose.mockRestore();
    transportFactory.mockRestore();
  }
});

it("still waits for a project's test cancellation before stopping its Runtime", async () => {
  const f = await fixture();
  const upstream = await controlledUpstream();
  const inflight = upstream.hold();
  try {
    const { id } = await f.projects.add(await gitProject());
    const runtime = await f.projects.start(id);
    const transportClose = vi.spyOn(runtime.factory.modelTransport, "close");
    const draft = { ...input, baseUrl: upstream.baseUrl };
    const api = `/api/projects/${id}`;
    const pending = Promise.resolve(f.post(`${api}/models/test`, draft));
    await inflight.waitStarted();
    const refusal = await f.post(`${api}/stop`, { confirmed: false });
    expect(refusal.statusCode).toBe(409);
    expect(refusal.json()).toMatchObject({ code: "PROJECT_STOP_CONFIRMATION_REQUIRED" });
    expect(runtime.store.raw.open).toBe(true);
    const stopped = Promise.resolve(f.post(`${api}/stop`, { confirmed: true }));
    const [test, stop] = await Promise.all([pending, stopped, inflight.waitClosed()]);
    expect(test.statusCode).toBe(499);
    expect(test.json().code).toBe("MODEL_TEST_CANCELLED");
    expect(stop.statusCode).toBe(200);
    expect(stop.json().status).toBe("stopped");
    expect(runtime.store.raw.open).toBe(false);
    expect(transportClose).toHaveBeenCalledTimes(1);
    expect(upstream.calls).toHaveLength(1);
    expect((await f.get()).json()).toMatchObject({ source: "unconfigured", revision: 0, models: [] });
    expect(f.openRuntime).toHaveBeenCalledTimes(1);
  } finally { await f.close(); await upstream.close(); }
});

it("shares the context policy across service and project settings without changing roles", async () => {
  const f = await fixture();
  try {
    const first = (await f.post("/api/models", { ...input, expectedRevision: 0 })).json<ModelSettings>();
    const { id } = await f.projects.add(await gitProject());
    await f.projects.start(id);
    const projectPath = `/api/projects/${id}/model-settings`;
    const context = { defaultWindow: 512000, thresholdPercent: 85, autoCompact: true };
    const saved = await f.post(path, { expectedRevision: 1, context });
    expect(saved.statusCode).toBe(200);
    expect((await f.get(projectPath)).json()).toMatchObject({ roles: first.roles, context, models: [{ effectiveWindow: 512000 }] });
    const disabled = await f.post(projectPath, { expectedRevision: 2, context: { autoCompact: false } });
    expect(disabled.body).not.toContain(input.apiKey);
    expect((await f.get()).json().context).toEqual({ ...context, autoCompact: false });
  } finally { await f.close(); }
});
