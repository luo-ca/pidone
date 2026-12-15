import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError, type Store } from "./store.js";

const lifetimeMs = 5 * 60_000;

interface ReviewIdentity {
  goalRevision: number;
  controlRevision: number;
  candidateId: string;
  candidateSha: string;
}

export interface DeliveryDecisionScope extends ReviewIdentity {
  projectId: string;
  runtimeId: string;
  taskId: string;
  revision: number;
}

/** Only a live, undecided human review can issue or use a workbench credential.
 * This does not authorize a Git write or replace Runtime's final transactional checks. */
export function currentDeliveryReview(store: Store, taskId: string, revision: number): ReviewIdentity | null {
  const task = store.task(taskId);
  if (task.deletedAt || task.status !== "pending_review" || task.deliveryPolicy?.approval !== "human") return null;
  const record = store.deliveryRecord(taskId, revision);
  const version = record?.version;
  if (!record?.current || !version || version.taskId !== taskId || version.revision !== revision ||
      version.goalRevision !== task.goalRevision || version.phase !== "pending_review" ||
      record.prepared.integration.goalRevision !== task.goalRevision ||
      record.prepared.integration.candidate.mergeSha !== version.candidateSha ||
      record.prepared.sourceWorktree !== task.worktree || record.prepared.baseBranch !== task.baseBranch ||
      version.decision || version.invalidation || version.application) return null;
  return {
    goalRevision: task.goalRevision,
    controlRevision: store.deliveryControlRevision(taskId),
    candidateId: record.candidateId,
    candidateSha: version.candidateSha,
  };
}

/** No persistent state, URL secrets or replay ledger. The clock and key belong
 * to this process; a restarted project also changes the lease's runtime ID. */
export class DeliveryDecisionCredentials {
  private readonly key = randomBytes(32);

  private signature(scope: DeliveryDecisionScope, expires: number) {
    return createHmac("sha256", this.key).update(JSON.stringify([
      scope.projectId, scope.runtimeId, scope.taskId, scope.revision,
      scope.goalRevision, scope.controlRevision, scope.candidateId, scope.candidateSha, expires,
    ])).digest();
  }

  issue(scope: DeliveryDecisionScope): string {
    const expires = Math.ceil(performance.now() + lifetimeMs);
    return `${expires}.${this.signature(scope, expires).toString("hex")}`;
  }

  /** Call again immediately before the synchronous decision CAS, with fresh state. */
  require(token: string, scope: DeliveryDecisionScope | null): void {
    const format = /^([1-9][0-9]{0,15})\.([a-f0-9]{64})$/.exec(token);
    const expires = Number(format?.[1]);
    if (!scope || !format || !Number.isSafeInteger(expires) || expires <= performance.now() ||
        !timingSafeEqual(Buffer.from(format[2]!, "hex"), this.signature(scope, expires))) {
      throw new AppError(409, "DELIVERY_CHANGED", "验收凭据已失效，请重新读取所选版本");
    }
  }
}
