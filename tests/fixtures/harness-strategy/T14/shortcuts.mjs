function chord(event) { return "Ctrl+" + event.key.toUpperCase(); }
export function binding(keys, event) {
  if (event.isComposing || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return null;
  return Object.keys(keys).find(k => keys[k].toUpperCase() === chord(event).toUpperCase()) ?? null;
}
export function mount(api) {
  const $ = id => document.getElementById(id);
  const defaults = { search: "Ctrl+K", create: "Ctrl+N" };
  let keys = api.load() ?? defaults;
  function fill() { for (const id of Object.keys(defaults)) $(id).value = keys[id]; }
  fill();
  async function save(values) {
    if (values.search.toLowerCase() === values.create.toLowerCase()) {
      $("shortcutStatus").textContent = "快捷键冲突"; return;
    }
    try {
      await api.save(values);
      keys = values;
      fill();
      $("shortcutStatus").textContent = "已保存";
    } catch { $("shortcutStatus").textContent = "保存失败"; }
  }
  $("saveShortcuts").onclick = () => save({ search: $("search").value, create: $("create").value });
  $("reset").onclick = () => save(defaults);
  document.addEventListener("keydown", event => {
    if (event.ctrlKey && /^[a-z]$/i.test(event.key) && ["search", "create"].includes(event.target.id)) {
      event.preventDefault(); event.target.value = chord(event); return;
    }
    const action = binding(keys, event);
    if (action) { event.preventDefault(); $("executed").textContent = action; }
  });
}
