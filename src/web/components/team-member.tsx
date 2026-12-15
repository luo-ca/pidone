import React, { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, CirclePause, CircleX, Clock } from "lucide-react";
import type { Execution } from "../../shared/contracts";
import type { TeamMemberSummary } from "../../shared/worker-observability";
import { useI18n } from "../i18n";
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
  const trigger = (node: EventTarget | null) => node instanceof Element
    ? node.closest<HTMLButtonElement>("button[data-team-hint]:not(:disabled)")
    : null;
  const schedule = (button: HTMLButtonElement | null, delay: number) => {
    cancel();
    timer.current = window.setTimeout(() => setTarget(button), delay);
  };

  useEffect(() => {
    if (!active) dismiss();
    return cancel;
  }, [active]);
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
      onPointerOver(event: React.PointerEvent) {
        if (event.pointerType === "touch") return;
        const button = trigger(event.target);
        if (button && button !== trigger(event.relatedTarget)) schedule(button, 440);
      },
      onPointerOut(event: React.PointerEvent) {
        if (event.pointerType === "touch") return;
        const button = trigger(event.target);
        if (button && button !== trigger(event.relatedTarget) && !button.matches(":focus-visible")) schedule(null, 120);
      },
      onFocus(event: React.FocusEvent) {
        const button = trigger(event.target);
        if (button?.matches(":focus-visible")) {
          cancel();
          setTarget(button);
        }
      },
      onBlur(event: React.FocusEvent) {
        // Wait for the browser to focus the next Tab target before committing
        // a render. Even unrelated child mutations (e.g. the native select's
        // selectedcontent) can activate the focus trap while focus is on body.
        if (trigger(event.target)) schedule(null, 0);
      },
      onClickCapture: dismiss,
      onScrollCapture: dismiss,
    },
    hint: host && createPortal(<div ref={bubble} className="task-team-hint" aria-hidden="true" hidden={!active || !target} />, host),
  };
}
