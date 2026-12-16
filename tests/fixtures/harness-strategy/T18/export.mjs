const cell = v => /[",\r\n]/.test(v) ? '"' + v.replaceAll('"','""') + '"' : v;
export function serialize(format, rows, filter, fields) {
  const selected = rows.filter(row => filter === "all" || row.status === filter);
  if (format === "json") return JSON.stringify(selected.map(r => Object.fromEntries(fields.map(k => [k, r[k]]))));
  return [fields.join(","), ...selected.map(r => fields.map(k => cell(r[k])).join(","))].join("\n");
}
