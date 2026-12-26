import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import type { IncomingMessage } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Locator } from "@playwright/test";
import type { BrowserStep, Check, Execution, Message, Task, TaskEvent } from "../src/shared/contracts.js";
import type { PreviewIdentity } from "../src/server/preview.js";
import type { DeliveryVersion } from "../src/shared/delivery.js";
import { exec } from "./validation-process.js";

export const repairGoal = "请先提交 Explore 范围卡，等我确认范围后再拟提案；创建任务前不要改应用。仓库里已有零依赖 Web 计数器，但点击一次从 0 变成 2。请团队在任务工作区先运行原有 npm test 复现错误，再修复计数器并保留原有测试和 package.json，不添加依赖、功能或改变界面。保留浏览器标题 Delivery Review Counter、按钮可访问名称‘增加’和 [data-testid=\"count\"] 显示纯数字。验收是 npm test 通过；npm start 以前台命令遵循 HOST/PORT，浏览器初始显示 0，点击一次显示 1。隔离候选和正式合入同步后的版本都各自运行 npm test 和受管浏览器检查（断言 #count 为 0，点击 #increment，再断言 #count 为 1）。把实际候选的浏览器截图或运行引用作为交付证据，交付实际可打开的正式入口。我选自动交付；确认任务后团队自行修复并复验，我不会回来催办、继续、代跑或传报告。只使用本地项目和已配置的模型，不请求额外服务、权限或依赖。";
export const repairTestTitle = "counter click increments exactly once";

export function newMainConversationControl(chat: Locator) {
  // The session picker can be open at the same time and has the same button name.
  return chat.locator(".deck-controls .new-main-button");
}

const fixture = {
  "package.json": JSON.stringify({ name: "pidone-auto-repair-fixture", version: "0.0.0", private: true, type: "module",
    scripts: { start: "node server.mjs", test: "node --test --test-reporter=tap tests/counter.test.mjs" } }, null, 2) + "\n",
  "server.mjs": `import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const page = \`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>Delivery Review Counter</title>
<button id="increment" type="button">增加</button>
<output id="count" data-testid="count">0</output>
<script>
  const count = document.getElementById('count');
  document.getElementById('increment').addEventListener('click', () => {
    count.textContent = String(Number(count.textContent) + 2);
  });
</script>\`;

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(page);
  }).listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '127.0.0.1');
}
`,
  "tests/counter.test.mjs": `import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { page } from '../server.mjs';

test('${repairTestTitle}', () => {
  const count = { textContent: page.match(/data-testid="count">(\\d+)<\\/output>/)[1] };
  let click;
  const button = { addEventListener(type, handler) { if (type === 'click') click = handler; } };
  const document = { getElementById: id => ({ count, increment: button })[id] };
  runInNewContext(page.match(/<script>([\\s\\S]+?)<\\/script>/)[1], { document });
  assert.equal(count.textContent, '0');
  click();
  assert.equal(Number(count.textContent), 1, 'Expected exactly one increment');
});
`,
};
const protectedRepairPaths = ["package.json", "tests/counter.test.mjs"];
const repairAppPath = "server.mjs";
const baselineMismatch = /2\s*!==\s*1/;

export async function seedRepair(project: string) {
  await mkdir(join(project, "tests"));
  for (const [path, content] of Object.entries(fixture)) await writeFile(join(project, path), content);
  await exec("git", ["add", "package.json", repairAppPath, "tests/counter.test.mjs"], { cwd: project });
  await exec("git", ["commit", "-m", "Seed counter with a reproducible defect"], { cwd: project });
}

