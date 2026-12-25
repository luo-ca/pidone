import { rm } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { buildServer } from "../src/server/app.js";
import { serviceConfig } from "../src/server/config.js";
import { resolveExecutionTeam } from "../src/server/execution-presets.js";
import { managedExecutionModel } from "../src/server/model-settings.js";
import { ProjectRegistry, prepareServiceRoot } from "../src/server/project-registry.js";
import { ProjectRuntimeManager } from "../src/server/project-runtime.js";
import { Runtime } from "../src/server/runtime.js";
import type { Role, Task } from "../src/shared/contracts.js";
import { applyExecutionPreset, portableExecutionPreset } from "../src/shared/execution-presets.js";
import type { McpProjectGrantUpdate } from "../src/shared/mcp-grants.js";
import type { McpServerView, McpToolScope } from "../src/shared/mcp-servers.js";
import { controlledFactory, waitFor } from "./fakes.js";
import { gitProject, reviewedProposalFixture, taskFixture, tempDir } from "./helpers.js";

const port = 4378;
const headers = { host: `localhost:${port}`, origin: `http://localhost:${port}` };
const secret = "synthetic_runtime_mcp_credential";
const url = "https://fixture.invalid/mcp";
const description = "Tool metadata does not belong in a proposal or task snapshot";
const config = { name: "fixtures", url, headers: { Authorization: `Bearer ${secret}` } };
const goal = { title: "Inventory", goal: "Produce a readable inventory", criteria: ["Inventory is readable"] };
const grantPath = "/agent-resources/mcp-grants";
const scopes = (server: McpServerView, ...toolNames: string[]): McpToolScope[] => [{ serverId: server.id, connectionVersion: server.connectionVersion, toolNames }];
const grant = (role: Role, expectedVersion: number, server: McpServerView, ...toolNames: string[]): McpProjectGrantUpdate["roles"][number] => ({
  role, expectedVersion, changes: [{ action: "set", ...scopes(server, ...toolNames)[0]!, expectedServerVersion: server.version, inventoryVersion: server.inventory!.version }],
});

async function setup() {
  const root = await tempDir();
  const service = prepareServiceRoot(serviceConfig(port, join(root, "app"), join(root, "pi")));
  const registry = new ProjectRegistry(service);
  const projects = new ProjectRuntimeManager(service, registry, (config, store) => {
    const runtime = new Runtime(config, store, controlledFactory(config, store, async () => "Ready").factory);
    vi.spyOn(runtime as unknown as { schedule(): void }, "schedule").mockImplementation(() => {});
    return runtime;
  });
  const app = await buildServer(service, projects, { logger: false, onClose: async () => registry.close() });
  const paths: string[] = [];
  const start = async () => {
    const path = await gitProject();
    paths.push(path);
    const { id } = await projects.add(path);
    return { id, path, runtime: await projects.start(id) };
  };
  const request = (path: string, method: "GET" | "PUT" | "POST" = "GET", payload?: object | string, override?: Record<string, string>) =>
    app.inject({ url: path, method, payload, headers: { ...headers, ...(payload !== undefined && { "content-type": "application/json" }), ...override } });
  const projectUrl = (id: string, path: string) => `/api/projects/${id}${path}`;
  const req = (id: string, path: string, method?: "GET" | "PUT" | "POST", payload?: object | string, override?: Record<string, string>) =>
    request(projectUrl(id, path), method, payload, override);
  const library = projects.mcpTests.library;
  const tested = (server: McpServerView, names = ["read", "list", "write", "search"]) => {
    library.finishTest(server.id, server.version, { status: "success", tools: names.map(name => ({ name, description })) });
    return library.detail(server.id);
  };
  const close = async () => {
    try { await app.close(); }
    finally { await Promise.all([root, ...paths].map(path => rm(path, { recursive: true, force: true }))); }
  };
  return { projects, request, req, start, close, library, tested };
}

