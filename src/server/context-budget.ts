import type { Api, Model, TranscriptContext } from "@earendil-works/pi-ai";
import { clampMaxTokensToContext } from "@earendil-works/pi-ai/api/simple-options";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { buildSessionProjection, findCutPoint, type SessionManager, type SessionBeforeCompactEvent, type SettingsManager } from "@earendil-works/pi-coding-agent";
import { compactionThreshold, type ContextSettings } from "../shared/model-settings.js";

// Only this local error is eligible for the SDK's one compact-and-continue
// attempt. It must be recognizable by isContextOverflow and never sent on the wire.
export const localOverflow = "PiDone local request exceeds the context window budget";

export function configureCompaction(settings: SettingsManager, model: Model<Api>, policy: ContextSettings) {
  const original = settings.getCompactionSettings(model);
  const threshold = compactionThreshold(model.contextWindow, policy.thresholdPercent);
  // shouldCompact uses >, whereas the configured percentage is inclusive.
  settings.applyOverrides({ compaction: {
    enabled: policy.autoCompact,
    modelOverrides: { [`${model.provider}/${model.id}`]: { reserveTokens: model.contextWindow - threshold + 1 } },
  } });
  return original.reserveTokens;
}

// A soft threshold has nothing to compress when the entire conversation
// fits in the retained tail. Don't turn that into an overflow failure.
export function hasCompactableHistory(manager: SessionManager, keepRecentTokens: number) {
  const rows = manager.buildSessionProjection().entries
    .filter(row => row.sourceEntry.type !== "compaction" && row.messages.some(m => m.role !== "system"))
    .map(row => row.sourceEntry);
  return rows.length > 1 && findCutPoint(rows, 0, rows.length, keepRecentTokens).firstKeptEntryIndex > 0;
}

export function requestBudget(model: Model<Api>, context: TranscriptContext, percent: number) {
  // Use the same transcript and safety margin as pi-ai. A caller's deliberately
  // small output limit must not be mistaken for a context clamp.
  const room = clampMaxTokensToContext(model, context, Number.MAX_SAFE_INTEGER);
  const exhausted = room <= 1 || (model.api === "openai-responses" && room < 16);
  const reached = estimateContextTokens(context).tokens >= compactionThreshold(model.contextWindow, percent);
  return { exhausted, reached };
}

// The omitted assistant was never sent. A tool result must stay with its
// call, including when steering inputs were admitted after the tool batch.
// On overflow the SDK may move the cut past the last visible input, as it
// assumes the omitted assistant already saw it. A local refusal was never sent.
export function preservePendingInput({ branchEntries, preparation }: SessionBeforeCompactEvent) {
  const { entries } = buildSessionProjection(branchEntries);
  const lastAssistant = entries.findLastIndex(row => row.messages.some(m => m.role === "assistant"));
  const toolBatch = entries.some((row, i) => i > lastAssistant && row.messages.some(m => m.role === "toolResult"));
  const pending = toolBatch ? lastAssistant : entries.findIndex((row, i) => i > lastAssistant && row.messages.some(m => m.role === "user"));
  if (pending < 0 || entries.findIndex(row => row.sourceEntry.id === preparation.firstKeptEntryId) <= pending) return true;
  const history = entries.slice(0, pending).flatMap(row =>
    row.sourceEntry.type === "compaction" ? [] : row.messages.filter(m => m.role !== "system"));
  if (!history.length) return false;
  preparation.firstKeptEntryId = entries[pending]!.sourceEntry.id;
  preparation.messagesToSummarize = history;
  preparation.turnPrefixMessages = [];
  preparation.isSplitTurn = false;
  return true;
}
