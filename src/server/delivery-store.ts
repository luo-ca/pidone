import type Database from "better-sqlite3";
import type { LegacyAppliedDelivery, PreparedDelivery } from "./engineering.js";
import type { DeliveryEvidenceScope, FrozenEvidenceSource, RegisteredDeliveryMaterial } from "./delivery-evidence.js";
import type { DeliveryEvidence, DeliverySummary, DeliveryVersion } from "../shared/delivery.js";
import { AppError } from "./store.js";

export type DeliveryEvidenceBatch = {
  evidence: DeliveryEvidence[];
  provenance: Record<string, FrozenEvidenceSource>;
};
export type DeliverySubmission = DeliveryEvidenceBatch & Pick<DeliveryVersion, "summary" | "usage" | "limitations" | "unverified">;
export type DeliveryReviewDecision =
  | { decision: "approve"; source: "workbench" }
  | { decision: "request_changes"; source: "workbench" | "task_chat"; feedback: string };
export interface DeliveryApplicationIntent {
  /** A private receipt for this write attempt, not a workbench credential. */
  id: string;
  startedAt: string;
  controlRevision: number;
  state: "pending" | "applied" | "not_applied";
  resolvedAt?: string;
}
/** Ticket captured before asynchronous verification. Changes on any new latest relevant check or append. */
export interface DeliveryObservation { evidenceCount: number; checkIds: Array<string | null> }
export const requiredDeliveryChecks = (verification: DeliveryVersion["verification"]) => verification === "web"
  ? ["test", "browser"] as const : ["test"] as const;
interface DeliveryRecordBase {
  revision: number;
  /** Also used as an opaque verification identity for legacy recovery, never as a candidate locator. */
  candidateId: string;
  current: boolean;
  provenance: Record<string, FrozenEvidenceSource>;
}
export interface DeliveryRecord extends DeliveryRecordBase {
  legacy?: never;
  prepared: PreparedDelivery;
  version: DeliveryVersion | null;
  applicationIntent: DeliveryApplicationIntent | null;
}
export interface LegacyDeliveryRecord extends DeliveryRecordBase {
  legacy: LegacyAppliedDelivery;
  prepared?: never;
  version: DeliveryVersion;
  applicationIntent: null;
}
export type VerificationRecord = DeliveryRecord | LegacyDeliveryRecord;
export const deliveryGitIdentity = (record: VerificationRecord) => record.legacy ?? {
  ...record.prepared, goalRevision: record.prepared.integration.goalRevision, mergeSha: record.prepared.integration.candidate.mergeSha,
};
type Row = { revision: number; candidateId: string; isCurrent: number; prepared: string; version: string | null; provenance: string; intents: string; legacyApplied: string | null };

export const deliveryConflict = (message: string, code = "DELIVERY_CHANGED") => new AppError(409, code, message);

/** Persistence primitives. All transitions are owned by Store's immediate transactions. */
export class DeliveryStore {
  constructor(private readonly db: Database.Database) {
    db.transaction(() => {
      const columns = (table: string) => new Set((db.pragma(`table_info(${table})`) as { name: string }[]).map(c => c.name));
      const task = columns("tasks"), message = columns("messages"), check = columns("checks");
      if (!task.has("deliveryPolicy")) db.exec("ALTER TABLE tasks ADD COLUMN deliveryPolicy TEXT");
      if (!task.has("verification")) db.exec("ALTER TABLE tasks ADD COLUMN verification TEXT");
      if (!task.has("deliveryControlRevision")) db.exec("ALTER TABLE tasks ADD COLUMN deliveryControlRevision INTEGER NOT NULL DEFAULT 0");
      if (!message.has("reviewAttention")) db.exec("ALTER TABLE messages ADD COLUMN reviewAttention TEXT");
      for (const name of ["phase", "candidateId", "instanceId", "browserReport", "outputTruncated"]) {
        if (!check.has(name)) db.exec(`ALTER TABLE checks ADD COLUMN ${name} ${name === "outputTruncated" ? "INTEGER" : "TEXT"}`);
      }
      if (!check.has("deliveryRevision")) db.exec("ALTER TABLE checks ADD COLUMN deliveryRevision INTEGER");
      db.exec(`CREATE TABLE IF NOT EXISTS task_deliveries (
        taskId TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL CHECK(revision > 0), candidateId TEXT NOT NULL UNIQUE,
        isCurrent INTEGER NOT NULL CHECK(isCurrent IN (0, 1)), prepared TEXT NOT NULL,
        version TEXT, provenance TEXT NOT NULL DEFAULT '{}', intents TEXT NOT NULL DEFAULT '[]',
        PRIMARY KEY(taskId, revision)
      );
      CREATE UNIQUE INDEX IF NOT EXISTS task_delivery_current ON task_deliveries(taskId) WHERE isCurrent = 1;
      CREATE TABLE IF NOT EXISTS delivery_materials (
        taskId TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        id TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY(taskId, id)
      );`);
      if (!columns("task_deliveries").has("legacyApplied")) db.exec("ALTER TABLE task_deliveries ADD COLUMN legacyApplied TEXT");
    }).immediate();
  }

