import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { subscribeHoverIntent, type HoverIntentMode } from "../hover-intent";

function rowControl(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>("[data-session-row]") : null;
}

export const sessionToolbarId = (id: string) => `session-toolbar-${id}`;
const toolbarFor = (id: string) => document.getElementById(sessionToolbarId(id));
const triggerFor = (id: string) => document.getElementById(`more-${id}`);
type Modality = "mouse" | "keyboard" | "touch" | "pen";
type Owner = { id: string; input: Modality };
type Toolbar = { id: string; keyboard: boolean; mouse: boolean };

export function useSessionRowInteraction(list: React.RefObject<HTMLDivElement | null>, enabled: boolean, locked: boolean) {
  const [owner, setOwner] = useState<Owner | null>(null);
  const current = useRef<Owner | null>(null);
  const [toolbar, setToolbar] = useState<Toolbar | null>(null);
  const opened = useRef<Toolbar | null>(null);
  const fadingToolbar = useRef<HTMLElement | null>(null);
  const input = useRef<Modality | null>(null);
  const [tip, setTip] = useState<{ text: string; top: number; left?: number; right?: number; maxWidth?: number; lift?: string; mode: HoverIntentMode | "touch" } | null>(null);
  const touchTip = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const suppressClick = useRef<HTMLElement | null>(null);
  const cancelHoverTip = useRef<(() => void) | null>(null);
  const set = (id?: string, source: Modality = "keyboard") => {
    if (current.current?.id === id && current.current?.input === source || !id && !current.current) return;
    const next = id ? { id, input: source } : null;
    current.current = next;
    setOwner(next);
  };
  const cancelTip = () => {
    clearTimeout(touchTip.current?.timer);
    touchTip.current = null;
    setTip(null);
  };
  const showTip = (target: HTMLElement, mode: HoverIntentMode | "touch" = "keyboard") => {
    const detail = target.dataset.sessionDetails;
    const text = detail ?? target.dataset.tip;
    const isMore = target.matches(".session-row-more");
    if (!text || isMore && (opened.current || !target.querySelector(".session-more-icon"))) return;
    const box = target.getBoundingClientRect();
    const bar = target.closest("[data-session-toolbar]");
    if (bar || isMore) {
      const side = (bar ?? target).getBoundingClientRect();
      // When the overlay sits beside its trigger, keep hints clear of both.
      const trigger = bar?.getAttribute("data-side") === "beside" && opened.current
        ? triggerFor(opened.current.id)?.getBoundingClientRect() : undefined;
      const left = Math.min(side.left, trigger?.left ?? side.left);
      const right = Math.max(side.right, trigger?.right ?? side.right);
      const rightSpace = window.innerWidth - right - 12;
      const leftSpace = left - 12;
      const useLeft = leftSpace >= 160 || leftSpace >= rightSpace;
      setTip({ text, mode, top: Math.max(20, Math.min(window.innerHeight - 20, box.top + box.height / 2)), lift: "-50%",
        ...(useLeft ? { right: window.innerWidth - left + 6, maxWidth: leftSpace } : { left: right + 6, maxWidth: rightSpace }) });
      return;
    }
    const above = box.bottom > window.innerHeight - 110;
    setTip({ text, mode, top: above ? box.top - 4 : box.bottom + 4, lift: above ? "-100%" : undefined,
      ...(detail ? { left: Math.max(6, Math.min(box.left, window.innerWidth - 326)) } : { right: Math.max(6, window.innerWidth - box.right) }) });
  };
  const clearFade = () => {
    fadingToolbar.current?.remove();
    fadingToolbar.current = null;
  };
  const fadeOut = (id: string) => {
    const bar = toolbarFor(id);
    if (!bar || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Keep just the painted surface. The live toolbar, focus and hints close normally.
    const frame = bar.cloneNode(true) as HTMLElement;
    frame.classList.add("session-main-toolbar-exit");
    frame.inert = true;
    for (const node of [frame, ...frame.querySelectorAll("button")]) {
      for (const { name } of Array.from(node.attributes)) {
        if (name === "id" || name === "role" || name.startsWith("aria-") || name.startsWith("data-")) node.removeAttribute(name);
      }
    }
    frame.setAttribute("aria-hidden", "true");
    frame.style.setProperty("--session-toolbar-start-opacity", getComputedStyle(bar).opacity);
    document.body.append(frame);
    fadingToolbar.current = frame;
    const remove = () => { if (fadingToolbar.current === frame) clearFade(); };
    const animation = frame.getAnimations()[0];
    if (animation) void animation.finished.then(remove, remove);
    else remove();
  };
  const closeToolbar = (restore = false, source = input.current ?? "keyboard", fade = false) => {
    clearFade();
    const id = opened.current?.id;
    if (!id) return;
    if (fade && source === "mouse") fadeOut(id);
    opened.current = null;
    setToolbar(null);
    cancelHoverTip.current?.();
    cancelTip();
    if (restore) {
      set(id, source);
      triggerFor(id)?.focus({ preventScroll: true });
    }
  };
  const focusInToolbar = () => !!opened.current && !!toolbarFor(opened.current.id)?.contains(document.activeElement);
  const scroll = () => {
    const restore = focusInToolbar();
    closeToolbar(restore);
    cancelHoverTip.current?.();
    if (current.current?.input !== "keyboard" && !restore) set();
    cancelTip();
  };
  useEffect(() => {
    const node = list.current;
    if (!enabled || !node) return;
    const getId = (target: EventTarget | null) => {
      const row = rowControl(target);
      if (row && node.contains(row)) return row.dataset.sessionRow;
      const id = opened.current?.id;
      return id && target instanceof Node && toolbarFor(id)?.contains(target) ? id : undefined;
    };
    const keyboardRow = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement && active.matches(":focus-visible") ? getId(active) : undefined;
    };
    let watchedAction: HTMLElement | null = null;
    let unsubscribeHover: (() => void) | undefined;
    const watchTip = (action: HTMLElement | null) => {
      if (watchedAction === action) return;
      unsubscribeHover?.();
      watchedAction = action;
      unsubscribeHover = action ? subscribeHoverIntent(action, mode => {
        if (mode) showTip(action, mode);
        else setTip(null);
      }) : undefined;
    };
    const clearHover = () => watchTip(null);
    cancelHoverTip.current = clearHover;
    const down = (event: PointerEvent) => {
      input.current = event.pointerType as Modality;
      clearFade();
      clearHover();
      cancelTip();
      suppressClick.current = null;
      const id = getId(event.target);
      if (opened.current && (opened.current.id !== id || !(event.target instanceof Element) ||
        !event.target.closest(".session-row-more, [data-session-toolbar]"))) {
        // Remove the overlay without leaving a focused control in a detached portal.
        const blankInPicker = !id && event.target instanceof Element && event.target.closest(".session-picker") &&
          !event.target.closest("button, input");
        closeToolbar(focusInToolbar(), input.current, !!blankInPicker);
      }
      if (current.current?.id !== id) set();
      else if (id && current.current && !locked) set(id, input.current);
      if ((input.current === "touch" || input.current === "pen") && id && event.target instanceof Element) {
        const target = event.target.closest<HTMLElement>(".session-row-open");
        if (target) touchTip.current = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: setTimeout(() => {
          if (!target.isConnected) return;
          suppressClick.current = target;
          showTip(target, "touch");
        }, 400) };
      }
    };
    const move = (event: PointerEvent) => {
      const touch = touchTip.current;
      if (touch && touch.id === event.pointerId && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 8) cancelTip();
      if (event.pointerType !== "mouse" || event.buttons !== 0 || !(event.target instanceof Element)) return;
      if (fadingToolbar.current && (!event.target.closest(".session-picker") ||
        node.contains(event.target) && rowControl(event.target)?.dataset.sessionRow !== current.current?.id)) clearFade();
      if (!node.contains(event.target) && !opened.current && !watchedAction) return;
      const id = getId(event.target);
      const action = id ? event.target.closest<HTMLElement>(":is(.session-row-action, .session-row-more)[data-tip]:not(:disabled)") : null;
      if (action && watchedAction !== action) cancelTip();
      watchTip(action);
      if (locked || opened.current || !node.contains(event.target)) return;
      input.current = "mouse";
      const focused = keyboardRow();
      // Unlike Main's stable trigger, Task's timestamp is replaced by two actions.
      if (!id || id === focused || event.target.closest(".session-row-time:not(.session-row-more)")) {
        set(focused);
        return;
      }
      const active = document.activeElement;
      if (focused && active instanceof HTMLElement && active.closest(".session-row-actions, .session-row-more")) {
        rowControl(active)?.querySelector<HTMLElement>(".session-row-open")?.focus({ preventScroll: true });
        cancelTip();
      }
      set(id, "mouse");
    };
    const leave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || opened.current) return;
      clearHover();
      const focused = keyboardRow();
      if (current.current?.input === "mouse") set(focused);
      if (touchTip.current || current.current?.input === "touch" || current.current?.input === "pen") return;
      cancelTip();
      if (focused && document.activeElement instanceof HTMLElement && document.activeElement.dataset.sessionDetails) showTip(document.activeElement);
    };
    const finish = (event: PointerEvent) => { if (touchTip.current?.id === event.pointerId) cancelTip(); };
    const focus = (event: FocusEvent) => {
      const id = getId(event.target);
      if (id !== current.current?.id) clearFade();
      const target = event.target;
      if (opened.current && (opened.current.id !== id || target instanceof Element && target.matches(".session-row-open"))) closeToolbar();
      clearHover();
      cancelTip();
      if (target instanceof HTMLElement && target.matches(":focus-visible")) {
        input.current = "keyboard";
        if (!locked) set(id);
        if (id && target.dataset.tip) watchTip(target);
        else if (id && target.dataset.sessionDetails) showTip(target);
      } else if (!locked && current.current?.id !== id) set();
    };
    const key = (event: KeyboardEvent) => {
      clearFade();
      input.current = "keyboard";
      if (locked || event.defaultPrevented) return;
      const id = getId(event.target);
      const active = document.activeElement;
      if (id && opened.current?.id === id) {
        const buttons = Array.from(toolbarFor(id)?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
        const index = buttons.findIndex(button => button === active);
        if (index >= 0 && ["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
            : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
          return;
        }
        if (event.key === "Tab") {
          if (index >= 0) {
            const next = buttons[index + (event.shiftKey ? -1 : 1)];
            if (next) { event.preventDefault(); next.focus(); }
            else {
              // This portal is not next to its trigger in DOM order. Resume
              // native traversal from the trigger, not from the end of body.
              if (event.shiftKey) event.preventDefault();
              closeToolbar(true);
            }
            return;
          }
          if (active === triggerFor(id) && !event.shiftKey && buttons.length) {
            event.preventDefault();
            buttons[0]!.focus();
            return;
          }
        }
      }
      if (event.key !== "Tab") return;
      if (event.shiftKey && event.target instanceof Element && event.target.matches(".session-row-open")) {
        const rows = Array.from(node.querySelectorAll<HTMLElement>("[data-session-row]"));
        const previous = rows[rows.indexOf(rowControl(event.target)!) - 1];
        if (previous) {
          flushSync(() => set(previous.dataset.sessionRow));
          const action = previous.querySelector<HTMLButtonElement>(".session-row-more, .session-row-actions button:last-child");
          if (action) { event.preventDefault(); action.focus(); }
          return;
        }
      }
      if (id) flushSync(() => set(id));
    };
    const blur = (event: FocusEvent) => {
      if (!getId(event.target)) return;
      clearHover();
      cancelTip();
      if (current.current?.input === "keyboard" && !getId(event.relatedTarget)) set();
    };
    const windowBlur = () => {
      const active = document.activeElement;
      const id = getId(active);
      // Keep a stable focus anchor through temporary window deactivation.
      const retain = !!id && active instanceof Element && active.matches(".session-row-more");
      const restore = focusInToolbar();
      clearHover();
      closeToolbar(restore, "keyboard");
      cancelTip();
      if (!restore) set(retain ? id : undefined);
    };
    document.addEventListener("pointerdown", down, true);
    // Follow real mouse motion instead of hover events from touch compatibility or layout changes.
    document.addEventListener("pointermove", move);
    node.addEventListener("pointerleave", leave);
    document.addEventListener("focusout", blur);
    document.addEventListener("pointerup", finish, true);
    document.addEventListener("pointercancel", finish, true);
    document.addEventListener("focusin", focus);
    document.addEventListener("keydown", key, true);
    window.addEventListener("blur", windowBlur);
    window.addEventListener("resize", clearFade);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", leave);
      document.removeEventListener("focusout", blur);
      document.removeEventListener("pointerup", finish, true);
      document.removeEventListener("pointercancel", finish, true);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", windowBlur);
      window.removeEventListener("resize", clearFade);
      clearFade();
      clearHover();
      cancelHoverTip.current = null;
      clearTimeout(touchTip.current?.timer);
      touchTip.current = null;
    };
  }, [enabled, locked, list]);
  return {
    owner: enabled && !locked ? owner : null,
    toolbar: enabled && !locked ? toolbar : null,
    close: () => { closeToolbar(); cancelHoverTip.current?.(); cancelTip(); set(); },
    closeToolbar,
    scroll,
    tip: enabled ? tip : null,
    skipOpen: (target: HTMLElement, detail: number) => {
      if (detail === 0 || suppressClick.current !== target) return false;
      suppressClick.current = null;
      return true;
    },
    reveal: (id: string) => { cancelTip(); set(id, input.current ?? "keyboard"); },
    toggleToolbar: (id: string, keyboard: boolean) => {
      if (opened.current?.id === id) { closeToolbar(keyboard || focusInToolbar(), undefined, !keyboard); return; }
      clearFade();
      cancelHoverTip.current?.();
      cancelTip();
      const next = { id, keyboard, mouse: !keyboard && input.current === "mouse" };
      opened.current = next;
      setToolbar(next);
      set(id, keyboard ? "keyboard" : input.current ?? "mouse");
    },
    returnTo: (id: string) => set(id, "keyboard"),
  };
}