it("mounts the production grant endpoints only in admitted projects and retains independent roles after restart", async () => {
  const f = await setup();
  try {
    const [a, b] = await Promise.all([f.start(), f.start()]);
    const tested = f.tested(f.library.create(config));
    const get = (id = a.id) => f.req(id, grantPath);
    const empty = { version: 1, assignments: [] };
    expect((await f.request(`/api${grantPath}`)).statusCode).toBe(404);
    expect((await f.req("P-000000000000", grantPath)).statusCode).toBe(404);
    expect((await f.req(a.id, grantPath, "GET", undefined, { host: "other.invalid" })).json().code).toBe("INVALID_HOST");
    expect((await f.req(a.id, grantPath, "PUT", {}, { origin: "http://other.invalid" })).json().code).toBe("INVALID_ORIGIN");
    expect((await get()).headers["cache-control"]).toBe("private, no-store");
    expect((await get()).json().roles).toEqual({ main: empty, taskLead: empty, worker: empty });
    const original = { roles: [grant("main", 1, tested, "read"), grant("taskLead", 1, tested, "list"), grant("worker", 1, tested, "write")] };
    const replies = await Promise.all([1, 2].map(() => f.req(a.id, grantPath, "PUT", original)));
    expect(replies.map(reply => reply.statusCode).sort()).toEqual([200, 409]);
    expect(replies.find(reply => reply.statusCode === 409)!.json().code).toBe("MCP_GRANT_VERSION_CONFLICT");
    const invalid = await f.req(a.id, grantPath, "PUT", { roles: [grant("worker", 2, tested, "not-reviewed")] });
    expect(invalid.json().code).toBe("MCP_SCOPE_UNAVAILABLE");
    const other = await f.req(b.id, grantPath, "PUT", { roles: [grant("worker", 1, tested, "search")] });
    expect(other.json()).toEqual({ versions: { main: 1, taskLead: 1, worker: 2 } });
    const read = await get();
    for (const privateValue of [secret, url, "Authorization"]) expect(read.body).not.toContain(privateValue);
    expect(read.json().roles).toMatchObject({ main: { assignments: scopes(tested, "read") },
      taskLead: { assignments: scopes(tested, "list") }, worker: { assignments: scopes(tested, "write"), version: 2 } });
    expect((await get(b.id)).json().roles).toMatchObject({ main: empty, taskLead: empty, worker: { assignments: scopes(tested, "search") } });
    await f.projects.stop(a.id, true);
    expect(a.runtime.mcpGrants!.canCall("taskLead", scopes(tested, "list"), tested.id, tested.connectionVersion, "list")).toBe(false);
    expect((await get()).json().code).toBe("PROJECT_NOT_RUNNING");
    expect((await get(b.id)).statusCode).toBe(200); // Project close must not close the shared library.
    await f.projects.start(a.id);
    expect((await get()).json()).toEqual(read.json());
  } finally { await f.close(); }
}, 20_000);

