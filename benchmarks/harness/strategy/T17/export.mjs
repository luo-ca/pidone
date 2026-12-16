import { read } from "./storage.mjs";
const quote = value => /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
export function csv(rows) {
  const lines = read(rows).map(r => [r.id, quote(r.title), r.status].join(","));
  return ["id,title,status", ...lines].join("\n") + "\n";
}
