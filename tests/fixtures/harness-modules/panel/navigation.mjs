export function navigate(s, e) {
  if (s.work !== e.work) return s;
  if (s.screen === "chat") return e.type === "open" ? { ...s, returnFocus: s.focus, screen: "list",
    focus: "requests", list: { source: "all", page: 1, scroll: 0 } } : s;
  const { id, ...panel } = s;
  if (e.type === "close" || (e.type === "back" && s.screen === "list")) {
    const { list, returnFocus, ...rest } = panel;
    return { ...rest, screen: "chat", focus: returnFocus };
  }
  if (e.type === "back") return { ...panel, screen: "list", focus: "requests" };
  if (s.screen === "list" && e.type === "position") return { ...s, list: e.list };
  if (s.screen === "list" && e.type === "detail") return { ...s, id: e.id, screen: "detail", focus: "result" };
  return s;
}
