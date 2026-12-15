import type { SessionEntry } from "@earendil-works/pi-coding-agent";

export interface CacheEvidence { input: number; cacheRead: number; cacheWrite: number }
const object = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const count = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

// Only explicit fields qualify; the SDK's normalized zeros may be defaults.
// Called with the model API and parsed event from onProviderStreamEvent.
export function providerCacheEvidence(api: string, event: unknown): { responseId: string; usage: CacheEvidence } | null {
  const data = object(event);
  if (!data) return null;
  if (api === "anthropic-messages" && data.type === "message_start") {
    const message = object(data.message), usage = object(message?.usage);
    if (typeof message?.id !== "string" || !usage || !count(usage.input_tokens) ||
        !count(usage.cache_read_input_tokens) || !count(usage.cache_creation_input_tokens)) return null;
    return { responseId: message.id, usage: { input: usage.input_tokens, cacheRead: usage.cache_read_input_tokens, cacheWrite: usage.cache_creation_input_tokens } };
  }
  if (api === "openai-completions") {
    const choice = Array.isArray(data.choices) ? object(data.choices[0]) : undefined;
    const usage = object(data.usage) ?? object(choice?.usage), details = object(usage?.prompt_tokens_details);
    const read = details?.cached_tokens ?? usage?.prompt_cache_hit_tokens ?? usage?.cached_tokens;
    const write = details?.cache_write_tokens;
    if (typeof data.id !== "string" || !usage || !count(usage.prompt_tokens) || !count(read) || !count(write) || read + write > usage.prompt_tokens) return null;
    return { responseId: data.id, usage: { input: usage.prompt_tokens - read - write, cacheRead: read, cacheWrite: write } };
  }
  return null;
}

// Associate evidence by SDK responseId, never by arrival order. Missing evidence,
// other formal usage records, duplicate response IDs or incomplete reads make the
// execution rate unknown. Store only this derived nullable value, not responses.
export function executionCacheHitRate(entries: SessionEntry[], baseline: ReadonlySet<string>, evidence: ReadonlyMap<string, CacheEvidence>, incomplete = false): number | null {
  if (incomplete) return null;
  const ids = new Set<string>(), responses = new Set<string>();
  let input = 0, read = 0, write = 0, sources = 0;
  for (const entry of entries) {
    if (baseline.has(entry.id) || ids.has(entry.id)) continue;
    ids.add(entry.id);
    if (entry.type === "message" && entry.message.role === "assistant") {
      const u = entry.message.usage;
      if (!u || !(u.input || u.output || u.cacheRead || u.cacheWrite || u.totalTokens)) continue;
      const id = entry.message.responseId;
      const proof = id ? evidence.get(id) : undefined;
      if (!id || !proof || responses.has(id) || proof.input !== u.input || proof.cacheRead !== u.cacheRead || proof.cacheWrite !== u.cacheWrite) return null;
      responses.add(id); sources++;
      input += proof.input; read += proof.cacheRead; write += proof.cacheWrite;
    } else if ((entry.type === "message" && entry.message.role === "toolResult" && entry.message.usage) ||
      ((entry.type === "usage" || entry.type === "compaction" || entry.type === "branch_summary") && entry.usage)) {
      const u = entry.type === "message" ? (entry.message.role === "toolResult" ? entry.message.usage : undefined) : entry.usage;
      if (u && (u.input || u.output || u.cacheRead || u.cacheWrite || u.totalTokens)) return null;
    }
  }
  const denominator = input + read + write;
  return sources && denominator > 0 ? read / denominator * 100 : null;
}
