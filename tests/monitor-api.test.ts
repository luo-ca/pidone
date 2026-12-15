import { describe, it, expect } from "vitest";
import { AgentFactory } from "../src/server/agents.js";
import { buildFixtureServer as buildServer } from "./project-server.js";
import { attachFixtureRuntime as registerRuntimeRoutes } from "./project-server.js";
import { Runtime } from "../src/server/runtime.js";
import { Store, newId, now } from "../src/server/store.js";
import { taskFixture, tempDir, testConfig } from "./helpers.js";
import type { TaskMonitorView } from "../src/shared/contracts.js";

async function fixture() {
  const config = testConfig(await tempDir(), await tempDir(), 4310),
    store = new Store(":memory:"),
    factory = new AgentFactory(config, store),
    runtime = new Runtime(config, store, factory),
    app = await buildServer(config, store, {
      logger: false,
      snapshot: () => runtime.snapshot(),
    });
  registerRuntimeRoutes(app, runtime);
  const get = (path: string, headers: Record<string, string> = {}) =>
    app.inject({
      method: "GET",
      url: path,
      headers: {
        host: "127.0.0.1:4310",
        origin: "http://127.0.0.1:4310",
        ...headers,
      },
    });
  return {
    config,
    store,
    runtime,
    app,
    get,
    close: async () => {
      await app.close();
      await runtime.close();
      store.close();
    },
  };
}

