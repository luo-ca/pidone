import { afterEach, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Previews, type PreviewLocation } from "../src/server/preview.js";
import { Store } from "../src/server/store.js";
import type { Task } from "../src/shared/contracts.js";
import { taskFixture, tempDir } from "./helpers.js";

const signal = new AbortController().signal;
const command = "node app.cjs";
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
});

async function setup(id?: string, existingRoot?: string) {
  const root = existingRoot ?? await tempDir();
  if (!existingRoot) cleanup.push(() => rm(root, { recursive: true, force: true }));
  const store = new Store(join(root, "preview.sqlite"));
  const previews = new Previews(store, root);
  cleanup.push(async () => { try { await previews.close(); } finally { store.close(); } });
  const source = join(root, "source");
  const candidate = join(root, "candidate");
  await Promise.all([source, candidate].map(path => mkdir(path, { recursive: true })));
  const task = id && existingRoot ? store.task(id) : store.insertTask(
    taskFixture(store, { ...(id ? { id } : {}), worktree: source, status: "running" }),
  );
  return { root, store, previews, task, candidate, source };
}

const button = (label: string) => `<button onclick="this.textContent='Clicked'">${label}</button>`;
const html = (body: string) => `r.setHeader('Content-Type','text/html');r.end(${JSON.stringify(body)})`;

async function app(cwd: string, handler: string, prelude = "") {
  await writeFile(join(cwd, "app.cjs"), `${prelude}\nrequire('node:http').createServer((q,r)=>{${handler}}).listen(process.env.PORT,process.env.HOST)`);
}

const version = (task: Task, cwd: string, overrides?: Partial<Extract<PreviewLocation, { phase: "candidate" }>>): Extract<PreviewLocation, { phase: "candidate" }> => ({
  cwd, phase: "candidate", candidateId: "candidate-1", goalRevision: task.goalRevision, codeSha: "candidate-sha", ...overrides,
});

it("runs the supplied versioned location, performs real browser assertions and preserves its report screenshot", async () => {
  const { root, previews, task, candidate, source } = await setup();
  await app(source, html(button("Wrong source")));
  const page = '<input value="Draft">' + button("Candidate");
  await app(candidate, `if (q.url === '/') { r.writeHead(302,{Location:'/product'});r.end();return; }${html(page)}`);
  await expect(previews.verify(task.id, [{ action: "text", selector: "button", value: "" }], "blank", signal))
    .rejects.toMatchObject({ code: "INVALID_BROWSER_STEP", message: "text 需要非空 value" });
  const location = version(task, candidate);
  const started = await previews.start(task, command, location, signal);
  expect(started).toMatchObject({ taskId: task.id, phase: "candidate", candidateId: "candidate-1", goalRevision: task.goalRevision, codeSha: "candidate-sha" });
  expect(await previews.reachable(task.id, started.instanceId, signal)).toMatchObject({ url: started.url });
  await expect(previews.inspect(task.id, signal)).rejects.toMatchObject({ code: "PREVIEW_NOT_RUNNING" });
  expect(await previews.inspect(task.id, signal, started.instanceId)).toMatchObject({
    text: "Candidate", instanceId: started.instanceId, url: `${started.url}/product`,
  });
  await expect(previews.verify(task.id, [{ action: "click", selector: "button" }], "no-assertion", signal, started.instanceId)).rejects.toThrow("真实断言");
  const steps = [
    { action: "fill", selector: "input", value: "" },
    { action: "count", selector: ".no-matches", count: 0 },
    { action: "click", selector: "button" },
    { action: "text", selector: "button", value: "Clicked" },
  ] as const;
  const result = await previews.verify(task.id, [...steps], "actual-check", signal, started.instanceId);
  expect(result).toMatchObject({
    instanceId: started.instanceId, codeSha: started.codeSha, phase: started.phase,
    results: ["fill: input ✓", "count: .no-matches ✓", "click: button ✓", "text: button ✓"],
    screenshot: join(root, "reports", task.id, "actual-check.png"),
  });
  const bytes = await readFile(result.screenshot);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(result.screenshotReceipt).toEqual({ size: bytes.length, digest: createHash("sha256").update(bytes).digest("hex") });
  await expect(previews.verify(task.id, [...steps], "actual-check", signal, started.instanceId)).rejects.toMatchObject({ code: "EEXIST" });
  await previews.stop(task.id, started.instanceId);
  expect(await previews.reachable(task.id, started.instanceId, signal)).toBeUndefined();
  await expect(previews.inspect(task.id, signal, started.instanceId)).rejects.toThrow("启动实际成果");
  await expect(readFile(result.screenshot)).resolves.toEqual(bytes);
  const legacy = await previews.start(task, command, "old-sha", signal);
  expect(await previews.inspect(task.id, signal)).toMatchObject({ phase: "source", instanceId: legacy.instanceId, text: "Wrong source" });
});

