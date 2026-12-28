export type HoverIntentMode = "pointer" | "keyboard";
type Listener = (mode: HoverIntentMode | null) => void;

const listeners = new Map<Element, Set<Listener>>();
const installations = new WeakMap<Document, () => void>();
let keyboardFocusTarget: HTMLElement | null = null;

/** Focus a destination deliberately entered by keyboard activation, not a return-focus anchor. */
export function focusWithKeyboardHint(target: HTMLElement, options?: FocusOptions) {
  const previous = keyboardFocusTarget;
  keyboardFocusTarget = target;
  try {
    target.focus(options);
  } finally {
    keyboardFocusTarget = previous;
  }
}

/** Subscribe a positioning implementation to the same arbitration as CSS tips. */
export function subscribeHoverIntent(trigger: Element, callback: Listener): () => void {
  let set = listeners.get(trigger);
  if (!set) listeners.set(trigger, set = new Set());
  set.add(callback);
  const mode = trigger.getAttribute("data-hover-intent") as HoverIntentMode | null;
  if (mode) callback(mode);
  return () => {
    set.delete(callback);
    if (!set.size) listeners.delete(trigger);
    callback(null);
  };
}

/** Small state machine shared by DOM event handling and focused tests. */
export function createHoverIntentController<T>(options: {
  valid: (target: T) => boolean;
  change: (target: T, mode: HoverIntentMode | null) => void;
}) {
  let current: T | null = null;
  let active: T | null = null;
  let blocked: T | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (active !== null) options.change(active, null);
    active = null;
  }
  return {
    pointer(target: T | null) {
      if (target === current && !(target === null && active !== null)) return;
      current = target;
      blocked = null;
      clear();
      if (target === null || !options.valid(target)) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (current === target && blocked !== target && options.valid(target)) {
          active = target;
          options.change(target, "pointer");
        }
      }, 450);
    },
    keyboard(target: T | null) {
      current = null;
      blocked = null;
      clear();
      if (target !== null && options.valid(target)) {
        active = target;
        options.change(target, "keyboard");
      }
    },
    cancel(affected: (target: T) => boolean = () => true) {
      const tracked = active ?? (timer === undefined ? null : current);
      if (tracked === null || !affected(tracked)) return;
      blocked = current;
      clear();
    },
    validate(affected: (target: T) => boolean = () => true, refresh?: (target: T) => void) {
      const tracked = active ?? (timer === undefined ? null : current);
      if (tracked === null || !affected(tracked)) return;
      if (!options.valid(tracked)) {
        current = null;
        clear();
      } else if (tracked === active) {
        refresh?.(tracked);
      }
    },
    dispose() { current = null; clear(); },
  };
}

