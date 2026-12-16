import { selectFiles } from "./materials.mjs";
import { failures } from "./checks.mjs";
export function inspect(r, entries, events) {
  const ids = selectFiles(r, entries);
  const failed = failures(r, events, "candidate");
  return { ids, failed, eligible: !!ids.length && !failed.length };
}
