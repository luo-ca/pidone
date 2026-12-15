import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TaskEvent } from "../shared/contracts";
import type { TaskTeamSummary, TeamMemberSummary } from "../shared/worker-observability";
import { api } from "./api";

export const teamKey = (id: string) => ["task-team", id] as const;
type Patch = { seq: number; member: TeamMemberSummary };
const states = new WeakMap<QueryClient, Map<string, { patches: Map<string, Patch>; timer?: ReturnType<typeof setTimeout> }>>();
function state(client: QueryClient, id: string) {
  let projects = states.get(client);
  if (!projects) states.set(client, projects = new Map());
  let entry = projects.get(id);
  if (!entry) projects.set(id, entry = { patches: new Map() });
  return entry;
}
export function mergeSnapshot(client: QueryClient, id: string, previous: TaskTeamSummary | undefined, incoming: TaskTeamSummary): TaskTeamSummary {
  const base = previous && previous.seq > incoming.seq ? previous : incoming;
  const patches = state(client, id).patches;
  const members = base.members.map(member => {
    const previousMember = previous?.members.find(row => row.id === member.id);
    // Executions never restart under the same ID, even if a late read has a
    // higher event watermark than the terminal fact already observed.
    if (previousMember && previousMember.status !== "running" && member.status === "running") return previousMember;
    const patch = patches.get(member.id);
    if (!patch || patch.seq <= base.seq) return member;
    // An execution terminal fact must not be undone by an older running patch.
    if (member.status !== "running" && patch.member.status === "running") return member;
    return patch.member;
  });
  for (const [key, patch] of patches) if (patch.seq <= base.seq) patches.delete(key);
  return { ...base, members };
}
export function useTaskTeam(id: string, enabled: boolean) {
  const client = useQueryClient();
  return useQuery({
    queryKey: teamKey(id), enabled, retry: false, refetchOnWindowFocus: false,
    queryFn: ({ signal }) => api<TaskTeamSummary>(`/api/tasks/${id}/monitor/team`, undefined, { signal }),
    structuralSharing: (old, incoming) => mergeSnapshot(client, id, old as TaskTeamSummary | undefined, incoming as TaskTeamSummary),
  });
}

export function refreshTeamEvent(client: QueryClient, event: TaskEvent) {
  const id = event.taskId;
  if (!id) return;
  const entry = state(client, id);
  const patch = event.data.teamMember as TeamMemberSummary | undefined;
  if (patch?.id) {
    const current = client.getQueryData<TaskTeamSummary>(teamKey(id));
    const prior = entry.patches.get(patch.id);
    if ((!current || event.seq > current.seq) && (!prior || event.seq > prior.seq)) {
      entry.patches.set(patch.id, { seq: event.seq, member: patch });
      if (current) client.setQueryData(teamKey(id), mergeSnapshot(client, id, current, current));
    }
  }
  if (!(event.data.teamChanged || event.data.monitorChanged || event.data.workItemId || event.data.workItemStatus || event.data.execution) || entry.timer) return;
  entry.timer = setTimeout(() => {
    entry.timer = undefined;
    void client.invalidateQueries({ queryKey: teamKey(id), refetchType: "active" });
    void client.invalidateQueries({ queryKey: ["task-execution-detail", id], refetchType: "active" });
  }, 200);
}
