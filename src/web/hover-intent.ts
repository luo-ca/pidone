export type HoverIntentMode = "pointer" | "keyboard";
type Listener = (mode: HoverIntentMode | null) => void;

const listeners = new Map<Element, Set<Listener>>();
const installations = new WeakMap<Document, () => void>();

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
    validate() {
      if ((current !== null && !options.valid(current)) || (active !== null && !options.valid(active))) {
        current = null;
        clear();
      }
    },
    dispose() { current = null; clear(); },
  };
}

/** Install once per document. No global focus or pointer events are intercepted. */
export function installHoverIntent(doc: Document): () => void {
  const existing = installations.get(doc);
  if (existing) return existing;
  const valid = (element: Element) => element.isConnected && element.ownerDocument === doc &&
    !element.matches(":disabled, [aria-disabled='true']") && !element.closest("[inert], [hidden], [aria-hidden='true']");
  const controller = createHoverIntentController<Element>({
    valid,
    change(element, mode) {
      if (mode) element.setAttribute("data-hover-intent", mode);
      else element.removeAttribute("data-hover-intent");
      listeners.get(element)?.forEach(callback => callback(mode));
    },
  });
  function target(node: EventTarget | null): Element | null {
    let element = node instanceof doc.defaultView!.Element ? node : null;
    while (element) {
      // Avatar identity titles are native and take precedence over ancestor tips.
      if (element.matches(".session-avatar[title]")) return null;
      if (element.matches("[data-tooltip], [data-hover-tip]") || element.querySelector(":scope > .tool-hint") || element.matches(".workspace-rail-entry > button, .identity-copy-button, .task-details-sheet button[aria-label]:not([title]):not([data-tooltip], [data-team-hint]):not(.task-team-log-open, .task-elapsed-detail, .task-monitor-trigger, .ep-icon, .ep-task-disclosure, .identity-copy-button)") || listeners.has(element)) return valid(element) ? element : null;
      element = element.parentElement;
    }
    return null;
  }
  const pointer = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    controller.pointer(target(event.target));
  };
  const leave = () => controller.pointer(null);
  const focus = (event: FocusEvent) => {
    const element = event.target instanceof doc.defaultView!.Element ? event.target : null;
    if (element?.matches(":focus-visible")) controller.keyboard(target(element));
    else controller.keyboard(null);
  };
  const blur = () => controller.keyboard(null);
  const cancel = () => controller.cancel();
  const key = (event: KeyboardEvent) => {
    if (event.key === "Escape" || event.key === "Enter" || event.key === " ") cancel();
  };
  doc.addEventListener("pointermove", pointer, true);
  doc.addEventListener("pointerout", eventOut, true);
  doc.addEventListener("focusin", focus, true);
  doc.addEventListener("focusout", blur, true);
  doc.addEventListener("pointerdown", cancel, true);
  doc.addEventListener("click", cancel, true);
  doc.addEventListener("keydown", key, true);
  function eventOut(event: PointerEvent) {
    if (event.pointerType !== "touch" && !event.relatedTarget) leave();
  }
  const observer = new MutationObserver(() => controller.validate());
  observer.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "hidden", "inert", "aria-hidden"] });
  const dispose = () => {
    controller.dispose();
    observer.disconnect();
    doc.removeEventListener("pointermove", pointer, true);
    doc.removeEventListener("pointerout", eventOut, true);
    doc.removeEventListener("focusin", focus, true);
    doc.removeEventListener("focusout", blur, true);
    doc.removeEventListener("pointerdown", cancel, true);
    doc.removeEventListener("click", cancel, true);
    doc.removeEventListener("keydown", key, true);
    installations.delete(doc);
  };
  installations.set(doc, dispose);
  return dispose;
}
