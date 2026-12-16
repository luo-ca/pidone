export function selectFiles(r, entries) {
  const ids = new Set();
  for (const x of entries) {
    if (!x || x.task !== r.task || x.version !== r.version) continue;
    if (![x.title, x.id].every(s => typeof s === "string" && s.trim())) continue;
    if (typeof x.file !== "string" || x.file.includes("\\") || x.file.split("/").some(p => !p || p === "." || p === "..")) continue;
    if (Object.hasOwn(r.files, x.file) && r.files[x.file] === x.digest) ids.add(x.id);
  }
  return [...ids];
}
