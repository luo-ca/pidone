import { createServer, request as httpRequest } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { buildServer } from "../src/server/app.js";
import { DeliveryDecisionCredentials } from "../src/server/delivery-credentials.js";
import { DeliveryEvidenceFiles, type DeliveryEvidenceTarget } from "../src/server/delivery-evidence.js";
import type { ProjectAccess } from "../src/server/project-runtime.js";
import { Runtime } from "../src/server/runtime.js";
import { AppError, newId, now, Store } from "../src/server/store.js";
import type { DeliveryDetail, DeliveryList } from "../src/shared/delivery.js";
import { previewHttpsProxy } from "../scripts/https-preview-proxy.js";
import { controlledFactory } from "./fakes.js";
import { exec, taskFixture, tempDir, testConfig } from "./helpers.js";

const sha = "a".repeat(40);
const missingProject = "P-000000000009";
const taskId = "T-http";
const secretLocator = "private-candidate-locator";
const untrustedUrl = "https://untrusted.example/output";

function allocate(store: Store, root: string, id = taskId, patch: { codeSha?: string; targetSha?: string; sourceSha?: string } = {}) {
  const task = store.task(id);
  const candidate = store.savePreparedDelivery({
    taskId: id, baseBranch: "main", sourceWorktree: task.worktree!, sourceFingerprint: "private-source-fingerprint",
    repository: { root, gitDir: join(root, ".git"), commonDir: join(root, ".git"), fingerprint: "private-repository" },
    integration: { goalRevision: task.goalRevision, verifiedSha: patch.sourceSha ?? sha, sourceSha: patch.sourceSha ?? sha,
      candidate: { targetSha: patch.targetSha ?? sha, mergeSha: patch.codeSha ?? sha } },
    locator: `${secretLocator}-${newId("test")}`,
  }, store.deliveryControlRevision(id));
  const scope: DeliveryEvidenceTarget = { taskId: id, goalRevision: task.goalRevision, phase: "candidate", codeSha: patch.codeSha ?? sha,
    candidateId: candidate.candidateId, deliveryRevision: candidate.revision };
  return scope;
}

function check(store: Store, scope: Pick<DeliveryEvidenceTarget, "taskId" | "goalRevision" | "codeSha"> & Partial<DeliveryEvidenceTarget>, exitCode = 0) {
  return store.check({ ...scope, id: newId("check"), name: "Report validation", kind: "test", command: "verify-report",
    exitCode, output: "Actual recorded output", createdAt: now() });
}

function insert(store: Store, root: string, id: string, approval: "human" | "auto" = "human") {
  return store.insertTask(taskFixture(store, { id, worktree: root, baseBranch: "main", status: "running",
    verification: "non_application", deliveryPolicy: { evidenceRequired: true, approval } }));
}

async function submit(store: Store, root: string, scope: DeliveryEvidenceTarget) {
  const files = new DeliveryEvidenceFiles(root, { check: (id, ref) => store.deliveryCheck(id, ref), material: (scope, id) => store.deliveryMaterial(scope, id) });
  const ref = newId("check");
  const output = await files.prepareCommandOutput(scope, ref);
  store.check({ ...scope, id: ref, name: "Report validation", kind: "test", command: "verify-report",
    exitCode: 0, output: "Verified report", createdAt: now() });
  const text = `# Report\n\nProject inventory for ${scope.taskId} and revision ${scope.deliveryRevision}.\n`;
  const signal = AbortSignal.timeout(5_000);
  const save = async (name: string, body: string) => {
    await writeFile(join(output.directory, name), body);
    const { record } = await files.registerCommandOutput(output, name, signal);
    store.registerDeliveryMaterial(record, store.deliveryControlRevision(scope.taskId));
    return { materialRef: record.id, title: name, description: "Verified by the report command" };
  };
  const document = await save("交付.md", text);
  const unsafe = await save("draft.html", `<a href="${untrustedUrl}">Draft</a>`);
  const batch = await files.freeze(scope, [
    { kind: "document", ...document }, { kind: "file", ...unsafe },
    { kind: "test", checkRef: ref, title: "Check output", description: "Actual verification" },
  ], { signal });
  const version = store.submitDelivery(scope.taskId, scope.deliveryRevision, store.deliveryControlRevision(scope.taskId), {
    evidence: batch.evidence, provenance: batch.provenance,
    summary: "Inventory report", usage: "Read the report", limitations: ["Inventory only"], unverified: ["Performance"],
  });
  return { version, text, documentId: version.evidence[0]!.id, unsafeId: version.evidence[1]!.id, checkId: ref };
}

