export function edit(s, e) {
  const f = s[e.file] ?? { revision: 0, saved: 0, pending: null };
  const put = patch => ({ ...s, [e.file]: { ...f, ...patch } });
  if (e.type === "edit") return put({ revision: f.revision + 1, text: e.text, error: null });
  if (e.type === "save" && f.revision > f.saved) return put({ pending: { token: e.token, revision: f.revision } });
  if (e.type === "ack" && f.pending?.token === e.token)
    return put({ pending: null, saved: e.ok ? f.pending.revision : f.saved, error: e.ok ? null : "failed" });
  return s;
}
export const dirty = s => Object.keys(s).filter(k => s[k].saved < s[k].revision).sort();
