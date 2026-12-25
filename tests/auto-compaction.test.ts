import { expect, it } from "vitest";
import type { Api, Model } from "@earendil-works/pi-ai";
import { compact, type SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";
import { AutoCompaction } from "../src/server/auto-compaction.js";

const model: Model<Api> = {
  api: "openai-completions", id: "offline", provider: "fixture", baseUrl: "http://fixture.invalid", name: "offline",
  reasoning: true, input: ["text"], contextWindow: 256000, maxTokens: 16384,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

// Take the exact instruction, transcript and policy Pi would send. No provider is invoked.
async function segment(cache: AutoCompaction, {
  history = "history", prefix = "prefix", previousSummary = "", reason = "threshold", customInstructions,
  reserveTokens = 16384, thinking = "high", route = {}, differentSignal = false,
}: {
  history?: string; prefix?: string; previousSummary?: string; reason?: SessionBeforeCompactEvent["reason"];
  customInstructions?: string; reserveTokens?: number; thinking?: "high" | "low"; route?: Partial<Model<Api>>; differentSignal?: boolean;
} = {}) {
  const control = new AbortController();
  const user = (content: string) => ({ role: "user" as const, content, timestamp: Date.now() });
  const event: SessionBeforeCompactEvent = {
    type: "session_before_compact", branchEntries: [], reason, willRetry: reason === "overflow", customInstructions,
    signal: control.signal, preparation: {
      firstKeptEntryId: "tail", tokensBefore: 204800, isSplitTurn: !!prefix, previousSummary,
      messagesToSummarize: history ? [user(history)] : [], turnPrefixMessages: prefix ? [user(prefix)] : [],
      fileOps: { read: new Set(), written: new Set(), edited: new Set() },
      settings: { enabled: true, keepRecentTokens: 40, reserveTokens },
    },
  };
  cache.begin(event);
  const stop = new Error("captured segment");
  let result: ReturnType<AutoCompaction["prepare"]>;
  await expect(compact(event.preparation, { ...model, ...route }, undefined, undefined, customInstructions,
    differentSignal ? new AbortController().signal : control.signal, thinking, (model, context, options) => {
      const original = structuredClone(context);
      result = cache.prepare(model, context, options);
      expect(context).toEqual(original);
      throw stop;
    })).rejects.toBe(stop);
  return { result, control };
}

async function remember(cache: AutoCompaction, options?: Parameters<typeof segment>[1]) {
  const { result } = await segment(cache, options);
  if (!result || result.hit) throw Error("expected a fresh automatic segment");
  result.capped();
  expect(cache.finish(true)).toMatchObject({ hit: false });
}

it("keys capped update history by its own serialized material and effective policy, not the prefix or trigger", async () => {
  const cache = new AutoCompaction();
  const original = { previousSummary: "previous facts" };
  await remember(cache, original);
  const probe = async (changes: Parameters<typeof segment>[1]) => {
    const { result } = await segment(cache, { ...original, ...changes });
    cache.finish(false);
    return result?.hit;
  };
  expect(await probe({ prefix: "changed", reason: "overflow" })).toBe(true);
  expect(await probe({ prefix: "" })).toBe(true);
  for (const change of [{ previousSummary: "changed" }, { history: "changed" }, { reserveTokens: 8192 },
    { route: { contextWindow: 128000 } }, { route: { id: "other" } }, { route: { baseUrl: "http://other.invalid" } }]) {
    expect(await probe(change)).toBe(false);
  }
  expect(await probe({ thinking: "low" })).toBe(false);
  expect((await segment(new AutoCompaction(), original)).result?.hit).toBe(false);
  cache.dispose();
  expect(await probe({})).toBe(false);
});

it("recognizes a capped prefix before redoing changed history but allows a changed prefix or budget", async () => {
  const cache = new AutoCompaction();
  await remember(cache, { history: "" });
  expect((await segment(cache, { history: "new history", previousSummary: "new", reason: "overflow" })).result?.hit).toBe(true);
  expect(cache.finish(true)).toEqual({ hit: true, overflow: true });
  expect((await segment(cache, { prefix: "changed" })).result?.hit).toBe(false);
  cache.finish(false);
  expect((await segment(cache, { reserveTokens: 8192 })).result?.hit).toBe(false);
});

it("passes manual, custom and unrelated requests through even with known capped material", async () => {
  const cache = new AutoCompaction();
  await remember(cache);
  for (const change of [{ reason: "manual" as const }, { customInstructions: "focus on decisions" }, { differentSignal: true }]) {
    expect((await segment(cache, change)).result).toBeUndefined();
    expect(cache.finish(true)).toBeUndefined();
  }
});

it("never records an unknown failure, cancellation, late result or successful checkpoint as capped", async () => {
  const cache = new AutoCompaction();
  const { result: late } = await segment(cache);
  expect(cache.finish(true)).toBeUndefined();
  const { result, control } = await segment(cache);
  if (!result || result.hit || !late || late.hit) throw Error("unexpected hit after unknown failure");
  result.capped();
  control.abort();
  expect(cache.finish(true)).toBeUndefined();
  const fresh = await segment(cache);
  expect(fresh.result?.hit).toBe(false);
  late.capped();
  expect(cache.finish(true)).toBeUndefined();
  const success = await segment(cache);
  if (!success.result || success.result.hit) throw Error("unexpected hit after late result");
  success.result.capped();
  expect(cache.finish(false)).toBeUndefined();
  await remember(cache);
});
