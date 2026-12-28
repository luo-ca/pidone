import React from "react";
import { useQuery } from "@tanstack/react-query";
import type { MonitorExecution, MonitorModelActivity, TaskView } from "../../shared/contracts";
import type { WorkerActivity, WorkerExecutionDetail as Detail } from "../../shared/worker-observability";
import { api, ApiError } from "../api";
import { useEvolutionActivitySession } from "../evolution-activity";
import { useI18n } from "../i18n";
import { workerExecutionMessages as m } from "../i18n/worker-execution.messages";
import { taskTeamMessages as team } from "../i18n/task-team.messages";
import { presentError } from "../presentation";
import { formatToken } from "../tokens";
import { TaskLog } from "./task-log";
import { Avatar, Button } from "./ui";
import { MemberStatus } from "./team-member";
import "./worker-execution-detail.css";

export function TokenValue({ value }: { value: number }) {
  const { locale } = useI18n();
  const compact = formatToken(value, locale)!;
  const full = value.toLocaleString(locale);
  return (
    <span className="task-monitor-token" data-action-hint={full} data-compact={compact} data-exact={full}>
      <span aria-hidden="true">{compact}</span>
      <span className="sr-only">{full}</span>
    </span>
  );
}

function ContextUsage({ context }: { context: MonitorExecution["context"] }) {
  const { t, locale } = useI18n();
  const percent = context?.percent;
  const pressure = percent == null ? "pressureUnknown" : percent >= 85 ? "pressureHigh" : percent >= 60 ? "pressureMedium" : "pressureLow";
  return <div className="worker-execution-context">
    <dt>{t(m, "context")}</dt>
    <dd>
      <span>{context?.tokens == null ? "—" : <TokenValue value={context.tokens} />} / {context?.window == null ? "—" : <TokenValue value={context.window} />}</span>
      <span className={`worker-context-pressure ${pressure}`}>{percent == null ? "—" : `${percent.toLocaleString(locale)}%`} · {t(team, pressure)}</span>
    </dd>
  </div>;
}

const TOOL_ACTIVITY = new Set(["read", "write", "search", "command", "tool"]);
const ACTIVITY_HINT_DELAY = 60_000;