it("binds the two drafts to the current reviewed proposal and commits exact ceilings once", async () => {
  const f = await setup();
  try {
    const { id, runtime } = await f.start();
    const { store, factory } = runtime;
    const session = store.sessions()[0]!.id;
    const tested = f.tested(f.library.create(config));
    const update = (...roles: McpProjectGrantUpdate["roles"]) => f.req(id, grantPath, "PUT", { roles });
    expect((await update(grant("taskLead", 1, tested, "read", "list"), grant("worker", 1, tested, "list", "write"))).statusCode).toBe(200);
    const { proposalId } = await reviewedProposalFixture(runtime, session, goal);
    const reviewed = store.session(session).pendingProposal!.mcpReview!;
    expect(reviewed).toEqual({ taskLead: { version: 2, scopes: scopes(tested, "read", "list") }, worker: { version: 2, scopes: scopes(tested, "list", "write") } });
    expect(store.reviewProposal(session, proposalId)?.mcpReview).toEqual(reviewed);
    const defaults = await resolveExecutionTeam(factory);
    const selected = { ...defaults, mcp: { taskLead: scopes(tested, "read"), worker: scopes(tested, "write") } };
    const confirm = (fields: Record<string, unknown> = {}, proposal = proposalId, room = session) =>
      f.req(id, `/sessions/${room}/confirm`, "POST", { proposalId: proposal, ...fields });
    const foreign = await confirm({ team: selected }, proposalId, store.createSession("Other Main").id);
    expect(foreign.json().code).toBe("PROPOSAL_CHANGED");
    expect((await confirm({ action: "reject", team: selected })).statusCode).toBe(400);
    expect((await confirm({ team: { ...defaults, mcp: { worker: [] } } })).statusCode).toBe(400);
    const injected = await confirm({ team: { ...selected, mcp: { ...selected.mcp, worker: [{ ...selected.mcp.worker[0], [secret]: secret }] } } });
    expect(injected.statusCode).toBe(400);
    expect(injected.body).not.toContain(secret);
    const crossed = await confirm({ team: { ...selected, mcp: { ...selected.mcp, worker: scopes(tested, "read") } } });
    expect(crossed.json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", message: expect.stringContaining("worker") });
    expect(store.listTasks()).toEqual([]);
    expect(store.session(session).pendingProposal?.id).toBe(proposalId);
    expect((await update(grant("taskLead", 2, tested, "read", "list", "search"))).statusCode).toBe(200);
    const undisplayed = await confirm({ team: { ...selected, mcp: { ...selected.mcp, taskLead: scopes(tested, "search") } } });
    expect(undisplayed.statusCode).toBe(409);
    expect(undisplayed.json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", issues: [
      { role: "taskLead", serverId: tested.id, code: "not-reviewed", toolNames: ["search"] },
    ] });

    // Removing an unselected tool also leaves the remaining choices intact.
    expect((await update(grant("worker", 2, tested, "write"))).statusCode).toBe(200);
    const replies = await Promise.all([1, 2].map(() => confirm({ team: selected, approval: "human" })));
    expect(replies.map(reply => reply.statusCode).sort()).toEqual([202, 409]);
    const task = replies.find(reply => reply.statusCode === 202)!.json<Task>();
    expect(task.deliveryPolicy).toEqual({ evidenceRequired: true, approval: "human" });
    expect(store.taskExecutionTeam(task.id)).toEqual(selected);
    expect(store.taskMcpCeiling(task.id, "taskLead")).toEqual(scopes(tested, "read"));
    expect(store.taskMcpCeiling(task.id, "worker")).toEqual(scopes(tested, "write"));
    expect((await confirm({ team: defaults })).json().code).toBe("PROPOSAL_CHANGED");
    expect(store.messages(session).filter(row => row.role === "user" && row.proposal?.id === proposalId)).toHaveLength(1);
    expect(store.listTasks().map(row => row.id)).toEqual([task.id]);
    const snapshot = JSON.stringify({ teams: store.raw.prepare("SELECT team FROM task_execution_teams").all(),
      mcp: store.raw.prepare("SELECT * FROM task_mcp_teams").all(), proposal: store.reviewProposal(session, proposalId) });
    for (const privateValue of [secret, url, description, "inventoryVersion", "credentialFields", "Authorization"])
      expect(snapshot).not.toContain(privateValue);

    const teamPath = `/tasks/${task.id}/execution-team`;
    expect((await f.req(id, teamPath)).json()).toEqual({ team: defaults });
    const settings = factory.modelSettingsStore;
    settings.save({ protocol: "anthropic", modelId: "controlled", baseUrl: "http://127.0.0.1:9", apiKey: "fixture", expectedRevision: 0 });
    const worker = { model: managedExecutionModel(settings.read().models[0]!), skillIds: [] };
    const switched = { taskLead: defaults.taskLead, worker };
    // The model/Skill CAS accepts the projected read value, not MCP data.
    expect((await f.req(id, teamPath, "POST", { expectedTeam: defaults, team: { ...switched, mcp: { taskLead: [], worker: [] } } })).statusCode).toBe(400);
    expect((await f.req(id, teamPath, "POST", { expectedTeam: defaults, team: switched })).json()).toEqual({ team: switched });
    expect((await f.req(id, teamPath, "POST", { expectedTeam: defaults, team: defaults })).json().code).toBe("TASK_EXECUTION_TEAM_CHANGED");
    expect(store.taskExecutionTeam(task.id)).toEqual({ ...switched, mcp: selected.mcp });

    expect((await update(grant("worker", 3, tested, "list", "write", "search"))).statusCode).toBe(200);
    const updateCard = runtime.proposal(session, goal, { taskId: task.id, baseRevision: 1 }).proposalId;
    expect((await confirm({ team: selected }, updateCard)).json().code).toBe("EXECUTION_TEAM_NOT_ALLOWED");
    const oldCard = await reviewedProposalFixture(runtime, session, goal);
    const old = await confirm({}, oldCard.proposalId);
    expect(old.statusCode, old.body).toBe(202);
    expect(store.taskMcpCeiling(old.json<Task>().id, "worker")).toEqual([]);
    expect(store.taskMcpCeiling(old.json<Task>().id, "taskLead")).toEqual([]);
    const historical = store.insertTask(taskFixture(store, { status: "paused" }));
    expect(store.taskMcpCeiling(historical.id, "worker")).toEqual([]);
    await f.projects.stop(id, true);
    const reopened = await f.projects.start(id);
    expect(reopened.store.taskExecutionTeam(task.id)).toEqual({ ...switched, mcp: selected.mcp });
    expect(reopened.store.taskMcpCeiling(old.json<Task>().id, "worker")).toEqual([]);
  } finally { await f.close(); }
}, 30_000);

