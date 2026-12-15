import React, { memo, useEffect, useState } from "react";
import type { TeamMemberSummary } from "../../shared/worker-observability";
import { useI18n } from "../i18n";
import { taskTeamMessages as m } from "../i18n/task-team.messages";

export const MemberObservation = memo(function MemberObservation({ member, connected, visible }: { member: TeamMemberSummary | undefined; connected: boolean; visible: boolean }) {
  const { t, locale } = useI18n();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!member || member.status !== "running" || !visible) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [member?.id, member?.status, visible]);
  if (!member) return null;
  const end = member.finishedAt ? Date.parse(member.finishedAt) : member.status === "running" ? now : NaN;
  const seconds = Math.floor(Math.max(0, end - Date.parse(member.startedAt)) / 1000);
  const percent = member.context?.percent;
  const pressure = percent == null ? "pressureUnknown" : percent >= 85 ? "pressureHigh" : percent >= 60 ? "pressureMedium" : "pressureLow";
  const age = member.lastActivityAt ? now - Date.parse(member.lastActivityAt) : null;
  const longTool = member.current && ["read", "write", "search", "command", "tool"].includes(member.current.kind) && now - Date.parse(member.current.startedAt) >= 60000;
  return <>
    <span>{member.objective ?? t(m, "objectiveMissing")}</span>
    {member.role === "worker" && <span className="task-team-objective" title={member.objective ?? undefined}>{member.objective ?? t(m, "objectiveMissing")}</span>}
    <span className="task-team-current">
      {!connected && member.status === "running" && `${t(m, "lastKnown")}: `}
      {member.current ? t(m, `activity_${member.current.kind}`) : t(m, "activityMissing")}
      {member.current?.target && ` · ${member.current.target}`}
      {connected && longTool ? ` · ${t(m, "longTool")}` : connected && member.status === "running" && !member.current && age != null && age >= 60000 ? ` · ${t(m, "silent")}` : ""}
    </span>
    <span className="task-team-metrics">
      <small>{t(m, "context")}: {member.context?.tokens?.toLocaleString(locale) ?? "—"} / {member.context?.window.toLocaleString(locale) ?? "—"} · {percent == null ? "—" : `${percent.toLocaleString(locale, { maximumFractionDigits: 1 })}%`} ({t(m, pressure)})</small>
      <small>{t(m, "cache")}: {member.hitRate == null ? "—" : `${member.hitRate.toLocaleString(locale, { maximumFractionDigits: 1 })}%`}</small>
      <small>{t(m, "compactions")}: {member.compactions ?? "—"}</small>
    </span>
    <span className="task-team-metrics">
      <small>{t(m, "duration")}: {Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "—"}</small>
      <small>{t(m, "lastActivity")}: {member.lastActivityAt ? <time dateTime={member.lastActivityAt}>{new Date(member.lastActivityAt).toLocaleString(locale)}</time> : "—"}</small>
    </span>
    <span className="task-team-context" data-pressure={percent == null ? "unknown" : percent >= 85 ? "high" : percent >= 60 ? "medium" : "low"}><i style={{ width: `${Math.max(0, Math.min(100, percent ?? 0))}%` }} /></span>
  </>;
});
