import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { Store } from "../src/server/store";
import { applyTeamNotification } from "../src/web/api";
import { mergeSnapshot, teamKey } from "../src/web/task-team-query";
import type { TaskTeamSummary } from "../src/shared/worker-observability";

describe("team notification path", () => {
  it("routes actual store activity notifications only to coalesced narrow queries", async () => {
    vi.useFakeTimers();
    const store = new Store(":memory:");
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const set = vi.spyOn(client, "setQueryData");
    const events: unknown[] = [];
    const off = store.onEvent(event => { events.push(event); expect(applyTeamNotification(client, event)).toBe(true); });
    for (let i = 0; i < 160; i++) store.saveWorkerActivity("T", "W", { current: null, lastActivityAt: String(i) });
    store.saveWorkerActivity("T", "W", { current: null, lastActivityAt: "159" });
    expect(events).toHaveLength(160);
    expect(JSON.stringify(events)).not.toContain("lastActivityAt");
    expect(set).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual([
      ["task-team", "T"], ["task-execution-detail", "T"],
    ]);
    off();
    store.close();
    vi.useRealTimers();
  });
  it("does not resurrect terminal execution on a later-watermark stale read", () => {
    const client = new QueryClient();
    const finished = { id: "W", status: "completed" } as TaskTeamSummary["members"][number];
    const previous = { taskId: "T", seq: 10, members: [finished], unstarted: [] };
    const incoming = { ...previous, seq: 11, members: [{ ...finished, status: "running" as const }] };
    expect(mergeSnapshot(client, "T", previous, incoming).members[0]?.status).toBe("completed");
  });
});
