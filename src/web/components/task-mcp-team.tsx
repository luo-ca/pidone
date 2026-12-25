import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { executionRoles, type TaskMcpIssue, type TaskMcpTeamInput, type TaskMcpTeamState, type TaskMcpTeamView } from "../../shared/execution-presets";
import { api, ApiError, taskMcpTeamKey } from "../api";
import { useI18n } from "../i18n";
import { teamMatrixMessages as m } from "../i18n/team-matrix.messages";
import { presentError } from "../presentation";
import { ExecutionHandoffError, HandoffIcon, postExecutionHandoff, roleName } from "./execution-presets";
import { isMcpTeamConflict, mcpIssueKey, rebaseMcp, sameMcp, taskMcpRows, unavailableMcp, type MatrixMcp, type TeamMcp } from "./mcp-role-selection";

const hiddenIssues = (view: TaskMcpTeamView) => view.issues.filter(issue => !!issue.redactedToolCount);

/** The group has its own draft, concurrency baseline and recovery. A reload never writes either group. */
export function useTaskMcpTeam(taskId: string, lifecycle: { alive(): boolean; saved(): void; settled(): void }) {
  const { t, locale } = useI18n();
  const path = `/api/tasks/${encodeURIComponent(taskId)}/mcp-team`;
  const key = [...taskMcpTeamKey, taskId] as const;
  const client = useQueryClient();
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => api<TaskMcpTeamView>(path, undefined, { signal }),
    retry: false, refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false });
  const [edit, setEdit] = useState<{ baseline: TaskMcpTeamView; draft: TeamMcp; removed: Set<string> }>();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const current = query.isFetchedAfterMount ? query.data : undefined;
  const baseline = edit?.baseline ?? current;
  const draft = edit?.draft ?? baseline?.mcp;
  const removed = edit?.removed;
  const hiddenBaseline = current ? hiddenIssues(current) : [];
  const hidden = hiddenBaseline.filter(issue => !removed?.has(mcpIssueKey(issue)));
  const dirty = !!(baseline && draft && (!sameMcp(baseline.mcp, draft) || removed?.size));
  const invalid = !!(draft && current && unavailableMcp(draft, current.available)) || !!hidden.length;
  const invalidMessage = invalid && dirty ? <p className="ep-task-error" role="alert">{t(m, "mcpReview")}</p> : null;
  const mutation = useMutation({ retry: false,
    mutationFn: (input: TaskMcpTeamInput) => postExecutionHandoff<TaskMcpTeamState>(path, input),
    onSuccess: saved => {
      const next = (value: TaskMcpTeamView): TaskMcpTeamView => ({ ...value, ...saved, issues: [] });
      void client.cancelQueries({ queryKey: key });
      client.setQueryData<TaskMcpTeamView>(key, value => value && next(value));
      void client.invalidateQueries({ queryKey: key });
      if (!lifecycle.alive()) return;
      setEdit(undefined);
      setMessage("");
      lifecycle.saved();
    },
    onSettled: lifecycle.settled,
  });
  const failure = mutation.error;
  const changedElsewhere = !!(edit && current && edit.baseline.version !== current.version);
  const conflict = failure instanceof ApiError && failure.code === "TASK_MCP_TEAM_CHANGED";
  const needsReload = changedElsewhere || (!!failure && (conflict || isMcpTeamConflict(failure) || !(failure instanceof ApiError) || failure.status >= 500 || failure.code === "TASK_MCP_TEAM_UNCHANGED"));
  const reload = async () => {
    if (checking) return;
    setChecking(true);
    const result = await query.refetch({ cancelRefetch: false });
    if (!lifecycle.alive()) return;
    setChecking(false);
    if (!result.isSuccess || !result.data) return;
    const latest = result.data;
    setEdit(before => before ? {
      baseline: latest, draft: rebaseMcp(before.baseline.mcp, before.draft, latest.mcp),
      removed: new Set(hiddenIssues(latest).map(mcpIssueKey).filter(issue => before.removed.has(issue))),
    } : undefined);
    mutation.reset();
    setMessage(t(m, "mcpRebased"));
  };
  const matrix: MatrixMcp | undefined = current && baseline && draft && {
    limit: current.available, base: baseline.mcp, draft, hidden,
    rows: taskMcpRows(current, draft, hidden),
    onChange: draft => { setEdit({ baseline, draft, removed: removed ?? new Set() }); setMessage(""); if (!needsReload) mutation.reset(); },
    removeHidden: id => { setEdit({ baseline, draft, removed: new Set([...(removed ?? []), id]) }); setMessage(""); },
  };
  const ready = !!(current && baseline && draft) && !query.isError;
  const canApply = ready && dirty && !invalid && !needsReload && !checking && !mutation.isPending;
  const mcpIssues = [
    ...(current?.issues.filter(issue => hidden.includes(issue) || issue.toolNames?.some(name => draft?.[issue.role].some(scope =>
      scope.serverId === issue.serverId && scope.connectionVersion === issue.connectionVersion && scope.toolNames.includes(name)))) ?? []),
    ...(failure instanceof ExecutionHandoffError ? failure.mcpIssues : []),
  ];
  const status = query.isError || failure || changedElsewhere ? <div className="ep-health" role="alert">
    <div>{query.isError ? `${t(m, "readMcpFailed")} ${presentError(locale, query.error)}` : conflict || changedElsewhere ? t(m, "mcpConflict") :
      isMcpTeamConflict(failure) ? t(m, "mcpReview") : `${t(m, "mcpApplyFailed")} ${presentError(locale, failure)}`}
      {mcpIssues.length > 0 && <IssueItems issues={mcpIssues} matrix={matrix} />}</div>
    {(query.isError || needsReload) && <HandoffIcon icon={RotateCcw} label={t(m, "reloadMcp")} onClick={() => void reload()} disabled={checking || mutation.isPending} />}
  </div> : !current ? <p className="ep-hint" role="status">{t(m, "readingMcp")}</p> :
    mcpIssues.length > 0 ? <div className="ep-health" role="alert"><IssueItems issues={mcpIssues} matrix={matrix} /></div> : null;
  const changeLines = baseline && draft ? executionRoles.flatMap(role => {
    const label = (serverId: string) => current?.servers.find(s => s.id === serverId)?.name ?? serverId;
    const candidates = (scope: TeamMcp[typeof role][number], other: TeamMcp) => {
      const names = other[role].find(item => item.serverId === scope.serverId && item.connectionVersion === scope.connectionVersion)?.toolNames ?? [];
      return scope.toolNames.filter(name => !names.includes(name)).map(name => `${label(scope.serverId)} / ${name}`);
    };
    return [
      ...draft[role].flatMap(scope => candidates(scope, baseline.mcp).map(text => ({ role, text, kind: "added" as const }))),
      ...baseline.mcp[role].flatMap(scope => candidates(scope, draft).map(text => ({ role, text, kind: "removed" as const }))),
      ...hiddenBaseline.filter(issue => issue.role === role && removed?.has(mcpIssueKey(issue))).map(issue => ({ role,
        text: `${label(issue.serverId)} / ${t(m, "hiddenTool", { count: issue.redactedToolCount ?? 0 })}`, kind: "removed" as const })),
    ];
  }) : [];
  return {
    matrix, status: status ?? invalidMessage, changeLines, message, dirty, canApply, pending: mutation.isPending, saved: current,
    submit() { if (canApply && baseline && draft) mutation.mutate({ expectedVersion: baseline.version, mcp: draft }); },
  };
}

function IssueItems({ issues, matrix }: { issues: TaskMcpIssue[]; matrix?: MatrixMcp }) {
  const { t } = useI18n();
  return <ul className="ep-issues">{issues.map((issue, index) => {
    const server = matrix?.rows.find(row => row.id === issue.serverId && row.connectionVersion === issue.connectionVersion)?.name ?? issue.serverId;
    return <li key={index}>{t(m, "mcpIssue", { role: roleName[issue.role], subject: [server, ...(issue.toolNames ?? [])].join(" / "), reason: t(m, issue.code) })}</li>;
  })}</ul>;
}
