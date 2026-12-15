import type { BrowserStep, Execution, Task } from "../shared/contracts.js";
import type { DeliveryEvidence, DeliveryVerification } from "../shared/delivery.js";
import type { DeliveryEvidenceCheck, DeliveryEvidenceFiles, DeliveryEvidenceScope, DeliveryEvidenceTarget,
  FrozenEvidenceSource, RegisteredDeliveryMaterial } from "./delivery-evidence.js";
import type { CommandRunner } from "./engineering.js";
import type { PreviewIdentity, PreviewLocation, Previews } from "./preview.js";
import { AppError, errorText, newId, now } from "./store.js";

const maxOutput = 32_000;

/** Resolved by Runtime, never directly from tool input. All actors and I/O are
 * bound to this exact phase and cwd. The caller holds its activity/Worker gate. */
export interface DeliveryVerificationContext<S extends DeliveryEvidenceScope = DeliveryEvidenceScope> {
  readonly scope: Readonly<S>;
  readonly cwd: string;
  readonly signal: AbortSignal;
  readonly actor?: Pick<Execution, "id" | "sessionId" | "role" | "model">;
  /** Throw unless cwd is still the pinned clean worktree at scope.codeSha AND
   * Task/goal/control revision/phase/operation are still current. Source
   * checkpoint and stricter repository/branch checks belong to the caller. */
  guard(): Promise<void>;
}

export interface DeliveryVerificationStore {
  /** Synchronous, revision-checked writes. Bind these to the captured control
   * revision, not one obtained after the command/verification returns. */
  writeCheck(check: DeliveryEvidenceCheck): DeliveryEvidenceCheck;
  writeMaterial(record: RegisteredDeliveryMaterial): void;
}

/** One synchronous snapshot, with immutable checks oldest-first in Store order
 * (including failures), and only server-frozen evidence and its provenance. */
export interface DeliveryVerificationSnapshot {
  checks: readonly DeliveryEvidenceCheck[];
  evidence: readonly DeliveryEvidence[];
  provenance: Readonly<Record<string, FrozenEvidenceSource>>;
}

export function matchesDeliveryScope(scope: Readonly<DeliveryEvidenceScope>, record: {
  taskId: string; goalRevision: number; codeSha: string; phase?: string;
  candidateId?: string | null; deliveryRevision?: number | null;
}) {
  return record.taskId === scope.taskId && record.goalRevision === scope.goalRevision && record.codeSha === scope.codeSha &&
    record.phase === scope.phase && (record.candidateId ?? null) === scope.candidateId &&
    (record.deliveryRevision ?? null) === scope.deliveryRevision;
}

function checkScope(scope: Readonly<DeliveryEvidenceScope>) {
  const { taskId, goalRevision, codeSha, phase, candidateId, deliveryRevision } = scope;
  return { taskId, goalRevision, codeSha, phase, candidateId: candidateId ?? undefined, deliveryRevision: deliveryRevision ?? undefined };
}

function previewLocation(scope: Readonly<DeliveryEvidenceScope>, cwd: string): PreviewLocation {
  const { phase, goalRevision, codeSha, candidateId, deliveryRevision } = scope;
  const base = { cwd, goalRevision, codeSha };
  return phase === "source" ? { ...base, phase } : { ...base, phase, candidateId, deliveryRevision };
}

const stalePreview = () => new AppError(409, "PREVIEW_STALE", "当前阶段没有匹配的运行实例，请重新启动并进行浏览器检查");
const changed = () => new AppError(409, "DELIVERY_CHANGED", "正式检查或证据在核对期间改变，请重新核对");

function validBrowserReport(report: DeliveryEvidenceCheck["browserReport"]) {
  return !!report?.results.length && report.results.every(result => result.trim().length > 0) &&
    Number.isSafeInteger(report.screenshot.size) && report.screenshot.size > 0 && /^[a-f0-9]{64}$/.test(report.screenshot.digest);
}

