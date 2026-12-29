import type { OutgoingMaterial } from "../shared/contracts.js";
import type { DeliveryEvidence, DeliveryVersion } from "../shared/delivery.js";
import type { DeliveryEvidenceFiles } from "./delivery-evidence.js";
import { AppError, type Store } from "./store.js";

export type OutgoingReview = Extract<OutgoingMaterial, { source: "review" }>;
export type ReviewReference = Pick<OutgoingReview, "taskId" | "revision" | "evidenceId">;

const reviewScopeError = () => new AppError(404, "OUTGOING_REVIEW_NOT_FOUND", "找不到该会话可分享的指定验收版本");
const reviewItemError = () => new AppError(404, "OUTGOING_EVIDENCE_NOT_FOUND", "找不到该版本可分享的指定证据");

const shareableKind = (kind: DeliveryEvidence["kind"]) => kind === "screenshot" || kind === "document" || kind === "video";
const shareableMaterial = (kind: DeliveryEvidence["kind"] | undefined, view: OutgoingReview["material"]["view"]) =>
  kind === undefined || kind === "file" ? view === "image" || view === "video" || view === "document" : shareableKind(kind);

function exactVersion(store: Store, taskId: string, revision: number) {
  const version = store.deliveryVersion(taskId, revision);
  if (version.taskId !== taskId || version.revision !== revision) throw reviewScopeError();
  return version;
}

/** Only the public IDs are locators. Never include checks, decision controls, URLs or provenance. */
function reviewMaterials(version: DeliveryVersion) {
  return version.evidence.flatMap((item): (Pick<OutgoingReview, "evidenceId" | "material" | "side" | "baselineRevision"> & { title: string })[] => {
    if (item.kind === "comparison") {
      return (["before", "after"] as const).flatMap(side => {
        const value = item[side];
        // Legacy comparisons lack a kind. Only reuse those whose stored view
        // establishes that the material is an image, video or readable report.
        if (!shareableMaterial(value.kind, value.material.view)) return [];
        return [{ evidenceId: value.evidenceId, material: value.material, title: value.title, side,
          ...(side === "before" && { baselineRevision: value.deliveryRevision }) }];
      });
    }
    return "material" in item && shareableMaterial(item.kind, item.material.view)
      ? [{ evidenceId: item.id, material: item.material, title: item.title }] : [];
  });
}

function ownedTask(store: Store, sessionId: string, taskId: string) {
  const session = store.session(sessionId);
  if (session.target !== "main") throw reviewScopeError();
  let task: ReturnType<Store["task"]>;
  try { task = store.task(taskId); }
  catch (error) {
    if (error instanceof AppError && error.code === "TASK_NOT_FOUND") throw reviewScopeError();
    throw error;
  }
  if (task.originMainSessionId !== sessionId) throw reviewScopeError();
  return task;
}

export function shareableReview(store: Store, sessionId: string, taskId: string, revision?: number) {
  const task = ownedTask(store, sessionId, taskId);
  const selected = revision ?? store.deliveryList(taskId).versions[0]?.revision;
  if (selected === undefined) return null;
  const version = exactVersion(store, taskId, selected);
  return { taskId, taskTitle: task.title, revision: version.revision,
    materials: reviewMaterials(version).map(({ material, ...item }) => ({ ...item, name: material.name, view: material.view })) };
}

function resolveReview(store: Store, sessionId: string, ref: ReviewReference) {
  const task = ownedTask(store, sessionId, ref.taskId);
  const version = exactVersion(store, task.id, ref.revision);
  const item = reviewMaterials(version).find(item => item.evidenceId === ref.evidenceId);
  if (!item) throw reviewItemError();
  const { title: _, ...descriptor } = item;
  const outgoing: OutgoingReview = { source: "review", taskId: task.id, taskTitle: task.title,
    revision: version.revision, ...descriptor };
  return { version, outgoing };
}

export function assertOutgoingReview(store: Store, sessionId: string, saved: OutgoingReview) {
  const { version, outgoing } = resolveReview(store, sessionId, saved);
  if (outgoing.material.digest !== saved.material.digest || outgoing.material.size !== saved.material.size ||
      outgoing.material.name !== saved.material.name || outgoing.material.view !== saved.material.view ||
      outgoing.material.mimeType !== saved.material.mimeType || outgoing.side !== saved.side ||
      outgoing.baselineRevision !== saved.baselineRevision) throw reviewItemError();
  return version;
}

export async function prepareOutgoingReview(store: Store, files: DeliveryEvidenceFiles, sessionId: string, ref: ReviewReference) {
  const { version, outgoing } = resolveReview(store, sessionId, ref);
  await files.read(version, ref.evidenceId);
  assertOutgoingReview(store, sessionId, outgoing);
  return { ...outgoing, material: { ...outgoing.material, available: true } };
}