  private parse(row: Row | undefined): VerificationRecord | undefined {
    if (!row) return;
    const base = { revision: row.revision, candidateId: row.candidateId, current: row.isCurrent === 1, provenance: JSON.parse(row.provenance) };
    if (row.legacyApplied) return { ...base, legacy: JSON.parse(row.legacyApplied), version: JSON.parse(row.version!), applicationIntent: null };
    return { ...base, prepared: JSON.parse(row.prepared), version: row.version ? JSON.parse(row.version) : null,
      applicationIntent: (JSON.parse(row.intents) as DeliveryApplicationIntent[]).at(-1) ?? null };
  }
  hasAny(taskId: string) {
    return !!this.db.prepare("SELECT 1 FROM task_deliveries WHERE taskId = ? LIMIT 1").get(taskId);
  }
  read(taskId: string, revision?: number) {
    return this.parse(this.db.prepare(revision === undefined
      ? "SELECT * FROM task_deliveries WHERE taskId = ? AND isCurrent = 1"
      : "SELECT * FROM task_deliveries WHERE taskId = ? AND revision = ?"
    ).get(...(revision === undefined ? [taskId] : [taskId, revision])) as Row | undefined);
  }
  publicList(taskId: string) {
    const rows = this.db.prepare(`SELECT isCurrent, ${this.summaryFields} FROM task_deliveries
      WHERE taskId = ? AND version IS NOT NULL ORDER BY revision DESC`).all(taskId) as (DeliverySummary & { isCurrent: number })[];
    return { currentRevision: rows.find(row => row.isCurrent)?.revision ?? null,
      versions: rows.map(({ isCurrent: _isCurrent, ...summary }) => summary) };
  }
  private readonly summaryFields = `revision, json_extract(version, '$.summary') AS summary,
    json_extract(version, '$.evidenceCount') AS evidenceCount, json_extract(version, '$.submittedAt') AS submittedAt,
    json_extract(version, '$.phase') AS phase`;
  summaries() {
    const rows = this.db.prepare(`SELECT taskId, ${this.summaryFields} FROM task_deliveries WHERE isCurrent = 1 AND version IS NOT NULL`)
      .all() as (DeliverySummary & { taskId: string })[];
    return new Map(rows.map(({ taskId, ...summary }) => [taskId, summary]));
  }
  summary(taskId: string): DeliverySummary | null {
    const row = this.db.prepare(`SELECT ${this.summaryFields} FROM task_deliveries WHERE taskId = ? AND isCurrent = 1 AND version IS NOT NULL`)
      .get(taskId) as DeliverySummary | undefined;
    return row ?? null;
  }
  preparedRecords(taskId: string) {
    return (this.db.prepare(`SELECT prepared FROM task_deliveries WHERE taskId = ? AND legacyApplied IS NULL ORDER BY revision`)
      .all(taskId) as { prepared: string }[]).map(row => JSON.parse(row.prepared) as PreparedDelivery);
  }
  appliedShas(taskId: string) {
    const rows = this.db.prepare(`SELECT json_extract(version, '$.application.mergeSha') AS sha FROM task_deliveries
      WHERE taskId = ? AND json_extract(version, '$.application.status') = 'applied' ORDER BY revision`).all(taskId) as { sha: string }[];
    return rows.map(row => row.sha);
  }
  insert(prepared: PreparedDelivery, candidateId: string) {
    const taskId = prepared.taskId;
    const { revision } = this.db.prepare("SELECT COALESCE(MAX(revision), 0) + 1 AS revision FROM task_deliveries WHERE taskId = ?")
      .get(taskId) as { revision: number };
    this.db.prepare(`INSERT INTO task_deliveries(taskId, revision, candidateId, isCurrent, prepared) VALUES (?, ?, ?, 1, ?)`)
      .run(taskId, revision, candidateId, JSON.stringify(prepared));
    return this.read(taskId, revision) as DeliveryRecord;
  }
  insertLegacy(legacy: LegacyAppliedDelivery, verificationId: string, version: DeliveryVersion) {
    // Only the first version can be recovered from unversioned history.
    this.db.prepare(`INSERT INTO task_deliveries(taskId, revision, candidateId, isCurrent, prepared, version, legacyApplied)
      VALUES (?, 1, ?, 1, 'null', ?, ?)`)
      .run(legacy.taskId, verificationId, JSON.stringify(version), JSON.stringify(legacy));
    return this.read(legacy.taskId, 1) as LegacyDeliveryRecord;
  }
  update(record: VerificationRecord, version: DeliveryVersion | null, options: {
    release?: boolean; provenance?: Record<string, FrozenEvidenceSource>; intent?: DeliveryApplicationIntent;
  } = {}) {
    const { taskId } = record.legacy ?? record.prepared;
    const row = this.db.prepare("SELECT intents FROM task_deliveries WHERE taskId = ? AND revision = ? AND isCurrent = 1")
      .get(taskId, record.revision) as { intents: string } | undefined;
    if (!row) throw deliveryConflict("已不是当前交付版本，请重新读取");
    const intents = JSON.parse(row.intents) as DeliveryApplicationIntent[];
    if (options.intent) {
      if (intents.at(-1)?.id === options.intent.id) intents[intents.length - 1] = options.intent;
      else intents.push(options.intent);
    }
    const next = this.db.prepare(`UPDATE task_deliveries SET version = ?, isCurrent = ?, provenance = ?, intents = ?
      WHERE taskId = ? AND revision = ? AND candidateId = ? AND isCurrent = 1 RETURNING *`)
      .get(version && JSON.stringify(version), options.release ? 0 : 1, JSON.stringify(options.provenance ?? record.provenance),
        JSON.stringify(intents), taskId, record.revision, record.candidateId) as Row | undefined;
    if (!next) throw deliveryConflict("已不是当前交付版本，请重新读取");
    return this.parse(next)!;
  }
  register(material: RegisteredDeliveryMaterial) {
    this.db.prepare("INSERT INTO delivery_materials (taskId, id, record) VALUES (?, ?, ?)")
      .run(material.scope.taskId, material.id, JSON.stringify(material));
    return material;
  }
  material(scope: DeliveryEvidenceScope, id: string) {
    const row = this.db.prepare("SELECT record FROM delivery_materials WHERE taskId = ? AND id = ?").get(scope.taskId, id) as { record: string } | undefined;
    if (!row) return;
    const record = JSON.parse(row.record) as RegisteredDeliveryMaterial;
    if (sameEvidenceScope(record.scope, scope)) return record;
  }
}

