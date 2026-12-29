import { createHash, randomUUID } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import type { Check } from "../shared/contracts.js";
import { deliveryEvidenceInputSchema, type DeliveryEvidence, type DeliveryEvidenceInput, type DeliveryMaterial, type DeliveryVersion } from "../shared/delivery.js";
import { executeGit } from "./git-executor.js";
import { projectPathSegments } from "./project-files.js";
import { samePath } from "./project-registry.js";
import type { ProjectRepository } from "./repository.js";
import { AppError } from "./store.js";

/** Runtime supplies these identities from its phase and candidate records, never from tool input. */
export type DeliveryEvidenceScope = { taskId: string; goalRevision: number; codeSha: string } & (
  | { phase: "source"; candidateId: null; deliveryRevision: null }
  | { phase: "candidate" | "integrated"; candidateId: string; deliveryRevision: number }
);
export type DeliveryEvidenceTarget = Exclude<DeliveryEvidenceScope, { phase: "source" }>;
type PublishedVersion = Pick<DeliveryVersion, "taskId" | "revision" | "candidateSha" | "evidence">;
type Comparable = Extract<DeliveryEvidenceInput, { kind: "comparison" }>["before"];


export interface EvidenceFingerprint { size: number; digest: string }
export const evidenceFingerprint = (bytes: Uint8Array): EvidenceFingerprint => ({
  size: bytes.byteLength, digest: createHash("sha256").update(bytes).digest("hex"),
});

/** Only the formal check writers populate these fields. Never deserialize Check.output for provenance. */
export interface DeliveryEvidenceCheck extends Check {
  outputTruncated?: boolean;
  browserReport?: { screenshot: EvidenceFingerprint; results: readonly string[] };
}
export interface RegisteredDeliveryMaterial {
  id: string;
  scope: DeliveryEvidenceScope;
  name: string;
  createdAt: string;
  fingerprint: EvidenceFingerprint;
  source: { kind: "tracked"; blobSha: string } | { kind: "command"; checkRef: string };
}
/** This receipt is produced before a formal command runs, not accepted from the Agent. */
export interface DeliveryCommandOutput {
  scope: DeliveryEvidenceTarget;
  checkRef: string;
  directory: string;
  identity: string;
}
export type FrozenEvidenceSource =
  | { scope: DeliveryEvidenceScope; checkRef: string; instanceId?: string }
  | { scope: DeliveryEvidenceScope; materialRef: string; source: RegisteredDeliveryMaterial["source"] }
  | { taskId: string; deliveryRevision: number; evidenceId: string };

interface ReachableInstance {
  taskId: string;
  goalRevision: number;
  codeSha: string;
  phase: string;
  candidateId?: string | null;
  deliveryRevision?: number | null;
  instanceId: string;
}
export interface DeliveryEvidenceSources {
  check(taskId: string, id: string): DeliveryEvidenceCheck | undefined;
  material(scope: DeliveryEvidenceScope, id: string): RegisteredDeliveryMaterial | undefined;
  reachable?(taskId: string, instanceId: string, signal: AbortSignal): Promise<ReachableInstance | undefined>;
}

const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const shaPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const maxMaterialBytes = 64 * 1024 * 1024;
const maxImageBytes = 10 * 1024 * 1024;
const maxDocumentBytes = 1024 * 1024;
const maxBatchBytes = 128 * 1024 * 1024;
const maxOutput = 16_000;
const maxCommand = 8_000;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const textSuffixes = new Set([".txt", ".md", ".markdown", ".rst", ".log", ".csv", ".tsv", ".json", ".yaml", ".yml", ".toml"]);
const error = (code: string, message: string, status = 409) => new AppError(status, code, message);
const unknownRef = () => error("DELIVERY_EVIDENCE_REFERENCE", "找不到属于该任务、目标、版本及阶段的正式证据", 404);
const unavailable = () => error("DELIVERY_EVIDENCE_UNAVAILABLE", "证据文件缺失、内容改变或不可安全读取", 404);
const tooLarge = () => error("DELIVERY_EVIDENCE_TOO_LARGE", "交付材料超出大小限制", 413);

