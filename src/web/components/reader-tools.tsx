import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { defineMessages, useI18n } from "../i18n";
import "./reader-tools.css";

const messages = defineMessages(
  { zoom: "内容比例", reset: "恢复 100%" },
  { zoom: "Content zoom", reset: "Reset to 100%" },
);
export const READER_ZOOM_LEVELS = [75, 90, 100, 110, 125, 150] as const;
export function useReaderZoom(initial = 100) {
  const [zoom, setZoom] = useState<number>(initial);
  return { zoom, setZoom };
}
/** A single synchronous transient state shared by the host's menus. */
export function useReaderMenu() {
  const [active, setActive] = useState<string | null>(null);
  const activeRef = useRef<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const zoomTriggerRef = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const set = useCallback((value: string | null, trigger?: HTMLButtonElement) => {
    returnTo.current = trigger ?? null;
    activeRef.current = value;
    setActive(value);
  }, []);
  const close = useCallback((restoreFocus = true) => {
    const current = activeRef.current;
    if (!current) return false;
    const target = returnTo.current ?? (current === "zoom" ? zoomTriggerRef : triggerRef).current;
    set(null);
    if (restoreFocus) target?.focus({ preventScroll: true });
    return true;
  }, [set]);
  return { open: active === "more", setOpen: (value: boolean) => set(value ? "more" : null), triggerRef, zoomTriggerRef, active, set, close };
}
type ReaderMenu = ReturnType<typeof useReaderMenu>;
/** Manual top-layer popovers remain descendants of their dialog while escaping clipping. */
export function ReaderPopover({ open, triggerRef, children, onClose, className = "", id, dismissOutside = false }: {
  open: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  children: ReactNode;
  onClose: (restoreFocus?: boolean) => boolean;
  className?: string;
  id?: string;
  dismissOutside?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    const trigger = triggerRef.current;
    if (!panel || !trigger) return;
    if (!open) { if (panel.matches(":popover-open")) panel.hidePopover(); return; }
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      panel.style.top = `${Math.min(rect.bottom + 4, Math.max(8, window.innerHeight - panel.offsetHeight - 8))}px`;
      panel.style.left = `${Math.max(8, Math.min(rect.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8))}px`;
    };
    panel.showPopover();
    position();
    (panel.querySelector<HTMLElement>("button:not(:disabled), a[href]") ?? panel).focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !trigger.contains(event.target)) onClose(false);
    };
    if (dismissOutside) document.addEventListener("pointerdown", dismiss, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", dismiss, true);
      if (panel.matches(":popover-open")) panel.hidePopover();
    };
  }, [open, triggerRef, dismissOutside, onClose]);
  return <div ref={ref} id={id} popover="manual" tabIndex={-1} className={`reader-popover ${className}`}
    onBlur={event => {
      const next = event.relatedTarget;
      if (dismissOutside && open && next && !event.currentTarget.contains(next) && !triggerRef.current?.contains(next)) onClose(false);
    }}
    onKeyDown={event => { if (event.key === "Escape" && onClose()) { event.preventDefault(); event.stopPropagation(); } }}>{children}</div>;
}
export function ReaderZoom({ zoom, onChange, menu, dismissOutside }: { zoom: number; onChange: (value: number) => void; menu?: ReaderMenu; dismissOutside?: boolean }) {
  const local = useReaderMenu();
  const state = menu ?? local;
  const { t } = useI18n();
  return <div className="reader-zoom">
    <button ref={state.zoomTriggerRef} type="button" className="reader-zoom-trigger" aria-label={t(messages, "zoom")} data-action-hint={t(messages, "zoom")} data-hint-collapsed-only aria-expanded={state.active === "zoom"} onClick={() => state.set(state.active === "zoom" ? null : "zoom")}>{zoom}%</button>
    <ReaderPopover open={state.active === "zoom"} triggerRef={state.zoomTriggerRef} onClose={state.close} className="reader-zoom-panel" dismissOutside={dismissOutside}>
      {READER_ZOOM_LEVELS.map(value => <button type="button" key={value} aria-pressed={zoom === value} onClick={() => { onChange(value); state.close(); }}>{value}%</button>)}
      <button type="button" onClick={() => { onChange(100); state.close(); }}>{t(messages, "reset")}</button>
    </ReaderPopover>
  </div>;
}
export function ReaderIcon({ label, children, ...props }: { label: string; children: ReactNode } & Omit<React.ComponentPropsWithRef<"button">, "children">) {
  return <button type="button" data-hint-collapsed-only {...props} className={`reader-icon ${props.className ?? ""}`} aria-label={label} data-action-hint={label}>{children}</button>;
}
export function ReaderLink({ label, children, ...props }: { label: string; children: ReactNode; href: string } & Omit<React.ComponentPropsWithRef<"a">, "children" | "target" | "rel">) {
  return <a {...props} target="_blank" rel="noopener noreferrer" className={`reader-icon ${props.className ?? ""}`} aria-label={label} data-action-hint={label}>{children}</a>;
}
