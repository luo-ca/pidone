import { isDeepStrictEqual } from "node:util";
import {
  createAssistantMessageEventStream, isContextOverflow, isRetryableAssistantError,
  type Api, type AssistantMessage, type AssistantMessageEvent, type AssistantMessageEventStream, type Model, type ToolCall,
} from "@earendil-works/pi-ai";
import type { ModelAttemptOutcome, ModelProgressKind } from "../shared/contracts.js";
import type { WorkItemSubmission } from "./work-item-result.js";
import type { ModelActivityCollector } from "./model-activity.js";
import type { ModelTransportProgress } from "./model-retry.js";
import { ModelRepetition } from "./model-repetition.js";
import { hasCredentialHeaders, modelDiagnosticFilter } from "./model-credentials.js";

const silenceMs = 90_000;
const disconnected = /network connection lost|connection (?:lost|reset)|socket (?:hang up|connection was closed)|other side closed|\bterminated\b|(?:stream|response) ended (?:without|before)|fetch failed/i;
const beforeCompletion = /^(?:(?:stream[ _]error|error code stream_error):\s*)?(?:stream disconnected before completion:\s*)?stream closed before response\.completed\.?$/i;
const streamErrorField = (field: unknown) => field == null || (typeof field === "string" &&
  /^(?:error|stream_error|api_error|server_error|upstream_error|response_failed)$/i.test(field));
const rejected = /^(?:401|403)\b|\b(?:unauthorized|forbidden|authentication[_ ]error|invalid[_ ]api[_ ]key|insufficient_quota|quota exceeded|billing)\b/i;
const stallMessage = "Model stream timed out after 90 seconds without progress";
const repeatMessage = "Model stream repeated output";
const invalidArgumentsMessage = "Model returned incomplete or invalid tool arguments";
export const mcpRecoveryError = "Model recovery stopped because an MCP tool operation outcome is unknown";
export type ModelStreamFailure = Extract<ModelAttemptOutcome, "stalled" | "repeated" | "disconnect" | "invalid_arguments">;

function outcome(message: AssistantMessage): ModelAttemptOutcome {
  switch (message.stopReason) {
    case "toolUse": return "tool_use";
    case "aborted": return "cancelled";
    case "error": return disconnected.test(message.errorMessage ?? "") &&
      !rejected.test(message.errorMessage ?? "") && !isContextOverflow(message) ? "disconnect" : "error";
    default: return message.stopReason;
  }
}

function errorResponse(model: Model<Api>, errorMessage: string, stopReason: "error" | "aborted",
  source?: AssistantMessage, blocks?: ReadonlyMap<number, BlockProgress>): AssistantMessage {
  const text = source?.content.flatMap((part, index) => {
    const published = blocks?.get(index)?.publishedText;
    return part.type === "text" && published ? [{ type: "text" as const, text: published }] : [];
  });
  return {
    role: "assistant", api: model.api, provider: model.provider, model: model.id,
    content: text ?? [],
    timestamp: source?.timestamp ?? Date.now(),
    usage: source?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason, errorMessage,
  };
}

export function localModelError(model: Model<Api>, message: string, cancelled = false) {
  const stream = createAssistantMessageEventStream();
  complete(stream, errorResponse(model, message, cancelled ? "aborted" : "error"));
  return stream;
}

export function blockedModelStream(model: Model<Api>, previous: ModelStreamFailure, cancelled: boolean) {
  const stream = createAssistantMessageEventStream();
  // The SDK can check pending input after exhausting and resetting its retry
  // budget. Settle with a non-retryable error and no second usage report.
  const reason = previous === "invalid_arguments" ? invalidArgumentsMessage
    : previous === "repeated" ? repeatMessage : previous === "stalled"
    ? "Model stream stalled and recovery was exhausted"
    : "Model stream interrupted and recovery was exhausted";
  complete(stream, errorResponse(model, cancelled ? "Model call cancelled" : reason, cancelled ? "aborted" : "error"));
  return stream;
}

