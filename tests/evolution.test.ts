import { expect, it } from "vitest";
import { rm } from "node:fs/promises";
import { CommandRunner } from "../src/server/engineering.js";
import { Store } from "../src/server/store.js";
import { buildFixtureServer, fixtureApi } from "./project-server.js";
import { exec, gitProject, taskFixture, tempDir, testConfig } from "./helpers.js";

it("treats the former evolution URL as an unknown API on a running project", async () => {
  const project = await gitProject(), store = new Store(":memory:");
  const port = 4310;
  const app = await buildFixtureServer(testConfig(project, project, port), store, { logger: false });
  const headers = { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` };
  const get = (suffix: string) => app.inject({ method: "GET", url: fixtureApi + suffix, headers });
  const head = async () => (await exec("git", ["rev-parse", "HEAD"], { cwd: project })).stdout.trim();
  try {
    const sha = await head();
    const related = store.insertTask(taskFixture(store, { title: "Related task" }));
    const task = store.insertTask(taskFixture(store, {
      title: "Retained task", status: "paused", relatedTaskId: related.id, baseSha: sha, commitSha: sha, mergeSha: sha,
    }));
    const delivery = { summary: "Retained delivery", url: `http://127.0.0.1:${port}/api/health`,
      commitSha: sha, mergeSha: sha, checks: [], deliveredAt: new Date().toISOString(), previewStatus: "running" } as const;
    store.completeTask(task.id, { ...delivery, checks: [] });
    store.event({ taskId: task.id, kind: "message", summary: "Retained project log" });
    store.setTaskDeleted(related.id, new Date().toISOString());
    const seq = store.lastSeq;
    const before = await get(`/tasks/${task.id}`);
    expect(before.statusCode).toBe(200);
    expect(before.json()).toMatchObject({ id: task.id, relatedTaskId: related.id, baseSha: sha,
      status: "completed", result: delivery,
      events: expect.arrayContaining([expect.objectContaining({ summary: "Retained project log" })]) });
    const old = await get("/evolution");
    const unknown = await get("/unregistered-api");
    expect(old.statusCode).toBe(404);
    expect(old.headers["content-type"]).toBe(unknown.headers["content-type"]);
    expect(old.body.replaceAll("/evolution", "/unregistered-api")).toBe(unknown.body);
    expect((await app.inject({ url: `${fixtureApi}/evolution`, headers: { ...headers, origin: "https://untrusted.example" } })).statusCode).toBe(403);
    expect((await get(`/tasks/${task.id}`)).json()).toEqual(before.json());
    expect((await get(`/tasks/${related.id}`)).json()).toMatchObject({ id: related.id, deletedAt: expect.any(String) });
    const snapshot = (await get("/snapshot")).json();
    expect(snapshot.tasks.map((row: { id: string }) => row.id)).toEqual([task.id]);
    expect(store.lastSeq).toBe(seq);
    expect(await head()).toBe(sha);
  } finally {
    await app.close();
    store.close();
    await rm(project, { recursive: true, force: true });
  }
});

it("reports a truncated command without publishing output from a silent run", async () => {
  const dir = await tempDir(), store = new Store(":memory:"), runner = new CommandRunner(store);
  try {
    const result = await runner.exec("", dir, process.execPath, ["-e", "process.stdout.write('a'.repeat(2100000))"], { silent: true });
    expect(result.truncated).toBe(true);
    expect(result.output).toHaveLength(2_000_000);
    expect(store.lastSeq).toBe(0);
  } finally {
    await runner.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
