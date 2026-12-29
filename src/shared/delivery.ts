import { z } from "zod";

export const deliveryApprovalSchema = z.enum(["auto", "human"]);
export const defaultDeliveryPolicy = Object.freeze({ evidenceRequired: true, approval: "auto" } as const);
export const deliveryPolicySchema = z.strictObject({
  evidenceRequired: z.literal(true),
  approval: deliveryApprovalSchema,
}).default(defaultDeliveryPolicy);
export type DeliveryPolicy = z.output<typeof deliveryPolicySchema>;

export const deliveryVerificationSchema = z.enum(["web", "non_application"]).default("web");
export type DeliveryVerification = z.output<typeof deliveryVerificationSchema>;
export const deliveryCheckPhaseSchema = z.enum(["source", "candidate", "integrated"]);
export type DeliveryCheckPhase = z.output<typeof deliveryCheckPhaseSchema>;

const objectId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const deliveryRevisionSchema = z.number().int().positive();
export const deliveryVersionParamsSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9-]{1,128}$/),
  revision: z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(deliveryRevisionSchema),
});
export const deliveryEvidenceParamsSchema = deliveryVersionParamsSchema.extend({ evidenceId: objectId });

const title = z.string().trim().min(1).max(200);
const description = z.string().trim().min(1).max(2000);
const evidenceCopy = { title, description };
const materialKind = z.enum(["file", "document", "video"]);
const imageRefSchema = z.strictObject({ kind: z.literal("screenshot"), checkRef: objectId });
const fileRefSchema = z.strictObject({ kind: materialKind, materialRef: objectId });
const comparableRefSchema = z.discriminatedUnion("kind", [
  imageRefSchema.extend({ title }),
  fileRefSchema.extend({ title }),
]);

/**
 * Source requests only. Runtime resolves each opaque ID against registered checks,
 * runtime instances and frozen material registrations. The `before` reference in a
 * comparison can resolve to a labeled baseline, never to this version's passing result.
 */
export const deliveryEvidenceInputSchema = z.discriminatedUnion("kind", [
  imageRefSchema.extend(evidenceCopy),
  fileRefSchema.extend(evidenceCopy),
  z.strictObject({ kind: z.enum(["command", "test"]), ...evidenceCopy, checkRef: objectId }),
  z.strictObject({ kind: z.literal("run"), ...evidenceCopy, instanceId: objectId, checkRef: objectId }),
  z.strictObject({
    kind: z.literal("comparison"), ...evidenceCopy,
    before: comparableRefSchema,
    after: comparableRefSchema,
  }),
]);
export type DeliveryEvidenceInput = z.input<typeof deliveryEvidenceInputSchema>;
type ComparableEvidenceKind = z.output<typeof comparableRefSchema>["kind"];

export const submitDeliveryInputSchema = z.strictObject({
  summary: z.string().trim().min(1).max(5000),
  usage: description,
  limitations: z.array(description).max(20),
  unverified: z.array(description).max(20),
  evidence: z.array(deliveryEvidenceInputSchema).min(1).max(50),
});
export type SubmitDeliveryInput = z.output<typeof submitDeliveryInputSchema>;

/** Public material metadata. Fetch bytes by evidence ID, never by a provided path. */
export interface DeliveryMaterial {
  name: string;
  mimeType: string;
  size: number;
  digest: string;
  available: boolean;
  view: "image" | "document" | "video" | "download";
}
export interface DeliveryCheckResult {
  checkRef: string;
  command: string;
  exitCode: number;
  output: string;
  truncated: boolean;
}
export interface DeliveryComparisonSide {
  /** An independently addressable frozen item in the selected version, including for a baseline. */
  evidenceId: string;
  /** Older comparisons did not record the source kind. */
  kind?: ComparableEvidenceKind;
  title: string;
  codeSha: string;
  deliveryRevision: number | null;
  material: DeliveryMaterial;
}
interface DeliveryEvidenceBase {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  phase: DeliveryCheckPhase;
}
export type DeliveryEvidence = DeliveryEvidenceBase & (
  | { kind: "screenshot"; material: DeliveryMaterial; checkRef: string }
  | { kind: z.output<typeof materialKind>; material: DeliveryMaterial }
  | { kind: "command" | "test"; check: DeliveryCheckResult }
  | { kind: "run"; instanceId: string; check: DeliveryCheckResult; url: string | null; verifiedAt: string }
  | { kind: "comparison"; before: DeliveryComparisonSide; after: DeliveryComparisonSide }
);