it("does not treat a stored instance as online after SQLite/manager restart and tests the formal run separately", async () => {
  const { root, previews, task, candidate, source, store } = await setup();
  await app(candidate, html("Candidate"));
  await app(source, html("Formal"));
  const candidateLocation = version(task, candidate, { deliveryRevision: 2 });
  const candidateRun = await previews.start(task, command, candidateLocation, signal);
  const report = await previews.verify(task.id, [{ action: "text", selector: "body", value: "Candidate" }], "candidate-check", signal, candidateRun.instanceId);
  await cleanup.pop()!(); // Stop before closing the project database.
  const opened = await setup(task.id, root);
  expect(opened.store).not.toBe(store);
  expect(await opened.previews.reachable(task.id, candidateRun.instanceId, signal)).toBeUndefined();
  const rerun = await opened.previews.start(opened.task, command, candidateLocation, signal);
  expect(rerun.instanceId).not.toBe(candidateRun.instanceId);
  const formal = await opened.previews.start(opened.task, command, { ...candidateLocation, phase: "integrated", cwd: source, candidateId: "candidate-1", deliveryRevision: 2 }, signal);
  expect(formal.instanceId).not.toBe(rerun.instanceId);
  expect(formal.codeSha).toBe(candidateRun.codeSha);
  await opened.previews.stop(task.id, rerun.instanceId);
  expect(await opened.previews.reachable(task.id, rerun.instanceId, signal)).toBeUndefined();
  const finalReport = await opened.previews.verify(task.id, [{ action: "text", selector: "body", value: "Formal" }], "formal-check", signal, formal.instanceId);
  expect(finalReport).toMatchObject({ phase: "integrated", deliveryRevision: 2, instanceId: formal.instanceId });
  expect(await readFile(report.screenshot)).not.toEqual(await readFile(finalReport.screenshot));
});

it("supersedes pending starts without giving old aborts, exits, or checks ownership of the replacement", async () => {
  const { previews, task, candidate, source } = await setup();
  await app(candidate, html("Old"), "setTimeout(() => process.exit(0), 1200);");
  await app(source, html("New"));
  const oldSignal = new AbortController();
  const old = previews.start(task, command, version(task, candidate), oldSignal.signal);
  const cancelled = expect(old).rejects.toBeTruthy();
  await vi.waitFor(() => expect(previews.get(task.id)?.instanceId).toBeTruthy());
  const oldInstance = previews.get(task.id)!.instanceId;
  const next = previews.start(task, command, version(task, source, { candidateId: "candidate-2" }), signal);
  oldSignal.abort();
  await cancelled;
  const current = await next;
  expect(current.instanceId).not.toBe(oldInstance);
  await previews.stop(task.id, oldInstance);
  await expect(previews.verify(task.id, [{ action: "visible", selector: "body" }], "stale-check", signal, oldInstance)).rejects.toMatchObject({ code: "PREVIEW_NOT_RUNNING" });
  expect(await previews.inspect(task.id, signal, current.instanceId)).toMatchObject({ text: "New", candidateId: "candidate-2" });
  await app(candidate, `r.end('Exiting');if (q.url === '/exit') setTimeout(() => process.exit(0), 50)`);
  const exited = await previews.start(task, command, version(task, candidate), signal);
  await fetch(`${exited.url}/exit`);
  await vi.waitFor(() => expect(previews.get(task.id)?.ready).toBe(false));
  expect(await previews.reachable(task.id, exited.instanceId, signal)).toBeUndefined();
});