function hasMaterial(scope: Readonly<DeliveryEvidenceTarget>, snapshot: DeliveryVerificationSnapshot) {
  return snapshot.evidence.some(item => {
    if (item.phase !== scope.phase) return false;
    const ref = snapshot.provenance[item.kind === "comparison" ? item.after.evidenceId : item.id];
    if (!ref || !("scope" in ref) || !matchesDeliveryScope(scope, ref.scope)) return false;
    if (item.kind === "command" || item.kind === "test") {
      return "checkRef" in ref && ref.checkRef === item.check.checkRef && snapshot.checks.some(check =>
        matchesDeliveryScope(scope, check) && check.id === ref.checkRef && (check.kind === "test" || check.kind === "spec") &&
        check.exitCode === 0 && !!check.command.trim());
    }
    if (item.kind === "file" || item.kind === "document" || item.kind === "video" || item.kind === "comparison") {
      const material = item.kind === "comparison" ? item.after.material : item.material;
      if (!("materialRef" in ref) || !material.available) return false;
      if (ref.source.kind === "tracked") return true;
      const checkRef = ref.source.checkRef;
      return snapshot.checks.some(check => check.id === checkRef && matchesDeliveryScope(scope, check) &&
        (check.kind === "test" || check.kind === "spec") && check.exitCode === 0);
    }
    return false;
  });
}

type MaterialsReady = { ready: true; kind: "materials"; checks: [string] };
type WebReady = { ready: true; kind: "web"; checks: [string, string]; instanceId: string };
type VerificationProjection =
  | { ready: false; missing: "test" | "browser" | "preview" | "materials" | "evidence"; reason: string }
  | MaterialsReady | WebReady;
export type PassedDeliveryVerification = MaterialsReady | (WebReady & { url: string });

/** Advisory only. In-memory readiness and recorded availability flags are not
 * authority for a decision. Use requirePassed at the actual operation boundary. */
export function projectDeliveryVerification(scope: Readonly<DeliveryEvidenceTarget>, verification: DeliveryVerification | undefined,
  snapshot: DeliveryVerificationSnapshot, preview?: PreviewIdentity & { ready: boolean }): VerificationProjection {
  const latest = (kind: "test" | "browser") => snapshot.checks.findLast(check => check.kind === kind && matchesDeliveryScope(scope, check));
  const test = latest("test");
  if (test?.exitCode !== 0) return { ready: false, missing: "test", reason: "缺少本阶段最新通过的正式测试" };
  if (verification === "non_application") return hasMaterial(scope, snapshot)
    ? { ready: true, kind: "materials", checks: [test.id] }
    : { ready: false, missing: "materials", reason: "缺少本阶段可打开的实际文件或可查验的命令结果" };
  // Choose latest across ALL instances of this phase before consulting the
  // current instance. A failed newer run cannot be hidden by an old success.
  const browser = latest("browser");
  if (browser?.exitCode !== 0 || !browser.instanceId || !validBrowserReport(browser.browserReport))
    return { ready: false, missing: "browser", reason: "缺少本阶段最新通过的浏览器行为检查" };
  if (!preview?.ready || !matchesDeliveryScope(scope, preview) || preview.instanceId !== browser.instanceId)
    return { ready: false, missing: "preview", reason: "对应的运行实例不可用，须重新启动并验证此版本" };
  if (scope.phase === "candidate" && !snapshot.evidence.some(item => {
    if (item.phase !== scope.phase) return false;
    const ref = snapshot.provenance[item.kind === "comparison" ? item.after.evidenceId : item.id];
    return !!ref && "scope" in ref && matchesDeliveryScope(scope, ref.scope);
  })) return { ready: false, missing: "evidence", reason: "缺少本阶段的真实交付证据" };
  return { ready: true, kind: "web", checks: [test.id, browser.id], instanceId: preview.instanceId };
}

