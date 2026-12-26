import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { DeliveryEvidenceFiles, type DeliveryEvidenceTarget } from "../src/server/delivery-evidence.js";
import { DeliveryVerifier } from "../src/server/delivery-verification.js";
import { DeliveryWorkspace } from "../src/server/delivery-workspace.js";
import { CommandRunner } from "../src/server/engineering.js";
import { Previews } from "../src/server/preview.js";
import { repositoryGit, verifyProjectRepository } from "../src/server/repository.js";
import { Store } from "../src/server/store.js";
import { checkedCounterBehavior, formalRepairInstance, newMainConversationControl, observeBrokenTest, proveRepairAutonomy, repairCheckEvents, repairGitFacts, repairRequestAudit, seedRepair } from "../scripts/verify-delivery-auto-repair.js";
import type { Check, Execution, Message, Task, TaskEvent } from "../src/shared/contracts.js";
import type { DeliveryVersion } from "../src/shared/delivery.js";
import { taskFixture } from "./helpers.js";

const repo = resolve(import.meta.dirname, "..");
const run = promisify(execFile);

test.skipIf(!existsSync(chromium.executablePath()))("delivery driver opens fresh Main from the header even when the session picker is open", async () => {
  const home = await mkdtemp(join(tmpdir(), "pidone-main-control-"));
  const browser = await chromium.launch({ env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home } })
    .catch(async error => { await rm(home, { recursive: true, force: true }); throw error; });
  try {
    const page = await browser.newPage();
    await page.setContent(`<section data-session-target="main">
      <aside><button>新建 Main 会话</button></aside>
      <div class="deck-controls"><button class="new-main-button" onclick="this.textContent = 'opened'">新建 Main 会话</button></div>
    </section>`);
    const chat = page.locator('[data-session-target="main"]:visible');
    expect(await chat.getByRole("button", { name: "新建 Main 会话", exact: true }).count()).toBe(2);
    const control = newMainConversationControl(chat);
    await control.click({ timeout: 3000 });
    expect(await control.textContent()).toBe("opened");
  } finally {
    await browser.close();
    await rm(home, { recursive: true, force: true });
  }
});

test("auto-repair requires explicit dedicated selection; its credential-free baseline is never a live pass", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pidone-auto-repair-test-"));
  let isolated: string | undefined;
  try {
    const home = join(dir, "home"), output = join(dir, "output");
    await mkdir(home);
    await mkdir(output);
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home,
      PIDONE_DELIVERY_OUTPUT_DIR: output, PIDONE_TEST_MODEL_ID: "should-not-be-read" };
    const cli = (...options: string[]) => run(process.execPath, ["--import", "tsx", "scripts/verify-delivery-review.ts", ...options], { cwd: repo, env, timeout: 25_000 });
    expect((await cli("--help")).stdout).toMatch(/auto-repair.*--model=saved\|cc/);
    for (const model of [[], ["--model=saved"], ["--model=unknown"]])
      await expect(cli("--scenario=auto-repair", ...model)).rejects.toMatchObject({ code: 2, stderr: expect.stringContaining("--model=cc") });
    expect(await readdir(output)).toEqual([]);
    await cli("--scenario=auto-repair", "--model=cc", "--dry-run");
    const report = JSON.parse(await readFile(join(output, "auto-repair-evidence.json"), "utf8"));
    isolated = report.isolated;
    expect(report.status).toBe("dry-run");
    expect(report.stages).toContainEqual(expect.objectContaining({ name: "reproduce-broken-baseline-before-confirmation", observed: {
      baselineSha: expect.stringMatching(/^[a-f0-9]{40}$/), exitCode: 1, expected: 1, actual: 2, test: "counter click increments exactly once",
    } }));
    expect(report.stages.map((stage: { name: string }) => stage.name)).not.toContain("load-dedicated-upstream-in-memory");
    expect(report.unverified.join(" ")).toContain("no real model, browser delivery, or zero-intervention evidence");
    expect(await readdir(home)).toEqual([]);
    await expect(observeBrokenTest(dir, AbortSignal.timeout(5000))).rejects.toThrow("Missing reproducible 2 !== 1 failure");
  } finally {
    await rm(dir, { recursive: true, force: true });
    if (isolated?.startsWith(join(tmpdir(), "pidone-delivery-review-")) || isolated?.startsWith("/tmp/pidone-delivery-review-"))
      await rm(isolated, { recursive: true, force: true });
  }
}, 45_000);

