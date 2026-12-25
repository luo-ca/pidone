import { createHash } from "node:crypto";
import type { Api, Model, SimpleStreamOptions, TranscriptContext } from "@earendil-works/pi-ai";
import { convertToLlm, serializeConversation, type SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

// Exact instruction boundaries in Pi 1.0.2. Fail open (unmodified SDK request)
// on an unknown format, rather than matching text inside the conversation.
const system = "c464889dcfa60441e642f291445b49523f263e6fb2725d0c25075543a2ec3f8f";
const instructions = {
  initial: "9b00aa68df1a64279bc36e9093367f638701d48ec82e3d08436f65092a515f9b",
  update: "240c52982209146eae47d73c7172f6ba1dab60f44520bcb6a6ec1a883fef2ec7",
  prefix: "7b0a15be5e0fdcce338ce7c1ef1fdd386faed258cc25d03915a05b05e7a6a183",
};
type Segment = keyof typeof instructions;
const concise = `Write a compact handoff, not a transcript. Keep only current goals, constraints, decisions and authorization limits, completed actions and outcomes (especially actions not to repeat), blockers, open questions and next steps. Keep exact key paths, symbols and verification commands or evidence locations. Merge repetitions; drop superseded plans and replace long logs with the result and where to check it. Use short bullets and omit irrelevant detail.`;

function rewrite(kind: Segment, original: string) {
  if (kind === "update") {
    original = original.replace("PRESERVE all existing information from the previous summary", "Merge only still-relevant facts from the previous summary")
      .replace("Include previously done items AND newly completed items", "Combine completed work by outcome")
      .replace("preserve all previous, add new", "only decisions still in force");
  }
  return `${original}\n\n${concise}`;
}

type Preparation = SessionBeforeCompactEvent["preparation"];
function material(preparation: Preparation, kind: Segment) {
  if (kind === "prefix") {
    const text = serializeConversation(convertToLlm(preparation.turnPrefixMessages));
    return `# Conversation\n${text}\n\n# Instructions\n`;
  }
  const text = serializeConversation(convertToLlm(preparation.messagesToSummarize));
  return `<conversation>\n${text}\n</conversation>\n\n` + (preparation.previousSummary
    ? `<previous-summary>\n${preparation.previousSummary}\n</previous-summary>\n\n` : "");
}

interface Cycle {
  event: SessionBeforeCompactEvent;
  capped?: string;
  hit?: boolean;
}

/** Only digests of confirmed incomplete segments outlive the SDK compaction. */
export class AutoCompaction {
  private current?: Cycle;
  private readonly limits = new Set<string>();

  begin(event: SessionBeforeCompactEvent) {
    this.current = { event };
  }

  prepare(model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions) {
    const cycle = this.current;
    if (!cycle || !options?.signal || options.signal !== cycle.event.signal || options.signal.aborted ||
        options.cacheRetention !== "none" || cycle.event.reason === "manual" || cycle.event.customInstructions) return;
    const [head, message] = context.messages;
    if (context.messages.length !== 2 || head?.role !== "system" || head.toolsAdded || typeof head.content !== "string" ||
        digest(head.content) !== system || message?.role !== "user" || typeof message.content === "string" ||
        message.content.length !== 1 || message.content[0]?.type !== "text") return;
    const block = message.content[0];
    const prep = cycle.event.preparation;
    const kind: Segment = block.text.startsWith("# Conversation\n") ? "prefix" : prep.previousSummary ? "update" : "initial";
    const split = prep.isSplitTurn && prep.turnPrefixMessages.length > 0;
    if (kind === "prefix" ? !split : !prep.messagesToSummarize.length) return;
    const input = material(prep, kind);
    const prompt = block.text.slice(input.length);
    if (!block.text.startsWith(input) || digest(prompt) !== instructions[kind]) return;

    const key = (segment: Segment, body: string, maxTokens: number | undefined) => digest(JSON.stringify([
      segment, instructions[segment], concise, model.provider, model.id, model.api, model.baseUrl,
      model.contextWindow, model.maxTokens, options.reasoning, maxTokens, digest(body),
    ]));
    const fingerprint = key(kind, input, options.maxTokens);
    // Pi resolves one model and reasoning policy for both calls. A known
    // capped prefix also makes redoing the preceding history pointless.
    const hit = this.limits.has(fingerprint) || (this.limits.size > 0 && kind !== "prefix" && split &&
      this.limits.has(key("prefix", material(prep, "prefix"), Math.min(Math.floor(prep.settings.reserveTokens / 2),
        model.maxTokens > 0 ? model.maxTokens : Infinity))));
    if (hit) {
      cycle.hit = true;
      return { hit: true as const };
    }
    const copy: TranscriptContext = { ...context, messages: [head, { ...message, content: [{ ...block, text: input + rewrite(kind, prompt) }] }] };
    return { hit: false as const, context: copy, capped: () => {
      if (this.current === cycle && !cycle.event.signal.aborted) cycle.capped = fingerprint;
    } };
  }

  finish(failed: boolean) {
    const cycle = this.current;
    this.current = undefined;
    if (!failed || !cycle || cycle.event.signal.aborted || (!cycle.hit && !cycle.capped)) return;
    if (cycle.capped) {
      this.limits.add(cycle.capped);
      if (this.limits.size > 32) this.limits.delete(this.limits.values().next().value!);
    }
    return { hit: !!cycle.hit, overflow: cycle.event.reason === "overflow" && cycle.event.willRetry };
  }

  dispose() {
    this.current = undefined;
    this.limits.clear();
  }
}