function complete(stream: AssistantMessageEventStream, message: AssistantMessage) {
  const reason = message.stopReason;
  if (reason === "error" || reason === "aborted") stream.push({ type: "error", reason, error: message });
  else if (reason !== "pending") stream.push({ type: "done", reason, message });
  stream.end(message);
}

export function modelStreamDiagnostics(...keys: (string | undefined)[]) {
  const filter = modelDiagnosticFilter(keys);
  // Remove known credential values before classifying; the key itself must
  // not turn an auth rejection into an overflow or a retryable failure.
  const cleanError = (message: AssistantMessage, errorMessage: string) => {
    const text = filter.redact(errorMessage);
    if (!hasCredentialHeaders(errorMessage)) return text;
    // The SDK and the attempt monitor classify assistant errors by their
    // text. When hiding a header dump, retain only a safe classification.
    const error = { ...message, errorMessage: text };
    if (isContextOverflow(error)) return "Model request exceeds the context window [REDACTED]";
    if (outcome(error) === "disconnect") return isRetryableAssistantError(error)
      ? "Model stream connection lost [REDACTED]" : "Model stream ended before completion [REDACTED]";
    if (isRetryableAssistantError(error)) return "Transient model server error [REDACTED]";
    return "[REDACTED]";
  };
  const safeMetadata = (value: string | undefined) => value !== undefined &&
    (filter.contains(value) || hasCredentialHeaders(value)) ? "[REDACTED]" : value;
  return (message: AssistantMessage): AssistantMessage => {
    const { errorMessage, diagnostics, responseId, responseModel, rawStopReason } = message;
    const safeId = safeMetadata(responseId), safeModel = safeMetadata(responseModel), safeStop = safeMetadata(rawStopReason);
    if (!errorMessage && !diagnostics && safeId === responseId && safeModel === responseModel && safeStop === rawStopReason) return message;
    const safeDiagnostics = diagnostics && JSON.parse(JSON.stringify(diagnostics, (key, value: unknown) => {
      if (hasCredentialHeaders(`${key}:`)) return "[REDACTED]";
      if (typeof value === "string") return hasCredentialHeaders(value) ? "[REDACTED]" : filter.redact(value);
      return value;
    })) as AssistantMessage["diagnostics"];
    return {
      ...message, responseId: safeId, responseModel: safeModel, rawStopReason: safeStop,
      ...(errorMessage && { errorMessage: cleanError(message, errorMessage) }),
      ...(diagnostics && { diagnostics: safeDiagnostics }),
    };
  };
}

// The pinned OpenAI client consumes SSE error frames before the provider hook,
// retaining only `message` (even for authentication and quota rejections).
// Inspect just small single-line error envelopes in transit. Never tee, retain
// a body, or act on a frame without the SDK's matching terminal error.
export function observeOpenAIError(fetcher: typeof fetch = fetch) {
  let confirmed = false;
  const observe: typeof fetch = async (input, init) => {
    const response = await fetcher(input, init);
    if (!response.ok || !response.body) return response;
    let pending = "";
    const inspect = (line: string) => {
      if (line.length > 8192 || !line.startsWith("data:") || !/response\.completed/i.test(line)) return;
      try {
        const data = JSON.parse(line.slice(5));
        const error = data?.error ?? (data?.type === "response.failed" ? data.response?.error : data);
        if (typeof error?.message !== "string" || !beforeCompletion.test(error.message.trim())) return;
        confirmed = streamErrorField(error.type) && streamErrorField(error.code) && error.status == null;
      } catch { /* Malformed SSE is left to the SDK. */ }
    };
    const decoder = new TextDecoder();
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const lines = (pending + decoder.decode(chunk, { stream: true })).split(/[\r\n]/);
        const tail = lines.pop()!;
        pending = tail.length > 8192 ? "-" : tail;
        for (const line of lines) inspect(line);
        controller.enqueue(chunk);
      },
      flush() { inspect(pending + decoder.decode()); },
    }));
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };
  return { fetch: observe, confirmed: () => confirmed };
}

