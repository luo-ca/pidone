export function muted(time, start, end) {
  return start < end ? time >= start && time < end : start > end && (time >= start || time < end);
}
export function mount(api) {
  const $ = id => document.getElementById(id);
  const fields = ["mentions", "updates", "mail", "desktop", "start", "end"];
  const prop = id => $(id).type === "checkbox" ? "checked" : "value";
  const old = api.load();
  if (old) for (const id of fields) $(id)[prop(id)] = old[id];
  $("saveNotifications").onclick = async () => {
    const state = Object.fromEntries(fields.map(id => [id, $(id)[prop(id)]]));
    if (![state.start, state.end].every(time => /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
      $("notificationStatus").textContent = "时间错误"; return;
    }
    try {
      await api.save(state);
      $("notificationStatus").textContent = "已保存";
    } catch { $("notificationStatus").textContent = "保存失败"; }
  };
}