function id(value: string) {
  if (!idPattern.test(value)) throw unknownRef();
  return value;
}
function revision(value: number) {
  if (!Number.isSafeInteger(value) || value < 1) throw unknownRef();
  return String(value);
}
function evidenceScope(scope: DeliveryEvidenceScope): DeliveryEvidenceScope {
  const common = { taskId: id(scope.taskId), goalRevision: scope.goalRevision, codeSha: scope.codeSha };
  revision(common.goalRevision);
  if (!shaPattern.test(common.codeSha)) throw unknownRef();
  if (scope.phase === "source") return { ...common, phase: scope.phase, candidateId: null, deliveryRevision: null };
  if (scope.phase !== "candidate" && scope.phase !== "integrated") throw unknownRef();
  revision(scope.deliveryRevision);
  return { ...common, phase: scope.phase, candidateId: id(scope.candidateId), deliveryRevision: scope.deliveryRevision };
}
function matches(scope: DeliveryEvidenceScope, record: {
  taskId: string; goalRevision: number; codeSha: string; phase?: string;
  candidateId?: string | null; deliveryRevision?: number | null;
}) {
  return record.taskId === scope.taskId && record.goalRevision === scope.goalRevision && record.codeSha === scope.codeSha &&
    record.phase === scope.phase && (record.candidateId ?? null) === scope.candidateId &&
    (record.deliveryRevision ?? null) === scope.deliveryRevision;
}
function artifactPath(path: string) {
  const segments = projectPathSegments(path);
  if (!segments.length || segments.some(segment => /[:\x00-\x1f\x7f]|[. ]$/.test(segment) || /^\.(?:git|pidone)$/i.test(segment)))
    throw unknownRef();
  return segments;
}
function evidenceDir(taskId: string, number: number) {
  return ["delivery-evidence", id(taskId), revision(number)];
}
function registrationDir(scope: DeliveryEvidenceScope) {
  return ["delivery-materials", id(scope.taskId), scope.deliveryRevision === null ? "source" : revision(scope.deliveryRevision)];
}
function fileReceipt(expected: EvidenceFingerprint, bytes: Buffer) {
  if (expected.size !== bytes.length || evidenceFingerprint(bytes).digest !== expected.digest) throw unavailable();
}

