import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { assertLeadPair, type LeadIdentity, type measure } from "./harness-comparison.js";
import { lastWorkItemSettlement, leadPhases, modelRequests, withoutModelErrors, workItemBoundaries } from "./orchestration-metrics.js";

async function sample(group: string, variant: string) {
  const root = join(group, variant);
  const run: ReturnType<typeof measure> & { identity: LeadIdentity; confirmationAt: number; matched: boolean } =
    JSON.parse(await readFile(join(root, "evidence.json"), "utf8"));
  if (!run.matched || run.identity.variant !== variant) throw Error("Unmatched variant " + root);
  const db = new Database(join(root, "data/pidone.sqlite"), { readonly: true, fileMustExist: true });
  const { taskId, identity, status, confirmationAt } = run;
  try {
    const task = db.prepare("SELECT json_extract(result,'$.deliveredAt') AS at FROM tasks WHERE id=? AND goalRevision=? AND status=?")
      .get(taskId, run.goalRevision, status) as { at: string | null };
    const end = task.at ? Date.parse(task.at) : null;
    const lastSettlement = lastWorkItemSettlement(workItemBoundaries(db, taskId, run.goalRevision));
    const calls = db.prepare("SELECT e.role,m.startedAt,m.requests FROM model_activity_intervals m JOIN executions e ON m.executionId=e.id AND m.taskId=e.taskId WHERE m.taskId=? AND m.kind='attempt'")
      .all(taskId) as { role: string; startedAt: string; requests: number | null }[];
    const waits = db.prepare("SELECT count(*) AS n FROM model_activity_intervals WHERE taskId=? AND kind='http_503'").get(taskId) as { n: number };
    const tools = db.prepare("SELECT kind,json_extract(data,'$.toolName') AS name,json_extract(data,'$.output') AS output FROM events WHERE taskId=? AND role='taskLead' AND json_extract(data,'$.phase')='end'")
      .all(taskId) as { kind: string; name: string; output: string | null }[];
    const replies = tools.filter(t => ["integrate", "start_preview", "run_delivery"].includes(t.name))
      .map(t => {
        try { return JSON.parse(t.output ?? "null") as { code?: string; ok?: boolean; next?: string } | null; }
        catch { return null; } // A diagnostic or truncated output is not a structured gate result.
      });
    const blocked = (code: string) => replies.filter(r => r?.code === code).length;
    return {
      identity, taskId, status, peak: run.peak, workers: run.workers.length, levels: run.workers.map(w => w.level),
      deliveredMs: end === null ? null : end - confirmationAt,
      ...leadPhases(confirmationAt, end, run.workers, lastSettlement, calls.filter(c => c.role === "taskLead")),
      ...modelRequests(calls), tokens: run.tokens?.total, cached: run.tokens?.cacheRead, coverage: run.coverage.complete,
      failed: run.failed, retries: run.retries, http503: waits.n,
      combined: tools.filter(t => t.name === "run_delivery").length,
      single: tools.filter(t => ["integrate", "run_check", "start_preview", "browser_check"].includes(t.name)).length,
      delegateErrors: tools.filter(t => t.name === "delegate_worker" && t.kind === "error").length,
      todoBlocked: blocked("TODOS_UNFINISHED"), earlyPreview: blocked("INTEGRATION_REQUIRED"), missingCheck: blocked("CHECK_REQUIRED"),
      checks: run.checks, merge: run.mergeSha, delivery: run.delivery
    };
  } finally { db.close(); }
}

const groups = [];
for (const dir of process.argv.slice(2)) {
  const rows = await Promise.all(["A", "B", "C"].map(key => sample(resolve(dir), key)));
  for (const r of rows) assertLeadPair(rows[0]!.identity, r.identity);
  groups.push(rows);
}
const clean = withoutModelErrors(groups);
for (const rows of groups) {
  for (const { identity, ...r } of rows) {
    const { connection, ...safe } = identity;
    console.log(JSON.stringify({ ...r, ...safe, clean: clean.includes(rows) }));
  }
}