async function fixture() {
  const root = await tempDir();
  // Use real project-scoped Store, Runtime read methods and evidence verification.
  const make = async (projectId: string) => {
    const data = join(root, projectId);
    await mkdir(data);
    const config = { ...testConfig(data, data, 4310), projectId };
    const store = new Store(":memory:");
    const controlled = controlledFactory(config, store, async () => { throw new Error("Unexpected model call"); });
    const runtime = new Runtime(config, store, controlled.factory);
    // Keep HTTP tests out of automatic engineering execution.
    vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
    insert(store, data, taskId);
    const scope = allocate(store, data);
    return { runtime, data, config, store, controlled, runtimeId: "instance-1", scope, ...await submit(store, data, scope) };
  };
  const first = await make("P-000000000001");
  const second = await make("P-000000000002");
  const projects = new Map([first, second].map(f => [f.config.projectId, f]));
  const acquire = vi.fn((id: string, _mutating: boolean) => {
    const found = projects.get(id);
    if (!found) throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
    return { runtime: found.runtime, runtimeId: found.runtimeId, release: vi.fn(), onStop: vi.fn(() => () => {}) };
  });
  const access = { acquire, close: async () => {} } as unknown as ProjectAccess;
  // Reserve an ephemeral port before building the app, whose allowed Host set
  // is based on the configured port, just as it is behind the supported proxy.
  const listen = createServer().listen(0, "127.0.0.1");
  await once(listen, "listening");
  const port = (listen.address() as AddressInfo).port;
  const app = await buildServer({ root, port, host: first.config.host, piDir: first.config.piDir }, access, { logger: false });
  await new Promise<void>(resolve => listen.close(() => resolve()));
  const address = await app.listen({ host: "127.0.0.1", port });
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  const api = (id: string) => `/api/projects/${id}/tasks/${taskId}/deliveries`;
  const list = api(first.config.projectId);
  const version = `${list}/1`;
  // Use node:http because fetch replaces Host with the ephemeral socket address.
  const request = (path: string, body?: unknown, overrides: Record<string, string | undefined> = {}, base = address, raw = false) =>
    new Promise<Response>((resolve, reject) => {
      const payload = body === undefined ? undefined : raw ? String(body) : JSON.stringify(body);
      const req = httpRequest(base + path, { method: body === undefined ? "GET" : "POST",
        signal: AbortSignal.timeout(5000), headers: { host, ...overrides,
          ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(payload)) }) } }, response => {
        const chunks: Buffer[] = [];
        response.on("error", reject);
        response.on("data", chunk => chunks.push(chunk));
        response.on("end", () => {
          const headers = new Headers();
          for (const [key, value] of Object.entries(response.headers)) if (value !== undefined) headers.set(key, String(value));
          resolve(new Response(new Uint8Array(Buffer.concat(chunks)), { status: response.statusCode, headers }));
        });
      });
      req.on("error", reject);
      req.end(payload);
    });
  const detail = async (path = version): Promise<DeliveryDetail> => {
    const response = await request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    return response.json();
  };
  const close = async () => {
    try { await app.close(); }
    finally {
      await Promise.all([first, second].map(async ({ store, runtime }) => { await runtime.close(); store.close(); }));
      await rm(root, { recursive: true, force: true });
    }
  };
  return { first, second, acquire, app, origin, port, api, list, version, request, detail, close };
}