it("rejects newly granted and now-missing tools, even for a permission change during worktree preparation", async () => {
  const f = await setup();
  let release!: () => void;
  const pause = new Promise<void>(resolve => { release = resolve; });
  try {
    const { id, runtime } = await f.start();
    const { store, factory } = runtime;
    const session = store.sessions()[0]!.id;
    const server = f.tested(f.library.create(config));
    const update = (...roles: McpProjectGrantUpdate["roles"]) => f.req(id, grantPath, "PUT", { roles });
    await update(grant("taskLead", 1, server, "read"), grant("worker", 1, server, "write", "list"));
    const { proposalId } = await reviewedProposalFixture(runtime, session, goal);
    const defaults = await resolveExecutionTeam(factory);
    const selected = { ...defaults, mcp: { taskLead: scopes(server, "read"), worker: scopes(server, "write", "list") } };
    const confirm = (team: unknown) => f.req(id, `/sessions/${session}/confirm`, "POST", { proposalId, team });
    const actual = runtime.engineering.installReviewedPlan.bind(runtime.engineering);
    let installed = false;
    vi.spyOn(runtime.engineering, "installReviewedPlan").mockImplementationOnce(async (...args) => {
      const candidate = await actual(...args);
      installed = true;
      await pause;
      return candidate;
    });
    const pending = confirm(selected);
    try {
      await waitFor(() => installed);
      expect((await update(grant("worker", 2, server, "list", "search"))).statusCode).toBe(200);
    } finally { release(); }
    const rejected = await pending;
    expect(rejected.statusCode).toBe(409);
    expect(rejected.json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", message: expect.stringContaining("worker"), issues: [
      { role: "worker", serverId: server.id, code: "not-authorized", toolNames: ["write"] },
    ] });
    // Even if currently authorized, a tool not in the authoritative card cannot be selected.
    expect((await confirm({ ...selected, mcp: { ...selected.mcp, worker: scopes(server, "search") } })).json().issues)
      .toEqual([expect.objectContaining({ role: "worker", code: "not-reviewed" })]);
    const forged = { ...selected, mcpReview: { taskLead: runtime.mcpGrants!.snapshot("taskLead"), worker: runtime.mcpGrants!.snapshot("worker") } };
    expect((await confirm(forged)).statusCode).toBe(400);
    const remaining = { ...selected, mcp: { taskLead: [], worker: scopes(server, "list") } };
    f.tested(server, ["list", "write", "search"]); // Same connection and TaskLead grant revision, but read is gone.
    const missing = await confirm({ ...remaining, mcp: { ...remaining.mcp, taskLead: selected.mcp.taskLead } });
    expect(missing.statusCode).toBe(409);
    expect(missing.json()).toMatchObject({ code: "MCP_SCOPE_UNAVAILABLE", issues: [
      { role: "taskLead", serverId: server.id, code: "tool-unavailable", toolNames: ["read"] },
    ] });
    expect(store.listTasks()).toEqual([]);
    expect(store.session(session).pendingProposal?.id).toBe(proposalId);
    const result = await confirm(remaining);
    expect(result.statusCode, result.body).toBe(202);
    expect(store.taskExecutionTeam(result.json<Task>().id)).toEqual(remaining);
  } finally { release(); await f.close(); }
}, 25_000);

