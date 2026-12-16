// Rows are UTC instant strings, day is YYYY-MM-DD, offset is minutes east of UTC.
export function onDay(rows, day, offset) {
  return rows.filter(row => row.startsWith(day));
}
