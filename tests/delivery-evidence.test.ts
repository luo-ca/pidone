import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, link, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DeliveryEvidenceFiles, evidenceFingerprint, type DeliveryEvidenceCheck, type DeliveryEvidenceScope,
  type DeliveryEvidenceSources, type DeliveryEvidenceTarget, type RegisteredDeliveryMaterial,
} from "../src/server/delivery-evidence.js";
import type { DeliveryEvidence, DeliveryEvidenceInput } from "../src/shared/delivery.js";

const scope: DeliveryEvidenceTarget = {
  taskId: "T-evidence", phase: "candidate", goalRevision: 7, codeSha: "a".repeat(40), candidateId: "candidate-7", deliveryRevision: 2,
};
const title = "交付成果", description = "正式执行的结果";
const timestamp = "2026-12-15T09:00:00.000Z";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfaQAAAAASUVORK5CYII=", "base64");
const pngRef = { kind: "screenshot", checkRef: "browser-proof", title, description } as const;
const document = (materialRef: string): DeliveryEvidenceInput => ({ kind: "document", materialRef, title, description });
const version = (evidence: DeliveryEvidence[], target = scope) => ({
  taskId: target.taskId, revision: target.deliveryRevision, candidateSha: target.codeSha, evidence,
});
const testCheck = (id: string, target: DeliveryEvidenceScope = scope): DeliveryEvidenceCheck => ({
  taskId: target.taskId, goalRevision: target.goalRevision, codeSha: target.codeSha, phase: target.phase,
  candidateId: target.candidateId ?? undefined, deliveryRevision: target.deliveryRevision ?? undefined,
  id, kind: "test", name: "Official check", command: "pnpm test", createdAt: timestamp, exitCode: 0, output: "Passed",
});

let root: string;
let data: string;
let files: DeliveryEvidenceFiles;
let checks: Map<string, DeliveryEvidenceCheck>;
let materials: Map<string, RegisteredDeliveryMaterial>;
let running: Awaited<ReturnType<NonNullable<DeliveryEvidenceSources["reachable"]>>>;
let signal: AbortSignal;

