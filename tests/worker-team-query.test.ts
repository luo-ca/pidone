import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { TaskEvent } from "../src/shared/contracts";
import type { TaskTeamSummary } from "../src/shared/worker-observability";
import { mergeSnapshot, refreshTeamEvent, teamKey } from "../src/web/task-team-query";

describe("team event cache", () => {
  it("merges independent patches over late snapshots without treating patch seq as a complete watermark", () => {
    const client = new QueryClient();
    const a = { id: "a", name: "old a", status: "running" } as TaskTeamSummary["members"][number];
    const b = { id: "b", name: "old b", status: "running" } as TaskTeamSummary["members"][number];
    const event = (seq: number, data: object) => ({ taskId: "T", seq, data }) as TaskEvent;
    refreshTeamEvent(client, event(12, { teamMember: { ...a, name: "new a" } }));
    refreshTeamEvent(client, event(11, { teamMember: { ...b, name: "new b" } }));
    const base = { taskId: "T", seq: 10, members: [a, b], unstarted: [] };
    const merged = mergeSnapshot(client, "T", undefined, base);
    expect(merged.members.map(m => m.name)).toEqual(["new a", "new b"]);
    const next = mergeSnapshot(client, "T", merged, { ...base, seq: 11, unstarted: [{ workItemId: "x" }] } as TaskTeamSummary);
    expect(next.unstarted).toHaveLength(1);
    expect(next.members[0]?.name).toBe("new a");
    expect(mergeSnapshot(client, "T", next, { ...base, seq: 9 }).seq).toBe(11);
  });
  it("ignores replayed patches and batches invalidation per project client", async () => {
    vi.useFakeTimers();
    const client = new QueryClient();
    const member = { id: "W-1", name: "old" } as TaskTeamSummary["members"][number];
    client.setQueryData(teamKey("T-1"), { taskId: "T-1", seq: 5, members: [member], unstarted: [] });
    const event = (seq: number, data: object) => ({ taskId: "T-1", seq, data }) as TaskEvent;
    refreshTeamEvent(client, event(4, { teamMember: { ...member, name: "stale" } }));
    expect(client.getQueryData<TaskTeamSummary>(teamKey("T-1"))?.members[0]?.name).toBe("old");
    refreshTeamEvent(client, event(6, { teamMember: { ...member, name: "new" } }));
    expect(client.getQueryData<TaskTeamSummary>(teamKey("T-1"))?.members[0]?.name).toBe("new");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    refreshTeamEvent(client, event(7, { teamChanged: true }));
    refreshTeamEvent(client, event(8, { monitorChanged: true }));
    await vi.advanceTimersByTimeAsync(200);
    expect(invalidate).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