/** Place the single mounted toolbar relative to the visible list, then the viewport. */
export function placeSessionToolbar(bar: HTMLElement, trigger: HTMLElement, list: HTMLElement) {
  const anchor = trigger.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  const { width, height } = bar.getBoundingClientRect();
  const gap = 5, inset = 4;
  const below = anchor.bottom + gap, above = anchor.top - height - gap;
  const belowFits = (bottom: number) => below + height <= bottom;
  const aboveFits = (top: number) => above >= top;
  const viewportBottom = window.innerHeight - inset;
  let side = "below", left = anchor.left + (anchor.width - width) / 2, top = below;
  if (!belowFits(Math.min(bounds.bottom, viewportBottom))) {
    if (aboveFits(Math.max(bounds.top, inset))) { side = "above"; top = above; }
    else if (!belowFits(viewportBottom)) {
      // Prefer a side next to the anchor to covering the list header when
      // the scroller is too short for either vertical placement.
      const right = anchor.right + gap, leftSide = anchor.left - width - gap;
      if (right + width <= window.innerWidth - inset || leftSide >= inset) {
        side = "beside";
        left = right + width <= window.innerWidth - inset ? right : leftSide;
        top = anchor.top + (anchor.height - height) / 2;
      } else if (aboveFits(inset)) { side = "above"; top = above; }
    }
  }
  bar.dataset.side = side;
  bar.style.left = `${Math.max(inset, Math.min(window.innerWidth - inset - width, left))}px`;
  bar.style.top = `${Math.max(inset, Math.min(viewportBottom - height, top))}px`;
}
