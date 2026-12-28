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
    cancel() {
      blocked = current;
      clear();
    },
    validate(affected: (target: T) => boolean = () => true) {
      const tracked = active ?? (timer === undefined ? null : current);
      if (tracked !== null && affected(tracked) && !options.valid(tracked)) {
        current = null;
        clear();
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
    get visible() { return active?.isConnected ?? false; },
    show(trigger: Element, mode: HoverIntentMode) {
      const text = trigger.getAttribute("data-action-hint");
      if (!text) return;
      const container = trigger.closest("dialog, [role='dialog'], :popover-open");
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
      active = hint;
      hint.className = "tool-hint positioned-tool-hint";
      hint.hidden = false;
      textNode.data = text;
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
      hint.style.maxWidth = `${Math.min(320, right - left)}px`;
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
  const valid = (element: Element) => element.isConnected && element.ownerDocument === doc &&
    !element.matches(":disabled:not([data-hint-when-disabled]), [aria-disabled='true']:not([data-hint-when-disabled])") &&
    !element.matches("[data-hint-collapsed-only][aria-expanded='true']") &&
    !element.closest("[inert], [hidden], [aria-hidden='true']") &&
    (element.checkVisibility?.({ visibilityProperty: true }) ?? true);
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
      // Avatar identity titles are native and take precedence over ancestor tips.
      if (element.matches(".session-avatar[title]")) return null;
      if (element.matches("[data-action-hint], [data-tooltip], [data-hover-tip], .workspace-rail-entry > button, .identity-copy-button") ||
          element.querySelector(":scope > .tool-hint") || listeners.has(element)) return valid(element) ? element : null;
      element = element.parentElement;
    }
    return null;
  }
  // Autofocus and focus restoration after activation are not Tab stops,
  // even when the browser decides to draw a focus ring.
  let keyboardInput = true;
  const pointer = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    controller.pointer(target(event.target));
  };
  const leave = () => controller.pointer(null);
  const focus = (event: FocusEvent) => {
    const element = event.target instanceof doc.defaultView!.Element ? event.target : null;
    if (keyboardInput || (element && element === keyboardFocusTarget)) {
      controller.keyboard(element?.matches(":focus-visible") ? target(element) : null);
    } else controller.cancel();
  };
  const blur = () => { if (keyboardInput) controller.keyboard(null); };
  const cancel = () => controller.cancel();
  const down = () => { keyboardInput = false; cancel(); };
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
  // Fixed tips must not be left behind when the anchor scrolls or resizes.
  const onGeometryChange = () => { if (actionHint.visible) cancel(); };
  doc.addEventListener("scroll", onGeometryChange, true);
  doc.defaultView?.addEventListener("resize", onGeometryChange);
  const observer = new MutationObserver(records => {
    if (records.some(record => record.attributeName === "data-action-hint" && (record.target as Element).hasAttribute("data-hover-intent"))) cancel();
    // An unrelated layout update need not run checkVisibility on a pending
    // or displayed target. A detached target no longer has its old ancestors.
    controller.validate(element => !element.isConnected || records.some(record => record.target.contains(element)));
  });
  observer.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "hidden", "inert", "aria-hidden", "open", "aria-expanded", "data-action-hint", "class", "style"] });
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
    doc.removeEventListener("scroll", onGeometryChange, true);
    doc.defaultView?.removeEventListener("resize", onGeometryChange);
    installations.delete(doc);
  };
  installations.set(doc, dispose);
  return dispose;
}
