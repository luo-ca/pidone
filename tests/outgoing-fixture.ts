import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { evidenceFingerprint } from "../src/server/delivery-evidence.js";
import { now, type Store } from "../src/server/store.js";
import type { DeliveryEvidence, DeliveryMaterial, DeliveryVersion } from "../src/shared/delivery.js";
import { exec, taskFixture } from "./helpers.js";

export const sessionName = "Cedar Trail · Main";
export const taskTitle = "Cedar Trail route finder";
export const generatedName = "trail-review.md";
export const generatedText = "# Trail review\n\nThe sample route is ready.\n";
export const projectName = `home-copy-${"route-finder-".repeat(10)}shared-with-the-review-team.json`;
export const projectPath = `copy/${projectName}`;
export const projectText = '{\n  "headline": "Find your route",\n  "action": "Open the trail map"\n}\n';
export const reviewText = "# Cedar Trail acceptance report\n\nThe original route button was visible in version 1.\n";
export const sentText = "Here are the trail screenshot, report, copy, recording and acceptance notes.";
export const oldText = "Earlier note: the route finder is for the Cedar Trail sample.";
export const requestText = "把 Cedar Trail route finder 任务验收第 1 版的截图、项目 copy 目录里的首页文案 JSON 和这次的复盘报告放进一条有正文的聊天回复发我，顺序是截图、复盘报告、项目文案。请先新建 trail-review.md 作为这次的复盘报告，文件内容第一行是 Markdown 标题 `# Trail review`，空一行，第三行是 `The sample route is ready.`，并以换行结束。验收只用第 1 版，不要修改项目或任务，也不用发录屏和验收报告。";

// Small synthetic assets: a 320×180 route-finder mock screenshot, and a silent
// 64×40 VP8 WebM with two successive visual states. No browser/encoder needed to seed.
const screenshot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAUAAAAC0BAMAAAAXyugiAAAAMFBMVEX1+PElQDnc69l2pIH///8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACFJXQcAAACRklEQVR42u3cYXLaMBCG4cz0BLg9QKO9QGqdoDO5/5ka7IZIRrIx2fUuw/v9gh/Aw64ky2bMyyl4XgACBAgQIMBnAb738xcgQICPAGQdBAgQIECAAAECBBgRSAghhBBCyJR0d777+kZ+AwQIECBAgE8K3L6YAxDgUwDH4MCcYwMlOPDDl98iL9Q5ODBPiQucfXGPxTL5Rk/g6TRs+jx3M+eVYNjy9YH55twJfO2tVcXHJ0/gvJgOG76gwEuDHYGv/eNR6fObJCvA0hcSWDUmILAeOPGAi4Htt1B3ZnE1AO+dxaMe8OeGzxH4ZwIu3+tq5XIDSp4KWGEaPk/gh3BYvNm1z2+SzDSpPNL4+s7AVFas5XMDfpZOvkhNnxvwUrmvEjYGoC9wrB+1fV7AYnL8fyid9cEfOJew5/MClpizreuLAEytvbkzsLU+t30hgGnF5wRcjDdZOcCHAKaVDYgLUJYNlV6DowCTxPopbG1LGQEojwBM0YCSxrs6fBgwj4vdQTBgebK1q8MHAaXcDigBb7tDYbgJKNXFxF0dPgZYn1PHA86lk/ZF2QDAy14lKFDq+Zv3dfgAYFkyCQhctPT8TFIg4NVmWXbVzxzY2syHAu6dszuBvzb/EGID+H2fLVD2TtmDgRo+0zGo0GBToIrPEKjSYEOgks8OqNNgO6CWzwqo1WAroJ7PCKjWYCOgos/kvFixwSbAH5o+C6Bmg80qmELfbKDYYCPgGPx2DUncTwIQIECAAAECBAjQEEgIIYQQQggh5PHyD+RgFOENNVsoAAAAAElFTkSuQmCC", "base64");
const recording = Buffer.from(
  "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHLTbuMU6uEElTDZ1OsggEY7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpSrXsYMPQkBNgIxMYXZmNjEuNy4xMDBXQYxMYXZmNjEuNy4xMDAWVK5ryK4BAAAAAAAAP9eBAXPFiGYXYqc7yMh2nIEAIrWcg3VuZIiBAIaFVl9WUDiDgQEj44OEE95DVeCQsIFAuoEomoECVbCEVbmBARJUw2fXc3OfY8CAZ8iZRaOHRU5DT0RFUkSHjExhdmY2MS43LjEwMHNzsmPAi2PFiGYXYqc7yMh2Z8ihRaOHRU5DT0RFUkSHlExhdmM2MS4xOS4xMDEgbGlidnB4H0O2dUDv54EAo/qBAACAcAQAnQEqQAAoAABHCIWFiIWEiAICAtk2thaDla5cUjQ98amLndQaTOyAbx6A/v/2XLf/+MW//9/Uh//t9DtCjI5bQqZr/hWv5Wv5WUfZs9Kx/qN0mMTLwamPfVS3j4/PLDc7Nnzm+twvC8UFBeMG0FpUQaQhAKOWgQFNANEBAAUQrAAYABhYL/QACIwAAKO7gQKbADEEAAUQrAAYACBAD/QBj8IAihbTrj5rJlJRMTHfxA/aGhhmAB15Gen/PxoS7diZTTaJnBR0fQCjmYED6ADxAQAFEKwAGAAaOCn/6EIcNNjkQAAfQ7Z1nOeCBTWjloEAAADRAQAFEKwAGAAYWC3v6Alf0AA=", "base64");
