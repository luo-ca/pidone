import type {
  ChatSession,
  Message,
  MessageType,
  TaskEvent,
} from "../shared/contracts";
import type { ReviewAttention } from "../shared/delivery";

import { defineMessages, getLocale, translate, type Locale } from "./i18n";
import { chatMessages } from "./i18n/chat.messages";

const reviewAlerts = defineMessages(
  { versionLabel: "验收 v{version}" },
  { versionLabel: "Review v{version}" },
);

export interface AlertTarget {
  message: Message;
  sessionName: string;
}

export type AlertDelivery = (target: AlertTarget) => void;

export function messageTypeLabel(type: MessageType): string | null {
  if (type === "completion") return translate(getLocale(), chatMessages, "completion");
  if (type === "attention") return translate(getLocale(), chatMessages, "attention");
  return null;
}

export function alertSummary(content: string, limit = 180): string {
  const text = content.replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

export function reviewAlertVersion(revision: number, locale: Locale = getLocale()): string {
  return translate(locale, reviewAlerts, "versionLabel", { version: revision });
}

export function reviewAlertEvidence(attention: ReviewAttention): string {
  return attention.keyEvidence.map(item => item.title).join(" · ");
}

export function alertTitle(message: Message, sessionName: string, project?: string): string {
  const prefix = `PiDone${project ? " · " + project : ""}`;
  if (message.reviewAttention) {
    const { revision, taskTitle } = message.reviewAttention;
    return `${prefix} · ${reviewAlertVersion(revision)} · ${alertSummary(taskTitle, 100)}`;
  }
  return `${prefix} · ${messageTypeLabel(message.type) ?? translate(getLocale(), chatMessages, "message")} · ${sessionName}`;
}

// Decides which persisted Main messages deserve a browser alert. The instance
// lives for the page lifetime so reconnects, history reads and messages that
// arrive while alerts are off never produce a late notification.
export class MessageAlerts {
  private readonly seen = new Set<string>();
  private initialSeq: number;
  private cursorReady = false;
  private enabled = false;
  constructor(
    private readonly deliver: AlertDelivery,
    initialSeq = 0,
  ) {
    this.initialSeq = initialSeq;
  }
  setInitialCursor(seq: number) {
    if (this.cursorReady) return;
    this.cursorReady = true;
    this.initialSeq = seq;
  }
  resetCursor(seq: number) { this.initialSeq = seq; this.cursorReady = true; this.seen.clear(); }
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }
  handle(event: TaskEvent, session: ChatSession | undefined) {
    if (event.kind !== "message" || event.data.logOnly) return;
    const message = event.data.message as Message | undefined;
    if (!message?.id) return;
    if (event.sessionId !== message.sessionId) return;
    // Trust explicit Main provenance, not a bare assistant role. The server
    // includes the name so a session that arrived after the snapshot cache
    // still gets a correctly titled alert; old events fall back to the cache.
    if (event.role !== "main" || message.role !== "assistant") return;
    if (session && session.target !== "main") return;
    const sessionName =
      session?.name ??
      (typeof event.data.sessionName === "string"
        ? event.data.sessionName
        : undefined);
    if (!sessionName) return;
    if (event.seq <= this.initialSeq) return;
    if (this.seen.has(message.id)) return;
    this.seen.add(message.id);
    if (!this.enabled) return;
    if (message.type !== "completion" && message.type !== "attention") return;
    if (message.reviewAttention != null && (message.type !== "attention" || !message.taskId ||
        message.taskId !== event.taskId || message.taskId !== message.reviewAttention.taskId)) return;
    this.deliver({ message, sessionName });
  }
}