it("reads only scoped versions and frozen bytes, with safe display/download and local missing-material status", async () => {
  const f = await fixture();
  try {
    const { first, second } = f;
    const seq = first.store.lastSeq;
    const list = await f.request(f.list);
    expect(list.status).toBe(200);
    expect(await list.json() as DeliveryList).toMatchObject({ currentRevision: 1, versions: [{ revision: 1, phase: "pending_review", evidenceCount: 3 }] });
    const detail = await f.detail();
    expect(detail).toMatchObject({ current: true, review: { canApprove: true, decisionToken: expect.any(String) },
      version: { candidateSha: sha, usage: "Read the report", limitations: ["Inventory only"], unverified: ["Performance"] } });
    for (const value of [first.data, secretLocator, "private-repository", "private-source-fingerprint", untrustedUrl])
      expect(JSON.stringify(detail)).not.toContain(value);
    expect(detail.version).not.toHaveProperty("provenance");
    const credential = detail.review!.decisionToken!;
    expect(JSON.stringify(first.store.eventList(taskId))).not.toContain(credential);
    expect(JSON.stringify(first.store.messages(first.store.task(taskId).originMainSessionId))).not.toContain(credential);
    expect((await f.request(`/api/projects/${first.config.projectId}/tasks/${taskId}/reports/${first.checkId}`)).status).toBe(404);
    const path = `${f.version}/evidence/${first.documentId}`;
    const doc = await f.request(path);
    expect(doc.status).toBe(200);
    expect(doc.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(doc.headers.get("content-disposition")).toMatch(/^inline; filename\*=UTF-8''%E4/);
    expect(doc.headers.get("x-content-type-options")).toBe("nosniff");
    expect(doc.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(doc.headers.get("cache-control")).toBe("private, no-store");
    expect(await doc.text()).toBe(first.text);
    const download = await f.request(`${path}?download=1`);
    expect(download.headers.get("content-type")).toBe("application/octet-stream");
    expect(download.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(await download.text()).toBe(first.text);
    const unsafe = await f.request(`${f.version}/evidence/${first.unsafeId}`);
    expect(unsafe.headers.get("content-type")).toBe("application/octet-stream");
    expect(unsafe.headers.get("content-disposition")).toMatch(/^attachment;/);
    await unsafe.text();
    for (const invalid of [`${path}?download=0`, `${path}?download=1&download=1`, `${path}?path=unregistered`,
      `${f.list}/01`, `${f.list}/1e1`, `${f.list}/9007199254740992`, `${f.list}?token=ignored`, `${f.version}/evidence/%2fetc`])
      expect((await f.request(invalid)).status).toBe(400);
    for (const foreign of [`${f.list}/2`, `${f.version}/evidence/${second.documentId}`, `${f.api(second.config.projectId)}/1/evidence/${first.documentId}`,
      `${f.api(missingProject)}/1`, f.version.replace(taskId, "T-other")])
      expect((await f.request(foreign)).status).toBe(404);
    await writeFile(join(first.data, "delivery-evidence", taskId, "1", first.documentId), "Changed bytes");
    expect((await f.request(path)).status).toBe(404);
    const damaged = await f.detail();
    expect(damaged.version.evidence[0]).toMatchObject({ material: { available: false } });
    expect(damaged.version.evidence[1]).toMatchObject({ material: { available: true } });
    expect(damaged.review).toMatchObject({ canApprove: false, canRequestChanges: true });
    expect(first.store.lastSeq).toBe(seq);
    expect(first.controlled.runs).toEqual([]);
  } finally { await f.close(); }
});

it("limits versioned actions to the matching workbench origin, including through the supported proxy", async () => {
  const f = await fixture();
  const proxy = createServer(previewHttpsProxy("preview.test:4313", (f.app.server.address() as AddressInfo).port)).listen(0, "127.0.0.1");
  try {
    await once(proxy, "listening");
    const base = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const token = (await f.detail()).review!.decisionToken!;
    const run = vi.spyOn(f.first.runtime, "deliveryRequest").mockReturnValue({ accepted: true, revision: 1 });
    const decide = vi.spyOn(f.first.runtime, "deliveryDecision").mockImplementation(async (_task, _revision, _action, assertToken) => {
      assertToken();
      return { accepted: true, revision: 1 };
    });
    const approval = { decision: "approve", decisionToken: token };
    for (const [endpoint, body] of [["request", { kind: "run" }], ["decision", approval]] as const) {
      const path = `${f.version}/${endpoint}`;
      for (const supplied of [{}, { origin: "null" }, { origin: "https://untrusted.example" },
        { origin: `http://localhost:${f.port}` }, { origin: f.origin, host: `untrusted.example:${f.port}` },
        { origin: `http://localhost:${f.port}`, "x-forwarded-host": `localhost:${f.port}` }]) {
        expect((await f.request(path, body, supplied)).status).toBe(403);
      }
      for (const headers of [{ host: "preview.test:4313" }, { host: "preview.test:4313", origin: "null" }, { host: "elsewhere.test:4313", origin: "https://preview.test:4313" }])
        expect((await f.request(path, body, headers, base)).status).toBe(403);
    }
    expect(decide).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    for (const [path, body] of [[`${f.version}/request`, { kind: "run", decision: "approve" }],
      [`${f.version}/decision`, { ...approval, [token]: token }], [`${f.version}/decision?token=unexpected`, approval]] as const) {
      const bad = await f.request(path, body, { origin: f.origin });
      expect(bad.status).toBe(400);
      expect(await bad.text()).not.toContain(token);
    }
    const malformed = await f.request(`${f.version}/decision`, `{"decisionToken":"${token}",`, { origin: f.origin }, undefined, true);
    expect(malformed.status).toBe(400);
    expect(await malformed.text()).not.toContain(token);
    expect(decide).not.toHaveBeenCalled();
    const proxyHeaders = { host: "preview.test:4313", origin: "https://preview.test:4313" };
    const response = await f.request(`${f.version}/decision`, approval, proxyHeaders, base);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: true, revision: 1 });
    expect(decide).toHaveBeenCalledWith(taskId, 1, { decision: "approve" }, expect.any(Function));
    expect((await f.request(`${f.version}/request`, { kind: "run" }, proxyHeaders, base)).status).toBe(202);
    expect(run).toHaveBeenCalledWith(taskId, 1, { kind: "run" });
    expect(f.acquire).toHaveBeenLastCalledWith(f.first.config.projectId, true);
  } finally { await new Promise<void>(resolve => proxy.close(() => resolve())); await f.close(); }
});

it("rejects credential exchanges across active project, task, version and runtime, and rechecks expiry at commit", async () => {
  const f = await fixture();
  try {
    const { first, second } = f;
    const otherId = "T-other";
    insert(first.store, first.data, otherId);
    await submit(first.store, first.data, allocate(first.store, first.data, otherId));
    const token = (await f.detail()).review!.decisionToken!;
    const request = (path: string, credential = token) => f.request(`${path}/decision`, { decision: "approve", decisionToken: credential }, { origin: f.origin });
    const decide = vi.spyOn(first.runtime, "deliveryDecision").mockImplementation(async (_task, _revision, _action, assertToken) => {
      // Simulate elapsed time during a long validation, without changing the real clock for other requests.
      const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 6 * 60_000);
      try { assertToken(); return { accepted: true, revision: 1 }; }
      finally { clock.mockRestore(); }
    });
    const reject = async (path: string, credential = token) => {
      const response = await request(path, credential);
      expect(response.status).toBe(409);
      expect(await response.text()).not.toContain(credential);
    };
    await reject(`${f.api(second.config.projectId)}/1`);
    await reject(`${f.version.replace(taskId, otherId)}`);
    await reject(f.version, token.slice(0, -2) + "zz");
    first.runtimeId = "instance-2";
    await reject(f.version);
    expect(decide).not.toHaveBeenCalled();
    const fresh = (await f.detail()).review!.decisionToken!;
    await reject(f.version, fresh);
    expect(decide).toHaveBeenCalledTimes(1);
    const changed = first.store.decideDelivery(taskId, 1, first.store.deliveryControlRevision(taskId), {
      decision: "request_changes", source: "workbench", feedback: "Revise the report",
    });
    expect(changed.phase).toBe("changes_requested");
    const newer = allocate(first.store, first.data);
    await submit(first.store, first.data, newer);
    expect(newer.deliveryRevision).toBe(2);
    await reject(f.version, fresh);
    await reject(`${f.list}/2`, fresh);
    expect(decide).toHaveBeenCalledTimes(1);
    expect(await f.detail()).toMatchObject({ current: false, review: null, version: { decision: { feedback: "Revise the report" } } });
    expect((await f.request(`${f.version}/evidence/${first.documentId}`)).status).toBe(200);
  } finally { await f.close(); }
});