// Revision 2 deliberately has the same screenshot filename and different bytes.
const newerScreenshot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

function material(kind: "screenshot" | "video" | "document", id: string, name: string, title: string, mimeType: string, bytes: Buffer) {
  const view: DeliveryMaterial["view"] = kind === "screenshot" ? "image" : kind;
  const base = { id, title, description: "Synthetic historical acceptance sample.", createdAt: now(), phase: "candidate" as const,
    material: { name, mimeType, view, ...evidenceFingerprint(bytes), available: true } };
  const evidence: DeliveryEvidence = kind === "screenshot" ? { ...base, kind, checkRef: "cedar-trail-check" } : { ...base, kind };
  return { evidence, name, bytes };
}
export const shot = material("screenshot", "trail-shot-v1", "cedar-trail.png", "Cedar Trail screenshot v1", "image/png", screenshot);
export const clip = material("video", "trail-recording-v1", "cedar-trail.webm", "Cedar Trail recording v1", "video/webm", recording);
export const guide = material("document", "trail-guide-v1", "acceptance-notes.md", "Cedar Trail report v1", "text/plain; charset=utf-8", Buffer.from(reviewText));

export async function seedOutgoingProject(project: string) {
  await mkdir(join(project, "copy"), { recursive: true });
  const git = (...args: string[]) => exec("git", args, { cwd: project });
  await git("init", "--quiet", "--initial-branch=main");
  await writeFile(join(project, projectPath), projectText);
  await git("add", "copy");
  await git("-c", "user.name=PiDone Fixture", "-c", "user.email=fixture@localhost", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "Seed Cedar Trail copy");
  return (await git("rev-parse", "HEAD")).stdout.trim();
}

export function seedOutgoingConversation(store: Store, sha: string) {
  const main = store.createSession(sessionName);
  // A manually named session disables unrelated automatic title generation.
  store.renameSession(main.id, sessionName);
  store.message(main.id, "assistant", oldText);
  const task = store.insertTask(taskFixture(store, { title: taskTitle, confirmedGoal: "Review the sample route finder.",
    criteria: ["The route button is visible."], status: "paused", originMainSessionId: main.id, baseSha: sha,
    verification: "web" }));
  store.createSession(taskTitle, task.id);
  return { mainId: main.id, taskId: task.id };
}

/** Only historical delivery records are seeded. Main sends the new reply through Runtime. */
export async function seedOutgoingReview(store: Store, dataDir: string, taskId: string, revision: 1 | 2, sha: string) {
  const files = revision === 1 ? [shot, clip, guide] : [material("screenshot", "trail-shot-v2", shot.name,
    "Cedar Trail screenshot v2", "image/png", newerScreenshot)];
  const directory = join(dataDir, "delivery-evidence", taskId, String(revision));
  await mkdir(directory, { recursive: true });
  for (const { evidence, bytes } of files) await writeFile(join(directory, evidence.id), bytes);
  const version: DeliveryVersion = { taskId, revision, candidateSha: sha, goalRevision: 1, summary: `Cedar Trail acceptance v${revision}`,
    evidenceCount: files.length, submittedAt: now(), phase: "changes_requested", verification: "web", usage: "Read the original sample evidence.",
    limitations: [], unverified: [], evidence: files.map(file => file.evidence), decision: null, invalidation: null, application: null,
    synchronization: null, blockedReason: null, attentionMessageId: null, completedAt: null };
  store.raw.transaction(() => {
    store.raw.prepare("UPDATE task_deliveries SET isCurrent = 0 WHERE taskId = ?").run(taskId);
    store.raw.prepare("INSERT INTO task_deliveries (taskId, revision, candidateId, isCurrent, prepared, version) VALUES (?, ?, ?, 1, '{}', ?)")
      .run(taskId, revision, `${taskId}-outgoing-${revision}`, JSON.stringify(version));
  }).immediate();
  return directory;
}
