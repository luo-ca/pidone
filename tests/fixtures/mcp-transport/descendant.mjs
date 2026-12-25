// A local, same-process-group helper with a bounded lifetime even if the test runner stops.
import { appendFileSync } from "node:fs";

const [recordPath, behavior] = process.argv.slice(2);
process.on("SIGTERM", () => {
  if (behavior !== "ignore-term") process.exit(0);
});
setTimeout(() => process.exit(0), 10_000);
appendFileSync(recordPath, `${JSON.stringify({ event: "descendant-ready", pid: process.pid })}\n`, { mode: 0o600 });
