// Controlled real-Git benchmark. No existing project data is touched.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { exec } from "../tests/helpers.js";
import { taskFixture, testConfig } from "../tests/helpers.js";
import { Store, now } from "../src/server/store.js";
import { CommandRunner } from "../src/server/engineering.js";
import { readEvolution } from "../src/server/evolution.js";
import { Runtime } from "../src/server/runtime.js";
import { buildFixtureServer as buildServer } from "../tests/project-server.js";
import { attachFixtureRuntime as registerRuntimeRoutes } from "../tests/project-server.js";
import { loadSettings } from "../src/server/config.js";
import { chromium } from "playwright";

const count = Number(process.argv[2] ?? 30), repeats = Number(process.argv[3] ?? 5);
if (!Number.isInteger(count) || count < 1 || !Number.isInteger(repeats) || repeats < 1) throw new Error("Usage: tsx scripts/benchmark-evolution.ts [tasks>=1] [repeats>=1]");
// Fixed Git identity, dates and topology make object IDs comparable across runs.
process.env.GIT_AUTHOR_DATE = "2023-11-14T22:13:20Z";
process.env.GIT_COMMITTER_DATE = "2023-11-14T22:13:20Z";
const outputDir = process.env.PIDONE_DELIVERY_OUTPUT_DIR;
if (outputDir) await mkdir(outputDir, { recursive: true });
const root = await mkdtemp(join(tmpdir(), "pidone-evolution-bench-"));
const project = join(root, "project"), store = new Store(":memory:"), runner = new CommandRunner(store);
const git = async (cwd: string, ...args: string[]) => (await exec("git", ["-c", "user.name=Benchmark", "-c", "user.email=benchmark@localhost", "-c", "commit.gpgsign=false", ...args], { cwd })).stdout.trim();
try {
  await exec("git", ["init", "-q", "--initial-branch=main", project]);
  await writeFile(join(project, "initial"), "initial");
  await git(project, "add", "."); await git(project, "commit", "-qm", "initial");
  const base = await git(project, "rev-parse", "HEAD");
  let previousTip = base;
  for (let i = 0; i < count; i++) {
    const active = count > 2 && (i === 72 || i === 84);
    const task = store.insertTask(taskFixture(store, { id: `T-${String(i + 1).padStart(12, "0")}`, changeName: `task-benchmark-${i}`, title: `Benchmark task ${i + 1}`, status: active ? "running" : "completed", baseSha: base, baseBranch: "main", createdAt: new Date(1_700_000_000_000 + i).toISOString() }));
    const worktree = join(root, `worktree-${i}`);
    // Every tenth branch starts at another task's actual tip (cross-track).
    const branchBase = i > 0 && i % 10 === 1 ? previousTip : base;
    await git(project, "worktree", "add", "-q", "-b", `bench-${i}`, worktree, branchBase);
    const commits = count <= 2 ? 2 : i < 75 ? 4 : 0;
    for (let n = 0; n < commits; n++) {
      const filename = `task-${i}`;
      await writeFile(join(worktree, filename), `${n}`);
      await git(worktree, "add", filename); await git(worktree, "commit", "-qm", `task ${i} update ${n}`);
    }
    let mergeSha: string | null = null;
    if (commits) {
      previousTip = await git(worktree, "rev-parse", "HEAD");
      await git(project, "merge", "--no-ff", "-qm", `integrate ${i}`, `bench-${i}`);
      mergeSha = await git(project, "rev-parse", "HEAD");
      await git(worktree, "merge", "--ff-only", "-q", mergeSha);
      // A real, unintegrated update after integration.
      if (count > 2 && i % 8 === 0) {
        await writeFile(join(worktree, `task-${i}`), "post-integration");
        await git(worktree, "add", "."); await git(worktree, "commit", "-qm", `post integration ${i}`);
      }
    }
    store.patchTask(task.id, { worktree, mergeSha, commitSha: mergeSha, implementationStarted: commits > 0 || active });
  }
  await writeFile(join(project, "project-update"), "project");
  await git(project, "add", "."); await git(project, "commit", "-qm", "project update");
  const original = runner.exec.bind(runner);
  const samples = [];
  for (let i = 0; i < repeats; i++) {
    const distribution: Record<string, number> = {};
    let gitMs = 0;
    runner.exec = async (...args: Parameters<typeof runner.exec>) => {
      const words = args[3] as string[];
      const key = words[0] === "--no-optional-locks" ? words[1]! : words[0]!;
      distribution[key] = (distribution[key] ?? 0) + 1;
      const start = performance.now();
      try { return await original(...args); } finally { gitMs += performance.now() - start; }
    };
    const start = performance.now();
    const view = await readEvolution(testConfig(project, root, 4310), store, runner);
    samples.push({ totalMs: +(performance.now() - start).toFixed(2), gitMs: +gitMs.toFixed(2), calls: Object.values(distribution).reduce((a, b) => a + b, 0), distribution, nodes: view.updates.length, tasks: view.tasks.length, unavailable: view.tasks.filter(row => row.historyUnavailable).length });
  }
  const browserSamples = [], refreshSamples = [], outputSamples = [], collisionSamples = [];
  if (process.argv.includes("--browser")) {
    const port = Number(process.env.PIDONE_BENCH_PORT ?? 4499);
    const config = testConfig(project, root, port);
    await loadSettings(config);
    const runtime = new Runtime(config, store), app = await buildServer(config, store, { logger: false });
    registerRuntimeRoutes(app, runtime);
    const workers = store.listTasks().filter(task => task.status === "running").map((task, i) => {
      const worker = { id: `W-bench-${i}`, taskId: task.id, sessionId: `S-bench-${i}`, role: "worker" as const, name: `Worker ${i}`, model: "fixture", thinkingLevel: null, status: "running" as const, assignment: "benchmark", result: null, createdAt: now(), updatedAt: now() };
      store.putExecution(worker, true);
      return worker;
    });
    let outputGitCalls = 0;
    const runtimeExec = runtime.runner.exec.bind(runtime.runner);
    runtime.runner.exec = async (...args: Parameters<typeof runtime.runner.exec>) => { outputGitCalls++; return runtimeExec(...args); };
    app.post("/__bench/output", async () => {
      let rounds = 0;
      const interval = setInterval(() => {
        for (const worker of workers) store.event({ taskId: worker.taskId, actorId: worker.id, role: "worker", kind: "message", summary: "benchmark output", data: { phase: "update", output: `round ${rounds} ${worker.id}` } });
        if (++rounds === 60) clearInterval(interval);
      }, 50);
      return { workers: workers.length, rounds: 60, intervalMs: 50 };
    });
    app.post("/__bench/notify", async () => {
      const task = store.listTasks()[0]!;
      store.event({ taskId: task.id, kind: "delivery", summary: "benchmark refresh", data: {} });
      return { ok: true };
    });
    await app.listen({ host: "127.0.0.1", port });
    const browser = await chromium.launch({ headless: true });
    try {
      for (let i = 0; i < repeats; i++) {
        const initialTip = await git(project, "rev-parse", "HEAD");
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: "zh-CN" });
        // tsx may emit this helper inside serialized evaluate callbacks.
        await page.addInitScript(`globalThis.__name = (value) => value;
          const NativeEventSource = window.EventSource;
          window.EventSource = class extends NativeEventSource {
            constructor(...args) { super(...args); this.addEventListener('change', event => {
              const data = JSON.parse(event.data);
              if (data.summary === 'benchmark refresh') window.__benchSse = performance.now();
            }); }
          };`);
        let evolutionCount = 0;
        page.on("request", request => { if (request.url().endsWith("/api/projects/P-000000000001/evolution")) evolutionCount++; });
        await page.goto(`http://127.0.0.1:${port}/projects/P-000000000001`);
        const button = page.getByRole("button", { name: "任务演进", exact: true });
        await button.waitFor();
        await page.evaluate(({ expected, tip }) => {
          performance.clearResourceTimings();
          document.addEventListener('click', () => performance.mark('evolution-click'), { capture: true, once: true });
          (window as unknown as { graphPaint: Promise<unknown> }).graphPaint = new Promise((resolve, reject) => {
            let reason = 'waiting for graph';
            const started = performance.now();
            const check = () => {
              const canvas = document.querySelector<HTMLElement>('.evolution-canvas');
              const cards = [...document.querySelectorAll<HTMLElement>('.evolution-world .tree-task')];
              if (!canvas || getComputedStyle(canvas).visibility !== 'visible' || cards.length < expected || !document.querySelector(`path[data-to="${tip}"]`)) {
                reason = `graph incomplete: canvas=${!!canvas}, cards=${cards.length}/${expected}, head=${!!document.querySelector(`path[data-to="${tip}"]`)}`;
              } else {
                const bounds = canvas.getBoundingClientRect();
                const visible = cards.filter(card => { const r = card.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left >= bounds.left && r.right <= bounds.right && r.top >= bounds.top && r.bottom <= bounds.bottom; });
                const connected = visible.flatMap(card => {
                  const id = card.dataset.taskId;
                  const path = [...document.querySelectorAll<SVGPathElement>('path.evolution-work-path')].find(item => item.dataset.taskId === id);
                  const port = [...document.querySelectorAll<SVGCircleElement>('circle.evolution-work-port')].find(item => item.dataset.taskId === id);
                  if (!path || !port || !path.getScreenCTM() || !port.getScreenCTM()) return [];
                  const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM()!);
                  const center = new DOMPoint(port.cx.baseVal.value, port.cy.baseVal.value).matrixTransform(port.getScreenCTM()!);
                  const r = card.getBoundingClientRect();
                  const aligned = (p: DOMPoint) => Math.abs(p.x - r.left) <= 2 && Math.abs(p.y - (r.top + r.bottom) / 2) <= 2 && p.x >= bounds.left && p.x <= bounds.right && p.y >= bounds.top && p.y <= bounds.bottom;
                  return aligned(end) && aligned(center) ? [{ taskId: id, active: card.dataset.active === 'true', line: path.dataset.link }] : [];
                });
                if (expected <= 2 ? visible.length > 0 : connected.some(card => card.active)) {
                  resolve({ rendered: performance.now(), visibleCards: visible.length, connectedCards: connected.length, connections: connected }); return;
                }
                reason = `no complete ${expected > 2 ? 'active card with aligned path and port' : 'card'}: visible=${visible.length}, connected=${connected.length}`;
              }
              if (performance.now() - started >= 15000) { reject(new Error(`First usable frame timed out: ${reason}`)); return; }
              requestAnimationFrame(check);
            };
            requestAnimationFrame(() => requestAnimationFrame(check));
          });
        }, { expected: count, tip: initialTip });
        await button.click();
        const timings = await page.evaluate(async () => {
          const frame = await (window as unknown as { graphPaint: Promise<{ rendered: number; visibleCards: number; connectedCards: number; connections: unknown[] }> }).graphPaint;
          const request = performance.getEntriesByType("resource").find(entry => entry.name.endsWith("/api/projects/P-000000000001/evolution")) as PerformanceResourceTiming | undefined;
          if (!request) throw new Error("No evolution request");
          return { click: performance.getEntriesByName("evolution-click")[0]!.startTime, requestStart: request.startTime, responseEnd: request.responseEnd, ...frame };
        });
        if (outputDir && i === 0) {
          await page.screenshot({ path: join(outputDir, `evolution-${count}.png`) });
          await writeFile(join(outputDir, `paths-${count}.json`), JSON.stringify(await page.locator('.evolution-lines').evaluate(svg => svg.outerHTML), null, 2));
        }
        collisionSamples.push(await page.evaluate(() => {
          const svg = document.querySelector<SVGSVGElement>('.evolution-lines')!;
          const inverse = svg.getScreenCTM()!.inverse();
          const cards = [...document.querySelectorAll<HTMLElement>('.evolution-world .tree-task')].map(card => {
            const r = card.getBoundingClientRect();
            const a = new DOMPoint(r.left, r.top).matrixTransform(inverse), b = new DOMPoint(r.right, r.bottom).matrixTransform(inverse);
            return { id: card.dataset.taskId, active: card.dataset.active, left: a.x, top: a.y, right: b.x, bottom: b.y };
          });
          const paths = [...svg.querySelectorAll<SVGPathElement>('path[data-from], path.evolution-work-path')].map(path => {
            const length = path.getTotalLength(), hits = new Set<string>();
            for (let distance = 0; distance <= length; distance += 1) {
              const point = path.getPointAtLength(distance);
              for (const card of cards) if (point.x > card.left + 1 && point.x < card.right - 1 && point.y > card.top + 1 && point.y < card.bottom - 1) hits.add(card.id!);
            }
            const start = path.getPointAtLength(0), end = path.getPointAtLength(length);
            return { kind: path.dataset.from ? 'history' : 'card', from: path.dataset.from, to: path.dataset.to, link: path.dataset.link, d: path.getAttribute('d'), start: { x: start.x, y: start.y }, end: { x: end.x, y: end.y }, hits: [...hits] };
          });
          return { cards, paths, historyHits: paths.filter(p => p.kind === 'history').reduce((n, p) => n + p.hits.length, 0), cardHits: paths.filter(p => p.kind === 'card').reduce((n, p) => n + p.hits.length, 0) };
        }));
        browserSamples.push({ clickToRequestMs: +(timings.requestStart - timings.click).toFixed(2), requestMs: +(timings.responseEnd - timings.requestStart).toFixed(2), responseToPaintMs: +(timings.rendered - timings.responseEnd).toFixed(2), clickToPaintMs: +(timings.rendered - timings.click).toFixed(2), evolutionRequests: evolutionCount, visibleCards: timings.visibleCards, connectedCards: timings.connectedCards, connections: timings.connections });
        evolutionCount = 0;
        await writeFile(join(project, "project-update"), `refresh-${i}`);
        await git(project, "add", "project-update"); await git(project, "commit", "-qm", `refresh ${i}`);
        const tip = await git(project, "rev-parse", "HEAD");
        const refresh = await page.evaluate(async tip => {
          performance.clearResourceTimings();
          const canvas = document.querySelector<HTMLElement>('.evolution-canvas')!;
          const before = { left: canvas.scrollLeft, top: canvas.scrollTop, transform: (document.querySelector<HTMLElement>('.evolution-world')!).style.transform };
          (window as unknown as { __benchSse: number }).__benchSse = 0;
          const rendered = new Promise<number>((resolve, reject) => {
            const timer = setTimeout(() => { observer.disconnect(); reject(new Error("New path did not render")); }, 15000);
            const observer = new MutationObserver(() => {
              if (!document.querySelector(`path[data-to="${tip}"]`)) return;
              clearTimeout(timer); observer.disconnect();
              requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
            });
            observer.observe(document.body, { childList: true, subtree: true, attributes: true });
          });
          const start = performance.now();
          const response = await fetch("/__bench/notify", { method: "POST" });
          if (!response.ok) throw new Error(`Notify failed: ${response.status}`);
          const paint = await rendered;
          const entry = performance.getEntriesByType("resource").find(item => item.name.endsWith("/api/projects/P-000000000001/evolution")) as PerformanceResourceTiming | undefined;
          if (!entry) throw new Error("No SSE-triggered evolution request");
          const sse = (window as unknown as { __benchSse: number }).__benchSse;
          if (!sse) throw new Error('Relevant SSE not observed');
          const after = { left: canvas.scrollLeft, top: canvas.scrollTop, transform: (document.querySelector<HTMLElement>('.evolution-world')!).style.transform };
          if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('Refresh changed viewport');
          return { start, sse, request: entry.startTime, end: entry.responseEnd, paint };
        }, tip);
        refreshSamples.push({ sseToRequestMs: +(refresh.request - refresh.sse).toFixed(2), requestMs: +(refresh.end - refresh.request).toFixed(2), responseToPaintMs: +(refresh.paint - refresh.end).toFixed(2), sseToPaintMs: +(refresh.paint - refresh.sse).toFixed(2), evolutionRequests: evolutionCount });
        if (process.argv.includes("--output") && count >= 12) {
          // Real store events and existing SSE, 12 concurrent workers at 20 lines/s for 3s.
          // rAF samples while exercising the actual canvas pointer and wheel handlers.
          let requests = 0, evolutionRequests = 0;
          const onRequest = (request: import("playwright").Request) => { if (request.url().includes("/api/projects/P-000000000001/")) requests++; if (request.url().endsWith("/api/projects/P-000000000001/evolution")) evolutionRequests++; };
          page.on("request", onRequest);
          outputGitCalls = 0;
          await page.evaluate(() => {
            const state = { intervals: [] as number[], previous: 0, active: true };
            (window as unknown as { benchFrames: typeof state }).benchFrames = state;
            const tick = (time: number) => {
              if (state.previous) state.intervals.push(time - state.previous);
              state.previous = time;
              if (state.active) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });
          await page.evaluate(async () => { const response = await fetch('/__bench/output', { method: 'POST' }); if (!response.ok) throw new Error('output trigger failed'); });
          const rect = (await page.locator('.evolution-canvas').boundingBox())!;
          const x = rect.x + 20, y = rect.y + 20;
          await page.mouse.move(x, y);
          await page.mouse.down();
          const until = Date.now() + 3500;
          let step = 0;
          while (Date.now() < until) {
            await page.mouse.move(x + Math.sin(step / 5) * 15, y + Math.cos(step / 5) * 10);
            if (step % 8 === 0) await page.mouse.wheel(0, step % 16 ? 20 : -20);
            step++;
          }
          await page.mouse.up();
          const frames = await page.evaluate(() => {
            const state = (window as unknown as { benchFrames: { intervals: number[]; active: boolean } }).benchFrames;
            state.active = false;
            const intervals = state.intervals.sort((a, b) => a - b);
            return { frames: intervals.length, p95Ms: intervals[Math.floor(intervals.length * .95)], maxMs: intervals.at(-1), over33ms: intervals.filter(n => n > 33.4).length };
          });
          page.off("request", onRequest);
          outputSamples.push({ ...frames, requests, evolutionRequests, gitCalls: outputGitCalls, workers: workers.length, intendedEvents: workers.length * 60 });
        }
        await page.close();
      }
    } finally { await browser.close(); await app.close(); await runtime.close(); }
  }
  const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null; };
  const report = { count, repeats, environment: { node: process.version, platform: process.platform, arch: process.arch }, medians: { projectionMs: median(samples.map(s => s.totalMs)), gitCalls: median(samples.map(s => s.calls)), clickToPaintMs: median(browserSamples.map(s => s.clickToPaintMs)), firstRequestMs: median(browserSamples.map(s => s.requestMs)), sseToPaintMs: median(refreshSamples.map(s => s.sseToPaintMs)), refreshRequestMs: median(refreshSamples.map(s => s.requestMs)) }, samples, browserSamples, refreshSamples, outputSamples, collisionSamples };
  const json = JSON.stringify(report, null, 2);
  if (outputDir) await writeFile(join(outputDir, `benchmark-${count}.json`), json + "\n");
  console.log(outputDir ? JSON.stringify({ ...report, collisionSamples: collisionSamples.map(({ historyHits, cardHits }) => ({ historyHits, cardHits })), diagnosticFile: join(outputDir, `benchmark-${count}.json`) }, null, 2) : json);
} finally { await runner.close(); store.close(); await rm(root, { recursive: true, force: true }); }