it("rechecks competing decisions at the synchronous boundary and does not replay a lost response", async () => {
  const f = await fixture();
  try {
    const token = (await f.detail()).review!.decisionToken!;
    const { store, runtime } = f.first;
    let entered = 0;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    // Deliberately let both handlers get past HTTP admission before the real
    // Store CAS so the second must still fail the fresh credential recheck.
    vi.spyOn(runtime, "deliveryDecision").mockImplementation(async (id, revision, action, assertToken) => {
      if (++entered === 2) release();
      await barrier;
      assertToken();
      store.decideDelivery(id, revision, store.deliveryControlRevision(id), { ...action, source: "workbench" });
      return { accepted: true, revision };
    });
    const click = (decision: "approve" | "request_changes") => f.request(`${f.version}/decision`, {
      decision, decisionToken: token, ...(decision === "request_changes" ? { feedback: "Revise" } : {}),
    }, { origin: f.origin });
    const responses = await Promise.all([click("approve"), click("request_changes")]);
    expect(responses.map(response => response.status).sort()).toEqual([202, 409]);
    expect((await click("approve")).status).toBe(409);
    expect(entered).toBe(2);
    const reread = await f.detail();
    expect(reread.review).toBeNull();
    expect(reread.version.decision?.source).toBe("workbench");
    expect(JSON.stringify(reread)).not.toContain(token);
  } finally { await f.close(); }
});