class ParameterProgress {
  private quoted = false;
  private escaped = false;

  append(delta: string): boolean {
    let meaningful = false;
    for (const char of delta) {
      if (this.quoted || !/\s/u.test(char)) meaningful = true;
      if (this.escaped) this.escaped = false;
      else if (this.quoted && char === "\\") this.escaped = true;
      else if (char === '"') this.quoted = !this.quoted;
    }
    return meaningful;
  }
}

// Never trust a repaired object as evidence of the original JSON.
function matchesArguments(raw: unknown, call: ToolCall) {
  if (typeof raw !== "string") return false;
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      isDeepStrictEqual(value, call.arguments);
  } catch { return false; }
}

// Responses can replace the deltas without emitting another toolcall_delta.
// Observe only function arguments, scoped to this attempt. Provider output
// indexes need not equal Pi content indexes, so join using Pi's call identity.
class ResponsesArguments {
  private readonly argumentsDone = new Map<number, unknown>();
  private readonly calls = new Map<string, { name: unknown; finals: Set<unknown> }>();

  observe(data: unknown) {
    if (!data || typeof data !== "object" || !("type" in data)) return;
    if (data.type === "response.completed" || data.type === "response.incomplete") {
      const response = "response" in data ? data.response : undefined;
      if (response && typeof response === "object" && "output" in response && Array.isArray(response.output)) {
        for (const item of response.output) this.record(item);
      }
      return;
    }
    if (!("output_index" in data) || typeof data.output_index !== "number") return;
    if (data.type === "response.function_call_arguments.done" && "arguments" in data)
      this.argumentsDone.set(data.output_index, data.arguments);
    if (data.type === "response.output_item.done" && "item" in data)
      this.record(data.item, data.output_index);
  }

  private record(item: unknown, index?: number) {
    if (!item || typeof item !== "object" || !("type" in item)) return;
    if (item.type !== "function_call" && item.type !== "custom_tool_call") return;
    const { call_id, id, name, arguments: raw } = item as Record<string, unknown>;
    const key = `${call_id}|${id}`;
    const call = this.calls.get(key) ?? { name, finals: new Set<unknown>() };
    if (name !== call.name) call.name = undefined;
    if (index !== undefined && this.argumentsDone.has(index)) call.finals.add(this.argumentsDone.get(index));
    if (raw !== undefined) call.finals.add(raw);
    this.calls.set(key, call);
  }

  clear() {
    this.argumentsDone.clear();
    this.calls.clear();
  }

  repeated(call: ToolCall, block?: BlockProgress) {
    const item = this.calls.get(call.id);
    if (!item || item.name !== call.name) return false;
    for (const raw of item.finals)
      if (typeof raw === "string" && repeatedFinal(raw, block)) return true;
    return false;
  }

  matches(call: ToolCall, delta?: string) {
    const item = this.calls.get(call.id);
    if (!item || item.name !== call.name) return false;
    // Grammar tools expose normalized JSON deltas instead of an arguments field.
    if (!item.finals.size) return matchesArguments(delta, call);
    for (const raw of item.finals) if (!matchesArguments(raw, call)) return false;
    return true;
  }
}

interface BlockProgress {
  hasContent: boolean;
  complete: boolean;
  parameters?: ParameterProgress;
  rawArguments?: string;
  publishedText?: string;
  checkedFinal?: string;
  repetition?: ModelRepetition;
}

// A block can close before the response does. Check it promptly and only
// revisit a different snapshot if the terminal event replaces its contents.
function repeatedFinal(value: string, block?: BlockProgress) {
  if (value === block?.checkedFinal) return false;
  if (block) block.checkedFinal = value;
  return ModelRepetition.inFinal(value, block?.publishedText ?? block?.rawArguments);
}

type Attempt = ReturnType<ModelActivityCollector["startAttempt"]>;

