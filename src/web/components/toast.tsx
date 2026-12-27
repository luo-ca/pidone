import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, Info } from "lucide-react";
import { defineMessages, useI18n } from "../i18n";
import "./toast.css";

type Options = { kind?: "success" | "info"; id?: string };
type ShowToast = (text: string, options?: Options) => void;
type Notice = { text: string; kind: NonNullable<Options["kind"]> };
const ToastContext = createContext<ShowToast>(() => {});
export const useToast = () => useContext(ToastContext);

const removalMessages = defineMessages({
  deleted: "已删除「{name}」。", removed: "已从列表移除项目「{name}」。",
}, {
  deleted: "Deleted “{name}”.", removed: "Removed project “{name}” from the list.",
});

// Call only after a confirmed receipt. Partial cleanup and uncertain writes
// need persistent, actionable feedback in the owning view.
export function useRemovalNotice() {
  const { t } = useI18n();
  const show = useToast();
  return (name: string, kind: "deleted" | "removed" = "deleted") => show(t(removalMessages, kind, { name }));
}

const accessible = (element: HTMLElement) =>
  !element.closest('[aria-hidden="true"], [inert], [hidden]') && element.getClientRects().length > 0;

function activeLayer() {
  const native = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]")).filter(node =>
    !CSS.supports("selector(:modal)") || node.matches(":modal"));
  // A nested native dialog belongs to the browser's top layer, not the Radix stack.
  return native.findLast(node => node.contains(document.activeElement)) ?? native.at(-1) ??
    Array.from(document.querySelectorAll<HTMLElement>(':is([role="dialog"], [role="alertdialog"])[data-state="open"]')).findLast(accessible) ?? document.body;
}

const protectedControls = [
  ".composer", "input:not([type=checkbox], [type=radio], [type=hidden])", "textarea", "select", '[contenteditable="true"]',
  "footer", ".dialog-header", '[role="listbox"]', '[role="menu"]',
  ".model-settings-form-actions", ".first-run-done", ".question-footer", ":focus-visible",
].join(",");

const intersectsX = (box: DOMRect, other: { left: number; right: number }) =>
  other.right + 6 > box.left && other.left - 6 < box.right;

function visibleControlBounds(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  let { top, bottom } = rect;
  // Ignore rows scrolled out of a panel; their client rects still exist.
  for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (getComputedStyle(parent).overflowY === "visible") continue;
    const clip = parent.getBoundingClientRect();
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
  }
  return { left: rect.left, right: rect.right, top, bottom };
}

function placeToast(toast: HTMLElement, layer: HTMLElement) {
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  const center = left + width / 2;
  toast.style.setProperty("--toast-width", `${width}px`);
  toast.style.left = `${center}px`;
  const box = toast.getBoundingClientRect();
  const lowest = top + height - 16 - box.height;
  const highest = top + 8;
  // Stay below or above a dialog when there is room. In a full-height layer,
  // keep clear of its actionable controls without changing its layout.
  const layerBox = layer.getBoundingClientRect();
  if (layer !== document.body && intersectsX(box, layerBox)) {
    if (lowest >= layerBox.bottom + 8) { toast.style.top = `${lowest}px`; return; }
    const above = layerBox.top - 8 - box.height;
    if (above >= highest) { toast.style.top = `${above}px`; return; }
  }
  const obstacles = Array.from(layer.querySelectorAll<HTMLElement>(protectedControls))
    .filter(node => accessible(node) && getComputedStyle(node).visibility === "visible")
    .map(visibleControlBounds)
    .filter(rect => rect.top < rect.bottom && intersectsX(box, rect))
    .sort((a, b) => b.bottom - a.bottom);
  let y = lowest;
  for (const rect of obstacles) {
    if (y < rect.bottom + 6 && y + box.height > rect.top - 6) y = rect.top - box.height - 6;
  }
  // Very short viewports may have no clear slot at the center; never push the
  // toast off screen or make it a pointer/focus target.
  toast.style.top = `${Math.max(highest, y)}px`;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [visualHost] = useState(() => Object.assign(document.createElement("div"), { className: "toast-portal" }));
  const [announcer] = useState(() => {
    const region = document.createElement("div");
    region.className = "sr-only";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    region.setAttribute("data-toast-announcer", "");
    return region;
  });
  const toast = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequence = useRef(0);
  // Explicit identities name results, not text. Two independent results can have the same wording.
  const shown = useRef(new Set<string>());
  const show = useCallback<ShowToast>((text, { kind = "success", id } = {}) => {
    if (!text || (id !== undefined && shown.current.has(id))) return;
    if (id !== undefined) shown.current.add(id);
    if (timer.current !== null) clearTimeout(timer.current);
    const current = ++sequence.current;
    setNotice({ text, kind });
    timer.current = setTimeout(() => {
      if (sequence.current !== current) return;
      timer.current = null;
      setNotice(null);
    }, 3200);
  }, []);
  useLayoutEffect(() => {
    document.body.append(announcer, visualHost);
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      announcer.remove();
      visualHost.remove();
    };
  }, [announcer, visualHost]);

  useLayoutEffect(() => {
    const element = toast.current;
    if (!notice || !element) return;
    let frame = 0, settledHost: HTMLElement | undefined, announced = false;
    let observedLayer: HTMLElement | undefined;
    const sync = () => {
      const layer = activeLayer();
      const visualLayer = layer instanceof HTMLDialogElement ? layer : document.body;
      if (visualHost.parentElement !== visualLayer) visualLayer.append(visualHost);
      if (announcer.parentElement !== layer) {
        // Never re-parent populated live text: closing or nesting a layer is
        // not another result. An undelivered result waits for its new host.
        announcer.textContent = "";
        layer.append(announcer);
      }
      if (observedLayer !== layer) {
        if (observedLayer) size.unobserve(observedLayer);
        observedLayer = layer;
        size.observe(layer);
      }
      placeToast(element, layer);
      return layer;
    };
    const update = () => {
      frame = 0;
      const layer = sync();
      if (announced) return;
      if (layer !== settledHost) {
        settledHost = layer;
        schedule();
      } else {
        announcer.textContent = notice.text;
        announced = true;
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const size = new ResizeObserver(schedule);
    size.observe(element);
    sync();
    schedule();
    const observer = new MutationObserver(records => {
      if (records.some(record => record.target !== announcer && !visualHost.contains(record.target))) schedule();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-hidden", "class", "data-page", "data-state", "hidden", "inert", "open"] });
    document.addEventListener("focusin", schedule);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      size.disconnect();
      document.removeEventListener("focusin", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      announcer.textContent = "";
      document.body.append(announcer, visualHost);
    };
  }, [announcer, notice, visualHost]);

  const Icon = notice?.kind === "info" ? Info : CircleCheck;
  return <ToastContext.Provider value={show}>{children}{createPortal(
    <div ref={toast} className="settings-toast" data-kind={notice?.kind} aria-hidden="true">
      {notice && <><Icon size={18} aria-hidden="true" /><span>{notice.text}</span></>}
    </div>, visualHost,
  )}</ToastContext.Provider>;
}