it("applies either task group first, refuses stale and invalid MCP writes, and reopens the exact saved groups", async () => {
  const f = await setup();
  try {
    const [a, b] = await Promise.all([f.start(), f.start()]);
    const { runtime, id } = a;
    const { store, factory } = runtime;
    const server = f.tested(f.library.create(config));
    const ungranted = f.tested(f.library.create({ name: "other", url: "https://ungranted.invalid/mcp" }));
    const update = (...roles: McpProjectGrantUpdate["roles"]) => f.req(id, grantPath, "PUT", { roles });
    await update(grant("taskLead", 1, server, "read", "list"), grant("worker", 1, server, "write"));
    const first = store.insertTask(taskFixture(store, { status: "paused" }));
    const second = store.insertTask(taskFixture(store, { status: "failed" }));
    const baseline = [store.task(first.id), store.task(second.id)];
    const sessionBaseline = store.sessions();
    const logBaseline = store.lastSeq;
    const team = await resolveExecutionTeam(factory);
    const empty = { taskLead: [], worker: [] };
    const selected = { taskLead: scopes(server, "read"), worker: scopes(server, "write") };
    const alternatives = { taskLead: scopes(server, "list"), worker: [] };
    const mcpPath = (task: Task) => `/tasks/${task.id}/mcp-team`;
    const modelPath = (task: Task) => `/tasks/${task.id}/execution-team`;
    const get = (task: Task) => f.req(id, mcpPath(task));
    const save = (task: Task, expectedVersion: number | null, mcp: object) => f.req(id, mcpPath(task), "POST", { expectedVersion, mcp });
    const models = (task: Task) => f.req(id, modelPath(task), "POST", { expectedTeam: null, team });
    const initial = await get(first);
    expect(initial.headers["cache-control"]).toBe("private, no-store");
    expect(initial.json()).toMatchObject({ version: null, mcp: empty, issues: [], available: {
      taskLead: scopes(server, "read", "list"), worker: scopes(server, "write"),
    }, servers: [{ id: server.id, tools: [{ name: "read" }, { name: "list" }, { name: "write" }] }] });
    for (const privateValue of [secret, url, "Authorization", ungranted.id, ungranted.name]) expect(initial.body).not.toContain(privateValue);
    expect((await f.req(b.id, mcpPath(first))).statusCode).toBe(404);
    expect((await f.req(id, mcpPath(first), "POST", { expectedVersion: null, mcp: selected }, { origin: "http://forbidden.invalid" })).json().code).toBe("INVALID_ORIGIN");
    const rejected = await save(first, null, { worker: scopes(server, "read") });
    expect(rejected.statusCode).toBe(400);
    const invalid = await save(first, null, { ...selected, worker: scopes(server, "read", secret) });
    expect(invalid.statusCode).toBe(409);
    expect(invalid.json().issues).toEqual(expect.arrayContaining([
      { role: "worker", serverId: server.id, connectionVersion: server.connectionVersion, code: "not-authorized", toolNames: ["read"] },
      { role: "worker", serverId: server.id, connectionVersion: server.connectionVersion, code: "tool-unavailable", toolNames: [] },
    ]));
    expect(invalid.body).not.toContain(secret);
    expect((await save(first, null, empty)).json().code).toBe("TASK_MCP_TEAM_UNCHANGED");
    expect((await f.req(id, modelPath(first))).json()).toEqual({ team: null });
    expect((await get(first)).json()).toEqual(initial.json());

    expect((await save(first, null, selected)).json()).toEqual({ version: 1, mcp: selected });
    expect(store.taskMcpCeiling(first.id, "worker")).toEqual(selected.worker);
    expect((await f.req(id, modelPath(first))).json()).toEqual({ team: null });
    expect((await models(first)).json()).toEqual({ team });
    expect((await models(second)).json()).toEqual({ team });
    expect((await get(second)).json()).toEqual(initial.json());
    expect((await save(second, null, alternatives)).json()).toEqual({ version: 1, mcp: alternatives });
    expect(store.sessions()).toEqual(sessionBaseline);
    expect(store.lastSeq).toBe(logBaseline);
    expect([store.task(first.id), store.task(second.id)]).toEqual(baseline);
    expect(store.executions()).toEqual([]);

    const concurrent = await Promise.all([alternatives, empty].map(mcp => save(first, 1, mcp)));
    expect(concurrent.map(reply => reply.statusCode).sort()).toEqual([200, 409]);
    expect(concurrent.find(reply => reply.statusCode === 409)!.json().code).toBe("TASK_MCP_TEAM_CHANGED");
    expect((await save(first, 2, selected)).json()).toEqual({ version: 3, mcp: selected });
    expect((await save(first, 1, empty)).json().code).toBe("TASK_MCP_TEAM_CHANGED"); // ABA
    store.raw.exec("CREATE TRIGGER reject_mcp_write AFTER UPDATE ON task_mcp_teams BEGIN SELECT RAISE(ABORT, 'PRIVATE_MCP_SQL'); END");
    try {
      const failed = await save(first, 3, alternatives);
      expect(failed.statusCode).toBe(500);
      expect(failed.body).not.toContain("PRIVATE_MCP_SQL");
      expect(store.taskExecutionSelection(first.id)).toEqual(team);
      expect(store.taskMcpTeam(first.id)).toEqual({ version: 3, mcp: selected });
    } finally { store.raw.exec("DROP TRIGGER reject_mcp_write"); }
    const roleVersion = runtime.mcpGrants!.snapshot("worker").version;
    expect((await update({ role: "worker", expectedVersion: roleVersion,
      changes: [{ action: "remove", serverId: server.id }] })).statusCode).toBe(200);
    expect((await save(first, 3, { ...selected, taskLead: alternatives.taskLead })).json().issues)
      .toEqual([expect.objectContaining({ role: "worker", serverId: server.id, code: "not-authorized", toolNames: ["write"] })]);
    expect((await get(first)).json()).toMatchObject({ version: 3, mcp: selected, available: { worker: [] },
      issues: [{ role: "worker", serverId: server.id, code: "not-authorized" }] });
    expect((await save(first, 3, alternatives)).json()).toEqual({ version: 4, mcp: alternatives });
    const current = f.library.detail(server.id);
    f.library.finishTest(server.id, current.version, { status: "failed", reason: "timeout" });
    const testRequired = await save(second, 1, selected);
    expect(testRequired.json().issues).toContainEqual(expect.objectContaining({ role: "taskLead", serverId: server.id, code: "test-required" }));
    expect((await get(second)).json()).toMatchObject({ version: 1, mcp: alternatives, available: alternatives, issues: [] });
    f.library.setEnabled(server.id, { expectedVersion: f.library.detail(server.id).version, enabled: false });
    expect((await get(second)).json()).toMatchObject({ version: 1, mcp: alternatives,
      issues: [{ role: "taskLead", serverId: server.id, code: "disabled" }] });
    expect((await save(second, 1, empty)).json()).toEqual({ version: 2, mcp: empty });
    const trash = store.insertTask(taskFixture(store, { status: "paused" }));
    store.setTaskDeleted(trash.id, new Date().toISOString());
    expect((await get(trash)).json().code).toBe("TASK_DELETED");
    expect((await save(trash, null, selected)).json().code).toBe("TASK_DELETED");
    const removing = store.insertTask(taskFixture(store, { status: "paused" }));
    const remove = runtime.runner.abort.bind(runtime.runner);
    let blocked = false, release!: () => void;
    const wait = new Promise<void>(done => { release = done; });
    vi.spyOn(runtime.runner, "abort").mockImplementationOnce(async (...args) => {
      blocked = true;
      await wait;
      return remove(...args);
    });
    const deletion = f.req(id, `/tasks/${removing.id}/delete`, "POST");
    try {
      await waitFor(() => blocked);
      expect((await get(removing)).json().code).toBe("TASK_REMOVING");
      expect((await save(removing, null, selected)).json().code).toBe("TASK_REMOVING");
    } finally { release(); }
    expect((await deletion).statusCode).toBe(200);
    expect(store.taskMcpTeam(removing.id).version).toBeNull();

    await f.projects.stop(id, true);
    const reopened = await f.projects.start(id);
    expect((await get(first)).json()).toMatchObject({ version: 4, mcp: alternatives });
    expect((await get(second)).json()).toMatchObject({ version: 2, mcp: empty });
    expect(reopened.store.taskExecutionSelection(first.id)).toEqual(team);
    expect(reopened.store.taskExecutionSelection(second.id)).toEqual(team);
    const savedRows = JSON.stringify(reopened.store.raw.prepare("SELECT * FROM task_mcp_teams").all());
    for (const privateValue of [secret, url, "Authorization", description, "inventoryVersion"]) expect(savedRows).not.toContain(privateValue);
  } finally { await f.close(); }
}, 25_000);

