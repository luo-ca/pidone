import { replay } from "./review.mjs";
export function inbox(bundles) {
  const latest = new Map();
  for (const b of bundles) {
    const { task, version } = b.release;
    if (!latest.has(task) || latest.get(task).release.version <= version) latest.set(task, b);
  }
  return [...latest.values()].flatMap(({ release, entries, events }) => {
    const { status, ids } = replay(release, entries, events);
    return status === "review" ? [{ task: release.task, version: release.version, ids }] : [];
  });
}
