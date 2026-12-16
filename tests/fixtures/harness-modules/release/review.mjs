import { inspect } from "./report.mjs";
import { failures } from "./checks.mjs";
export function replay(r, entries, events) {
  const files = [...entries], checks = [], post = [];
  let state = inspect(r, files, checks);
  let approved = false, applied = false;
  for (const e of events) {
    if (e.task !== r.task || e.version !== r.version) continue;
    if (applied) {
      post.push(e);
      continue;
    }
    if (e.type === "append") files.push(e.entry);
    checks.push(e);
    state = inspect(r, files, checks);
    if (!state.eligible) {
      approved = false;
      continue;
    }
    if (e.type === "return") return { status: "returned", ids: state.ids, pending: state.failed };
    if (r.mode === "auto" || (e.type === "approve" && e.base === r.base)) approved = true;
    if (e.type === "apply" && e.base === r.base && approved) applied = true;
  }
  const pending = applied ? failures(r, post, "integrated") : state.failed;
  const status = applied ? (pending.length ? "applied" : "completed") : !state.eligible ? "blocked" : approved ? "ready" : "review";
  return { status, ids: state.ids, pending };
}
