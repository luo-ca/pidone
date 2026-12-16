import { drafts } from "./drafts.mjs";
import { encode } from "./csv.mjs";
import { onDay } from "./dates.mjs";
const $ = id => document.getElementById(id);
const chat = drafts(localStorage);
function open(id) {
  $("current").textContent = id;
  $("draft").value = chat.open(id);
  $("saved").textContent = "";
}
$("a").onclick = () => open("A");
$("b").onclick = () => open("B");
$("draft").oninput = () => chat.edit($("draft").value);
$("save").onclick = () => {
  const request = chat.send();
  chat.ack(request, true);
  $("saved").textContent = "已保存 " + request.id;
};
open("A");
$("export").onclick = () => {
  $("output").textContent = encode([["id","title"],["1",'北京,"明天"\n发布']]);
};
$("filter").onclick = () => {
  const samples = ["2025-12-31T16:00:00Z", "2026-01-01T08:00:00Z", "2026-01-01T16:00:00Z"];
  $("matches").textContent = onDay(samples, $("day").value, Number($("offset").value)).join(", ");
};