describe("team observability endpoints", () => {
  it("uses durable activity, guards terminal and filters private event fields", async () => {
    const f = await fixture();
    try {
      const task = f.store.insertTask(taskFixture(f.store));
      const session = f.store.createSession(task.title, task.id);
      const id = newId('W');
      const execution = { id, taskId: task.id, sessionId: session.id, role: 'worker' as const, name: 'Worker', model: 'test/model', thinkingLevel: 'low' as const, status: 'running' as const, assignment: 'private prompt', result: null, createdAt: now(), updatedAt: now() };
      f.store.putExecution(execution);
      const base = `/api/projects/P-000000000001/tasks/${task.id}/monitor`;
      f.store.event({ taskId: task.id, actorId: id, kind: 'tool', summary: 'old start', data: { phase: 'start', activityId: 'legacy', toolName: 'bash' } });
      expect((await f.get(`${base}/team`)).json().members[0].current).toBeNull();
      const at = now();
      f.store.saveWorkerActivity(task.id, id, { current: { kind: 'command', startedAt: at }, lastActivityAt: at });
      f.store.event({ taskId: task.id, actorId: id, sessionId: session.id, role: 'worker', kind: 'tool', summary: 'bash SECRET-PARAM', data: { phase: 'start', toolName: 'bash', args: 'SECRET-PARAM', output: 'SECRET-SKILL' } });
      f.store.event({ taskId: task.id, actorId: id, sessionId: session.id, role: 'worker', kind: 'message', summary: 'public message', data: { activityId: 'body', phase: 'update', output: 'public output', reasoning: 'SECRET-REASONING' } });
      f.store.event({ taskId: task.id, actorId: id, sessionId: session.id, role: 'worker', kind: 'message', summary: 'message settled', data: { activityId: 'body', phase: 'settled', messageSettled: 'public', hideFromLog: true, raw: 'SECRET-FACT' } });
      f.store.event({ taskId: task.id, actorId: id, sessionId: session.id, role: 'worker', kind: 'message', summary: 'assistant message', data: { message: { role: 'assistant', content: 'public assistant text', private: 'SECRET-ASSISTANT' } } });
      expect((await f.get(`${base}/team`)).json().members[0].current).toEqual({ kind: 'command', startedAt: at });
      const detail = await f.get(`${base}/executions/${id}`);
      expect(detail.statusCode).toBe(200);
      expect(detail.body).toContain('public output');
      expect(detail.body).toContain('public assistant text');
      expect(detail.json().events.find((e: { data: { phase: string } }) => e.data.phase === 'settled').data)
        .toEqual({ activityId: 'body', phase: 'settled', messageSettled: 'public', hideFromLog: true });
      expect(detail.body).not.toContain('SECRET-');
      expect(detail.json().events.find((e: { kind: string }) => e.kind === 'tool').summary).toBe('bash');
      f.store.putExecution({ ...execution, status: 'completed', updatedAt: now() });
      expect((await f.get(`${base}/team`)).json().members[0].current).toBeNull();
      expect((await f.get(`${base}/executions/${id}`)).json().activity.current).toBeNull();
    } finally { await f.close(); }
  });
  it("returns scoped lightweight members and full public work by execution id", async () => {
    const f = await fixture();
    try {
      const task = f.store.insertTask(taskFixture(f.store));
      const other = f.store.insertTask(taskFixture(f.store));
      const session = f.store.createSession(task.title, task.id);
      const ids = [newId('W'), newId('W')];
      const long = 'public assignment '.repeat(1000);
      const criterion = 'full public criterion '.repeat(200);
      for (const [i, id] of ids.entries()) {
        f.store.putExecution({ id, taskId: task.id, sessionId: session.id, role: 'worker', name: 'Same name', model: 'test/model', thinkingLevel: 'low', status: 'completed', assignment: 'PRIVATE PROMPT', result: `result ${i}`, createdAt: now(), updatedAt: now() });
        f.store.saveWorkerAssignments([{ taskId: task.id, goalRevision: task.goalRevision + i, workItemId: 'same-item', name: 'Same name', objective: `objective ${i}`, assignment: long, ownedPaths: ['src/a'], dependencies: [], acceptanceCriteria: [criterion], expectedArtifacts: ['artifact'] }]);
        f.store.bindWorkerAssignment(task.id, task.goalRevision + i, 'same-item', id);
      }
      f.store.monitorData = () => { throw new Error('full monitor must not be read'); };
      const base = `/api/projects/P-000000000001/tasks/${task.id}/monitor`;
      const response = await f.get(`${base}/team`);
      expect(response.statusCode).toBe(200);
      expect(response.json().members.map((m: { objective: string }) => m.objective)).toEqual(['objective 0', 'objective 1']);
      expect(response.body).not.toContain(long);
      expect(response.body).not.toContain('PRIVATE PROMPT');
      const detail = await f.get(`${base}/executions/${ids[1]}`);
      expect(detail.statusCode).toBe(200);
      expect(detail.json().work).toMatchObject({ goalRevision: task.goalRevision + 1, workItemId: 'same-item', assignment: long, acceptanceCriteria: [criterion] });
      expect((await f.get(`${base}/executions/${ids[0]}`)).json().work).toMatchObject({ goalRevision: task.goalRevision, objective: 'objective 0' });
      expect(detail.json().result).toBe('result 1');
      expect(detail.body).not.toContain('PRIVATE PROMPT');
      expect((await f.get(`/api/projects/P-000000000001/tasks/${other.id}/monitor/executions/${ids[1]}`)).statusCode).toBe(404);
      expect((await f.get(`/api/projects/P-000000000002/tasks/${task.id}/monitor/executions/${ids[1]}`)).statusCode).toBe(404);
      expect((await f.get(`${base}/team`, { host: 'example.com' })).statusCode).toBe(403);
    } finally { await f.close(); }
  });
});

