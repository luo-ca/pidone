export function search(commands, work, query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return [work, null].flatMap(scope => commands.filter(c => c.work === scope && c.allowed === true &&
    words.every(w => (c.id + " " + c.label).toLowerCase().includes(w))).map(c => c.id));
}
export function key(ids, index, e) {
  const choice = { index: ids.length ? index : -1, run: null, close: false };
  if (e.isComposing) return choice;
  if (e.key === "Escape") choice.close = true;
  if (!ids.length) return choice;
  if (e.key === "ArrowUp") choice.index = (index + ids.length - 1) % ids.length;
  if (e.key === "ArrowDown") choice.index = (index + 1) % ids.length;
  if (e.key === "Enter" && ids[index]) return { index, run: ids[index], close: true };
  return choice;
}
