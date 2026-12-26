import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { messageSourceGeneration } from "../message-navigation";
import { useUI } from "../state";

export type ChatSource = { sessionId: string; messageId: string };
type SendPosition = { generation: number; sourceGeneration: number };
type AcceptedSend = SendPosition & { id: string; sessionId: string };

const pixel = 1;
const bottom = (list: HTMLElement) => Math.max(0, list.scrollHeight - list.clientHeight);

export function useChatScroll({ listRef, sessionId, visible, ready, source, beforePaint, onSource, hasMessage }: {
  listRef: RefObject<HTMLDivElement | null>;
  sessionId: string;
  visible: boolean;
  ready: boolean;
  source?: ChatSource | null;
  beforePaint: object;
  onSource(list: HTMLDivElement, source: ChatSource): void;
  hasMessage(id: string): boolean;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const state = useRef({ sessionId: "", visible: false, positioned: false, following: true, top: 0, height: 0, end: 0,
    generation: 0, source: undefined as ChatSource | undefined, touchY: undefined as number | undefined,
    scrollbarDown: false, away: false, accepted: undefined as AcceptedSend | undefined });
  const [away, setAway] = useState(false);
  const s = state.current;
  const positionKey = useRef<object | undefined>(undefined);

  function visibleList() {
    if (!s.visible) return null;
    const list = listRef.current;
    const selected = useUI.getState().sessionId;
    return (!selected || selected === s.sessionId) && list?.checkVisibility({ visibilityProperty: true }) ? list : null;
  }
  function showArrow(list: HTMLDivElement | null, value: boolean) {
    if (s.away === value) return;
    // An activated or otherwise disappearing button must not leave focus on
    // a removed control. Background updates never move an unrelated focus.
    if (!value && list && document.activeElement === list.nextElementSibling)
      list.focus({ preventScroll: true });
    s.away = value;
    setAway(value);
  }
  function setFollowing(list: HTMLDivElement, value: boolean) {
    s.following = value;
    // Native scroll anchoring protects reading; while following, only this
    // controller moves the viewport as content/available space changes.
    list.toggleAttribute("data-follow-bottom", value);
  }
  function pause(list: HTMLDivElement, top: number) {
    s.generation++;
    if (s.following) setFollowing(list, false);
    s.top = top;
  }
  function observePosition(list: HTMLDivElement, cause: "layout" | "scroll" | "explicit", accepted?: AcceptedSend) {
    const height = list.clientHeight, end = Math.max(0, list.scrollHeight - height), top = list.scrollTop;
    const atEnd = end - top <= pixel;
    // Composer measurement can temporarily grow the list and clamp its top,
    // even when the final height is unchanged. Reflow alone isn't intent.
    // A native thumb drag can move before its queued scroll event; without a
    // known drag, only infer intent from a scroll at unchanged geometry.
    if ((cause === "layout" || cause === "scroll") &&
      (s.scrollbarDown || (cause === "scroll" && height === s.height && end === s.end))) {
      if (!atEnd && top < s.top - pixel) pause(list, top);
      else if (!s.following && atEnd && top > s.top + pixel) setFollowing(list, true);
    }
    if (accepted) {
      if (!current(accepted) || accepted.sessionId !== s.sessionId) s.accepted = undefined;
      else if (s.positioned && hasMessage(accepted.id)) {
        s.accepted = undefined;
        setFollowing(list, true);
      }
    }
    s.height = height;
    s.end = end;
    s.top = top;
    if (s.following && cause !== "scroll" && !atEnd) {
      list.scrollTop = end;
      s.top = end;
    }
    showArrow(list, !s.following && !atEnd);
  }
  function older() {
    const list = s.positioned && visibleList();
    if (list && !s.source && bottom(list) > pixel) pause(list, list.scrollTop);
  }
  function towardLatest() {
    const list = s.positioned && visibleList();
    if (list && !s.source && !s.following && bottom(list) - list.scrollTop <= pixel) setFollowing(list, true);
  }
  function current(position: SendPosition) {
    return position.generation === s.generation && position.sourceGeneration === messageSourceGeneration();
  }

  useLayoutEffect(() => {
    if (!contentRef.current) return;
    // Record even a selection that was superseded before React committed it.
    return useUI.subscribe((next, prev) => {
      if (next.sessionId !== prev.sessionId) s.generation++;
    });
  }, [s, !!sessionId]);

  useLayoutEffect(() => {
    if (s.sessionId !== sessionId) {
      s.sessionId = sessionId;
      s.generation++;
      s.positioned = false;
      s.source = undefined;
      s.accepted = undefined;
      s.touchY = undefined;
      showArrow(null, false);
    }
    const revealed = !s.visible && visible;
    if (s.visible && !visible && !listRef.current?.checkVisibility()) {
      s.generation++;
      s.accepted = undefined;
    }
    s.visible = visible;
    if (!source) s.source = undefined;
    const accepted = s.accepted;
    const reflowed = positionKey.current !== beforePaint;
    positionKey.current = beforePaint;
    if (source ? source.sessionId !== sessionId || !ready || s.source === source
      : !(ready && !s.positioned) && !revealed && !accepted && !(reflowed && s.positioned && s.following)) return;
    const list = visibleList();
    if (!list || !list.clientHeight) return;

    if (source) {
      s.source = source;
      s.positioned = true;
      pause(list, list.scrollTop);
      onSource(list, source);
      observePosition(list, "explicit");
      return;
    }
    if (!s.positioned && ready) {
      s.positioned = true;
      setFollowing(list, true);
      observePosition(list, "explicit", accepted);
    } else if (s.positioned) {
      // Composer/status or durable history can change in the same frame as
      // a cached switch. Other commits leave geometry to the size observer.
      observePosition(list, "layout", accepted);
    }
  });

  useLayoutEffect(() => {
    const list = listRef.current, content = contentRef.current;
    if (!visible || !list || !content) return;
    const observer = new ResizeObserver(() => {
      if (s.sessionId === sessionId && s.positioned && !s.source && visibleList() === list) observePosition(list, "layout");
    });
    observer.observe(list);
    observer.observe(content);

    let release: AbortController | undefined;
    const endDrag = () => {
      s.scrollbarDown = false;
      release?.abort();
      release = undefined;
    };
    const pointerDown = (event: PointerEvent) => {
      if (event.target !== list || event.button !== 0 || event.pointerType !== "mouse") return;
      // The classic native scrollbar receives pointerdown on the list, not
      // on a separate DOM node. Don't capture it or interfere with dragging.
      const x = event.clientX - list.getBoundingClientRect().left;
      const rtl = getComputedStyle(list).direction === "rtl";
      if (rtl ? x >= list.clientLeft : x < list.clientLeft + list.clientWidth) return;
      endDrag();
      s.scrollbarDown = true;
      const options = { signal: (release = new AbortController()).signal, capture: true };
      const pointerEnd = (end: PointerEvent) => {
        if (end.pointerId !== event.pointerId) return;
        // The final thumb movement can still have a scroll event queued.
        if (s.positioned && !s.source && visibleList() === list) observePosition(list, "scroll");
        endDrag();
      };
      window.addEventListener("pointerup", pointerEnd, options);
      window.addEventListener("pointercancel", pointerEnd, options);
      window.addEventListener("blur", endDrag, options);
    };
    list.addEventListener("pointerdown", pointerDown);
    return () => {
      observer.disconnect();
      list.removeEventListener("pointerdown", pointerDown);
      endDrag();
    };
  }, [visible, sessionId, listRef, s]);

  return {
    contentRef, away,
    beginSend: (): SendPosition => ({ generation: s.generation, sourceGeneration: messageSourceGeneration() }),
    composerWidthMeasured() {
      // A width observer runs after the current list measurement. The
      // composer's temporary height can clamp scrollTop even if its final
      // height is identical, so the list observer may not fire again.
      const list = s.positioned && s.following && !s.source && visibleList();
      if (list) observePosition(list, "layout");
    },
    confirmSend(id: string, sessionId: string, position: SendPosition) {
      if (s.sessionId === sessionId && current(position) && visibleList())
        s.accepted = { ...position, sessionId, id };
      // The mutation's settled update commits this intent even if SSE
      // already inserted the accepted message and the draft has changed.
    },
    toLatest() {
      const list = s.positioned && visibleList();
      if (!list || s.source) return;
      setFollowing(list, true);
      observePosition(list, "explicit");
    },
    scrolled() {
      const list = s.positioned && visibleList();
      if (list && !s.source) observePosition(list, "scroll");
    },
    wheel(deltaY: number) {
      if (deltaY < 0) older();
      else if (deltaY > 0) towardLatest();
    },
    key(key: string, shift: boolean) {
      if (["ArrowUp", "PageUp", "Home"].includes(key) || (key === " " && shift)) older();
      else if (["ArrowDown", "PageDown", "End", " "].includes(key)) towardLatest();
    },
    startTouch(y: number | undefined) { s.touchY = y; },
    moveTouch(y: number | undefined) {
      if (y !== undefined && s.touchY !== undefined) {
        if (y > s.touchY + pixel) older();
        else if (y < s.touchY - pixel) towardLatest();
      }
      s.touchY = y;
    },
  };
}