function requireReady(projection: VerificationProjection) {
  if (!projection.ready) throw new AppError(409, "DELIVERY_NOT_READY", projection.reason);
  return projection;
}

export class DeliveryVerifier {
  constructor(private readonly runner: Pick<CommandRunner, "run">,
    private readonly previews: Pick<Previews, "get" | "start" | "stop" | "verify" | "reachable">,
    private readonly files: Pick<DeliveryEvidenceFiles, "prepareCommandOutput" | "registerCommandOutput" | "requireIntact">) {}

  async runCheck(context: DeliveryVerificationContext, input: {
    name: string; command: string; timeoutMs?: number;
    /** Relative paths created by the command under PIDONE_DELIVERY_OUTPUT_DIR. */
    outputs?: readonly string[];
  }, store: DeliveryVerificationStore) {
    const { scope, cwd, signal, actor } = context;
    const id = newId("check");
    await this.guard(context);
    const outputs = input.outputs ?? [];
    if (outputs.length && scope.phase === "source")
      throw new AppError(400, "DELIVERY_OUTPUT_PHASE", "仅候选或正式合入后的检查可登记命令产物");
    const receipt = outputs.length && scope.phase !== "source" ? await this.files.prepareCommandOutput(scope, id) : undefined;
    if (receipt) await this.guard(context);
    const result = await this.runner.run(scope.taskId, cwd, input.command, { signal, actor, timeoutMs: input.timeoutMs,
      ...(receipt && { env: { PIDONE_DELIVERY_OUTPUT_DIR: receipt.directory } }),
    });
    await this.guard(context);
    signal.throwIfAborted();
    const check = store.writeCheck({ ...checkScope(scope), id, name: input.name, kind: "test", command: result.command,
      exitCode: result.exitCode, output: result.output.slice(-maxOutput), createdAt: now(),
      outputTruncated: result.truncated === true || result.output.length > maxOutput });
    // The command result is authoritative on its own. Optional artifact
    // registration cannot change its exit status or publish a delivery batch.
    const materials: RegisteredDeliveryMaterial[] = [];
    if (receipt && check.exitCode === 0) for (const path of new Set(outputs)) {
      await this.guard(context);
      const registration = await this.files.registerCommandOutput(receipt, path, signal);
      try {
        await this.guard(context);
        signal.throwIfAborted();
        store.writeMaterial(registration.record);
        materials.push(registration.record);
      } catch (error) {
        await registration.discard().catch(() => {});
        throw error;
      }
    }
    return { check, materials };
  }

  async startPreview(context: DeliveryVerificationContext, task: Task, command: string,
    options?: Parameters<Previews["start"]>[4]) {
    const { scope, cwd, signal } = context;
    if (task.id !== scope.taskId || task.goalRevision !== scope.goalRevision) throw stalePreview();
    await this.guard(context);
    const location = previewLocation(scope, cwd);
    const started = options ? await this.previews.start(task, command, location, signal, options)
      : await this.previews.start(task, command, location, signal);
    try {
      const reachable = await this.previews.reachable(scope.taskId, started.instanceId, signal);
      await this.guard(context);
      signal.throwIfAborted();
      if (!reachable || !matchesDeliveryScope(scope, reachable) || reachable.instanceId !== started.instanceId ||
        !matchesDeliveryScope(scope, started) || !this.currentInstance(scope, started.instanceId)) throw stalePreview();
      return started;
    } catch (error) {
      await this.previews.stop(scope.taskId, started.instanceId);
      throw error;
    }
  }