function browserCheck(target: DeliveryEvidenceScope = scope): DeliveryEvidenceCheck {
  return { ...testCheck("browser-proof", target), kind: "browser", instanceId: "run-proof",
    command: "visible main", output: JSON.stringify({ screenshot: join(root, "prototype.png"), url: "https://example.invalid" }),
    browserReport: { screenshot: evidenceFingerprint(png), results: ["visible: main ✓"] },
  };
}
async function browserReport(bytes = png, target = scope) {
  const reportDir = join(data, "reports", target.taskId);
  await mkdir(reportDir, { recursive: true });
  const path = join(reportDir, `${pngRef.checkRef}.png`);
  await writeFile(path, bytes);
  return path;
}
async function commandMaterials(entries: Record<string, string | Buffer>, target = scope) {
  const output = await files.prepareCommandOutput(target, `check-${checks.size}`);
  checks.set(output.checkRef, testCheck(output.checkRef, target));
  const result: Record<string, string> = {};
  for (const [name, contents] of Object.entries(entries)) {
    await writeFile(join(output.directory, name), contents);
    const { record } = await files.registerCommandOutput(output, name, signal);
    materials.set(record.id, record);
    result[name] = record.id;
  }
  return { ids: result, output };
}
function frozenPath(evidenceId: string, target = scope) {
  return join(data, "delivery-evidence", target.taskId, String(target.deliveryRevision), evidenceId);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pidone-evidence-"));
  data = join(root, "data");
  await mkdir(data);
  checks = new Map();
  materials = new Map();
  running = undefined;
  signal = new AbortController().signal;
  files = new DeliveryEvidenceFiles(data, {
    // Unscoped stub on purpose: the resolver must still check ownership, phase and version.
    check: (_task, id) => checks.get(id), material: (_scope, id) => materials.get(id), reachable: async () => running,
  });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe("formal check evidence", () => {
  it("uses genuine browser proof and report ID, never JSON paths or URLs", async () => {
    const check = browserCheck();
    checks.set(check.id, check);
    await writeFile(join(root, "prototype.png"), png);
    await expect(files.freeze(scope, [pngRef], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    const wrongBytes = Buffer.from(png);
    wrongBytes[wrongBytes.length - 1] = wrongBytes[wrongBytes.length - 1]! ^ 1;
    const path = await browserReport(wrongBytes);
    await expect(files.freeze(scope, [pngRef], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    await writeFile(path, png);
    delete check.browserReport;
    await expect(files.freeze(scope, [pngRef], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    Object.assign(check, browserCheck());
    const scopeWithServerFields = { ...scope, cwd: root };
    const { evidence, provenance } = await files.freeze(scopeWithServerFields, [pngRef], { signal });
    const item = evidence[0]!;
    expect(item).toMatchObject({ kind: "screenshot", phase: "candidate", createdAt: timestamp,
      material: { mimeType: "image/png", view: "image", ...evidenceFingerprint(png) } });
    expect(provenance[item.id]).toEqual({ scope, checkRef: check.id, instanceId: check.instanceId });
    expect(JSON.stringify({ evidence, provenance })).not.toContain(root);
    expect(JSON.stringify(evidence)).not.toContain("https://example.invalid");
    await rm(path);
    const read = await files.read(version(evidence), item.id);
    expect(read.bytes).toEqual(png);
    expect(read.headers).toMatchObject({ "content-type": "image/png", "x-content-type-options": "nosniff" });
  });

  it.each([
    { taskId: "T-other" }, { goalRevision: 8 }, { candidateId: "other-candidate" },
    { deliveryRevision: 3 }, { codeSha: "b".repeat(40) }, { phase: "integrated" }, { phase: undefined },
  ])("does not accept a formal result with different or legacy identity %j", async fields => {
    checks.set("test", { ...testCheck("test"), ...fields } as DeliveryEvidenceCheck);
    await expect(files.freeze(scope, [{ kind: "test", checkRef: "test", title, description }], { signal }))
      .rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
  });

  it("rejects empty submissions, fictional checks and extra URL input", async () => {
    checks.set("browser-proof", browserCheck());
    await browserReport();
    await expect(files.freeze(scope, [], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    await expect(files.freeze(scope, [{ kind: "test", checkRef: "made-up", title, description }], { signal }))
      .rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    const fabricated = { kind: "run", instanceId: "run-proof", checkRef: "browser-proof", title, description, url: "https://example.invalid" } as const;
    await expect(files.freeze(scope, [fabricated], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
  });

  it("binds the running evidence to the browser-verified instance and defers URL projection", async () => {
    const check = browserCheck();
    checks.set(check.id, check);
    await browserReport();
    const run = { kind: "run", title, description, checkRef: check.id, instanceId: check.instanceId! } as const;
    await expect(files.freeze(scope, [run], { signal })).rejects.toMatchObject({ code: "DELIVERY_RUN_UNAVAILABLE" });
    running = { ...scope, instanceId: "another-instance" };
    await expect(files.freeze(scope, [run], { signal })).rejects.toMatchObject({ code: "DELIVERY_RUN_UNAVAILABLE" });
    running = { ...scope, instanceId: run.instanceId, phase: "integrated" };
    await expect(files.freeze(scope, [run], { signal })).rejects.toMatchObject({ code: "DELIVERY_RUN_UNAVAILABLE" });
    running = { ...scope, instanceId: run.instanceId };
    const { evidence } = await files.freeze(scope, [run], { signal });
    expect(evidence[0]).toMatchObject({ kind: "run", instanceId: run.instanceId, url: null, verifiedAt: timestamp,
      check: { checkRef: check.id, exitCode: 0, output: "visible: main ✓", truncated: false } });
  });

  it("preserves real failure and explicit truncation in command details", async () => {
    checks.set("failed", { ...testCheck("failed"), exitCode: 3, output: "before".repeat(4000) + " END" });
    checks.set("trimmed", { ...testCheck("trimmed"), outputTruncated: true });
    const { evidence } = await files.freeze(scope, [
      { kind: "command", checkRef: "failed", title, description }, { kind: "test", checkRef: "trimmed", title, description },
    ], { signal });
    expect(evidence[0]).toMatchObject({ kind: "command", check: { exitCode: 3, output: expect.stringMatching(/ END$/), truncated: true } });
    expect(evidence[1]).toMatchObject({ kind: "test", check: { exitCode: 0, output: "Passed", truncated: true } });
  });
});

describe("static evidence", () => {
  it("freezes same-name rewrites by version and only serves registered IDs", async () => {
    const { ids, output } = await commandMaterials({ "report.md": "# Original" });
    const first = await files.freeze(scope, [document(ids["report.md"]!)], { signal });
    const old = version(first.evidence);
    await writeFile(join(output.directory, "report.md"), "# Changed");
    const next = { ...scope, candidateId: "candidate-8", deliveryRevision: 3 };
    const { ids: nextIds } = await commandMaterials({ "report.md": "# Changed" }, next);
    const { evidence: nextEvidence } = await files.freeze(next, [document(nextIds["report.md"]!)], { signal });
    await rm(join(data, "delivery-outputs"), { recursive: true });
    await rm(join(data, "delivery-materials"), { recursive: true });
    const oldFile = await files.read(old, old.evidence[0]!.id);
    const newFile = await files.read(version(nextEvidence, next), nextEvidence[0]!.id);
    expect(oldFile.bytes.toString()).toBe("# Original");
    expect(newFile.bytes.toString()).toBe("# Changed");
    expect(oldFile.headers).toMatchObject({ "content-type": "text/plain; charset=utf-8", "content-disposition": "inline; filename*=UTF-8''report.md" });
    await expect(files.read(old, nextEvidence[0]!.id)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    await expect(files.read(version([]), old.evidence[0]!.id)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
  });

  it("rejects a mismatched material registration with the same file name", async () => {
    const { ids } = await commandMaterials({ "report.md": "Report" });
    for (const target of [{ ...scope, taskId: "T-other" }, { ...scope, codeSha: "b".repeat(40) },
      { ...scope, deliveryRevision: 3 }, { ...scope, phase: "integrated" as const }]) {
      await expect(files.freeze(target, [document(ids["report.md"]!)], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    }
  });

  it("only inlines allowlisted safe types and allows an explicit download", async () => {
    const { ids } = await commandMaterials({
      "readme.md": "<script>document.location = 'evil'</script>", "active.html": "<script>1</script>",
      "active.svg": "<svg onload='1' />", "fake.png": "<html>not a PNG</html>",
      "untrusted.pdf": "%PDF-1.0", "real.png": png,
      "clip.mp4": Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]),
    });
    const { evidence } = await files.freeze(scope, Object.values(ids).map(document), { signal });
    const published = version(evidence);
    for (const [index, name] of Object.keys(ids).entries()) {
      const item = evidence[index]!;
      const artifact = await files.read(published, item.id);
      expect(artifact.headers["content-security-policy"]).toContain("sandbox");
      const mimetype = { "readme.md": "text/plain; charset=utf-8", "real.png": "image/png", "clip.mp4": "video/mp4" }[name] ?? "application/octet-stream";
      expect(artifact.headers["content-type"]).toBe(mimetype);
      expect(artifact.headers["content-disposition"].startsWith(mimetype === "application/octet-stream" ? "attachment" : "inline")).toBe(true);
      expect((await files.read(published, item.id, true)).headers["content-disposition"]).toMatch(/^attachment/);
    }
  });

  it("rejects escapes, link swaps, hard links, missing outputs and oversized artifacts", async () => {
    const { output } = await commandMaterials({ "report.md": "Original" });
    const elsewhere = join(root, "elsewhere.txt");
    await writeFile(elsewhere, "Outside managed root");
    for (const path of [elsewhere, "../elsewhere.txt", "./report.md", "fake\\other.txt", "https://example.invalid/file.txt", "missing.txt"]) {
      await expect(files.registerCommandOutput(output, path, signal)).rejects.toBeInstanceOf(Error);
    }
    await link(elsewhere, join(output.directory, "linked.txt"));
    await expect(files.registerCommandOutput(output, "linked.txt", signal)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    await writeFile(join(output.directory, "huge.txt"), "x");
    await truncate(join(output.directory, "huge.txt"), 65 * 1024 * 1024);
    await expect(files.registerCommandOutput(output, "huge.txt", signal)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_TOO_LARGE" });
    await rename(output.directory, `${output.directory}-old`);
    await mkdir(output.directory);
    await writeFile(join(output.directory, "report.md"), "Replacement at original path");
    await expect(files.registerCommandOutput(output, "report.md", signal)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
  });

  it.skipIf(process.platform === "win32")("rejects symlinked report, file and parent, even when file bytes match", async () => {
    const { ids, output } = await commandMaterials({ "report.md": "Original" });
    const { evidence } = await files.freeze(scope, [document(ids["report.md"]!)], { signal });
    const path = frozenPath(evidence[0]!.id);
    await rename(path, `${path}-other`);
    await symlink(`${path}-other`, path);
    await expect(files.read(version(evidence), evidence[0]!.id)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    await symlink(output.directory, join(output.directory, "linked"), "dir");
    await expect(files.registerCommandOutput(output, "linked/report.md", signal)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    const report = await browserReport();
    checks.set("browser-proof", browserCheck());
    await rename(report, `${report}-elsewhere`);
    await symlink(`${report}-elsewhere`, report);
    await expect(files.freeze(scope, [pngRef], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    const folder = join(data, "delivery-evidence", scope.taskId);
    await rename(folder, `${folder}-other`);
    await symlink(`${folder}-other`, folder, "dir");
    await expect(files.freeze(scope, [document(ids["report.md"]!)], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    await rename(data, `${data}-other`);
    await symlink(`${data}-other`, data, "dir");
    await expect(files.prepareCommandOutput(scope, "new-id")).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
  });

  it("rejects missing or damaged bytes, projects partial availability, and cleans failed batches", async () => {
    const { ids } = await commandMaterials({ "one.md": "one", "two.md": "two", "three.md": "three" });
    const { evidence } = await files.freeze(scope, Object.values(ids).map(document), { signal });
    const published = version(evidence);
    await files.requireIntact(published);
    await rm(frozenPath(evidence[0]!.id));
    await writeFile(frozenPath(evidence[1]!.id), "bad"); // Same size; SHA-256 must reject it.
    await expect(files.requireIntact(published)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    await expect(files.read(published, evidence[1]!.id)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_UNAVAILABLE" });
    const projected = await files.withAvailability(published);
    expect(projected.map(item => "material" in item && item.material.available)).toEqual([false, false, true]);
    expect(evidence.every(item => "material" in item && item.material.available)).toBe(true);
    await expect(files.freeze(scope, [document(ids["three.md"]!), document("not-registered")], { signal }))
      .rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    const folder = join(frozenPath(evidence[2]!.id), "..");
    expect((await readdir(folder)).sort()).toEqual([evidence[1]!.id, evidence[2]!.id].sort());
    const rollback = await files.freeze(scope, [document(ids["three.md"]!)], { signal });
    await rollback.discard();
    expect((await readdir(folder)).sort()).toEqual([evidence[1]!.id, evidence[2]!.id].sort());
  });

  it("publishes fetchable comparisons with immutable and labeled older-version bytes", async () => {
    const { ids } = await commandMaterials({ "result.txt": "Before" });
    const prior = await files.freeze(scope, [document(ids["result.txt"]!)], { signal });
    const before = version(prior.evidence);
    const next = { ...scope, deliveryRevision: 3, candidateId: "next", codeSha: "b".repeat(40) };
    const { ids: nextIds } = await commandMaterials({ "result.txt": "After" }, next);
    const input: DeliveryEvidenceInput = { kind: "comparison", title, description,
      before: { kind: "document", materialRef: before.evidence[0]!.id, title: "旧版" },
      after: { kind: "document", materialRef: nextIds["result.txt"]!, title: "候选" },
    };
    await expect(files.freeze(next, [input], { signal })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    await expect(files.freeze(scope, [input], { signal, before })).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    const { evidence } = await files.freeze(next, [input], { signal, before });
    const [item] = evidence;
    if (item?.kind !== "comparison") throw new Error("Comparison not frozen");
    expect(item.before).toMatchObject({ title: "旧版", kind: "document", codeSha: scope.codeSha, deliveryRevision: 2 });
    expect(item.after).toMatchObject({ title: "候选", kind: "document", codeSha: next.codeSha, deliveryRevision: 3 });
    const current = version(evidence, next);
    await rm(frozenPath(before.evidence[0]!.id));
    expect((await files.read(current, item.before.evidenceId)).bytes.toString()).toBe("Before");
    expect((await files.read(current, item.after.evidenceId)).bytes.toString()).toBe("After");
    await expect(files.read(current, item.id)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
  });

  it("pins a tracked regular Git blob, ignoring later checkout and index changes", async () => {
    const project = join(root, "repository");
    await mkdir(project);
    const git = (args: string[]) => execFileSync("git", args, { cwd: project }).toString().trim();
    const path = join(project, "report.txt");
    git(["-c", "init.defaultBranch=main", "init", "--quiet"]);
    await writeFile(path, "Content committed in the candidate");
    git(["add", "report.txt"]);
    git(["-c", "user.name=Evidence Test", "-c", "user.email=none@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "candidate"]);
    const target = { ...scope, codeSha: git(["rev-parse", "HEAD"]) };
    const gitDir = join(project, ".git");
    const repository = { root: project, gitDir, env: { GIT_DIR: gitDir, GIT_WORK_TREE: project }, git: async (args: string[]) => git(args) };
    await writeFile(path, "Different local contents");
    git(["add", "report.txt"]);
    await expect(files.registerTracked(target, repository, relative(project, data).replaceAll("\\", "/"), signal)).rejects.toBeInstanceOf(Error);
    await expect(files.registerTracked(target, repository, "other.txt", signal)).rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
    const { record } = await files.registerTracked(target, repository, "report.txt", signal);
    expect(record.source).toMatchObject({ kind: "tracked", blobSha: git(["rev-parse", "HEAD:report.txt"]) });
    materials.set(record.id, record);
    const { evidence } = await files.freeze(target, [document(record.id)], { signal });
    expect((await readFile(path)).toString()).toBe("Different local contents");
    expect((await files.read(version(evidence, target), evidence[0]!.id)).bytes.toString()).toBe("Content committed in the candidate");

    // A Git symlink is also a blob, but must never be registered as a regular material.
    const linkBlob = git(["rev-parse", "HEAD:report.txt"]);
    git(["update-index", "--add", "--cacheinfo", `120000,${linkBlob},alias.txt`]);
    git(["-c", "user.name=Evidence Test", "-c", "user.email=none@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "alias"]);
    await expect(files.registerTracked({ ...target, codeSha: git(["rev-parse", "HEAD"]) }, repository, "alias.txt", signal))
      .rejects.toMatchObject({ code: "DELIVERY_EVIDENCE_REFERENCE" });
  });
});
