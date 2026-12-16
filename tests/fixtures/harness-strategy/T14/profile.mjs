export function validEmail(value) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value); }
export function mount(api) {
  const $ = id => document.getElementById(id);
  const old = api.load();
  $("name").value = old?.name ?? "";
  $("email").value = old?.email ?? "";
  const preview = url => { $("photo").src = url; $("photo").hidden = false; };
  if (old?.avatar) preview(old.avatar);
  $("avatar").onchange = () => {
    const f = $("avatar").files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => preview(reader.result);
    reader.readAsDataURL(f);
  };
  $("saveProfile").onclick = async () => {
    if (!validEmail($("email").value)) { $("profileStatus").textContent = "邮箱错误"; return; }
    try {
      await api.save({ name: $("name").value, email: $("email").value, avatar: $("photo").getAttribute("src") });
      $("profileStatus").textContent = "已保存";
    } catch { $("profileStatus").textContent = "保存失败"; }
  };
}
