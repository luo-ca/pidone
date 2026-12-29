import { expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { createServer } from "node:net";
import { buildFixtureServer, fixtureApi } from "./project-server.js";
import { Store, now } from "../src/server/store.js";
import type { Execution } from "../src/shared/contracts.js";
import { taskFixture, tempDir, testConfig as serverConfig } from "./helpers.js";

it("tracks executing identities and only signals live public output", () => {
  const store = new Store(":memory:");
  const worker: Execution = { id: "W-1", taskId: null, sessionId: "S-1", role: "worker", name: "Same", model: "fixture", thinkingLevel: null, status: "running", assignment: "", result: null, createdAt: now(), updatedAt: now() };
  const events: ReturnType<typeof store.currentActiveWorkers>[] = [];
  const output: (string | undefined)[] = [];
  store.onActiveWorkers(event => { events.push(event.workers); output.push(event.outputWorkerId); });
  store.putExecution(worker); // actor creation is not execution
  expect(store.currentActiveWorkers()).toEqual([]);
  store.putExecution({ ...worker, assignment: "work" }, true);
  store.putExecution({ ...worker, id: "W-2", assignment: "work" }, true);
  expect(store.currentActiveWorkers()).toEqual([{ id: "W-1", name: "Same" }, { id: "W-2", name: "Same" }]);
  store.event({ actorId: worker.id, role: "worker", kind: "tool", summary: "start", data: { phase: "start", output: "ignored" } });
  store.event({ actorId: worker.id, role: "worker", kind: "message", summary: "empty", data: { phase: "update", output: "  " } });
  expect(output).toEqual([undefined, undefined]);
  store.event({ actorId: worker.id, role: "worker", kind: "message", summary: "output", data: { phase: "update", output: "hello" } });
  expect(output.at(-1)).toBe("W-1");
  store.event({ actorId: worker.id, role: "worker", kind: "tool", summary: "completed", data: { phase: "end", output: "result" } });
  expect(output.filter(Boolean)).toEqual(["W-1", "W-1"]);
  store.event({ actorId: worker.id, role: "worker", kind: "tool", summary: "streamed", data: { phase: "end", streamed: true, output: "result" } });
  store.event({ actorId: worker.id, role: "worker", kind: "tool", summary: "empty", data: { phase: "end", output: " " } });
  store.event({ actorId: worker.id, role: "worker", kind: "error", summary: "failure", data: { phase: "end", output: "error" } });
  expect(output.filter(Boolean)).toEqual(["W-1", "W-1"]);
  store.putExecution({ ...worker, status: "paused" });
  store.event({ actorId: worker.id, role: "worker", kind: "tool", summary: "late", data: { phase: "end", output: "result" } });
  expect(output.filter(Boolean)).toEqual(["W-1", "W-1"]);
  store.putExecution({ ...worker, id: "W-2", status: "completed" });
  expect(events.at(-1)).toEqual([]);
  store.close();
});

it("attributes avatar feedback only to public output from the active Worker on its own task", () => {
  const store = new Store(":memory:");
  try {
    const task = store.insertTask(taskFixture(store));
    const other = store.insertTask(taskFixture(store));
    const worker: Execution = { id: "W-owned", taskId: task.id, sessionId: "S-1", role: "worker", name: "Coder", model: "fixture", thinkingLevel: null, status: "running", assignment: "work", result: null, createdAt: now(), updatedAt: now() };
    const output: string[] = [];
    store.onActiveWorkers(event => { if (event.outputWorkerId) output.push(event.outputWorkerId); });
    store.putExecution(worker, true);
    const live = { taskId: task.id, actorId: worker.id, role: "worker", kind: "tool", summary: "output", data: { phase: "update", output: "visible" } } as const;
    store.event(live);
    store.event({ ...live, taskId: other.id });
    store.event({ ...live, taskId: null });
    store.event({ ...live, actorId: "unknown" });
    store.event({ ...live, role: "taskLead" });
    store.event({ ...live, data: { ...live.data, hideFromLog: true } });
    store.putExecution({ ...worker, status: "paused" });
    store.event(live);
    expect(output).toEqual([worker.id]);
  } finally { store.close(); }
});

it("replays ordinary changes and authoritative active snapshots, sending avatar feedback only for live output", async () => {
  const root = await tempDir(), store = new Store(":memory:");
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  const app = await buildFixtureServer(serverConfig(root, root, port), store, { logger: false, closeRemainingConnections: true });
  const address = await app.listen({ host: "127.0.0.1", port });
  const task = store.insertTask(taskFixture(store));
  const worker: Execution = { id: "W-live", taskId: task.id, sessionId: "S-1", role: "worker", name: "Coder", model: "fixture", thinkingLevel: null, status: "running", assignment: "work", result: null, createdAt: now(), updatedAt: now() };
  const emit = (output: string) => store.event({ taskId: task.id, actorId: worker.id, role: "worker", kind: "message", summary: "output", data: { phase: "update", output } });
  try {
    store.putExecution(worker, true);
    for (const label of ["First", "Reconnect"]) {
      const historical = emit(`${label}: before connection`);
      const controller = new AbortController();
      try {
        const response = await fetch(`${address}${fixtureApi}/events?after=0`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]),
        });
        expect(response.status).toBe(200);
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const readThrough = async (seq: number) => {
          const frames: { name: string; data: unknown }[] = [];
          while (true) {
            const offset = buffer.indexOf("\n\n");
            if (offset === -1) {
              const { done, value } = await reader.read();
              if (done) throw new Error(`SSE closed before change ${seq}`);
              buffer += decoder.decode(value, { stream: true });
              continue;
            }
            const frame = buffer.slice(0, offset);
            buffer = buffer.slice(offset + 2);
            const name = /^event: (.+)$/m.exec(frame)?.[1];
            const payload = /^data: (.+)$/m.exec(frame)?.[1];
            if (!name || !payload) continue;
            const data = JSON.parse(payload);
            frames.push({ name, data });
            if (name === "change" && data.seq === seq) return frames;
          }
        };
        const replay = await readThrough(historical.seq);
        const snapshot = { workers: [{ id: worker.id, name: worker.name }] };
        expect(replay[0]).toEqual({ name: "active-workers", data: snapshot });
        expect(replay.slice(1).every(frame => frame.name === "change")).toBe(true);
        expect(replay.at(-1)).toEqual({ name: "change", data: historical });
        const live = emit(`${label}: live output`);
        const marker = store.event({ taskId: task.id, kind: "task", summary: "After live output" });
        expect(await readThrough(marker.seq)).toEqual([
          { name: "change", data: live },
          { name: "active-workers", data: { ...snapshot, outputWorkerId: worker.id } },
          { name: "change", data: marker },
        ]);
      } finally { controller.abort(); }
    }
  } finally {
    await app.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