describe("GET /api/projects/P-000000000001/tasks/:id/monitor", () => {
  it("returns an unrecorded state without inventing zero usage", async () => {
    const f = await fixture();
    try {
      const task = f.store.insertTask(taskFixture(f.store, { status: "paused" })),
        session = f.store.createSession(task.title, task.id);
      f.store.putExecution({
        id: newId("W"),
        taskId: task.id,
        sessionId: session.id,
        role: "worker",
        name: "Historical",
        model: "test/model",
        thinkingLevel: "low",
        status: "completed",
        assignment: "SECRET assignment body",
        result: "Public result",
        createdAt: now(),
        updatedAt: now(),
      });
      const response = await f.get(`/api/projects/P-000000000001/tasks/${task.id}/monitor`);
      expect(response.statusCode).toBe(200);
      const body = response.json() as TaskMonitorView;
      expect(body.state).toBe("unrecorded");
      expect(body.usage).toBeNull();
      expect(body.executions).toHaveLength(1);
      expect(body.executions[0]).toMatchObject({
        name: "Historical",
        usage: null,
        usageStatus: "unrecorded",
      });
      expect(JSON.stringify(body)).not.toContain("SECRET assignment body");
      expect(JSON.stringify(body)).not.toContain("baselineEntryId");
      expect(JSON.stringify(body)).not.toContain("latestEntryId");
    } finally {
      await f.close();
    }
  });

  it("is read-only for tasks, sessions, events and model configuration", async () => {
    const f = await fixture();
    try {
      const task = f.store.insertTask(taskFixture(f.store, { status: "running" })),
        session = f.store.createSession(task.title, task.id),
        execution = {
          id: newId("W"),
          taskId: task.id,
          sessionId: session.id,
          role: "worker" as const,
          name: "Coder",
          model: "test/model",
          thinkingLevel: "high" as const,
          status: "completed" as const,
          assignment: "Code",
          result: null,
          createdAt: now(),
          updatedAt: now(),
        };
      f.store.putExecution(execution);
      f.store.saveMonitorSnapshot({
        executionId: execution.id,
        taskId: task.id,
        sessionId: "S-sdk",
        baselineEntryId: "old-entry",
        latestEntryId: "new-entry",
        startedAt: execution.createdAt,
        sampledAt: now(),
        finishedAt: execution.updatedAt,
        input: 10,
        output: 5,
        cacheRead: 20,
        cacheWrite: 1,
        reasoning: null,
        sources: 1,
        compactions: 0,
        contextTokens: 100,
        contextWindow: 1000,
        contextSampledAt: now(),
        incomplete: false,
      });
      const tasks = f.store.listTasks().length,
        sessions = f.store.sessions().length,
        seq = f.store.lastSeq,
        checks = f.store.checks(task.id).length;
      const response = await f.get(`/api/projects/P-000000000001/tasks/${task.id}/monitor`);
      expect(response.statusCode).toBe(200);
      const body = response.json() as TaskMonitorView;
      expect(body.usage?.total).toBe(36);
      expect(body.state).toBe("recorded");
      expect(body.delivery.filesComplete).toBe(false);
      expect(body.delivery.filesNote).toContain("工作区");
      expect(f.store.listTasks()).toHaveLength(tasks);
      expect(f.store.sessions()).toHaveLength(sessions);
      expect(f.store.lastSeq).toBe(seq);
      expect(f.store.checks(task.id)).toHaveLength(checks);
    } finally {
      await f.close();
    }
  });

  it("reports missing targets and storage failures without returning fake statistics", async () => {
    const f = await fixture();
    try {
      const missing = await f.get("/api/projects/P-000000000001/tasks/T-missing/monitor");
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toMatchObject({ code: "TASK_NOT_FOUND" });
      expect((await f.get("/api/projects/P-000000000001/tasks/T-missing/monitor", {
        host: "example.com",
      })).statusCode).toBe(403);

      const task = f.store.insertTask(taskFixture(f.store));
      f.store.monitorData = () => {
        throw new Error("database unavailable");
      };
      const failed = await f.get(`/api/projects/P-000000000001/tasks/${task.id}/monitor`);
      expect(failed.statusCode).toBe(500);
      expect(failed.json()).toMatchObject({ code: "INTERNAL_ERROR" });
      expect(JSON.stringify(failed.json())).not.toContain("usage");
    } finally {
      await f.close();
    }
  });
});
