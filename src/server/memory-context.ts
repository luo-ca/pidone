import { randomUUID } from "node:crypto";
import type { ContextEvent } from "@earendil-works/pi-coding-agent";
import type { Role } from "../shared/contracts.js";
import type { MemorySelection } from "../shared/memory.js";
import type { MemoryEvidence } from "./memory-history.js";
import { renderMemory, type MemoryService } from "./memory.js";

interface RequestMemory {
  selection: MemorySelection | null;
  text: string;
  marker: string;
}

/** Pi prepares one request at a time per run. The signal survives extension
 * clones. Consume the candidate before streaming, including on tool turns. */
export class MemoryContext {
  private readonly pending = new WeakMap<AbortSignal, RequestMemory>();
  constructor(
    private readonly memory: MemoryService,
    private readonly role: Role,
  ) {}

  prepare({ messages }: ContextEvent, signal: AbortSignal | undefined) {
    if (!signal || signal.aborted) return;
    let selection: MemorySelection | null, text: string;
    try {
      selection = this.memory.selectForRequest(this.role);
      text = renderMemory(selection);
    } catch {
      selection = null;
      text = "";
    }
    const marker = text ? `<!--pidone-memory:${randomUUID()}-->` : "";
    this.pending.set(signal, { selection, text, marker });
    if (!text) return;

    const user = Math.max(0, messages.findLastIndex(m => m.role === "user"));
    messages.splice(user, 0, {
      role: "custom",
      customType: "pidone-memory",
      content: [{ type: "text", text: text + marker }],
      display: false,
      timestamp: messages[user]?.timestamp ?? Date.now(),
    });
    return { messages };
  }

  take(signal: AbortSignal) {
    const request = this.pending.get(signal);
    this.pending.delete(signal);
    return request;
  }
}

type PayloadFields = Record<string, unknown>;

function withField(fields: PayloadFields, key: string, value: unknown) {
  return Object.is(fields[key], value) ? fields : { ...fields, [key]: value };
}

// Extension output may be deeply frozen. Copy an array only on its first change.
function mapFields(value: unknown, update: (fields: PayloadFields) => PayloadFields) {
  if (!Array.isArray(value)) return value;
  let copy: unknown[] | undefined;
  for (const [index, item] of value.entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const next = update(item);
    if (next !== item) {
      copy ??= value.slice();
      copy[index] = next;
    }
  }
  return copy ?? value;
}

/** One observer per logical request. A buffered HTTP retry reuses it. */
export function observeMemory(
  request: RequestMemory,
  save: (value: MemoryEvidence) => void,
) {
  const { selection, text, marker } = request;
  let present = false, recorded = false;
  return {
    // Only a complete, marked user block counts. Strip the temporary marker
    // even if an extension changed the role or edited the reference text.
    prepare(payload: unknown) {
      present = false;
      if (!marker || !payload || typeof payload !== "object" || Array.isArray(payload)) return payload;
      const cleanText = (value: unknown, user: boolean) => {
        if (typeof value !== "string" || !value.includes(marker)) return value;
        if (user && value.includes(text + marker)) present = true;
        return value.replaceAll(marker, "");
      };
      const cleanContent = (content: unknown, user: boolean) =>
        typeof content === "string" ? cleanText(content, user)
          : mapFields(content, part => withField(part, "text", cleanText(part.text, user)));
      const cleanMessage = (message: PayloadFields) => {
        const user = message.role === "user";
        const next = withField(message, "content", cleanContent(message.content, user));
        return withField(next, "parts", cleanContent(message.parts, user));
      };

      let body = payload as PayloadFields;
      body = withField(body, "instructions", cleanText(body.instructions, false));
      body = withField(body, "system", cleanContent(body.system, false));
      body = withField(body, "messages", mapFields(body.messages, cleanMessage));
      body = withField(body, "contents", mapFields(body.contents, cleanMessage));
      // A Responses string input is shorthand for one user message.
      return withField(body, "input", typeof body.input === "string"
        ? cleanText(body.input, true) : mapFields(body.input, cleanMessage));
    },
    confirm() {
      if (recorded) return;
      recorded = true;
      try {
        if (!selection) save({ status: "failed" });
        else if (!text) save({ status: "empty" });
        else if (present) save({ status: "loaded", selection });
        else save({ status: "unconfirmed" });
      } catch {
        console.error("Could not save memory delivery evidence");
      }
    },
  };
}