// Some controls sit inside scrollports, transformed panels or native dialogs.
// Place their shared .tool-hint outside clipping, but inside the active dialog
// for native top-layer ordering. This only positions the arbitrated target.
function createActionHint(doc: Document) {
  const hints = new WeakMap<Element, { hint: HTMLSpanElement; textNode: Text }>();
  let active: HTMLSpanElement | undefined;
  function hide() {
    if (!active) return;
    // Keep the empty host in place: removing a dialog descendant on focusout
    // can send Radix FocusScope back to the dialog while Tab is in flight.
    active.className = "";
    active.hidden = true;
    delete active.dataset.hoverTipMode;
    active = undefined;
  }
  return {
    hide,
    show(trigger: Element, mode: HoverIntentMode) {
      const text = trigger.getAttribute("data-action-hint");
      if (!text || trigger.querySelector(":scope > .tool-hint")) { hide(); return; }
      // A non-modal <dialog> can be embedded in a scrollport (Chat preview).
      // Only a native top-layer dialog needs its hint hosted inside itself.
      const container = trigger.closest("dialog:modal, [role='dialog']:not(dialog), [role='alertdialog']:not(dialog), :popover-open");
      const host = container ?? doc.body;
      let entry = hints.get(host);
      if (!entry) {
        const hint = doc.createElement("span");
        const textNode = hint.appendChild(doc.createTextNode(""));
        hint.setAttribute("aria-hidden", "true");
        entry = { hint, textNode };
        hints.set(host, entry);
        host.append(hint);
      }
      const { hint, textNode } = entry;
      if (active !== hint) hide();
      active = hint;
      hint.className = "tool-hint positioned-tool-hint";
      hint.hidden = false;
      if (textNode.data !== text) textNode.data = text;
      hint.dataset.hoverTipMode = mode;
      hint.style.left = hint.style.top = "0px";
      const view = doc.documentElement;
      const anchor = trigger.getBoundingClientRect();
      const area = container?.getBoundingClientRect();
      const edge = 6;
      const gap = Number.parseFloat(doc.defaultView!.getComputedStyle(trigger).getPropertyValue("--action-hint-gap")) || 4;
      const left = Math.max(edge, (area?.left ?? 0) + edge);
      const right = Math.min(view.clientWidth - edge, (area?.right ?? view.clientWidth) - edge);
      const top = Math.max(edge, (area?.top ?? 0) + edge);
      const bottom = Math.min(view.clientHeight - edge, (area?.bottom ?? view.clientHeight) - edge);
      hint.style.maxWidth = `${Math.min(320, Math.max(0, right - left))}px`;
      hint.style.maxHeight = `${Math.max(0, bottom - top)}px`;
      // Some dialogs are centered with a transform, which moves the fixed origin.
      const { x, y: originY, width, height } = hint.getBoundingClientRect();
      const above = anchor.top - height - gap;
      const below = anchor.bottom + gap;
      const preferAbove = trigger.getAttribute("data-hint-side") === "above";
      const y = (preferAbove ? above >= top : below + height > bottom) ? above : below;
      hint.style.left = `${Math.max(left, Math.min(anchor.right - width, right - width)) - x}px`;
      hint.style.top = `${Math.max(top, Math.min(y, bottom - height)) - originY}px`;
    },
  };
}

