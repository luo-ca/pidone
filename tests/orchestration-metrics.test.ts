import { expect, it } from "vitest";
import { lastWorkItemSettlement, leadPhases, modelRequests, readyWait, reviewMetrics, summarize, withoutModelErrors } from "../scripts/orchestration-metrics.js";

it("counts actual requests by attempt start, preserving overlapping Worker time and unknown boundaries", () => {
  const iso = (n: number) => new Date(n).toISOString();
  const workers = [{ start: iso(20) }, { start: iso(30) }];
  const calls = [15, 20, 60, 80].map((n, i) => ({ startedAt: iso(n), requests: i + 1 }));
  expect(leadPhases(10, 80, workers, 60, calls)).toEqual({
    beforeMs: 10, workerMs: 40, closingMs: 20,
    beforeRequests: 1, duringRequests: 2, closingRequests: 3, afterDeliveryRequests: 4
  });
  expect(leadPhases(10, null, workers, 60, [{ startedAt: iso(15), requests: null }]))
    .toMatchObject({ beforeRequests: null, closingMs: null, closingRequests: null, afterDeliveryRequests: null });
  expect(leadPhases(10, 80, [], 60, calls)).toMatchObject({ beforeMs: null, workerMs: null, closingMs: null });
  expect(leadPhases(10, 80, [{}], 60, calls).workerMs).toBeNull();
  const ok = { failed: 0, retries: 0, http503: 0 };
  expect(withoutModelErrors([[ok, ok, ok], [ok, { ...ok, retries: 1 }, ok], [ok, ok, { ...ok, http503: 1 }]]))
    .toEqual([[ok, ok, ok]]);
});

it("ends the Worker phase on the last settlement even if that assignment never started", () => {
  const events = [
    { id: "A", stage: "queued", time: 15 },
    { id: "B", stage: "queued", time: 25 },
    { id: "A", stage: "completed", time: 50 },
    { id: "B", stage: "cancelled", time: 60 },
  ];
  const workers = [{ start: new Date(20).toISOString() }, {}];
  const calls = [{ startedAt: new Date(55).toISOString(), requests: 1 }];
  const last = lastWorkItemSettlement(events);
  expect(last).toBe(60);
  expect(leadPhases(10, 80, workers, last, calls)).toMatchObject({
    workerMs: 40, closingMs: 20, duringRequests: 1, closingRequests: 0,
  });
  const incomplete = lastWorkItemSettlement(events.slice(0, -1));
  expect(leadPhases(10, 80, workers, incomplete, calls)).toMatchObject({
    beforeMs: 10, workerMs: null, closingMs: null, duringRequests: null, closingRequests: null,
  });
});

it("counts the last prerequisite or later admission and separates returned reservations", () => {
  const events = ["queued", "dependencies", "path", "reserved", "returned", "slot", "reserved", "started"]
    .map((stage, i) => ({ id: "s", stage, time: 10 * i, schedulingSeq: i || undefined }));
  expect(readyWait([...events, { id: "a", stage: "completed", time: 20 }], "s", ["a"])).toEqual({
    totalMs: 40, initializationMs: 10, waits: { path: 10, recheck: 10, slot: 10 },
  });
  expect(readyWait(events, "s", ["a"])).toBeNull();
  expect(readyWait(events.slice(0, -1), "s", [])).toBeNull();
  expect(readyWait([...events, { id: "a", stage: "completed", time: -500 }], "s", ["a"])?.totalMs).toBe(60);
});

it("keeps only confirmed wait boundaries when scheduling evidence is incomplete", () => {
  const events = ["queued", "path", "reserved", "returned", "slot", "reserved", "started"]
    .map((stage, i) => ({ id: "s", stage, time: 10 * i, schedulingSeq: i || undefined }));
  for (const missing of ["returned", "slot"]) {
    expect(readyWait(events.filter(e => e.stage !== missing), "s", []))
      .toEqual({ totalMs: 50, initializationMs: 10, waits: null });
  }
  expect(readyWait(events.filter(e => e.schedulingSeq !== 5), "s", [])).toBeNull();
  expect(readyWait(events.map(e => ({ ...e, schedulingSeq: undefined })), "s", []))
    .toEqual({ totalMs: 50, initializationMs: 10, waits: null });
});

it("counts HTTP retries and compression requests without counting waits or assuming missing reports are zero", () => {
  expect(modelRequests([{requests: 3}, {requests: 1}, {requests: null}]))
    .toEqual({requests: 4, attempts: 3, unknownRequests: 1});
  expect(modelRequests([{requests: null}]).requests).toBeNull();
  expect(reviewMetrics()).toMatchObject({ firstPass: null, classified: null, recovery: null, reworkMs: null });
});

it("includes failed work, preserves unknown classifications and merges overlapping time", () => {
  const a = { ...reviewMetrics({ taskId: "one", checks: ["duplicate", "necessary", "unknown"],
    rework: [{interval:[100,140],tokens:12},{interval:[120,150],tokens:30}],
    recovery: [{failed:100,authorized:300,progress:330},{failed:400,authorized:null,progress:null}],
    interventions: [[10,30]], firstPass: "failed" }),
    status: "failed", tokens: 50, deliveryMs: null, activeMs: 60, firstE2EMs: null, criticalWait: null };
  expect(a).toMatchObject({reworkMs:50,reworkTokens:42,interventionMs:20,unknown:1,
    recovery:[{totalMs:230,externalMs:200,afterAuthorizationMs:30},{totalMs:null,externalMs:null,afterAuthorizationMs:null}]});
  expect(summarize([a]).recordedTokensPerAcceptedTask).toBeNull();
  expect(summarize([a, {...a, status:"completed", tokens:100, firstPass:"passed", activeMs:90, deliveryMs:250}]))
    .toMatchObject({recordedTokensPerAcceptedTask:150, firstPassRate:0.5, duplicateRate:0.5, medianDeliveryMs:250,
      medianActiveMs:75, deliveryRate:0.5});
});