it("keeps parallel project/task instances distinct and rejects browser redirects to another application", async () => {
  const a = await setup("T-shared");
  const b = await setup("T-shared");
  const c = a.store.insertTask(taskFixture(a.store, { worktree: a.source, status: "running" }));
  await app(b.candidate, html(button("Other project")));
  await app(a.source, html(button("Other task")));
  const [otherProject, otherTask] = await Promise.all([
    b.previews.start(b.task, command, version(b.task, b.candidate), signal),
    a.previews.start(c, command, version(c, a.source), signal),
  ]);
  await app(a.candidate, `
    if (q.url === '/switch') redirected = true;
    if (redirected || q.url === '/escape') { r.writeHead(302,{Location:${JSON.stringify(otherProject.url)}});r.end();return; }
    ${html('<a href="/escape">Escape</a>')}
  `, "let redirected = false;");
  const local = await a.previews.start(a.task, command, version(a.task, a.candidate), signal);
  expect(new Set([local.url, otherProject.url, otherTask.url]).size).toBe(3);
  expect(await a.previews.reachable(a.task.id, otherProject.instanceId, signal)).toBeUndefined();
  await expect(a.previews.verify(a.task.id, [
    { action: "click", selector: "a" },
    { action: "text", selector: "button", value: "Other project" },
  ], "impostor", signal, local.instanceId)).rejects.toMatchObject({ code: "PREVIEW_ORIGIN_CHANGED" });
  await expect(readdir(join(a.root, "reports", a.task.id))).rejects.toMatchObject({ code: "ENOENT" });
  await fetch(`${local.url}/switch`, { redirect: "manual" });
  expect(await a.previews.reachable(a.task.id, local.instanceId, signal)).toBeUndefined();
  await a.previews.stop(a.task.id, local.instanceId);
  expect(await a.previews.reachable(c.id, otherTask.instanceId, signal)).toBeTruthy();
  expect(await b.previews.reachable(b.task.id, otherProject.instanceId, signal)).toBeTruthy();
});

it("invalidates a pending start on task stop and cancels a browser check on instance stop", async () => {
  const { root, previews, task, candidate } = await setup();
  const location = version(task, candidate);
  await app(candidate, html('<button onclick="fetch(\'/clicked\')">Begin</button>') + ";if(q.url === '/clicked') require('node:fs').writeFileSync('clicked', 'yes')");
  const pending = previews.start(task, command, location, signal);
  const cancelled = expect(pending).rejects.toMatchObject({ code: "PREVIEW_START_CANCELLED" });
  await previews.stop(task.id);
  await cancelled;
  expect(previews.get(task.id)).toBeUndefined();

  const instance = await previews.start(task, command, location, signal);
  const check = previews.verify(task.id, [
    { action: "click", selector: "button" },
    { action: "text", selector: "button", value: "never arrives" },
  ], "interrupted-check", signal, instance.instanceId);
  const rejected = expect(check).rejects.toBeTruthy();
  await vi.waitFor(async () => expect(await readFile(join(candidate, "clicked"), "utf8")).toBe("yes"), { timeout: 5000 });
  await previews.stop(task.id, instance.instanceId);
  await rejected;
  await expect(readdir(join(root, "reports", task.id))).rejects.toMatchObject({ code: "ENOENT" });
});

it("does not report online while a live process is unavailable and blocks replacement on unconfirmed stop", async () => {
  const { previews, task, candidate } = await setup();
  const location = version(task, candidate);
  await app(candidate, "if(q.url === '/break') { failed = true; }r.statusCode = failed ? 503 : 200;r.end()", "let failed = false;");
  const running = await previews.start(task, command, location, signal);
  await fetch(`${running.url}/break`);
  expect(await previews.reachable(task.id, running.instanceId, signal)).toBeUndefined();
  if (process.platform !== "win32") {
    const kill = process.kill.bind(process);
    const pid = previews.get(task.id)?.child.pid;
    // Keep the real child and its listener alive across both stop signals.
    const suppress = vi.spyOn(process, "kill").mockImplementation((target, sig) => target === -pid! ? true : kill(target, sig));
    try {
      await expect(previews.start(task, command, location, signal)).rejects.toMatchObject({ code: "PREVIEW_STOP_FAILED" });
      expect(previews.get(task.id)?.instanceId).toBe(running.instanceId);
      expect(previews.hasActivity).toBe(true);
    } finally { suppress.mockRestore(); }
  }
  await previews.stop(task.id, running.instanceId);
  expect(previews.hasActivity).toBe(false);
});