// Run the same entry via the production formal check/registration path, on a
// detached disposable candidate. Its accepted command output is still dry-run.
test("managed candidate check writes a registerable dry-run receipt outside the checkout", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pidone-repair-managed-check-"));
  const root = join(dir, "git"), data = join(dir, "data"), home = join(dir, "home");
  const signal = AbortSignal.timeout(25_000);
  const store = new Store(":memory:");
  const runner = new CommandRunner(store);
  const previews = new Previews(store, data);
  const previousHome = process.env.HOME, previousProfile = process.env.USERPROFILE;
  let isolated: string | undefined;
  try {
    await Promise.all([mkdir(root), mkdir(data), mkdir(home)]);
    // Commit only under the fixture root, with an independent Git identity.
    const git = (cwd: string, ...args: string[]) => repositoryGit(cwd, args, signal);
    await git(root, "init", "--initial-branch=main");
    await git(root, "-c", "user.name=Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "Fixture");
    const sha = await git(root, "rev-parse", "HEAD");
    const repository = await verifyProjectRepository(root, repositoryGit, signal);
    const managed = new DeliveryWorkspace(data, repository);
    const { locator, worktree } = await managed.create(sha, signal);
    // Load the tracked script from the test checkout while exercising the real
    // formal command cwd and output registration in a clean detached candidate.
    const task = store.insertTask(taskFixture(store, { worktree: root, baseBranch: "main", status: "running" }));
    const control = store.deliveryControlRevision(task.id);
    const record = store.savePreparedDelivery({ taskId: task.id, baseBranch: "main", sourceWorktree: root,
      sourceFingerprint: "preflight", repository: { root, gitDir: join(root, ".git"), commonDir: join(root, ".git"), fingerprint: "preflight" },
      integration: { goalRevision: task.goalRevision, verifiedSha: sha, sourceSha: sha,
        candidate: { targetSha: sha, mergeSha: sha } }, locator }, control);
    const scope: DeliveryEvidenceTarget = { taskId: task.id, goalRevision: task.goalRevision, codeSha: sha,
      phase: "candidate", candidateId: record.candidateId, deliveryRevision: record.revision };
    const files = new DeliveryEvidenceFiles(data, { check: (id, ref) => store.deliveryCheck(id, ref),
      material: (scope, ref) => store.deliveryMaterial(scope, ref), reachable: (...args) => previews.reachable(...args) });
    const verifier = new DeliveryVerifier(runner, previews, files);
    process.env.HOME = process.env.USERPROFILE = home;
    const expectedReport = "auto-repair-evidence.json";
    const checked = await verifier.runCheck({ scope, signal, cwd: worktree, async guard() {
      expect(await managed.open(locator, sha, signal)).toBe(worktree);
    } }, { name: "Candidate auto-repair isolation preflight", command: `"${process.execPath}" --import "${join(repo, "node_modules/tsx/dist/loader.mjs")}" "${join(repo, "scripts/verify-delivery-review.ts")}" --scenario=auto-repair --dry-run`,
      outputs: [expectedReport] }, { writeCheck: check => store.check(check, control), writeMaterial: material => store.registerDeliveryMaterial(material, control) });
    expect(checked.check.exitCode, checked.check.output).toBe(0);
    expect(checked.materials).toMatchObject([{ scope, source: { kind: "command", checkRef: checked.check.id } }]);
    const report = JSON.parse(await readFile(join(data, "delivery-outputs", task.id, checked.check.id, expectedReport), "utf8"));
    isolated = report.isolated;
    expect(report.status).toBe("dry-run");
    expect(report.stages).toContainEqual(expect.objectContaining({ name: "reproduce-broken-baseline-before-confirmation" }));
  } finally {
    if (previousHome === undefined) delete process.env.HOME; else process.env.HOME = previousHome;
    if (previousProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = previousProfile;
    await runner.close();
    await previews.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
    if (isolated?.startsWith(join(tmpdir(), "pidone-delivery-review-")) || isolated?.startsWith("/tmp/pidone-delivery-review-"))
      await rm(isolated, { recursive: true, force: true });
  }
});

const browserCommands = [
  { action: "text", selector: "[data-testid='count']", value: "0" },
  { action: "click", selector: "#increment" },
  { action: "text", selector: "[data-testid='count']", value: "1" },
];

function auditFacts() {
  const mainId = "S-main", leadId = "S-lead", taskId = "T-counter", proposalId = "P-counter", candidateSha = "applied-sha";
  const model = "test-provider/test-model";
  const task = { id: taskId, goalRevision: 1, commitSha: candidateSha, mergeSha: candidateSha,
    result: { kind: "web", deliveryRevision: 1, mergeSha: candidateSha, url: "http://127.0.0.1:10000/" } } as Task;
  const version = { taskId, goalRevision: 1, revision: 1, candidateSha,
    unverified: ["正式合入同步后的版本尚未执行测试、受管浏览器检查及正式入口验证。"] } as DeliveryVersion;
  const start = { id: "goal", role: "user", sessionId: mainId } as Message;
  const confirmation = { id: "confirmation", role: "user", sessionId: mainId, proposal: { id: proposalId } } as Message;
  const completion = (role: "system" | "assistant") => ({ id: role, role, sessionId: mainId, taskId, delivery: task.result }) as Message;
  const check = (id: string, phase: Check["phase"], kind: Check["kind"], instanceId?: string) => ({ id, taskId, phase, kind, instanceId,
    goalRevision: 1, ...(phase === "source" ? { codeSha: "source-sha" } : { codeSha: candidateSha, deliveryRevision: 1, candidateId: "candidate" }),
    exitCode: 0, command: kind === "test" ? "npm test" : JSON.stringify(browserCommands), output: kind === "test" ? "> pidone-auto-repair-fixture@0.0.0 test\nok 1 - counter click increments exactly once" : "" }) as Check;
  const source = check("source", "source", "test");
  const candidate = [check("candidate-test", "candidate", "test"), check("candidate-browser", "candidate", "browser", "candidate-instance")];
  const longerBrowserCommands = [...browserCommands, browserCommands[1], { ...browserCommands[2], value: "2" }];
  const formal = [check("formal-test", "integrated", "test"),
    { ...check("formal-browser", "integrated", "browser", "formal-instance"), command: JSON.stringify(longerBrowserCommands) }];
  const formalUrl = "http://127.0.0.1:10000/";
  const candidateReady = { kind: "system" as const, taskId, data: { preview: candidate[1]!, url: "http://127.0.0.1:10001/" } };
  const formalReady = { kind: "system" as const, taskId, data: { preview: formal[1]!, url: formalUrl } };
  const state = (status: Task["status"], commitSha: string | null, mergeSha: string | null) => ({ task: { ...task, status, commitSha, mergeSha } });
  const eventData: (Pick<TaskEvent, "kind" | "data"> & Partial<TaskEvent>)[] = [
    { kind: "message", sessionId: mainId, data: { message: confirmation } },
    { kind: "task", data: state("queued", null, null) },
    { kind: "task", data: state("running", null, null) },
    { kind: "error", taskId, actorId: "L-run", data: { toolName: "bash", phase: "end", activityId: "bash-1",
      output: "not ok 1 - counter click increments exactly once\n2 !== 1\nCommand exited with code 1" } },
    { kind: "test", taskId, data: { check: source } },
    candidateReady,
    ...candidate.map(check => ({ kind: "test" as const, taskId, data: { check } })),
    { kind: "task", data: state("running", "source", candidateSha) },
    { kind: "task", data: state("running", candidateSha, candidateSha) },
    formalReady,
    ...formal.map(check => ({ kind: "test" as const, taskId, data: { check } })),
    { kind: "task", data: state("completed", candidateSha, candidateSha) },
    { kind: "message", sessionId: mainId, data: { message: completion("system") } },
    { kind: "delivery", taskId, sessionId: mainId, data: { deliveryRevision: 1, result: task.result } },
    { kind: "message", sessionId: mainId, data: { message: completion("assistant") } },
  ];
  const events: TaskEvent[] = eventData.map((event, index) => ({
    taskId: null, sessionId: null, actorId: null, role: null, model: null, summary: "", createdAt: "", ...event, seq: index + 11,
  }));
  const audit = repairRequestAudit(`/api/projects/P-project/sessions/${mainId}/confirm`);
  audit.receive({ method: "POST", url: `/api/projects/P-project/sessions/${mainId}/confirm` });
  audit.receive({ method: "GET", url: `/api/projects/P-project/tasks/${taskId}` });
  const input = { after: 10, through: events.at(-1)!.seq, events,
    executions: [{ id: "M-run", role: "main", sessionId: mainId, model, status: "completed", taskId: null },
      { id: "L-run", role: "taskLead", sessionId: leadId, model, status: "completed", taskId }] as Execution[],
    messages: [start, confirmation, completion("system"), completion("assistant")], beforeMain: [start.id],
    counts: audit.counts, task, version, mainId, leadId, proposalId, model };
  return { input, audit, source, candidate, formal, formalUrl };
}

test("repair gate requires continuous history, both conversations, settled team and actual separate stage evidence", () => {
  const { input, source, candidate, formal, formalUrl } = auditFacts();
  const facts = proveRepairAutonomy(input);
  const bind = (src = source, integrated = formal, events = input.events, url = formalUrl) =>
    repairCheckEvents(events, src, candidate, integrated, facts, input.version, url);
  expect(facts.interventions).toEqual({ userNudges: 0, manualResumes: 0, delegatedAcceptance: 0, reportTransfers: 0, otherWrites: 0 });
  expect(bind()).toEqual({ sourceEvent: 15, candidateEvents: [17, 18], formalEvents: [22, 23], candidateReadyEvent: 16, formalReadyEvent: 21 });
  expect(input.version.unverified).toHaveLength(1);
  expect(() => proveRepairAutonomy({ ...input, events: input.events.slice(1) })).toThrow("Incomplete post-confirmation event coverage");
  expect(() => proveRepairAutonomy({ ...input, messages: input.messages.slice(0, -1) })).toThrow("Main's real publication");
  expect(() => proveRepairAutonomy({ ...input, executions: input.executions.slice(0, 1) })).toThrow("dedicated-model Main or team executions");
  expect(() => proveRepairAutonomy({ ...input, events: input.events.map(e => e.kind === "error" ? { ...e, data: {} } : e) })).toThrow("original failing counter test");
  expect(() => bind(source, [])).toThrow("Missing real counter test");
  expect(() => bind({ ...source, command: "echo test" })).toThrow("Missing real counter test");
  expect(() => bind(source, [formal[0]!, { ...formal[1]!, instanceId: candidate[1]!.instanceId }])).toThrow("reused the candidate instance");
  for (const wrong of [{ phase: "candidate" as const }, { goalRevision: 2 }, { deliveryRevision: 2 }, { codeSha: "old-source" }]) {
    expect(() => bind(source, [formal[0]!, { ...formal[1]!, ...wrong }])).toThrow("Check version or phase");
  }
  expect(() => bind(source, formal, input.events.filter(e => e.seq !== 23))).toThrow("Missing unique check event");
  expect(() => bind(source, formal, input.events.map(e => e.seq === 23 ? { ...e, seq: facts.syncedEvent - 1 } : e))).toThrow("observed stages");
  expect(() => bind(source, formal, input.events.map(e => e.seq === 23 ? { ...e, data: { check: { ...formal[1], exitCode: 1 } } } : e))).toThrow("Recorded check event");
  expect(() => bind(source, formal, input.events, "http://127.0.0.1:10001/")).toThrow("Missing matching stage preview");
  expect(checkedCounterBehavior({ ...formal[1]!, command: JSON.stringify(browserCommands.slice(1)) })).toBe(false);
  expect(checkedCounterBehavior({ ...formal[1]!, command: JSON.stringify([browserCommands[0], browserCommands[1], browserCommands[1], browserCommands[2]]) })).toBe(false);
});

test("accepts the actual failed counter TAP in a normal streamed bash tool end", () => {
  const { input } = auditFacts();
  const output = "> pidone-auto-repair-fixture@0.0.0 test\nTAP version 13\nnot ok 1 - counter click increments exactly once\n2 !== 1\n1..1\n# fail 1";
  const replay = (kind: "tool" | "message", phase: "update" | "end", text: string) => ({ ...input,
    events: input.events.map(e => e.kind === "error" ? { ...e, kind, data: { ...e.data, phase, output: text } } : e) });
  expect(proveRepairAutonomy(replay("tool", "end", output)).reproduction.event).toBe(14);
  expect(() => proveRepairAutonomy(replay("tool", "update", output))).toThrow("original failing counter test");
  expect(() => proveRepairAutonomy(replay("message", "end", output))).toThrow("original failing counter test");
  expect(() => proveRepairAutonomy(replay("tool", "end", output.replace("# fail 1", "# fail 0")))).toThrow("original failing counter test");
});

test("formal link must open the same live instance that passed the integrated browser check", () => {
  const { formal, formalUrl } = auditFacts();
  const check = formal[1]!;
  const preview = { ...check, instanceId: check.instanceId!, phase: "integrated" as const, ready: true, url: formalUrl };
  expect(formalRepairInstance(preview, check, formalUrl)).toBe(check.instanceId);
  for (const wrong of [{ ready: false }, { phase: "candidate" as const }, { instanceId: "new-instance" }, { url: "http://127.0.0.1:10001/" }]) {
    expect(() => formalRepairInstance({ ...preview, ...wrong }, check, formalUrl)).toThrow("independently checked running instance");
  }
});

test("repair Git audit accepts unchanged protected files and a clean synchronized checkout, not a modified regression test", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pidone-repair-git-audit-"));
  const git = async (...args: string[]) => (await run("git", ["-c", "user.name=Test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false", ...args], { cwd: dir })).stdout.trim();
  try {
    await git("init", "--initial-branch=main");
    await git("config", "user.name", "Test");
    await git("config", "user.email", "test@localhost");
    await seedRepair(dir);
    const baseline = await git("rev-parse", "HEAD");
    const path = join(dir, "server.mjs");
    await writeFile(path, (await readFile(path, "utf8")).replace("+ 2", "+ 1"));
    await git("commit", "-am", "Fix counter");
    const fixed = await git("rev-parse", "HEAD");
    const task = { worktree: dir } as Task;
    await expect(repairGitFacts(dir, task, baseline, fixed, fixed, fixed)).resolves.toMatchObject({ change: "modified", taskHead: fixed });
    await writeFile(join(dir, "tests/counter.test.mjs"), "// omitted\n");
    await git("commit", "-am", "Change protected test");
    const altered = await git("rev-parse", "HEAD");
    await expect(repairGitFacts(dir, task, baseline, fixed, fixed, altered)).rejects.toThrow("Original regression test or package.json changed");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("post-confirmation writes disqualify the zero-intervention claim regardless of their payload", () => {
  const { input, audit } = auditFacts();
  audit.receive({ method: "POST", url: `/api/projects/P-project/sessions/S-main/messages?query=opaque` });
  audit.receive({ method: "POST", url: `/api/projects/P-project/tasks/T-counter/resume` });
  audit.receive({ method: "POST", url: `/api/projects/P-project/tasks/T-counter/deliveries/1/request` });
  audit.receive({ method: "POST", url: `/api/projects/P-project/tasks/T-counter/deliveries/1/decision` });
  expect(audit.counts).toEqual({ confirmations: 1, userNudges: 1, manualResumes: 1, delegatedAcceptance: 1, reportTransfers: 1, otherWrites: 1 });
  expect(() => proveRepairAutonomy(input)).toThrow("Post-confirmation intervention was observed");
});
