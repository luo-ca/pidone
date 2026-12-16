export function onDay(rows, day, offset) {
  const start = Date.parse(day + "T00:00:00Z") - offset * 60000;
  return rows.filter(row => Date.parse(row) >= start && Date.parse(row) < start + 86400000);
}