it("retains legacy embedded MCP via upgrade and keeps an MCP-only task inherited after restart", async () => {
  const f = await setup();
  try {
    const { runtime, id } = await f.start();
    const { store } = runtime;
    const server = f.tested(f.library.create(config));
    runtime.mcpGrants!.update({ roles: [grant("worker", 1, server, "write")] });
    const legacy = store.insertTask(taskFixture(store, { status: "paused" }));
    const inherited = store.insertTask(taskFixture(store, { status: "paused" }));
    const team = await resolveExecutionTeam(runtime.factory);
    const mcp = { taskLead: [], worker: scopes(server, "write") };
    store.raw.prepare("INSERT INTO task_execution_teams VALUES (?, ?)").run(legacy.id, JSON.stringify({ ...team, mcp }));
    runtime.applyTaskMcpTeam(inherited.id, { expectedVersion: null, mcp });
    await f.projects.stop(id, true);
    const reopened = await f.projects.start(id);
    expect(reopened.store.taskExecutionSelection(legacy.id)).toEqual(team);
    expect(reopened.store.taskMcpTeam(legacy.id)).toEqual({ version: 1, mcp });
    expect(reopened.store.taskMcpTeam(inherited.id)).toEqual({ version: 1, mcp });
    expect(reopened.taskExecutionTeam(inherited.id)).toBeNull();
    expect(reopened.store.raw.prepare("SELECT team FROM task_execution_teams WHERE taskId = ?").pluck().get(legacy.id)).not.toContain("mcp");
  } finally { await f.close(); }
}, 15_000);

