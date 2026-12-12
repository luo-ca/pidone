import React, { useEffect, useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import type { ModelUsageRow, ModelUsageTotals, ProjectModelUsage } from "../../shared/model-usage";
import { api } from "../api";
import { getLocale, useI18n } from "../i18n";
import { modelUiMessages as m } from "../i18n/model-ui.messages";
import { formatRate, formatToken } from "../tokens";

function Token({ value }: { value: number }) {
  const locale = getLocale();
  return <span title={`${value.toLocaleString(locale)} Token`}>{formatToken(value, locale)}</span>;
}
const rate = (value: number | null) => formatRate(value, getLocale(), "—");

function Detail({ model }: { model: ModelUsageRow }) {
  const { t } = useI18n();
  const row = (name: string, usage: ModelUsageTotals, key: string) => <tr key={key}>
    <th scope="row">{name}</th><td><span className="usage-detail-label">{t(m, "totalTokens")}: </span><Token value={usage.total} /></td>
    <td><span className="usage-detail-label">{t(m, "cacheRead")}: </span><Token value={usage.cacheRead} /></td>
    <td><span className="usage-detail-label">{t(m, "cacheWrite")}: </span><Token value={usage.cacheWrite} /></td>
    <td><span className="usage-detail-label">{t(m, "hitRate")}: </span>{rate(usage.hitRate)}</td>
  </tr>;
  return <table className="usage-detail-table" aria-label={t(m, "detail", { model: model.modelId })}>
    <thead><tr><th>{t(m, "task")}</th><th>{t(m, "totalTokens")}</th><th>{t(m, "cacheRead")}</th><th>{t(m, "cacheWrite")}</th><th>{t(m, "hitRate")}</th></tr></thead>
    <tbody>{[...model.tasks].sort ( (a, b) => b.usage.total - a.usage.total).map((task) => row(task.title, task.usage, task.id))}</tbody>
    {model.main && <tfoot>{row(t(m, "mainConversation"), model.main, "main")}</tfoot>}
  </table>;
}

export function ModelUsage({ enabled, hidden }: { enabled: boolean; hidden: boolean }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [data, setData] = useState<ProjectModelUsage | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const load = async () => {
    setState("loading");
    try { setData(await api<ProjectModelUsage>("/api/model-usage")); setState("ready"); }
    catch { setState("error"); }
  };
  useEffect(() => { if (enabled && state === "idle") void load(); }, [enabled, state]);
  return <div className="model-view-scroll model-usage" role="tabpanel" id="model-panel-usage" aria-labelledby="model-tab-usage" hidden={hidden}>
    <div className="usage-context"><div><span>{t(m, "currentProject")}</span>{state === "ready" && data?.total != null && <div className="usage-project-total"><strong><Token value={data.total} /></strong> {t(m, "recordedTokens")}</div>}</div>
      {state === "ready" && <button type="button" onClick={() => void load()}><RefreshCw size={14} aria-hidden="true" />{t(m, "refresh")}</button>}</div>
    {state === "loading" && <p className="usage-message" role="status">{t(m, "usageLoading")}</p>}
    {state === "error" && <p className="usage-message" role="alert">{t(m, "usageError")} <button type="button" onClick={() => void load()}>{t(m, "usageRetry")}</button></p>}
    {state === "ready" && data && (data.models.length === 0 ? <p className="usage-message" role="status">{t(m, "usageEmpty")}</p> : <>
      <div className="usage-columns" aria-hidden="true"><span>{t(m, "model")}</span><span>{t(m, "projectShare")}</span><span>{t(m, "totalTokens")}</span><span>{t(m, "hitRate")}</span></div>
      <ul className="usage-list" aria-label={t(m, "modelsUsage")}>{[...data.models].sort((a, b) => b.usage.total - a.usage.total).map((model, index) => {
        const share = data.total != null && data.total > 0 ? model.usage.total / data.total : null;
        return <li key={model.id}>
        <button type="button" className="usage-row" aria-expanded={expanded === model.id} aria-controls={`usage-detail-${index}`} onClick={() => setExpanded(expanded === model.id ? null : model.id)}>
          <span className="usage-name"><ChevronRight size={14} /><span><strong>{model.modelId}</strong><small>{model.connection}{model.historical && ` · ${t(m, "historical")}`}</small></span></span>
          <span className="usage-share">{share != null && <><span className="usage-share-label">{t(m, "projectShare")}: </span><span className="usage-share-track" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} /></span><span>{(share * 100).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</span></>}</span>
          <span className="usage-value"><span className="usage-mobile-label">{t(m, "totalTokens")}: </span><Token value={model.usage.total} /></span><span className="usage-rate"><span className="usage-mobile-label">{t(m, "hitRate")}: </span>{rate(model.usage.hitRate)}</span>
        </button><div id={`usage-detail-${index}`} hidden={expanded !== model.id}><Detail model={model} /></div>
      </li>; })}</ul>
    </>)}
    <details className="usage-method"><summary>{t(m, "method")}</summary><p>{t(m, "methodDetail")}</p></details>
  </div>;
}