/** Install once per document. No global focus or pointer events are intercepted. */
export function installHoverIntent(doc: Document): () => void {
  const existing = installations.get(doc);
  if (existing) return existing;
  const actionHint = createActionHint(doc);
  const isHintTarget = (element: Element) => !!element.getAttribute("data-action-hint") ||
    element.matches("[data-tooltip], [data-hover-tip], .workspace-rail-entry > button, .identity-copy-button") ||
    !!element.querySelector(":scope > .tool-hint") || listeners.has(element);
  function valid(element: Element) {
    if (!element.isConnected || element.ownerDocument !== doc || !isHintTarget(element) ||
      element.closest(":disabled:not([data-hint-when-disabled]), [aria-disabled='true']:not([data-hint-when-disabled]), [inert], [hidden]") ||
      // The forgiving :is() list ignores select:open where the selector is unsupported.
      element.matches("[data-hint-collapsed-only]:is([aria-expanded='true'], [data-state='open'], select:open)") ||
      !(element.checkVisibility?.({ visibilityProperty: true, contentVisibilityAuto: true }) ?? true)) return false;
    const hidden = element.closest("[aria-hidden='true']");
    // Explicitly marked artwork can opt out of its own/direct decorative
    // wrapper's aria-hidden. A hidden panel higher up still blocks the hint.
    return !hidden || element.matches("[data-hint-visible-decoration][data-action-hint]") &&
      (hidden === element || hidden === element.parentElement) && !hidden.parentElement?.closest("[aria-hidden='true']");
  }
  const controller = createHoverIntentController<Element>({
    valid,
    change(element, mode) {
      if (mode) {
        element.setAttribute("data-hover-intent", mode);
        actionHint.show(element, mode);
      } else {
        element.removeAttribute("data-hover-intent");
        actionHint.hide();
      }
      listeners.get(element)?.forEach(callback => callback(mode));
    },
  });
  function target(node: EventTarget | null): Element | null {
    let element = node instanceof doc.defaultView!.Element ? node : null;
    while (element) {
      if (isHintTarget(element)) return valid(element) ? element : null;
      element = element.parentElement;
    }
    return null;
  }
  // Autofocus and focus restoration after activation are not Tab stops,
  // even when the browser decides to draw a focus ring.
  let keyboardInput = true;
  let pointerAt: { x: number; y: number } | null = null;
  const pointer = (event: PointerEvent) => {
    if (event.pointerType === "touch" || event.buttons !== 0) return;
    pointerAt = { x: event.clientX, y: event.clientY };
    controller.pointer(target(event.target));
  };
  const leave = () => { pointerAt = null; controller.pointer(null); };
  const focus = (event: FocusEvent) => {
    const element = event.target instanceof doc.defaultView!.Element ? event.target : null;
    if (keyboardInput || (element && element === keyboardFocusTarget)) {
      controller.keyboard(element?.matches(":focus-visible") && isHintTarget(element) ? element : null);
    } else controller.cancel();
  };
  const blur = () => { if (keyboardInput) controller.keyboard(null); };
  const cancel = () => controller.cancel();
  const down = () => { keyboardInput = false; pointerAt = null; cancel(); };
  const key = (event: KeyboardEvent) => {
    keyboardInput = event.key !== "Escape" && event.key !== "Enter" && event.key !== " ";
    if (!keyboardInput) cancel();
  };
  doc.addEventListener("pointermove", pointer, true);
  doc.addEventListener("pointerout", eventOut, true);
  doc.addEventListener("focusin", focus, true);
  doc.addEventListener("focusout", blur, true);
  doc.addEventListener("pointerdown", down, true);
  doc.addEventListener("click", cancel, true);
  doc.addEventListener("keydown", key, true);
  function eventOut(event: PointerEvent) {
    if (event.pointerType !== "touch" && !event.relatedTarget) leave();
  }
  function scroll(event: Event) {
    const affected = (element: Element) => event.target instanceof doc.defaultView!.Node && event.target.contains(element);
    // Keep immediate keyboard hints through the browser's scroll-to-focus, but
    // don't leave a pointer hint behind while an ancestor is scrolling.
    controller.cancel(element => affected(element) && element.getAttribute("data-hover-intent") !== "keyboard");
    controller.validate(affected, element => {
      const rect = element.getBoundingClientRect();
      const hit = doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (!element.contains(hit)) cancel();
      else actionHint.show(element, "keyboard");
    });
  }
  doc.addEventListener("scroll", scroll, true);
  doc.defaultView?.addEventListener("resize", cancel);
  doc.defaultView?.addEventListener("blur", cancel);
  doc.addEventListener("pointercancel", cancel, true);
  const observer = new MutationObserver(records => {
    // An unrelated update need not check visibility on a pending or displayed
    // target. A detached target no longer has its old ancestors.
    controller.cancel(element => !!pointerAt && element.getAttribute("data-hover-intent") !== "keyboard" &&
      records.some(record => record.target.contains(element)) && target(doc.elementFromPoint(pointerAt.x, pointerAt.y)) !== element);
    controller.validate(element => !element.isConnected || records.some(record => record.target.contains(element)), element => {
      if (!records.some(record => record.target === element && ["data-action-hint", "data-hint-side"].includes(record.attributeName ?? ""))) return;
      const mode = element.getAttribute("data-hover-intent") as HoverIntentMode;
      actionHint.show(element, mode);
    });
  });
  observer.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "hidden", "inert", "aria-hidden", "open", "aria-expanded", "data-state", "data-action-hint", "data-hint-side", "data-hint-collapsed-only", "data-hint-visible-decoration", "class", "style"] });
  const dispose = () => {
    controller.dispose();
    observer.disconnect();
    doc.removeEventListener("pointermove", pointer, true);
    doc.removeEventListener("pointerout", eventOut, true);
    doc.removeEventListener("focusin", focus, true);
    doc.removeEventListener("focusout", blur, true);
    doc.removeEventListener("pointerdown", down, true);
    doc.removeEventListener("click", cancel, true);
    doc.removeEventListener("keydown", key, true);
    doc.removeEventListener("scroll", scroll, true);
    doc.defaultView?.removeEventListener("resize", cancel);
    doc.defaultView?.removeEventListener("blur", cancel);
    doc.removeEventListener("pointercancel", cancel, true);
    installations.delete(doc);
  };
  installations.set(doc, dispose);
  return dispose;
}
