export function elapsed(s) {
  return s.total + (s.status === "running" ? s.now - s.since : 0);
}
export function transition(s, event) {
  if (typeof event === "number") return { ...s, now: s.now + event };
  if (event === "start" && s.status === "ready" || event === "resume" && s.status === "paused")
    return { ...s, status: "running", since: s.now };
  if (s.status === "running" && (event === "pause" || event === "finish"))
    return { ...s, status: event === "finish" ? "completed" : "paused", total: elapsed(s), since: null };
  return s;
}