export function sameEvidenceScope(a: DeliveryEvidenceScope, b: DeliveryEvidenceScope) {
  return a.taskId === b.taskId && a.goalRevision === b.goalRevision && a.codeSha === b.codeSha && a.phase === b.phase &&
    a.candidateId === b.candidateId && a.deliveryRevision === b.deliveryRevision;
}

/** Accept only the bounded, identity-bound output of the server-side freezing step. */
export function appendEvidence(record: VerificationRecord, batch: DeliveryEvidenceBatch, scope: DeliveryEvidenceScope,
  resolve: (source: FrozenEvidenceSource) => boolean) {
  const previous = record.version?.evidence ?? [];
  const all = [...previous, ...batch.evidence];
  if (!batch.evidence.length || batch.evidence.length > 50 || all.length > 200)
    throw deliveryConflict("证据不能为空或超出交付版的数量限制", "DELIVERY_EVIDENCE_LIMIT");
  const ref = (id: string, baseline?: { codeSha: string; deliveryRevision: number | null }) => {
    const source = Object.hasOwn(batch.provenance, id) ? batch.provenance[id] : undefined;
    if (!source || !resolve(source)) return false;
    if (!baseline) return "scope" in source && sameEvidenceScope(source.scope, scope);
    if (baseline.deliveryRevision === null) return "scope" in source && source.scope.phase === "source" &&
      source.scope.taskId === scope.taskId && source.scope.goalRevision === scope.goalRevision && source.scope.codeSha === baseline.codeSha;
    return !("scope" in source) && source.taskId === scope.taskId && source.deliveryRevision === baseline.deliveryRevision &&
      source.deliveryRevision < record.revision;
  };
  const ids = all.flatMap(item => item.kind === "comparison" ? [item.id, item.before.evidenceId, item.after.evidenceId] : [item.id]);
  if (ids.length !== new Set(ids).size || !batch.evidence.every(item => item.phase === scope.phase && (item.kind === "comparison"
    ? ref(item.before.evidenceId, item.before) && ref(item.after.evidenceId) && item.after.deliveryRevision === record.revision && item.after.codeSha === scope.codeSha
    : ref(item.id)))) throw deliveryConflict("证据不属于此任务、候选或检查阶段", "DELIVERY_EVIDENCE_REFERENCE");
  const refs = batch.evidence.flatMap(item => item.kind === "comparison" ? [item.before.evidenceId, item.after.evidenceId] : [item.id]);
  return { evidence: all.map(item => item.kind === "run" ? { ...item, url: null } : item),
    provenance: { ...record.provenance, ...Object.fromEntries(refs.map(id => [id, batch.provenance[id]!])) } };
}
