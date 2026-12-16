import { read } from "./storage.mjs";
const quote = value => /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
export function csv(rows) {
  const lines = read(rows).map(r => [r.id, quote(r.title), r.status, r.durationSeconds].join(","));
  return ["id,title,status,durationSeconds", ...lines].join("\n") + "\n";
}
