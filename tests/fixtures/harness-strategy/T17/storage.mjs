export const records = [
  { id: "a", title: "发布", status: "completed", elapsedMs: 65000 },
  { id: "b", title: "校对", status: "queued" },
  { id: "c", title: "旧任务", status: "completed" }
];
export function read(rows) {
  return rows.map(({ id, title, status, elapsedMs }) => ({ id, title, status, durationSeconds:
    status === "queued" ? 0 : Number.isFinite(elapsedMs) ? Math.floor(elapsedMs / 1000) : "" }));
}
