import type Database from "better-sqlite3";
import type { MainMcpActionCard } from "../shared/main-mcp-actions.js";
import { AppError } from "./store.js";

const decode = (row: { card: string }) => JSON.parse(row.card) as MainMcpActionCard;
export const mainMcpDecisionUnavailable = () =>
  new AppError(409, "MAIN_MCP_DECISION_UNAVAILABLE", "MCP 操作已处理、已失效或不属于当前决定，请重新读取原卡片");

/** Uses the admitted project's Store.raw. The owning Store manages the connection and its lifetime.
 * Only public card data is durable: no SDK file, model payload, credential, or executable permit. */
export class MainMcpActionStore {
  constructor(private readonly db: Database.Database) {
    db.exec(`CREATE TABLE IF NOT EXISTS main_mcp_actions (
      id TEXT PRIMARY KEY, projectId TEXT NOT NULL, sessionId TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      requestId TEXT NOT NULL, revision INTEGER NOT NULL, card TEXT NOT NULL, UNIQUE(projectId, sessionId, requestId)
    )`);
  }

  requireMain(sessionId: string) {
    const session = this.db.prepare("SELECT target FROM sessions WHERE id = ?").get(sessionId) as { target: string } | undefined;
    if (!session) throw new AppError(404, "SESSION_NOT_FOUND", "找不到这个会话");
    if (session.target !== "main") throw new AppError(403, "MAIN_REQUIRED", "MCP 操作仅适用于 Main 会话");
  }

  requireUserRequest(sessionId: string, requestId: string) {
    this.requireMain(sessionId);
    if (!this.db.prepare("SELECT 1 FROM messages WHERE sessionId = ? AND id = ? AND role = 'user' AND replyToQuestionId IS NULL").get(sessionId, requestId))
      throw new AppError(409, "MAIN_MCP_REQUEST_REQUIRED", "MCP 操作须关联此会话实际接收的用户请求");
  }

  list(projectId: string, sessionId: string) {
    this.requireMain(sessionId);
    const rows = this.db.prepare("SELECT card FROM main_mcp_actions WHERE projectId = ? AND sessionId = ? ORDER BY rowid")
      .all(projectId, sessionId) as { card: string }[];
    return rows.map(decode);
  }

  get(projectId: string, sessionId: string, id: string) {
    this.requireMain(sessionId);
    const row = this.db.prepare("SELECT card FROM main_mcp_actions WHERE projectId = ? AND sessionId = ? AND id = ?")
      .get(projectId, sessionId, id) as { card: string } | undefined;
    if (!row) throw new AppError(404, "MAIN_MCP_ACTION_NOT_FOUND", "找不到此会话的 MCP 操作");
    return decode(row);
  }

  create(card: MainMcpActionCard) {
    return this.db.transaction(() => {
      this.requireUserRequest(card.sessionId, card.requestId);
      const { id, projectId, sessionId, requestId, revision } = card;
      const inserted = this.db.prepare(`INSERT INTO main_mcp_actions VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(projectId, sessionId, requestId) DO NOTHING`).run(id, projectId, sessionId, requestId, revision, JSON.stringify(card));
      if (!inserted.changes) throw new AppError(409, "MAIN_MCP_ACTION_ALREADY_PROPOSED", "此请求已有 MCP 操作，请使用原卡片");
      return card;
    }).immediate();
  }

  /** The caller validates the current phase and user decision. No side effects before a successful CAS. */
  move(previous: MainMcpActionCard, patch: Partial<Pick<MainMcpActionCard,
    "action" | "status" | "server" | "target" | "credentialFields" | "lastTest" | "steps" | "roles" | "inventory" | "selections">>) {
    const next = { ...previous, ...patch, revision: previous.revision + 1 };
    const updated = this.db.prepare(`UPDATE main_mcp_actions SET revision = ?, card = ?
      WHERE projectId = ? AND sessionId = ? AND id = ? AND revision = ?`)
      .run(next.revision, JSON.stringify(next), previous.projectId, previous.sessionId, previous.id, previous.revision);
    if (!updated.changes) throw mainMcpDecisionUnavailable();
    return next;
  }

  /** On startup, keep recorded partial results; never restore permission or infer an unrecorded result. */
  recover(projectId: string) {
    this.db.transaction(() => {
      const rows = this.db.prepare(`SELECT card FROM main_mcp_actions WHERE projectId = ?
        AND json_extract(card, '$.status') IN ('pending', 'applying', 'cancelling')`).all(projectId) as { card: string }[];
      for (const card of rows.map(decode)) {
        const steps = { ...card.steps };
        for (const step of ["save", "test", "grant"] as const)
          if (steps[step]?.status === "running") steps[step] = { status: "unknown" };
        this.move(card, { steps, status: card.status === "pending" ? "expired" : "resolved" });
      }
    }).immediate();
  }
}