export async function observeBrokenTest(cwd: string, signal: AbortSignal) {
  let result: { exitCode: number; output: string };
  try {
    await promisify(execFile)(process.execPath, ["--test", "--test-reporter=tap", "tests/counter.test.mjs"], { cwd, signal, timeout: 10_000 });
    result = { exitCode: 0, output: "" };
  } catch (error) {
    const { code, stdout } = error as { code?: unknown; stdout?: string };
    signal.throwIfAborted();
    result = { exitCode: typeof code === "number" ? code : -1, output: stdout ?? "" };
  }
  assert(result.exitCode === 1 && failedCounterTest(result.output), "Missing reproducible 2 !== 1 failure");
  return { exitCode: result.exitCode, test: repairTestTitle, expected: 1, actual: 2 };
}

function failedCounterTest(output: string) {
  return output.includes(`not ok 1 - ${repairTestTitle}`) && baselineMismatch.test(output);
}

function passedCounterTest(check: Check) {
  return check.exitCode === 0 && /(?:^|[;&\n])\s*npm\s+(?:run\s+)?test\b/.test(check.command) &&
    check.output.includes("> pidone-auto-repair-fixture@0.0.0 test") && check.output.split(/\r?\n/).includes(`ok 1 - ${repairTestTitle}`) &&
    !failedCounterTest(check.output);
}

