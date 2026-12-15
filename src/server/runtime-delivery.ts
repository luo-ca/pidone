import { lstat, realpath } from "node:fs/promises";
import type { Task } from "../shared/contracts.js";
import type { DeliveryVersion } from "../shared/delivery.js";
import { DeliveryEvidenceFiles, type DeliveryEvidenceTarget } from "./delivery-evidence.js";
import { deliveryGitIdentity, type VerificationRecord } from "./delivery-store.js";
import { DeliveryVerifier, matchesDeliveryScope, type DeliveryVerificationSnapshot } from "./delivery-verification.js";
import type { Engineering, CommandRunner } from "./engineering.js";
import type { Previews } from "./preview.js";
import { samePath } from "./project-registry.js";
import { verifyProjectRepository } from "./repository.js";
import { AppError, type Store } from "./store.js";

export const deliveryChanged = (message = "交付操作或版本已改变，请刷新后重试") => new AppError(409, "DELIVERY_CHANGED", message);
export const notReady = (message = "缺少当前版本的正式验证或交付材料") => new AppError(409, "DELIVERY_NOT_READY", message);
export const reviewBusy = () => new AppError(409, "DELIVERY_BUSY", "此版本仍有正在处理的操作或未回答的问题");
export const isDeliveryDrift = (error: unknown) => error instanceof AppError && [
  "TARGET_CHANGED", "TASK_SOURCE_CHANGED", "STALE_GOAL", "DELIVERY_WORKSPACE_CHANGED", "DELIVERY_WORKSPACE_DIRTY", "PROJECT_ROOT", "GIT_FAILED", "GIT_IN_PROGRESS",
].includes(error.code);

export function deliveryTarget(record: VerificationRecord, phase: DeliveryEvidenceTarget["phase"]): DeliveryEvidenceTarget {
  const { taskId, goalRevision, mergeSha } = deliveryGitIdentity(record);
  const codeSha = phase === "candidate" ? record.prepared && mergeSha : record.version?.application?.status === "applied"
    ? record.version.application.mergeSha : undefined;
  if (!codeSha || phase === "integrated" && !record.version?.synchronization) throw notReady("尚未同步正式合入版本");
  return { taskId, goalRevision, codeSha, phase, candidateId: record.candidateId, deliveryRevision: record.revision };
}

export class RuntimeDelivery {
  readonly files: DeliveryEvidenceFiles;
  readonly verifier: DeliveryVerifier;
  constructor(dataDir: string, readonly store: Store, readonly engineering: Engineering,
    runner: CommandRunner, readonly previews: Previews) {
    this.files = new DeliveryEvidenceFiles(dataDir, {
      check: (taskId, id) => store.deliveryCheck(taskId, id),
      material: (scope, id) => store.deliveryMaterial(scope, id),
      reachable: (taskId, id, signal) => previews.reachable(taskId, id, signal),
    });
    this.verifier = new DeliveryVerifier(runner, previews, this.files);
  }

  snapshot(scope: DeliveryEvidenceTarget): DeliveryVerificationSnapshot {
    const record = this.store.verificationRecord(scope.taskId, scope.deliveryRevision);
    const checks = this.store.checks(scope.taskId).filter(check => matchesDeliveryScope(scope, check))
      .map(check => this.store.deliveryCheck(scope.taskId, check.id)!);
    return { checks, evidence: record?.version?.evidence ?? [], provenance: record?.provenance ?? {} };
  }

  writer(controlRevision: number) {
    return {
      writeCheck: (check: Parameters<Store["check"]>[0]) => this.store.check(check, controlRevision),
      writeMaterial: (material: Parameters<Store["registerDeliveryMaterial"]>[0]) => this.store.registerDeliveryMaterial(material, controlRevision),
    };
  }

  async integratedWorkspace(task: Task, record: VerificationRecord, signal: AbortSignal) {
    const identity = deliveryGitIdentity(record);
    const scope = deliveryTarget(record, "integrated");
    const cwd = task.worktree;
    if (!cwd || task.mergeSha !== scope.codeSha || identity.sourceWorktree !== cwd ||
        identity.baseBranch !== task.baseBranch || task.goalRevision !== scope.goalRevision) throw deliveryChanged();
    let project;
    if (record.legacy) project = (await this.engineering.verifyLegacyApplication(task, record.legacy, signal)).project;
    else {
      const observation = await this.engineering.inspectPreparedApplication(record.prepared, signal, "applied");
      if (observation.status !== "applied" || observation.mergeSha !== scope.codeSha)
        throw notReady("无法核实目标分支仍包含已应用的交付版本");
      project = await verifyProjectRepository(identity.repository.root,
        (path, args, sig, env, allowed) => this.engineering.git(task.id, path, args, sig, env, allowed), signal);
    }
    const git = (args: string[]) => this.engineering.git(task.id, cwd, args, signal,
      { GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" });
    const [root, common, gitDir] = (await git(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir", "--absolute-git-dir"])).split(/\r?\n/);
    if (!root || !common || !gitDir || !samePath(await realpath(root), cwd) ||
        !samePath(await realpath(common), identity.repository.commonDir)) throw deliveryChanged("同步工作区仓库身份已改变");
    const identities = await Promise.all([cwd, gitDir].map(async path => {
      const entry = await lstat(path, { bigint: true });
      if (!entry.isDirectory()) throw deliveryChanged("同步工作区目录身份已改变");
      return `${entry.dev}:${entry.ino}:${entry.birthtimeNs}`;
    }));
    if (identities.join(";") !== identity.sourceFingerprint ||
        (await git(["ls-files", "-v", "-z"])).split("\0").some(entry => /^[a-zS] /.test(entry)) ||
        await git(["-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignore-submodules=none"]) ||
        await this.engineering.taskTip(task, signal) !== scope.codeSha) throw deliveryChanged("同步工作区有未验证的内容或不在正式合入版本");
    return { project, worktree: cwd };
  }

  async versionWithAvailability(version: DeliveryVersion, signal: AbortSignal): Promise<DeliveryVersion> {
    const evidence = await this.files.withAvailability(version);
    const entry = this.previews.get(version.taskId);
    const run = entry?.ready && entry.deliveryRevision === version.revision && entry.goalRevision === version.goalRevision &&
      entry.codeSha === version.candidateSha ? await this.previews.reachable(version.taskId, entry.instanceId, signal) : undefined;
    for (const item of evidence) if (item.kind === "run") {
      item.url = run?.phase === item.phase && run.instanceId === item.instanceId ? run.url : null;
    }
    return { ...version, evidence };
  }
}