export type DeliveryDecision =
  | { kind: "approved"; source: "policy" | "workbench"; decidedAt: string }
  | { kind: "changes_requested"; source: "workbench" | "task_chat"; decidedAt: string; feedback: string }
  | null;
export type DeliveryPhase =
  | "pending_review" | "authorized" | "applying" | "syncing" | "verifying"
  | "changes_requested" | "invalidated" | "blocked" | "completed";

export interface DeliverySummary {
  revision: number;
  summary: string;
  evidenceCount: number;
  submittedAt: string;
  phase: DeliveryPhase;
}
export interface ReviewAttention {
  taskId: string;
  taskTitle: string;
  revision: number;
  summary: string;
  evidenceCount: number;
  keyEvidence: { id: string; kind: DeliveryEvidence["kind"]; title: string }[];
}
export interface DeliveryVersion extends DeliverySummary {
  taskId: string;
  goalRevision: number;
  /** Exact version inspected. For a legacy recovery this is the historical
   * integrated SHA, not a candidate or a basis for an approval. */
  candidateSha: string;
  legacyRecovery?: true;
  verification: DeliveryVerification;
  usage: string;
  limitations: string[];
  unverified: string[];
  evidence: DeliveryEvidence[];
  decision: DeliveryDecision;
  invalidation: { reason: string; at: string } | null;
  application:
    | { status: "applied"; mergeSha: string; appliedAt: string | null }
    | { status: "unknown"; reason: string }
    | null;
  synchronization: { syncedAt: string } | null;
  blockedReason: string | null;
  attentionMessageId: string | null;
  completedAt: string | null;
}
/** GET /tasks/:id/deliveries. Older results may have no persisted version. */
export interface DeliveryList {
  currentRevision: number | null;
  versions: DeliverySummary[];
}
/**
 * GET /tasks/:id/deliveries/:revision. Never embed review controls or their credentials
 * in public versions, events or chat. Material bytes are fetched separately via
 * GET /tasks/:id/deliveries/:revision/evidence/:evidenceId.
 */
export interface DeliveryDetail {
  version: DeliveryVersion;
  current: boolean;
  review: {
    canApprove: boolean;
    canRequestChanges: boolean;
    canRequest: boolean;
    blockedReason: string | null;
    decisionToken: string | null;
  } | null;
}

const decisionToken = z.string().min(1).max(1024).regex(/^[A-Za-z0-9._~-]+$/);
/** POST /tasks/:id/deliveries/:revision/decision. The server validates the token and selected version. */
export const deliveryDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("approve"), decisionToken }),
  z.strictObject({ decision: z.literal("request_changes"), decisionToken, feedback: z.string().trim().min(1).max(50_000) }),
]);
export type DeliveryDecisionInput = z.output<typeof deliveryDecisionInputSchema>;

/** POST /tasks/:id/deliveries/:revision/request. These one-off TaskLead requests never authorize delivery. */
export const deliveryRequestInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("run") }),
  z.strictObject({ kind: z.literal("message"), content: z.string().trim().min(1).max(50_000) }),
]);
export type DeliveryRequestInput = z.output<typeof deliveryRequestInputSchema>;
export interface DeliveryOperationAccepted { accepted: true; revision: number }

const deliveryResultFields = {
  summary: z.string(),
  commitSha: z.string(),
  mergeSha: z.string(),
  checks: z.array(z.string()),
  deliveredAt: z.string(),
};
const webResultFields = {
  ...deliveryResultFields,
  url: z.string().min(1),
  previewStatus: z.enum(["running", "stopped"]),
};
const legacyDeliverySchema = z.strictObject(webResultFields);
const webDeliverySchema = z.strictObject({
  ...webResultFields, kind: z.literal("web"), deliveryRevision: deliveryRevisionSchema,
});
const materialDeliverySchema = z.strictObject({
  ...deliveryResultFields, kind: z.literal("materials"), deliveryRevision: deliveryRevisionSchema,
});
/** Legacy completed results have no discriminator or delivery revision. Do not backfill either. */
export const deliverySchema = z.union([legacyDeliverySchema, webDeliverySchema, materialDeliverySchema]);
type LegacyDelivery = z.output<typeof legacyDeliverySchema> & { kind?: never; deliveryRevision?: never };
type MaterialDelivery = z.output<typeof materialDeliverySchema> & { url?: never; previewStatus?: never };
export type Delivery = LegacyDelivery | z.output<typeof webDeliverySchema> | MaterialDelivery;