  async browserCheck(context: DeliveryVerificationContext, input: {
    name: string; steps: BrowserStep[]; instanceId: string;
  }, store: Pick<DeliveryVerificationStore, "writeCheck">) {
    const { scope, signal } = context;
    const { instanceId, steps, name } = input;
    const id = newId("browser");
    await this.guard(context);
    if (!this.currentInstance(scope, instanceId)) throw stalePreview();
    // Pin the instance throughout. `verify` performs real browser assertions
    // and computes the screenshot receipt at capture time, not from Check JSON.
    let report: Awaited<ReturnType<Previews["verify"]>> | undefined;
    let output: string;
    try {
      report = await this.previews.verify(scope.taskId, steps, id, signal, instanceId);
      output = report.results.join("\n");
    } catch (error) {
      if (error instanceof AppError && error.status === 400) throw error;
      output = errorText(error);
    }
    await this.guard(context);
    signal.throwIfAborted();
    if (!this.currentInstance(scope, instanceId) || (report &&
      (report.instanceId !== instanceId || !matchesDeliveryScope(scope, report)))) throw stalePreview();
    const browserReport = report && { screenshot: report.screenshotReceipt, results: report.results };
    if (report && !validBrowserReport(browserReport)) throw stalePreview();
    return store.writeCheck({ ...checkScope(scope), id, name, kind: "browser", instanceId,
      command: JSON.stringify(steps), exitCode: report ? 0 : 1, output: output.slice(-maxOutput),
      outputTruncated: output.length > maxOutput, browserReport, createdAt: now() });
  }

  private currentInstance(scope: Readonly<DeliveryEvidenceScope>, instanceId: string) {
    const entry = this.previews.get(scope.taskId);
    return entry?.ready && entry.instanceId === instanceId && matchesDeliveryScope(scope, entry) ? entry : undefined;
  }

  private async guard(context: DeliveryVerificationContext) {
    context.signal.throwIfAborted();
    await context.guard();
    context.signal.throwIfAborted();
  }

  /** Inspect freshly verified facts without committing a transition. */
  requirePassed(context: DeliveryVerificationContext<DeliveryEvidenceTarget>, verification: DeliveryVerification | undefined,
    read: () => DeliveryVerificationSnapshot): Promise<PassedDeliveryVerification> {
    return this.withPassed(context, verification, read, proof => proof);
  }

  /** Use for submission, approval, pre-application (before the intentional
   * preview stop), and completion. For a state transition, capture Store's
   * deliveryObservation before asynchronous work and use it in the synchronous
   * revision-checked `commit`. `read` must always return fresh records. */
  async withPassed<T>(context: DeliveryVerificationContext<DeliveryEvidenceTarget>, verification: DeliveryVerification | undefined,
    read: () => DeliveryVerificationSnapshot, commit: (proof: PassedDeliveryVerification) => T): Promise<T> {
    const { scope, signal } = context;
    await this.guard(context);
    const initial = read();
    const before = requireReady(projectDeliveryVerification(scope, verification, initial, this.previews.get(scope.taskId)));
    const evidenceIds = initial.evidence.map(item => item.id);
    await this.files.requireIntact({ taskId: scope.taskId, revision: scope.deliveryRevision, candidateSha: scope.codeSha, evidence: [...initial.evidence] });
    signal.throwIfAborted();
    const run = before.kind === "web" ? await this.previews.reachable(scope.taskId, before.instanceId, signal) : undefined;
    await this.guard(context);
    signal.throwIfAborted();
    const snapshot = read();
    const latest = requireReady(projectDeliveryVerification(scope, verification, snapshot, this.previews.get(scope.taskId)));
    if (latest.kind !== before.kind || latest.checks.some((id, index) => id !== before.checks[index]) ||
        snapshot.evidence.length !== evidenceIds.length || snapshot.evidence.some((item, index) => item.id !== evidenceIds[index])) throw changed();
    if (latest.kind === "materials") return commit(latest);
    if (!run || run.instanceId !== latest.instanceId || !matchesDeliveryScope(scope, run) || !this.currentInstance(scope, run.instanceId))
      throw new AppError(409, "DELIVERY_NOT_READY", "运行入口不可达，须重新启动并验证此版本");
    return commit({ ...latest, url: run.url });
  }
}