export function observeModelStream(options: {
  model: Model<Api>;
  parentSignal: AbortSignal;
  attempt?: Attempt;
  intervene: boolean;
  clean: (message: AssistantMessage) => AssistantMessage;
  interrupted?: () => boolean;
  safeToRetry: () => boolean;
  cancelled?: () => boolean;
  uncertainMcpOutcome?: () => boolean;
  recovering: boolean;
  submission?: WorkItemSubmission;
  run: (
    signal: AbortSignal,
    progress: (state: ModelTransportProgress) => void,
    providerEvent?: (data: unknown) => void,
  ) => AssistantMessageEventStream | Promise<AssistantMessageEventStream>;
  settled: (outcome: ModelAttemptOutcome, result: AssistantMessage) => void;
}) {
  const { model, parentSignal, attempt, intervene, submission } = options;
  const enforceArguments = intervene || options.recovering;
  const checkTools = enforceArguments || !!submission;
  const stream = createAssistantMessageEventStream();
  const stop = new AbortController();
  const signal = intervene ? AbortSignal.any([parentSignal, stop.signal]) : parentSignal;
  const blocks = new Map<number, BlockProgress>();
  const responses = model.api === "openai-responses" && checkTools
    ? new ResponsesArguments() : undefined;
  let latest: AssistantMessage | undefined;
  let interruption: "stalled" | "repeated" | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: number | undefined;

  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
    deadline = undefined;
  };
  if (intervene) parentSignal.addEventListener("abort", clear, { once: true });
  const interrupt = (reason: typeof interruption) => {
    if (signal.aborted) return;
    interruption = reason;
    clear();
    stop.abort();
  };
  const check = () => {
    if (deadline === undefined || signal.aborted) return;
    const remaining = deadline - performance.now();
    if (remaining <= 0) interrupt("stalled");
    else timer = setTimeout(check, remaining);
  };
  const refresh = () => {
    if (!intervene || signal.aborted) return;
    deadline = performance.now() + silenceMs;
    if (!timer) timer = setTimeout(check, silenceMs);
  };
  const transport = (state: ModelTransportProgress) => {
    if (signal.aborted) return;
    attempt?.transport(state);
    if (state === "response_headers") refresh();
    else clear();
  };

  const observe = (event: Exclude<AssistantMessageEvent, { type: "start" | "done" | "error" }>) => {
    let block = blocks.get(event.contentIndex);
    if (!block) {
      block = { hasContent: false, complete: false };
      blocks.set(event.contentIndex, block);
    }
    if (block.complete) return;
    let kind: ModelProgressKind | undefined;
    switch (event.type) {
      case "toolcall_start":
        if (!block.parameters) {
          block.parameters = new ParameterProgress();
          kind = "tool_start";
        }
        break;
      case "toolcall_delta": {
        block.parameters ??= new ParameterProgress();
        if (block.parameters.append(event.delta)) kind = "tool_arguments";
        if (checkTools && event.delta)
          block.rawArguments = (block.rawArguments ?? "") + event.delta;
        break;
      }
      case "text_delta":
        if (event.delta.trim()) kind = "text";
        break;
      case "thinking_delta":
        if (event.delta.trim()) kind = "reasoning";
        break;
      case "text_end":
      case "thinking_end":
      case "toolcall_end":
        block.complete = true;
        block.repetition = undefined;
        if (intervene && event.type === "text_end" && repeatedFinal(event.content, block)) interrupt("repeated");
        if (intervene && event.type === "toolcall_end" && responses?.repeated(event.toolCall, block)) interrupt("repeated");
        if (block.hasContent || ("content" in event && event.content.trim())) kind = "block_end";
        break;
    }
    if (kind) {
      block.hasContent = true;
      attempt?.progress(kind);
      refresh();
    }
    // Whitespace is part of the byte sequence, even when it is padding for
    // the progress clock. Never combine chunks from different blocks.
    if (intervene && (event.type === "text_delta" || event.type === "toolcall_delta") && event.delta) {
      block.repetition ??= new ModelRepetition();
      if (block.repetition.append(event.delta)) interrupt("repeated");
    }
    // A replacement need not start with the public text already forwarded.
    if (!signal.aborted && event.type === "text_delta")
      block.publishedText = (block.publishedText ?? "") + event.delta;
  };

  const consume = async () => {
    try {
      const upstream = await options.run(signal, transport, responses?.observe.bind(responses));
      for await (const event of upstream) {
        if (event.type === "done" || event.type === "error") continue;
        latest = event.partial;
        if (signal.aborted) continue;
        if (event.type === "start") {
          // Some SDK routes do not expose fetch; start still confirms their stream.
          if (deadline === undefined) refresh();
        } else observe(event);
        if (!signal.aborted) stream.push({ ...event, partial: options.clean(event.partial) });
      }
      return options.clean(await upstream.result());
    } catch {
      // No confirmed provider termination: an arbitrary thrown message must
      // not re-enter the SDK retry path or expose provider diagnostics.
      return errorResponse(model, "Model stream failed", "error", latest, blocks);
    }
  };

  void consume().then(source => {
    if (intervene) parentSignal.removeEventListener("abort", clear);
    clear();
    let result = source;
    let invalidReport = false;
    let ending = outcome(source);
    if (intervene && !signal.aborted && source.content.some((part, index) => {
      const block = blocks.get(index);
      if (part.type === "text") return repeatedFinal(part.text, block);
      return part.type === "toolCall" && responses?.repeated(part, block);
    })) interruption = "repeated";
    if (options.cancelled?.() || (parentSignal.aborted && (intervene || source.stopReason !== "aborted"))) {
      ending = "cancelled";
      result = errorResponse(model, "Model call cancelled", "aborted", source, blocks);
    } else if (interruption) {
      ending = interruption;
      result = errorResponse(model, interruption === "stalled" ? stallMessage : repeatMessage, "error", source, blocks);
    } else if (source.stopReason === "error") {
      // A finish_reason or completed/incomplete Responses status followed by
      // an error does not establish an interruption before completion.
      const cutoff = options.interrupted?.() && beforeCompletion.test(source.errorMessage?.trim() ?? "") &&
        (!source.rawStopReason || source.rawStopReason === "failed");
      if (cutoff) ending = "disconnect";
      if (cutoff || (ending === "disconnect" && isRetryableAssistantError(source))) {
        result = errorResponse(model, "Model stream connection lost", "error", source, blocks);
        result.responseId = source.responseId;
      }
    } else if (checkTools && (ending === "tool_use" || ending === "stop")) {
      for (const [index, part] of source.content.entries()) {
        if (part.type !== "toolCall") continue;
        const block = blocks.get(index);
        const raw = block?.rawArguments;
        const valid = block?.complete && (responses ? responses.matches(part, raw)
          : raw === undefined || matchesArguments(raw, part));
        if (valid) continue;
        if (part.name === submission?.tool.name) {
          invalidReport = true;
        } else if (enforceArguments) {
          ending = "invalid_arguments";
          result = errorResponse(model, invalidArgumentsMessage, "error", source, blocks);
          break;
        }
      }
    }
    // An already returned tool error can still mean an uncertain business
    // outcome. Do not fall through to native retry, overflow or length recovery.
    const retryable = isRetryableAssistantError(result);
    if (options.uncertainMcpOutcome?.() && (result.stopReason === "error" || result.stopReason === "length"))
      result = errorResponse(model, mcpRecoveryError, "error", source, blocks);
    else if (retryable && !options.safeToRetry())
      result = errorResponse(model, "Model recovery unsafe with pending tools", "error", source, blocks);
    try {
      submission?.observe(result, invalidReport);
      attempt?.finish(ending);
      options.settled(ending, result);
    } finally {
      // The SDK may retain request callbacks for cache warming.
      responses?.clear();
      blocks.clear();
      // The terminal event, its result(), and downstream tool admission all
      // observe the same message, only after the original SDK stream exits.
      complete(stream, result);
    }
  }).catch(error => console.error("Model activity settlement failed:", error));
  return stream;
}