it("invalidates credentials on process key change without issuing persistent replay state", () => {
  const scope = { projectId: "P-000000000001", runtimeId: "instance-1", taskId, revision: 1, goalRevision: 1,
    controlRevision: 1, candidateId: "candidate-1", candidateSha: sha };
  const credentials = new DeliveryDecisionCredentials();
  const token = credentials.issue(scope);
  expect(() => credentials.require(token, scope)).not.toThrow();
  expect(() => new DeliveryDecisionCredentials().require(token, scope)).toThrow();
  expect(() => credentials.require(token, { ...scope, controlRevision: 2 })).toThrow();
});

it("projects pinned Git files and distinguishes candidate success from same-SHA integrated failure", async () => {
  const f = await fixture();
  try {
    const { store, data, runtime, config, controlled } = f.first;
    // This isolated fixture uses the same scratch root for repository and data.
    await writeFile(join(data, ".gitignore"), "/delivery-*/\n/global-memory/\n/memory.sqlite*\n");
    const git = (...args: string[]) => exec("git", args, { cwd: data });
    await git("init", "--initial-branch=main");
    const commit = async (file: string) => {
      await writeFile(join(data, file), file);
      await git("add", "--", file);
      await git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false", "commit", "-m", file);
      return (await git("rev-parse", "HEAD")).stdout.trim();
    };
    await git("add", ".gitignore");
    const base = await commit("task-base.md");
    await git("checkout", "-b", "task-source");
    const source = await commit("deliverable.md");
    await git("checkout", "main");
    const target = await commit("other-task.md");
    await git("checkout", "--detach", target);
    await git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "-c", "commit.gpgsign=false", "merge", "--no-ff", "--no-edit", source);
    const candidate = (await git("rev-parse", "HEAD")).stdout.trim();
    const id = "T-monitor";
    insert(store, data, id, "auto");
    store.patchTask(id, { baseSha: base });
    const scope = allocate(store, data, id, { codeSha: candidate, targetSha: target, sourceSha: source });
    const { checkId } = await submit(store, data, scope);
    const { phase: _phase, candidateId: _candidateId, deliveryRevision: _revision, ...legacy } = scope;
    const old = check(store, legacy);
    const seq = store.lastSeq;
    const monitor = () => f.request(`/api/projects/${config.projectId}/tasks/${id}/monitor`);
    const pending = await monitor();
    expect(pending.status).toBe(200);
    expect((await pending.json()).delivery).toMatchObject({ currentSha: null, status: "running",
      files: [{ path: "deliverable.md", source: `candidate:${candidate}` }],
      candidate: { phase: "authorized", application: null, latestChecks: { candidate: { test: checkId }, integrated: {} } } });
    expect(store.lastSeq).toBe(seq);
    const control = store.deliveryControlRevision(id);
    const intent = store.beginDeliveryApplication(id, 1, control);
    await git("branch", "-f", "main", candidate);
    store.recordDeliveryApplied(id, 1, control, intent.id, candidate);
    store.recordDeliverySynchronized(id, 1, control, candidate);
    const failure = check(store, { ...scope, phase: "integrated" }, 1);
    store.recordDeliveryBlocked(id, 1, control, "Formal post-merge validation failed");
    const result = await monitor();
    expect(result.status).toBe(200);
    const { delivery } = await result.json();
    expect(delivery).toMatchObject({ currentSha: null, result: null,
      files: [{ path: "deliverable.md", source: `integration:${candidate}` }],
      candidate: { phase: "blocked", application: { status: "applied", mergeSha: candidate },
        synchronization: { syncedAt: expect.any(String) }, completedAt: null,
        latestChecks: { candidate: { test: checkId }, integrated: { test: failure.id } } } });
    expect(delivery.checks.find((item: { id: string }) => item.id === old.id)).not.toHaveProperty("phase");
    expect(JSON.stringify(delivery)).not.toContain(secretLocator);
    expect(controlled.runs).toEqual([]);
    expect(runtime.store.task(id).status).toBe("running");
  } finally { await f.close(); }
});