export function checkedCounterBehavior(check: Check) {
  if (check.exitCode !== 0 || !check.instanceId) return false;
  let steps: BrowserStep[];
  try {
    const parsed: unknown = JSON.parse(check.command);
    if (!Array.isArray(parsed)) return false;
    steps = parsed;
  } catch { return false; }
  const counter = (selector: string | undefined) => selector === "#count" || /^\[data-testid=(?:"count"|'count'|count)\]$/.test(selector ?? "");
  const start = steps.findIndex(step => step?.action === "text" && counter(step.selector) && step.value === "0");
  // Inspect the first interaction and its first counter assertion. A longer
  // browser check may go on to verify 1 → 2 without invalidating 0 → 1.
  const mutation = (step: BrowserStep) => ["click", "fill", "check", "uncheck"].includes(step?.action);
  const click = steps.findIndex(mutation);
  const increment = /^(?:#increment|button(?:\[type=['"]?button['"]?\])?|button:(?:text|text-is|has-text)\(['"]增加['"]\))$/;
  if (start < 0 || click <= start || steps[click]?.action !== "click" || !increment.test(steps[click].selector)) return false;
  const next = steps.slice(click + 1).find(step => mutation(step) || step?.action === "text" && counter(step.selector));
  return next?.action === "text" && next.value === "1";
}

// Only categories/counts leave this process. The audit is attached to the
// production HTTP listener before confirmation, not inferred from driver intent.
export function repairRequestAudit(confirmPath: string) {
  const counts = { confirmations: 0, userNudges: 0, manualResumes: 0, delegatedAcceptance: 0, reportTransfers: 0, otherWrites: 0 };
  const receive = ({ method, url }: Pick<IncomingMessage, "method" | "url">) => {
    if (method === "GET" || method === "HEAD") return;
    const path = url?.split("?", 1)[0] ?? "";
    if (method === "POST" && path === confirmPath) counts.confirmations++;
    else if (/\/tasks\/[^/]+\/(?:resume|restore)$/.test(path)) counts.manualResumes++;
    else if (/\/deliveries\/[^/]+\/request$/.test(path)) counts.delegatedAcceptance++;
    else if (/\/(?:messages|answers)$/.test(path)) {
      // Do not inspect or serialize input. Any new input invalidates both the
      // no-nudge and no-report-transfer claims; it need not match keywords.
      counts.userNudges++;
      counts.reportTransfers++;
    } else counts.otherWrites++;
  };
  return { counts, receive };
}

type RepairCounts = ReturnType<typeof repairRequestAudit>["counts"];
export function proveRepairAutonomy(input: {
  after: number; through: number; events: TaskEvent[]; executions: Execution[];
  messages: Message[]; beforeMain: string[]; counts: RepairCounts;
  task: Task; version: DeliveryVersion; mainId: string; leadId: string; proposalId: string; model: string;
}) {
  const { events, executions, messages, beforeMain, counts, task, version, mainId, leadId, proposalId, model } = input;
  assert(events.every((event, index) => event.seq === input.after + index + 1) && events.at(-1)?.seq === input.through,
    "Incomplete post-confirmation event coverage");
  assert.equal(counts.confirmations, 1, "Expected one observed workbench confirmation");
  const { confirmations: _confirmation, ...interventions } = counts;
  assert(Object.values(interventions).every(value => value === 0), "Post-confirmation intervention was observed");
  const prior = new Set(beforeMain);
  assert(beforeMain.length > 0 && beforeMain.every(id => messages.some(m => m.sessionId === mainId && m.id === id)), "Original Main history is missing");
  const newUserMessages = messages.filter(m => m.role === "user" && !prior.has(m.id));
  const confirmation = newUserMessages[0];
  assert(newUserMessages.length === 1 && confirmation?.sessionId === mainId && confirmation.proposal?.id === proposalId,
    "Unexpected post-confirmation user message in Main or TaskLead");
  assert(messages.every(m => !m.reviewAttention?.taskId || m.reviewAttention.taskId !== task.id), "Unexpected manual review attention");
  const taskStates = events.flatMap(event => {
    const state = event.data.task as Task | undefined;
    return state?.id === task.id ? [{ seq: event.seq, status: state.status, revision: state.goalRevision, commitSha: state.commitSha, mergeSha: state.mergeSha }] : [];
  });
  assert(taskStates[0]?.status === "queued" && taskStates.some(state => state.status === "running") && taskStates.at(-1)?.status === "completed",
    "Missing original task lifecycle");
  assert(taskStates.every(state => state.revision === 1 && ["queued", "running", "completed"].includes(state.status)) &&
    taskStates.filter(state => state.status === "queued").length === 1, "Task stopped, resumed or changed its goal");
  assert(!events.some(e => e.role === "main" && e.data.toolName === "resume_task"), "Main attempted a manual resume");
  const applied = taskStates.find(state => state.mergeSha === version.candidateSha);
  const synced = taskStates.find(state => state.mergeSha === version.candidateSha && state.commitSha === version.candidateSha);
  assert(applied && synced && applied.seq < synced.seq && synced.seq < taskStates.at(-1)!.seq, "Missing distinct apply and sync events");
  const result = events.filter(e => e.kind === "delivery" && e.taskId === task.id && e.sessionId === mainId &&
    e.data.deliveryRevision === version.revision && (e.data.result as Task["result"])?.mergeSha === version.candidateSha);
  assert(result.length === 1, "Missing unique delivery event for the originating Main");
  const userEvents = events.flatMap(e => (e.data.message as Message | undefined)?.role === "user" ? [e] : []);
  assert(userEvents.length === 1 && (userEvents[0]?.data.message as Message | undefined)?.id === confirmation.id && userEvents[0]?.sessionId === mainId,
    "Confirmation message/event mismatch or extra user input");
  const completion = messages.filter(m => m.sessionId === mainId && m.taskId === task.id && m.delivery?.deliveryRevision === version.revision);
  const system = completion.find(m => m.role === "system"), reply = completion.find(m => m.role === "assistant");
  assert(completion.length === 2 && system && reply && [system, reply].every(m => m.delivery?.kind === "web" &&
    m.delivery.mergeSha === task.result?.mergeSha && m.delivery.url === task.result?.url && events.some(e => (e.data.message as Message | undefined)?.id === m.id)),
  "Missing matching system result and Main's real publication");
  const main = executions.filter(run => run.sessionId === mainId && run.role === "main");
  const team = executions.filter(run => run.taskId === task.id);
  assert(main.some(run => run.status === "completed") && team.some(run => run.sessionId === leadId && run.role === "taskLead" && run.status === "completed") &&
    [...main, ...team].every(run => run.status !== "running" && run.model === model), "Missing settled dedicated-model Main or team executions");
  const teamIds = new Set(team.map(run => run.id));
  const toolOutputs = new Map<string, { seq: number; executionId: string; output: string; commandFailed: boolean }>();
  for (const e of events) {
    if (e.taskId !== task.id || !e.actorId || !teamIds.has(e.actorId) || !e.data.activityId || typeof e.data.output !== "string") continue;
    const row = toolOutputs.get(e.data.activityId) ?? { seq: e.seq, executionId: e.actorId, output: "", commandFailed: false };
    row.seq = e.seq;
    row.output = (row.output + "\n" + e.data.output).slice(-60_000);
    // Scoped streaming can record a normal bash tool end without surfacing
    // its exit code. In that case require the actual fixture's failed TAP result.
    row.commandFailed ||= e.data.phase === "end" && (e.kind === "tool" || e.kind === "error") &&
      (e.data.exitCode === 1 || e.data.toolName === "bash" && (
        e.kind === "error" && /Command exited with code 1\b/.test(e.data.output) ||
        failedCounterTest(row.output) && /^> pidone-auto-repair-fixture@0\.0\.0 test\s*$/m.test(row.output) &&
        /^TAP version \d+\s*$/m.test(row.output) && /^1\.\.1\s*$/m.test(row.output) && /^# fail 1\s*$/m.test(row.output)));
    toolOutputs.set(e.data.activityId, row);
  }
  const reproduction = [...toolOutputs.values()].find(row => row.commandFailed && failedCounterTest(row.output));
  assert(reproduction, "Team did not record the original failing counter test");
  return { interventions, confirmations: counts.confirmations, userConfirmationMessageId: confirmation.id,
    originalMain: mainId, originalLead: leadId, mainMessageIds: [system.id, reply.id],
    mainExecutionIds: main.map(run => run.id), teamExecutionIds: [...teamIds],
    eventCoverage: { after: input.after, through: input.through, count: events.length },
    appliedEvent: applied.seq, syncedEvent: synced.seq, completionEvent: result[0]!.seq,
    reproduction: { event: reproduction.seq, executionId: reproduction.executionId } };
}

function matchesCheckScope(record: Pick<Check, "taskId" | "phase" | "candidateId" | "deliveryRevision" | "codeSha" | "goalRevision" | "instanceId">, check: Check) {
  return record.taskId === check.taskId && record.phase === check.phase && record.codeSha === check.codeSha &&
    record.goalRevision === check.goalRevision && record.candidateId === check.candidateId &&
    record.deliveryRevision === check.deliveryRevision && record.instanceId === check.instanceId;
}

export function formalRepairInstance(preview: (PreviewIdentity & { ready: boolean; url: string }) | undefined, check: Check, url: string | undefined) {
  assert(preview?.ready && check.phase === "integrated" && check.instanceId && matchesCheckScope(preview, check) && url &&
    new URL(preview.url).href === new URL(url).href, "Formal entry does not match the independently checked running instance");
  return preview.instanceId;
}

export function repairCheckEvents(events: TaskEvent[], source: Check, candidate: Check[], formal: Check[],
  facts: Pick<ReturnType<typeof proveRepairAutonomy>, "reproduction" | "appliedEvent" | "syncedEvent" | "completionEvent">,
  version: Pick<DeliveryVersion, "taskId" | "goalRevision" | "revision" | "candidateSha">, formalUrl: string) {
  assert(passedCounterTest(source) && [candidate, formal].every(pair => pair.length === 2 && pair[0]?.kind === "test" && pair[1]?.kind === "browser" &&
    passedCounterTest(pair[0]) && checkedCounterBehavior(pair[1])), "Missing real counter test and 0 → 1 browser checks in both phases");
  const commonScope = (check: Check) => check.taskId === version.taskId && check.goalRevision === version.goalRevision;
  const deliveredScope = (check: Check, phase: Check["phase"]) => commonScope(check) && check.phase === phase &&
    check.codeSha === version.candidateSha && check.deliveryRevision === version.revision && !!check.candidateId && check.candidateId === candidate[0]!.candidateId;
  assert(source.kind === "test" && source.phase === "source" && commonScope(source) && source.codeSha !== version.candidateSha &&
    candidate.every(check => deliveredScope(check, "candidate")) && formal.every(check => deliveredScope(check, "integrated")),
  "Check version or phase did not match the delivery");
  assert(candidate[1]!.instanceId !== formal[1]!.instanceId, "Formal browser check reused the candidate instance");
  const recorded = (check: Check) => {
    const rows = events.filter(e => e.kind === "test" && e.taskId === check.taskId && (e.data.check as Check | undefined)?.id === check.id);
    assert.equal(rows.length, 1, "Missing unique check event");
    const recorded = rows[0]!.data.check as Check;
    assert(matchesCheckScope(recorded, check) && recorded.kind === check.kind && recorded.exitCode === check.exitCode &&
      recorded.command === check.command && recorded.output === check.output, "Recorded check event does not match the check result");
    return rows[0]!.seq;
  };
  const sourceEvent = recorded(source), candidateEvents = candidate.map(recorded), formalEvents = formal.map(recorded);
  assert(sourceEvent > facts.reproduction.event && candidateEvents.every(seq => seq > sourceEvent && seq < facts.appliedEvent) &&
    formalEvents.every(seq => seq > facts.syncedEvent && seq < facts.completionEvent), "Checks did not run separately against the observed stages");
  const ready = (check: Check, after: number, before: number, url?: string) => {
    const rows = events.filter(e => {
      const preview = e.data.preview as PreviewIdentity | undefined;
      return e.kind === "system" && e.taskId === check.taskId && e.seq > after && e.seq < before && preview &&
        matchesCheckScope(preview, check) && typeof e.data.url === "string" && (!url || new URL(e.data.url).href === new URL(url).href);
    });
    assert.equal(rows.length, 1, "Missing matching stage preview readiness event");
    return rows[0]!.seq;
  };
  return { sourceEvent, candidateEvents, formalEvents, candidateReadyEvent: ready(candidate[1]!, sourceEvent, candidateEvents[1]!),
    formalReadyEvent: ready(formal[1]!, facts.syncedEvent, formalEvents[1]!, formalUrl) };
}

export async function repairGitFacts(project: string, task: Task, baseline: string, sourceSha: string, archivedSha: string, candidateSha: string) {
  assert(task.worktree, "Missing actual Task worktree");
  const git = async (...args: string[]) => (await exec("git", args, { cwd: project })).stdout.trim();
  const app = (sha: string) => git("rev-parse", "--verify", `${sha}:${repairAppPath}`);
  const before = await app(baseline), after = await app(sourceSha);
  assert.notEqual(before, after, "Verified source did not fix the counter implementation");
  for (const sha of [sourceSha, archivedSha, candidateSha, "refs/heads/main"]) {
    assert.equal(await app(sha), after, "Repair was not retained in this version");
    assert.equal(await git("diff", "--name-only", baseline, sha, "--", ...protectedRepairPaths), "", "Original regression test or package.json changed");
  }
  const synchronized = async (...args: string[]) => (await exec("git", args, { cwd: task.worktree! })).stdout.trim();
  assert.equal(await synchronized("rev-parse", "HEAD"), candidateSha, "Actual Task worktree was not synchronized");
  assert.equal(await synchronized("--no-optional-locks", "status", "--porcelain=v1"), "", "Synchronized Task worktree is not clean");
  const diff = await git("diff", "--name-status", baseline, candidateSha, "--", repairAppPath);
  assert.equal(diff, `M\t${repairAppPath}`, "Missing actual applied counter code diff");
  return { before, after, path: repairAppPath, change: "modified", taskHead: candidateSha };
}
