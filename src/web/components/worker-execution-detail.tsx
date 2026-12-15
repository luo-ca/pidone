import React from "react";
import { useQuery } from "@tanstack/react-query";
import type { MonitorModelActivity, TaskView } from "../../shared/contracts";
import type { WorkerExecutionDetail as Detail } from "../../shared/worker-observability";
import { api } from "../api";
import { useI18n } from "../i18n";
import { workerExecutionMessages as m } from "../i18n/worker-execution.messages";
import { taskTeamMessages as team } from "../i18n/task-team.messages";
import { presentError } from "../presentation";
import { TaskLog } from "./task-log";
import "./worker-execution-detail.css";

function ModelHistory({ history }: { history: MonitorModelActivity | undefined }) {
  const { t, locale } = useI18n();
  if (!history || history.collection === "unrecorded") return null;
  const items = [
    ...history.attempts.map(a => ({ interval: a, label: t(m, "modelAttempt"), state: a.outcome ? t(m, `model_${a.outcome}`) : t(m, `interval_${a.state}`), retryOf: a.retryOf })),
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
  if (query.isPending) return <p>{t(m, "loading")}</p>;
  if (query.isError) return <p role="alert">{t(m, "failed")} {presentError(locale, query.error)} <button type="button" onClick={() => void query.refetch()}>{t(m, "retry")}</button></p>;
  const { execution: e, work, settlement, result, events, activity } = query.data;
  const list = (label: string, values: string[]) => <div><dt>{label}</dt><dd>{values.length ? <ul>{values.map((v, i) => <li key={i}>{v}</li>)}</ul> : "—"}</dd></div>;
  return <div className="worker-execution-detail">
    <h2>{e.name}</h2><p className="worker-execution-id">{e.id}</p>
    <dl className="worker-execution-facts">
      <div><dt>{t(m, "execution")}</dt><dd>{t(team, e.status)}</dd></div><div><dt>{t(m, "model")}</dt><dd>{e.model}</dd></div>
      <div><dt>{t(m, "thinking")}</dt><dd>{e.thinkingLevel ?? "—"}</dd></div><div><dt>{t(m, "elapsed")}</dt><dd>{Math.floor(e.elapsedMs / 1000).toLocaleString(locale)} s</dd></div>
      <div><dt>{t(m, "context")}</dt><dd>{e.context?.tokens != null ? `${e.context.tokens.toLocaleString(locale)} / ${e.context.window.toLocaleString(locale)} (${e.context.percent == null ? "—" : `${e.context.percent.toLocaleString(locale)}%`})` : "—"}</dd></div>
      <div><dt>{t(m, "compactions")}</dt><dd>{e.compactions ?? "—"}</dd></div><div><dt>{t(m, "usage")}</dt><dd>{e.usage?.total.toLocaleString(locale) ?? "—"}</dd></div><div><dt>{t(m, "hitRate")}</dt><dd>{e.usage?.hitRate == null ? "—" : `${e.usage.hitRate.toLocaleString(locale, { maximumFractionDigits: 1 })}%`}</dd></div>
      {(["input", "output", "cacheRead", "cacheWrite", "reasoning"] as const).map(key => <div key={key}><dt>{t(m, key)}</dt><dd>{e.usage?.[key]?.toLocaleString(locale) ?? "—"}</dd></div>)}
      <div><dt>{t(m, "currentActivity")}</dt><dd>{activity.current ? <>{t(team, `activity_${activity.current.kind}`)}{activity.current.target ? ` · ${activity.current.target}` : ""}</> : t(team, "activityMissing")}</dd></div>
      <div><dt>{t(m, "activity")}</dt><dd>{activity.lastActivityAt ? new Date(activity.lastActivityAt).toLocaleString(locale) : "—"}</dd></div>
    </dl>
    <section><h3>{t(m, "assignment")}</h3>{work ? <dl><div><dt>{t(m, "revision")}</dt><dd>{work.goalRevision} · {work.workItemId}</dd></div><div><dt>{t(m, "objective")}</dt><dd>{work.objective}</dd></div><div><dt>{t(m, "assignment")}</dt><dd>{work.assignment}</dd></div>{list(t(m, "paths"), work.ownedPaths)}{list(t(m, "dependencies"), work.dependencies)}{list(t(m, "criteria"), work.acceptanceCriteria)}{list(t(m, "artifacts"), work.expectedArtifacts)}</dl> : <p>{t(m, "unavailable")}</p>}</section>
    <section><h3>{t(m, "result")}</h3><p>{result ?? t(m, "none")}</p><h3>{t(m, "settlement")}</h3><p>{settlement ? [t(m, `settlement_${settlement.status}`), settlement.result, settlement.reason].filter(Boolean).join(" · ") : t(m, "none")}</p><h3>{t(m, "delivery")}</h3><p>{t(m, "deliveryNote")}</p></section>
    <ModelHistory history={e.modelActivity} />
    <section><h3>{t(m, "events")}</h3><TaskLog task={{ ...task, events }} filter={filter} setFilter={setFilter} /></section>
  </div>;
}