function ExecutionActivity({ activity: { current, lastActivityAt }, running }: { activity: WorkerActivity; running: boolean }) {
  const { t, locale } = useI18n();
  const connected = useEvolutionActivitySession(running);
  const hintSince = current ? (TOOL_ACTIVITY.has(current.kind) ? current.startedAt : null) : lastActivityAt;
  const startedAt = hintSince ? Date.parse(hintSince) : NaN;
  const deadline = connected && Number.isFinite(startedAt) ? startedAt + ACTIVITY_HINT_DELAY : null;
  const [, refreshHint] = React.useReducer((n: number) => n + 1, 0);
  const hintReady = deadline != null && Date.now() >= deadline;
  React.useEffect(() => {
    if (deadline == null || hintReady) return;
    // A local presentation deadline, not a poll or another server read.
    const timer = setTimeout(refreshHint, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline, hintReady]);
  const hint = hintReady ? t(team, current ? "longTool" : "silent") : null;
  return <>
    <div><dt>{t(m, "currentActivity")}</dt><dd>
      {!connected && running && `${t(team, "lastKnown")}: `}
      {current ? t(team, `activity_${current.kind}`) : lastActivityAt ? t(team, "activityMissing") : "—"}
      {current?.target && ` · ${current.target}`}
      {hint && <span className="worker-activity-hint">{hint}</span>}
    </dd></div>
    <div><dt>{t(m, "activity")}</dt><dd>{lastActivityAt ? <time dateTime={lastActivityAt}>{new Date(lastActivityAt).toLocaleString(locale)}</time> : "—"}</dd></div>
  </>;
}

function ModelHistory({ history }: { history: MonitorModelActivity | undefined }) {
  const { t, locale } = useI18n();
  if (!history || history.collection === "unrecorded") return null;
  const items = [
    ...history.attempts.map(a => ({ interval: a, label: t(m, a.purpose === "compaction" || a.purpose === "summary" ? "summaryAttempt" : "modelAttempt"), state: a.outcome ? t(m, `model_${a.outcome}`) : t(m, `interval_${a.state}`), retryOf: a.retryOf })),
    ...history.phases.map(p => ({ interval: p, label: t(m, p.kind === "http_503" ? "retry503" : p.kind === "sdk_retry" ? "retryWait" : "compaction"), state: p.outcome ? t(m, `settlement_${p.outcome}`) : t(m, `interval_${p.state}`), retryOf: null })),
  ].sort((a, b) => a.interval.id - b.interval.id);
  if (!items.length) return null;
  return <section>
    <h3>{t(m, "modelHistory")}</h3>
    <ol className="worker-model-history">{items.map(({ interval, label, state, retryOf }) => <li key={interval.id}>
      <span>{label} #{interval.id} · {state}{retryOf != null && ` · ${t(m, "retryOf")} #${retryOf}`}</span>
      <time dateTime={interval.startedAt}>{new Date(interval.startedAt).toLocaleString(locale)}</time>
    </li>)}</ol>
  </section>;
}

export function WorkerExecutionDetail({ task, id }: { task: TaskView; id: string }) {
  const { t, locale } = useI18n();
  const query = useQuery({ queryKey: ["task-execution-detail", task.id, id], queryFn: ({ signal }) => api<Detail>(`/api/tasks/${encodeURIComponent(task.id)}/monitor/executions/${encodeURIComponent(id)}`, undefined, { signal }), retry: false });
  const [filter, setFilter] = React.useState("all");
  if (query.isPending) return <p className="task-monitor-loading" role="status">{t(m, "loading")}</p>;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404 && query.error.code === "EXECUTION_NOT_FOUND") {
      return <p className="task-monitor-loading" role="status">{t(m, "notFound")}</p>;
    }
    return <div className="task-monitor-error"><p role="alert">{t(m, "failed")} {presentError(locale, query.error)}</p><Button type="button" size="small" variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>{t(m, "retry")}</Button></div>;
  }
  const { execution: e, work, settlement, result, events, activity } = query.data;
  const list = (label: string, values: string[]) => <div><dt>{label}</dt><dd>{values.length ? <ul>{values.map((v, i) => <li key={i}>{v}</li>)}</ul> : "—"}</dd></div>;
  return <div className="worker-execution-detail">
    <div className="worker-execution-identity"><Avatar seed={e.id} small /><div className="worker-execution-name"><h2>{e.name}</h2><p className="worker-execution-id">{e.id}</p></div><dl className="worker-execution-summary"><div><dt className="sr-only">{t(m, "execution")}</dt><dd><MemberStatus status={e.status} /></dd></div><div><dt>{t(m, "elapsed")}</dt><dd>{Math.floor(e.elapsedMs / 1000).toLocaleString(locale)} s</dd></div></dl></div>
    <dl className="worker-execution-facts">
      <div className="worker-execution-model"><dt>{t(m, "model")}</dt><dd>{e.model}</dd></div>
      <div><dt>{t(m, "thinking")}</dt><dd>{e.thinkingLevel ?? "—"}</dd></div>
      <ContextUsage context={e.context} />
      <div><dt>{t(m, "compactions")}</dt><dd>{e.compactions ?? "—"}</dd></div>
    </dl>
    <dl className="worker-execution-usage">
      <div><dt>{t(m, "usage")}</dt><dd>{e.usage == null ? "—" : <TokenValue value={e.usage.total} />}</dd></div>
      {(["input", "output", "reasoning", "cacheRead", "cacheWrite"] as const).map(key => {
        const value = e.usage?.[key];
        return <div key={key}><dt>{t(m, key)}</dt><dd>{value == null ? "—" : <TokenValue value={value} />}</dd></div>;
      })}
      <div><dt>{t(m, "hitRate")}</dt><dd>{e.usage?.hitRate == null ? "—" : `${e.usage.hitRate.toLocaleString(locale, { maximumFractionDigits: 1 })}%`}</dd></div>
    </dl>
    <dl className="worker-execution-activity"><ExecutionActivity activity={activity} running={e.status === "running"} /></dl>
    <section><h3>{t(m, "assignment")}</h3>{work ? <dl><div><dt>{t(m, "revision")}</dt><dd>{work.goalRevision} · {work.workItemId}</dd></div><div><dt>{t(m, "objective")}</dt><dd>{work.objective}</dd></div><div><dt>{t(m, "assignment")}</dt><dd>{work.assignment}</dd></div>{list(t(m, "paths"), work.ownedPaths)}{list(t(m, "dependencies"), work.dependencies)}{list(t(m, "criteria"), work.acceptanceCriteria)}{list(t(m, "artifacts"), work.expectedArtifacts)}</dl> : <p>{t(m, "unavailable")}</p>}</section>
    <section><h3>{t(m, "result")}</h3><p>{result ?? t(m, "none")}</p><h3>{t(m, "settlement")}</h3><p>{settlement ? [t(m, `settlement_${settlement.status}`), settlement.result, settlement.reason].filter(Boolean).join(" · ") : t(m, "none")}</p><h3>{t(m, "delivery")}</h3><p>{t(m, "deliveryNote")}</p></section>
    <ModelHistory history={e.modelActivity} />
    <section><h3>{t(m, "events")}</h3><TaskLog task={{ ...task, events }} filter={filter} setFilter={setFilter} /></section>
  </div>;
}
