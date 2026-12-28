import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHoverIntentController } from "../src/web/hover-intent";

describe("hover intent arbitration", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const change = vi.fn();
    const invalid = new Set<string>();
    const intent = createHoverIntentController<string>({ valid: target => !invalid.has(target), change });
    return { change, intent, invalid };
  }

  it("keeps the original dwell on the same target and restarts on a new target", () => {
    const { intent, change } = setup();
    intent.pointer("a");
    vi.advanceTimersByTime(300);
    intent.pointer("a");
    vi.advanceTimersByTime(149);
    expect(change).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith("a", "pointer");
    intent.pointer("b");
    expect(change).toHaveBeenLastCalledWith("a", null);
    vi.advanceTimersByTime(449);
    expect(change).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith("b", "pointer");
  });

  it("cancels pending or active tips without rearming on the same target", () => {
    const { intent, change } = setup();
    intent.pointer("a");
    intent.cancel();
    intent.pointer("a");
    vi.advanceTimersByTime(500);
    expect(change).not.toHaveBeenCalled();
    intent.pointer(null);
    intent.pointer("a");
    vi.advanceTimersByTime(450);
    intent.cancel();
    expect(change.mock.calls).toEqual([["a", "pointer"], ["a", null]]);
  });

  it("shows keyboard focus immediately, then gives actual pointer movement control", () => {
    const { intent, change } = setup();
    intent.keyboard("a");
    expect(change).toHaveBeenLastCalledWith("a", "keyboard");
    intent.pointer("b");
    expect(change).toHaveBeenLastCalledWith("a", null);
    vi.advanceTimersByTime(450);
    expect(change).toHaveBeenLastCalledWith("b", "pointer");
    intent.keyboard(null);
    expect(change).toHaveBeenLastCalledWith("b", null);
  });

  it("clears a keyboard tip when the pointer moves to an untipped area", () => {
    const { intent, change } = setup();
    intent.keyboard("tabbed-control");
    intent.pointer(null);
    expect(change.mock.calls).toEqual([["tabbed-control", "keyboard"], ["tabbed-control", null]]);
    vi.advanceTimersByTime(500);
    expect(change).toHaveBeenCalledTimes(2);
  });

  it("validates only affected targets with a pending or displayed hint", () => {
    const valid = vi.fn(() => true);
    const intent = createHoverIntentController<string>({ valid, change: vi.fn() });
    intent.validate();
    intent.pointer("a");
    expect(valid).toHaveBeenCalledTimes(1);
    const unrelated = (target: string) => target === "b";
    intent.validate(unrelated);
    expect(valid).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(450);
    intent.validate(unrelated);
    expect(valid).toHaveBeenCalledTimes(2);
    intent.validate();
    expect(valid).toHaveBeenCalledTimes(3);
    intent.cancel();
    intent.validate();
    expect(valid).toHaveBeenCalledTimes(3);
  });

  it("refreshes active content without replaying the dwell or the enter transition", () => {
    const { intent, change, invalid } = setup();
    const refresh = vi.fn();
    intent.pointer("a");
    vi.advanceTimersByTime(400);
    intent.validate(() => true, refresh);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(change.mock.calls).toEqual([["a", "pointer"]]);
    intent.validate(() => true, refresh);
    expect(refresh).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledWith("a");
    expect(change.mock.calls).toEqual([["a", "pointer"]]);
    invalid.add("a");
    intent.validate(() => true, refresh);
    expect(change).toHaveBeenLastCalledWith("a", null);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not show invalidated targets and clears removed active targets", () => {
    const { intent, change, invalid } = setup();
    intent.pointer("a");
    invalid.add("a");
    vi.advanceTimersByTime(450);
    expect(change).not.toHaveBeenCalled();
    intent.keyboard("b");
    invalid.add("b");
    intent.validate();
    expect(change.mock.calls).toEqual([["b", "keyboard"], ["b", null]]);
    intent.dispose();
  });
});