function entryIdentity(stat: BigIntStats) {
  return `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`;
}
function sameEntry(a: BigIntStats, b: BigIntStats) {
  return a.dev === b.dev && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;
}
function sameFile(a: BigIntStats, b: BigIntStats) {
  return sameEntry(a, b) && a.isFile() && b.isFile() && a.nlink === 1n && b.nlink === 1n &&
    a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

async function directory(path: string, create: boolean) {
  if (create) await mkdir(path, { mode: 0o700 }).catch(cause => {
    if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
  });
  const stat = await lstat(path, { bigint: true });
  if (!stat.isDirectory() || !samePath(path, await realpath(path))) throw unavailable();
  return stat;
}

// Walk each managed component, not just the leaf. Recheck the whole path around
// fd I/O; the descriptor must denote the same regular, single-link file.
async function parents(root: string, segments: string[], create = false) {
  const entries = [{ path: root, stat: await directory(root, false) }];
  for (const segment of segments) {
    const path = join(entries.at(-1)!.path, segment);
    entries.push({ path, stat: await directory(path, create) });
  }
  return {
    path: entries.at(-1)!.path,
    entries,
    async recheck() {
      for (const entry of entries) if (!sameEntry(entry.stat, await directory(entry.path, false))) throw unavailable();
    },
  };
}
const noLinks = (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

async function leaf(path: string) {
  const stat = await lstat(path, { bigint: true });
  if (!stat.isFile() || stat.nlink !== 1n || !samePath(path, await realpath(path))) throw unavailable();
  return stat;
}

function materialView(name: string, bytes: Buffer): Pick<DeliveryMaterial, "view" | "mimeType"> {
  const type = extname(name).toLowerCase();
  if (bytes.length <= maxImageBytes) {
    if (type === ".png" && bytes.subarray(0, 8).equals(pngSignature)) return { view: "image", mimeType: "image/png" };
    if ([".jpg", ".jpeg"].includes(type) && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
      return { view: "image", mimeType: "image/jpeg" };
    if (type === ".webp" && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")
      return { view: "image", mimeType: "image/webp" };
  }
  if (type === ".mp4" && bytes.toString("latin1", 4, 8) === "ftyp") return { view: "video", mimeType: "video/mp4" };
  if (type === ".webm" && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return { view: "video", mimeType: "video/webm" };
  if (bytes.length <= maxDocumentBytes && textSuffixes.has(type) && !bytes.includes(0)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return { view: "document", mimeType: "text/plain; charset=utf-8" };
    } catch { /* Binary or unknown formats may only be downloaded. */ }
  }
  return { view: "download", mimeType: "application/octet-stream" };
}

function values(version: PublishedVersion): { id: string; material: DeliveryMaterial }[] {
  return version.evidence.flatMap(item => {
    if (item.kind === "comparison") return [item.before, item.after].map(side => ({ id: side.evidenceId, material: side.material }));
    return "material" in item ? [{ id: item.id, material: item.material }] : [];
  });
}

/** Project-scoped bytes and resolver; this class never publishes Store records or events. */
export class DeliveryEvidenceFiles {
  private readonly dataDir: string;
  constructor(dataDir: string, private readonly sources: DeliveryEvidenceSources) {
    this.dataDir = resolve(dataDir);
  }

  private async readFile(segments: string[], expected?: EvidenceFingerprint, limit = maxMaterialBytes,
    command?: DeliveryCommandOutput) {
    try {
      const folder = await parents(this.dataDir, segments.slice(0, -1));
      const path = join(folder.path, segments.at(-1)!);
      if (command) {
        const outputDirectory = folder.entries.find(entry => samePath(entry.path, command.directory));
        if (!outputDirectory || entryIdentity(outputDirectory.stat) !== command.identity) throw unavailable();
      }
      const initial = await leaf(path);
      if (initial.size > BigInt(limit)) throw tooLarge();
      if (expected && initial.size !== BigInt(expected.size)) throw unavailable();
      const handle = await open(path, constants.O_RDONLY | noLinks);
      try {
        if (!sameFile(initial, await handle.stat({ bigint: true }))) throw unavailable();
        await folder.recheck();
        if (!sameFile(initial, await leaf(path))) throw unavailable();
        const bytes = Buffer.alloc(Number(initial.size));
        for (let offset = 0; offset < bytes.length;) {
          const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
          if (!bytesRead) throw unavailable();
          offset += bytesRead;
        }
        await folder.recheck();
        if (!sameFile(initial, await handle.stat({ bigint: true })) || !sameFile(initial, await leaf(path))) throw unavailable();
        if (expected) fileReceipt(expected, bytes);
        return bytes;
      } finally { await handle.close(); }
    } catch (cause) {
      if (cause instanceof AppError && cause.code === "DELIVERY_EVIDENCE_TOO_LARGE" && !expected) throw cause;
      throw unavailable();
    }
  }

  private async writeFile(segments: string[], bytes: Buffer) {
    const folder = await parents(this.dataDir, segments.slice(0, -1), true);
    const path = join(folder.path, segments.at(-1)!);
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noLinks, 0o600);
    const ownedLeaf = async (stat: BigIntStats) => {
      await folder.recheck();
      if (!sameFile(stat, await leaf(path))) throw unavailable();
    };
    const discard = async (stat: BigIntStats) => { await ownedLeaf(stat); await unlink(path); };
    try {
      await ownedLeaf(await handle.stat({ bigint: true }));
      await handle.writeFile(bytes);
      await handle.sync();
      const written = await handle.stat({ bigint: true });
      await ownedLeaf(written);
      if (written.size !== BigInt(bytes.length)) throw unavailable();
      return () => discard(written);
    } catch {
      await handle.stat({ bigint: true }).then(discard).catch(() => {});
      throw unavailable();
    } finally { await handle.close(); }
  }

  private formalCheck(scope: DeliveryEvidenceScope, checkRef: string, sourceSha?: string) {
    const check = this.sources.check(scope.taskId, id(checkRef));
    if (scope.phase === "candidate" && sourceSha && check?.id === checkRef && check.kind === "test" &&
        matches({ taskId: scope.taskId, goalRevision: scope.goalRevision, codeSha: sourceSha,
          phase: "source", candidateId: null, deliveryRevision: null }, check))
      throw error("DELIVERY_EVIDENCE_REFERENCE", "来源测试用于准备候选，提交时请使用本候选的测试引用（candidate）。", 404);
    if (!check || check.id !== checkRef || !matches(scope, check)) throw unknownRef();
    return check;
  }

  /** Call BEFORE launching the formal command; pass only this fresh directory to it.
   * Use the same preallocated check ID when writing the finished Check. */
  async prepareCommandOutput(scope: DeliveryEvidenceTarget, checkRef: string): Promise<DeliveryCommandOutput> {
    const target = evidenceScope(scope);
    if (target.phase === "source") throw unknownRef();
    id(checkRef);
    try {
      const parent = await parents(this.dataDir, ["delivery-outputs", target.taskId], true);
      const path = join(parent.path, checkRef);
      await mkdir(path, { mode: 0o700 }); // Never reuse a prior command's directory.
      await parent.recheck();
      return { scope: target, checkRef, directory: path, identity: entryIdentity(await directory(path, false)) };
    } catch { throw unavailable(); }
  }

  /** Run in the formal check's completion path, after validating inputs and saving the Check.
   * Read only the fresh managed output directory allocated for THAT check. */
  async registerCommandOutput(output: DeliveryCommandOutput, path: string, signal: AbortSignal) {
    const { checkRef } = output;
    const scope = evidenceScope(output.scope);
    if (scope.phase === "source") throw unknownRef();
    const check = this.formalCheck(scope, checkRef);
    if (check.kind !== "test" && check.kind !== "spec") throw unknownRef();
    signal.throwIfAborted();
    const segments = artifactPath(path);
    const bytes = await this.readFile(["delivery-outputs", scope.taskId, check.id, ...segments], undefined, maxMaterialBytes, output);
    return this.register(scope, segments.at(-1)!, bytes, { kind: "command", checkRef }, signal, check.createdAt);
  }

  /** Use the project repository that Engineering has verified for the given scope.
   * Read a regular blob at the pinned commit, not the checkout, index or smudge-filter output. */
  async registerTracked(scope: DeliveryEvidenceScope, repository: ProjectRepository, path: string, signal: AbortSignal) {
    scope = evidenceScope(scope);
    signal.throwIfAborted();
    const segments = artifactPath(path);
    const git = async (args: string[]) => {
      const result = await executeGit(args, { cwd: repository.root, env: { ...repository.env, GIT_NO_REPLACE_OBJECTS: "1" },
        signal, timeoutMs: 5000 }).catch(() => { signal.throwIfAborted(); throw unknownRef(); });
      signal.throwIfAborted();
      if (result.exitCode !== 0) throw unknownRef();
      return result.stdout;
    };
    const entries = (await git(["--literal-pathspecs", "ls-tree", "--full-tree", "-z", scope.codeSha, "--", path])).toString("utf8");
    const match = /^100(?:644|755) blob ([a-f0-9]+)\t([^\0]+)\0$/.exec(entries);
    if (!match || match[2] !== path || !shaPattern.test(match[1]!)) throw unknownRef();
    const blobSha = match[1]!;
    const sizeText = (await git(["cat-file", "-s", blobSha])).toString("ascii").trim();
    if (!/^\d+$/.test(sizeText)) throw unknownRef();
    const size = Number(sizeText);
    if (size > maxMaterialBytes) throw tooLarge();
    const bytes = await git(["cat-file", "blob", blobSha]);
    if (bytes.length !== size) throw unavailable();
    return this.register(scope, segments.at(-1)!, bytes, { kind: "tracked", blobSha }, signal);
  }

  private async register(scope: DeliveryEvidenceScope, name: string, bytes: Buffer,
    source: RegisteredDeliveryMaterial["source"], signal: AbortSignal, createdAt = new Date().toISOString()) {
    signal.throwIfAborted();
    const record: RegisteredDeliveryMaterial = { id: randomUUID(), scope: structuredClone(scope), name, createdAt,
      fingerprint: evidenceFingerprint(bytes), source };
    const remove = await this.writeFile([...registrationDir(scope), record.id], bytes).catch(() => { throw unavailable(); });
    if (signal.aborted) { await remove().catch(() => {}); signal.throwIfAborted(); }
    try {
      await this.readFile([...registrationDir(scope), record.id], record.fingerprint);
      signal.throwIfAborted();
      return { record, discard: remove };
    } catch (cause) { await remove().catch(() => {}); throw cause; }
  }

  private async browser(scope: DeliveryEvidenceScope, checkRef: string) {
    const check = this.formalCheck(scope, checkRef);
    const report = check.browserReport;
    if (check.kind !== "browser" || check.exitCode !== 0 || !check.instanceId || !report?.results.length)
      throw unknownRef();
    const name = `${check.id}.png`;
    const bytes = await this.readFile(["reports", scope.taskId, name], report.screenshot, maxImageBytes);
    if (materialView(name, bytes).mimeType !== "image/png") throw unavailable();
    return { check, report, name, bytes };
  }

  private async material(scope: DeliveryEvidenceScope, ref: Comparable) {
    if (ref.kind === "screenshot") {
      const { check, name, bytes } = await this.browser(scope, ref.checkRef);
      return { name, bytes, createdAt: check.createdAt, provenance: { scope, checkRef: check.id, instanceId: check.instanceId } };
    }
    const record = this.sources.material(scope, id(ref.materialRef));
    if (!record || record.id !== ref.materialRef || !matches(scope, record.scope) || artifactPath(record.name).length !== 1)
      throw unknownRef();
    const bytes = await this.readFile([...registrationDir(scope), record.id], record.fingerprint);
    return { name: record.name, bytes, createdAt: record.createdAt,
      provenance: { scope, materialRef: record.id, source: record.source } };
  }

  private async historical(scope: DeliveryEvidenceTarget, before: PublishedVersion, ref: Comparable) {
    if (before.taskId !== scope.taskId || before.revision >= scope.deliveryRevision || !shaPattern.test(before.candidateSha)) throw unknownRef();
    revision(before.revision);
    const item = before.evidence.find(row => row.kind === ref.kind &&
      (ref.kind === "screenshot" ? row.kind === "screenshot" && row.checkRef === ref.checkRef : row.id === ref.materialRef));
    if (!item || !("material" in item)) throw unknownRef();
    return { name: item.material.name, bytes: await this.publishedBytes(before, item.id, item.material),
      codeSha: before.candidateSha, deliveryRevision: before.revision,
      provenance: { taskId: before.taskId, deliveryRevision: before.revision, evidenceId: item.id } };
  }

  /** Prepare immutable files first. Only the caller's successful version transaction
   * makes them addressable; discard this batch if the transaction fails. */
  async freeze(scope: DeliveryEvidenceTarget, input: DeliveryEvidenceInput[], options: {
    signal: AbortSignal;
    /** Current verified source, only for diagnosing first-submission reference mistakes. */
    sourceSha?: string;
    /** Trusted, explicit baseline: previous published version or checked source (e.g. target tip). */
    before?: PublishedVersion | Extract<DeliveryEvidenceScope, { phase: "source" }>;
  }) {
    const target = evidenceScope(scope);
    if (target.phase === "source") throw unknownRef();
    scope = target;
    const { signal, before } = options;
    if (input.length < 1 || input.length > 50) throw unknownRef();
    const evidence: DeliveryEvidence[] = [];
    // Persist privately alongside the published metadata. No copies of paths or bodies.
    const provenance: Record<string, FrozenEvidenceSource> = {};
    const cleanups: (() => Promise<void>)[] = [];
    const discard = async () => { await Promise.allSettled(cleanups.map(remove => remove())); };
    let total = 0;
    const snapshot = async (name: string, bytes: Buffer, evidenceId: string) => {
      signal.throwIfAborted();
      total += bytes.length;
      if (total > maxBatchBytes) throw tooLarge();
      const material: DeliveryMaterial = { name, ...materialView(name, bytes), ...evidenceFingerprint(bytes), available: true };
      cleanups.push(await this.writeFile([...evidenceDir(scope.taskId, scope.deliveryRevision), evidenceId], bytes));
      return material;
    };
    try {
      for (const entry of input) {
        signal.throwIfAborted();
        const parsed = deliveryEvidenceInputSchema.safeParse(entry);
        if (!parsed.success) throw unknownRef();
        const item = parsed.data;
        const base = { id: randomUUID(), title: item.title, description: item.description, phase: scope.phase };
        switch (item.kind) {
          case "screenshot": case "file": case "document": case "video": {
            const source = await this.material(scope, item);
            const material = await snapshot(source.name, source.bytes, base.id);
            provenance[base.id] = source.provenance;
            evidence.push(item.kind === "screenshot"
              ? { ...base, kind: item.kind, checkRef: item.checkRef, createdAt: source.createdAt, material }
              : { ...base, kind: item.kind, createdAt: source.createdAt, material });
            break;
          }
          case "command": case "test": {
            const check = this.formalCheck(scope, item.checkRef, options.sourceSha);
            if (check.kind !== "test" && check.kind !== "spec") throw unknownRef();
            provenance[base.id] = { scope, checkRef: check.id };
            evidence.push({ ...base, kind: item.kind, createdAt: check.createdAt, check: checkResult(check, check.output) });
            break;
          }
          case "run": {
            const { check, report } = await this.browser(scope, item.checkRef);
            if (check.instanceId !== id(item.instanceId)) throw unknownRef();
            const instance = await this.sources.reachable?.(scope.taskId, item.instanceId, signal);
            if (!instance || instance.instanceId !== item.instanceId || !matches(scope, instance))
              throw error("DELIVERY_RUN_UNAVAILABLE", "未找到可达且经过本阶段浏览器验证的运行实例");
            provenance[base.id] = { scope, checkRef: check.id, instanceId: item.instanceId };
            evidence.push({ ...base, kind: item.kind, createdAt: check.createdAt, instanceId: item.instanceId,
              check: checkResult(check, report.results.join("\n")), url: null, verifiedAt: check.createdAt });
            break;
          }
          case "comparison": {
            if (!before) throw unknownRef();
            let baseline;
            if ("revision" in before) baseline = await this.historical(scope, before, item.before);
            else {
              const source = evidenceScope(before);
              if (source.phase !== "source" || source.taskId !== scope.taskId || source.goalRevision !== scope.goalRevision) throw unknownRef();
              baseline = { ...await this.material(source, item.before), codeSha: source.codeSha, deliveryRevision: null };
            }
            const beforeId = randomUUID();
            const beforeMaterial = await snapshot(baseline.name, baseline.bytes, beforeId);
            const after = await this.material(scope, item.after);
            const afterId = randomUUID();
            provenance[beforeId] = baseline.provenance;
            provenance[afterId] = after.provenance;
            evidence.push({ ...base, kind: item.kind, createdAt: after.createdAt,
              before: { title: item.before.title, evidenceId: beforeId, kind: item.before.kind, material: beforeMaterial,
                codeSha: baseline.codeSha, deliveryRevision: baseline.deliveryRevision },
              after: { title: item.after.title, evidenceId: afterId, kind: item.after.kind, material: await snapshot(after.name, after.bytes, afterId),
                codeSha: scope.codeSha, deliveryRevision: scope.deliveryRevision } });
            break;
          }
        }
      }
      await this.requireIntact({ taskId: scope.taskId, revision: scope.deliveryRevision, candidateSha: scope.codeSha, evidence });
      signal.throwIfAborted();
      return { evidence, provenance: structuredClone(provenance), discard };
    } catch (cause) {
      await discard();
      signal.throwIfAborted();
      if (cause instanceof AppError) throw cause;
      throw unavailable();
    }
  }

  private publishedBytes(version: PublishedVersion, evidenceId: string, material: DeliveryMaterial) {
    return this.readFile([...evidenceDir(version.taskId, version.revision), id(evidenceId)], material);
  }

  /** Recheck registered bytes at decision/application/completion. Runtime separately
   * rechecks latest required checks, actual Git identity, and live preview. */
  async requireIntact(version: PublishedVersion) {
    for (const item of values(version)) await this.publishedBytes(version, item.id, item.material);
  }

  /** Project local read-only availability flags; don't rewrite historical metadata. */
  async withAvailability(version: PublishedVersion) {
    const copy = structuredClone(version.evidence);
    for (const item of values({ ...version, evidence: copy })) {
      item.material.available = await this.publishedBytes(version, item.id, item.material).then(() => true, () => false);
    }
    return copy;
  }

  /** Routes must load the addressed published version from the current project's Store first. */
  async read(version: PublishedVersion, evidenceId: string, download = false) {
    const item = values(version).find(item => item.id === evidenceId);
    if (!item) throw unknownRef();
    const bytes = await this.publishedBytes(version, evidenceId, item.material);
    const { name } = item.material;
    const { view, mimeType } = materialView(name, bytes);
    const attachment = download || view === "download";
    const filename = encodeURIComponent(Buffer.from(name).toString("utf8")).replace(/['()*]/g, value => `%${value.charCodeAt(0).toString(16).toUpperCase()}`);
    return { bytes, headers: {
      "content-type": attachment ? "application/octet-stream" : mimeType,
      "content-disposition": `${attachment ? "attachment" : "inline"}; filename*=UTF-8''${filename}`,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "cache-control": "private, no-store",
    } };
  }
}

function checkResult(check: DeliveryEvidenceCheck, output: string) {
  return { checkRef: check.id, command: check.command.slice(0, maxCommand), exitCode: check.exitCode,
    output: output.slice(-maxOutput), truncated: check.outputTruncated === true || output.length > maxOutput || check.command.length > maxCommand };
}
