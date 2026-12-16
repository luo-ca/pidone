export function elapsed(s) {
  return s.total + (s.since === null ? 0 : s.now - s.since);
}
export function transition(s, event) {
  if (typeof event === "number") return { ...s, now: s.now + event };
  if (event === "start" || event === "resume") return { ...s, status: "running", since: s.since ?? s.now };
  if (event === "pause" || event === "finish")
    return { ...s, status: event === "finish" ? "completed" : "paused", total: elapsed(s) };
  return s;
}
