// Independent behavior probes for a completed lead trial, outside its elapsed time.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { freePort } from "../src/server/preview.js";
import { workspaceFixture } from "./lead-workspace-fixture.js";

const [scenario, folder] = process.argv.slice(2);
if (!folder || !scenario || !["workspace", "chain", "parallel", "local"].includes(scenario))
  throw Error("Expected <scenario> <finished trial>");
const root = resolve(folder), cwd = join(root, "project");
const read = (path: string) => readFileSync(join(cwd, path), "utf8");
const run = JSON.parse(readFileSync(join(root, "evidence.json"), "utf8"));
const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const node = (...args: string[]) => execFileSync(process.execPath, args, { cwd, stdio: "pipe" });
assert(run.matched && run.status === "completed" && run.delivery);
assert.equal(git("rev-parse", "HEAD"), run.mergeSha);
for (const kind of ["test", "browser"]) {
  const check = run.checks.findLast((c: { kind: string; codeSha: string; goalRevision: number }) =>
    c.kind === kind && c.codeSha === run.mergeSha && c.goalRevision === run.goalRevision);
  assert.equal(check?.exitCode, 0);
}
const workspace = scenario === "workspace";
const server = workspace ? ["--import", "tsx", "lead-probe.mjs"] : ["server.mjs"];
const touched = git("diff", "--name-only", run.baseSha, run.mergeSha).split("\n").filter(p => !p.startsWith("openspec/"));
if (workspace) {
  assert.equal(read("lead-local-note.txt"), "preserve local input\n");
  assert.equal(git("status", "--porcelain"), "?? lead-local-note.txt");
  assert.equal(read("lead-probe.mjs"), workspaceFixture.probe);
  assert.deepEqual(touched.sort(), ["src/server/app.ts", "src/web/components/project-manager.tsx", "src/web/i18n/projects.messages.ts"]);
  node(...server);
} else {
  assert.equal(git("diff", run.baseSha, run.mergeSha, "--", "test.mjs", "server.mjs"), "");
  node("test.mjs");
  if (scenario === "parallel") {
    for (let n = 1; n <= 8; n++) {
      const fn = (await import(pathToFileURL(join(cwd, "unit" + n + ".mjs")).href)).default;
      for (const value of [0, -7, 9.125, 55]) assert.equal(fn(value), value + n);
    }
  }
  if (scenario === "chain") {
    // Keep normal ESM resolution for implementations importing both contract and store.
    const probe = mkdtempSync(join(tmpdir(), "lead-recheck-"));
    try {
      for (const file of ["api.mjs", "store.mjs"]) copyFileSync(join(cwd, file), join(probe, file));
      writeFileSync(join(probe, "contract.mjs"), 'export const key = "alternate-key"');
      const store = await import(pathToFileURL(join(probe, "store.mjs")).href);
      const a = new Map(), b = new Map();
      store.save(a, 0); store.save(b, 9);
      assert.equal(a.get("alternate-key"), 0);
      assert.equal(store.load(a), 0);
      assert.equal(store.load(b), 9);
      // Use another module URL so the original store is never reused from the loader cache.
      const apiDir = mkdtempSync(join(probe, "api-"));
      for (const file of ["api.mjs", "contract.mjs"]) copyFileSync(join(cwd, file), join(apiDir, file));
      writeFileSync(join(apiDir, "store.mjs"),
        'const m = new WeakMap(); export function save(o,v){m.set(o,v)} export function load(o){return "read:"+m.get(o)}');
      const api = await import(pathToFileURL(join(apiDir, "api.mjs")).href);
      assert.equal(api.label(), "read:Ready");
    } finally { rmSync(probe, { recursive: true, force: true }); }
  }
}
const browser = await chromium.launch({ headless: true });
const port = await freePort(), url = "http://127.0.0.1:" + port;
const child = spawn(process.execPath, workspace ? [...server, "serve"] : server, {
  cwd,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) }, stdio: "ignore"
});
try {
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw Error("Probe exited");
    if (await fetch(url).then(r => r.ok, () => false)) break;
    await delay(100);
  }
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const button = workspace ? "#service-check" : "#go", output = workspace ? "#service-name" : "#out";
  const check = async (value: string) => {
    await page.goto(url);
    if (workspace && value === "PiDone") await page.locator(".first-run-dialog .model-settings-heading button").click();
    await page.locator(button).click();
    await page.waitForFunction(([selector, expected]) => document.querySelector(selector!)?.textContent?.trim() === expected, [output, value]);
  };
  await check(workspace ? "PiDone" : "Ready");
  if (workspace || scenario === "chain") {
    const dynamic = "Test-" + port;
    await page.route(url + (workspace ? "/api/health" : "/state"), route => workspace
      ? route.fulfill({ json: { ok: true, service: dynamic } }) : route.fulfill({ body: dynamic }));
    await check(dynamic);
  }
  writeFileSync(join(root, "independent.json"), JSON.stringify({ id: run.taskId, sha: run.mergeSha, scenario, touched }));
  console.log(run.taskId, scenario, "verified");
} finally {
  child.kill();
  await browser.close();
}