it("keeps explicit MCP selection out of portable presets and rejects it in preset writes", async () => {
  const f = await setup();
  try {
    const { id, runtime } = await f.start();
    const settings = runtime.factory.modelSettingsStore;
    settings.save({ protocol: "anthropic", modelId: "controlled", baseUrl: "http://127.0.0.1:9", apiKey: "fixture", expectedRevision: 0 });
    const model = managedExecutionModel(settings.read().models[0]!);
    const tested = f.tested(f.library.create(config));
    const mcp = { taskLead: scopes(tested, "read"), worker: [] };
    const team = { taskLead: { model, skillIds: [] }, worker: { model, skillIds: [] }, mcp };
    const fields = portableExecutionPreset("Portable", team, true, [])!;
    expect(fields).not.toHaveProperty("mcp");
    const post = (body: object) => f.req(id, "/execution-presets", "POST", body);
    expect((await post({ ...fields, mcp })).statusCode).toBe(400);
    expect(settings.listExecutionPresets()).toEqual([]);
    const saved = await post(fields);
    expect(saved.statusCode, saved.body).toBe(201);
    expect(saved.body).not.toContain(tested.id);
    const expanded = applyExecutionPreset(saved.json(), { taskLead: { skillIds: [], projectSkillIds: [] }, worker: { skillIds: [], projectSkillIds: [] } });
    expect(expanded).not.toHaveProperty("mcp");
    expect(team.mcp).toEqual(mcp);
  } finally { await f.close(); }
}, 15_000);
