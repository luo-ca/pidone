import React, { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, CirclePause, CircleX, Clock } from "lucide-react";
import type { Execution } from "../../shared/contracts";
import type { TeamMemberSummary } from "../../shared/worker-observability";
import { useI18n } from "../i18n";
import { subscribeHoverIntent, type HoverIntentMode } from "../hover-intent";
import { taskTeamMessages as m } from "../i18n/task-team.messages";

const stateIcons = { running: Clock, completed: CircleCheck, paused: CirclePause, failed: CircleX };

export function MemberStatus({ status }: { status: Execution["status"] }) {
  const { t } = useI18n();
  const Icon = stateIcons[status];
  return <span className="task-team-member-status"><Icon className={`task-team-status ${status}`} size={14} aria-hidden="true" />{t(m, status)}</span>;
}

export const MemberDuration = memo(function MemberDuration({ member, status, visible }: { member: TeamMemberSummary | undefined; status: Execution["status"]; visible: boolean }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now);
  const startedAt = Date.parse(member?.startedAt ?? "");
  const ticking = status === "running" && member?.status === "running" && member.finishedAt == null;
  useEffect(() => {
    if (!ticking || !visible || !Number.isFinite(startedAt)) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking, startedAt, visible]);
  const end = ticking ? now : Date.parse(member?.finishedAt ?? "");
  if (!Number.isFinite(startedAt) || !Number.isFinite(end) || end < startedAt) return null;
  const seconds = Math.floor((end - startedAt) / 1000);
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return <time className="task-team-member-duration" dateTime={`PT${seconds}S`} aria-label={`${t(m, "duration")}: ${label}`}>{label}</time>;
});

// Keep the floating hint outside the roster's scrollport. Keep its portal
// mounted while hidden: removing it on blur can make Radix's focus trap move
// focus back to the drawer before the next Tab target receives focus.
export function useTeamRosterHint(active: boolean, root: React.RefObject<HTMLDivElement | null>) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [target, setTarget] = useState<HTMLButtonElement | null>(null);
  const [mode, setMode] = useState<HoverIntentMode | null>(null);
  const timer = useRef<number>(undefined);
  const bubble = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    setHost(root.current?.closest<HTMLElement>(".task-details-sheet") ?? document.body);
  }, [root]);
  const cancel = () => window.clearTimeout(timer.current);
  const dismiss = () => {
    cancel();
    setTarget(null);
  };
  useEffect(() => {
    if (!active) { dismiss(); return; }
    const toolbar = root.current?.querySelector(".task-team-toolbar");
    if (!toolbar) return;
    const subscriptions = new Map<HTMLButtonElement, () => void>();
    const sync = () => {
      const buttons = new Set(toolbar.querySelectorAll<HTMLButtonElement>("button[data-team-hint]"));
      for (const [button, unsubscribe] of subscriptions) if (!buttons.has(button)) {
        subscriptions.delete(button);
        unsubscribe();
      }
      for (const button of buttons) if (!subscriptions.has(button)) {
        subscriptions.set(button, subscribeHoverIntent(button, next => {
          cancel();
          if (next) { setMode(next); setTarget(button); }
          else {
            // Defer blur's render until the browser has committed the next focus.
            timer.current = window.setTimeout(() => setTarget(current => current === button ? null : current), 0);
          }
        }));
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(toolbar, { childList: true, subtree: true });
    return () => { observer.disconnect(); subscriptions.forEach(unsubscribe => unsubscribe()); cancel(); };
  }, [active, root]);
  useEffect(() => {
    if (!active || !target) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Node) || !target?.closest(".task-team-toolbar")?.contains(event.target)) return;
      event.preventDefault();
      dismiss();
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [active, target]);
  // Read the committed dataset here so a visible hint also reflects live updates
  // to its trigger's data, rather than retaining the text from when it opened.
  useLayoutEffect(() => {
    const node = bubble.current;
    if (!node || node.hidden || !target) return;
    const label = target.disabled ? undefined : target.dataset.teamHint;
    const rect = target.getBoundingClientRect();
    const roster = target.closest(".task-team-roster")?.getBoundingClientRect();
    const targetVisible = target.isConnected && rect.height > 0 && (!roster || (rect.bottom > roster.top && rect.top < roster.bottom));
    if (!label || !targetVisible) {
      dismiss();
      return;
    }
    if (node.textContent !== label) node.textContent = label;
    const inset = 8;
    const gap = 4;
    const left = Math.max(inset, Math.min(window.innerWidth - node.offsetWidth - inset, rect.left + (rect.width - node.offsetWidth) / 2));
    const above = rect.top - node.offsetHeight - gap;
    node.style.left = `${left}px`;
    node.style.top = `${above >= inset ? above : Math.max(inset, Math.min(rect.bottom + gap, window.innerHeight - node.offsetHeight - inset))}px`;
  });

  return {
    handlers: {
      onClickCapture: dismiss,
      onScrollCapture: dismiss,
    },
    hint: host && createPortal(<div ref={bubble} className="task-team-hint" data-mode={mode ?? undefined} aria-hidden="true" hidden={!active || !target} />, host),
  };
}
