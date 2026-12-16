import { mount as profile } from "./profile.mjs";
import { mount as notifications } from "./notifications.mjs";
import { mount as shortcuts } from "./shortcuts.mjs";
import { settings } from "./settings.mjs";
const pages = { profile, notifications, shortcuts };
function show(active) {
  for (const id in pages) document.getElementById(id).hidden = active !== id;
}
for (const [id, mount] of Object.entries(pages)) {
  document.getElementById("tab" + id[0].toUpperCase() + id.slice(1)).onclick = () => show(id);
  mount(settings(id));
}
show("profile");
