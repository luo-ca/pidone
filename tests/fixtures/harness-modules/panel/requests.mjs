export function requests(rows, work, source) {
  const result = new Map();
  for (const r of rows) {
    if (r.work === work && (!result.has(r.id) || r.revision >= result.get(r.id).revision)) result.set(r.id, r);
  }
  return [...result.values()].filter(r => source === "all" || source === r.source);
}
