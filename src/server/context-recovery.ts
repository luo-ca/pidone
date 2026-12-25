import { isDeepStrictEqual } from "node:util";
import type { Api, AssistantMessage, Model, ToolResultMessage, TranscriptContext, UserMessage } from "@earendil-works/pi-ai";
import type { AgentBeforeSettleEvent, SessionManager } from "@earendil-works/pi-coding-agent";
import { localOverflow } from "./context-budget.js";

type Pending = UserMessage | ToolResultMessage;

// The SDK preserves object identity through admission and persistence, but
// clones messages for context extensions. Verify BOTH the original entries
// and the actual provider projection, including the assistant's tool batch.
function completeInput(pending: Pending[], projection: ReturnType<SessionManager["buildSessionProjection"]>, context: Pick<TranscriptContext, "messages">) {
  if (!pending.length) return false;
  const { messages } = projection;
  let expected: (Pending | AssistantMessage)[] = pending;
  const results = pending.filter(input => input.role === "toolResult");
  if (results.length) {
    const assistant = messages.findLast(message => message.role === "assistant");
    if (!assistant || assistant.stopReason !== "toolUse" || results.some(result => result.isError)) return false;
    const calls = assistant.content.filter(block => block.type === "toolCall");
    if (calls.length !== results.length || calls.some((call, i) => call.id !== results[i]?.toolCallId || call.name !== results[i]?.toolName)) return false;
    expected = [assistant, ...pending];
  }
  let index = -1;
  let visible = -1;
  for (const input of expected) {
    const next = messages.indexOf(input);
    if (next <= index || messages.lastIndexOf(input) !== next) return false;
    index = next;
    const same = (message: { role: string; timestamp: number }) => message.role === input.role &&
      message.timestamp === input.timestamp && isDeepStrictEqual(message, input);
    const found = context.messages.findIndex((message, i) => i > visible && same(message));
    if (found < 0 || context.messages.filter(same).length !== messages.filter(same).length) return false;
    visible = found;
  }
  return true;
}

function route(model: Model<Api>, reasoning?: string) {
  return JSON.stringify([model.provider, model.api, model.id, model.baseUrl, model.contextWindow, model.maxTokens, reasoning]);
}

/** Owned by one unsent soft-threshold refusal. No prompt is kept or replayed. */
export class ThresholdRefusal {
  private readonly leaf;
  private readonly route;
  private readonly sessionId;
  private readonly manager;
  private readonly pending;
  private refused?: AssistantMessage;
  capped = false;
  continuing = false;

  constructor(manager: SessionManager, pending: Pending[], model: Model<Api>, reasoning?: string) {
    this.manager = manager;
    this.leaf = manager.getLeafId();
    this.sessionId = manager.getSessionId();
    this.pending = pending.slice();
    this.route = route(model, reasoning);
  }

  matches(model: Model<Api>, reasoning: string | undefined, context: TranscriptContext) {
    return this.route === route(model, reasoning) && this.sessionId === this.manager.getSessionId() &&
      completeInput(this.pending, this.manager.buildSessionProjection(), context);
  }

  bind(message: AssistantMessage) {
    this.refused = message;
  }

  // Pi 1.0.2 appends the exact local assistant and then omits it before
  // attempting overflow recovery. Nothing else may have been removed.
  canResume(event: AgentBeforeSettleEvent, last: AssistantMessage | undefined) {
    if (this.continuing || !this.capped || event.continue || event.outcome !== "error" || !event.context.canContinue ||
        event.context.pendingMessages.length || event.entries.length || !last || this.refused !== last ||
        last.stopReason !== "error" || last.errorMessage !== localOverflow || this.sessionId !== this.manager.getSessionId()) return false;
    const edit = this.manager.getLeafEntry();
    if (edit?.type !== "context_edit" || edit.replacement !== null || edit.targetId !== edit.parentId) return false;
    const entry = this.manager.getEntry(edit.targetId);
    return entry?.type === "message" && entry.message === last && entry.parentId === this.leaf &&
      completeInput(this.pending, this.manager.buildSessionProjection(), { messages: event.context.llmMessages });
  }
}
