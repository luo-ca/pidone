function csv(text) {
  const rows = [];
  let value = "", row = [], quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i+1] === '"') { value += c; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ",") { row.push(value); value = ""; }
    else if (!quoted && (c === "\n" || c === "\r")) {
      if (c === "\r" && text[i+1] === "\n") i++;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += c;
  }
  if (quoted) throw Error("unclosed field");
  if (value || row.length) rows.push([...row, value]);
  const header = rows.shift();
  return rows.map(values => Object.fromEntries(header.map((field, i) => [field,values[i]])));
}
export function preview(format, text, existing) {
  const items = format === "csv" ? csv(text) : JSON.parse(text);
  const seen = new Set(existing.map(x => x.id));
  const result = { rows: [], errors: [], skipped: 0 };
  items.forEach((item, i) => {
    const { id, title, status } = item ?? {};
    const bad = ["id","title"].filter(k => typeof item?.[k] !== "string" || !item[k].trim());
    if (!["open","completed"].includes(status)) bad.push("status");
    if (bad.length) {
      for (const field of bad) result.errors.push({ row: i+1, field });
    } else if (seen.has(id)) result.skipped++;
    else { seen.add(id); result.rows.push({ id, title, status }); }
  });
  return result;
}
export function commit(repo, result) {
  if (result.errors.length) return 0;
  const seen = new Set(repo.all().map(r => r.id));
  const rows = result.rows.filter(r => !seen.has(r.id));
  repo.transaction(insert => rows.forEach(insert));
  return rows.length;
}
