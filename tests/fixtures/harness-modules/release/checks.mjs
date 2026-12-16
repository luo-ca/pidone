export function failures(r, events, phase) {
  return r.required.filter(name => events.findLast(e => e.task === r.task && e.version === r.version &&
    e.type === "check" && e.phase === phase && e.name === name)?.ok !== true);
}
