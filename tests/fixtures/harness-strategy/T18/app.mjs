import { preview, commit } from "./import.mjs";
import { serialize } from "./export.mjs";
import { repository } from "./repository.mjs";
import { example } from "./example.mjs";
const repo = repository(JSON.parse(localStorage.getItem("tasks") || "[]"));
const $ = id => document.getElementById(id);
let result, revision = 0;
function clear() {
  revision++;
  result = null;
  $("confirm").disabled = true;
  $("file").value = $("preview").textContent = $("status").textContent = "";
}
function show(format, text) {
  result = preview(format, text, repo.all());
  $("preview").textContent = "有效 " + result.rows.length + "，跳过 " + result.skipped + "\n" +
    result.errors.map(e => "第 " + e.row + " 条 " + e.field).join("\n");
  $("confirm").disabled = !result.rows.length || !!result.errors.length;
}
$("total").textContent = repo.all().length;
$("example").onclick = () => { clear(); show("json", JSON.stringify(example)); };
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  clear();
  const token = revision;
  try {
    const text = await file.text();
    if (revision === token) show(file.name.endsWith(".csv") ? "csv" : "json", text);
  } catch { $("status").textContent = "无法读取"; }
};
$("cancel").onclick = clear;
$("confirm").onclick = () => {
  const added = commit(repo,result);
  localStorage.setItem("tasks", JSON.stringify(repo.all()));
  clear();
  $("total").textContent = repo.all().length;
  $("status").textContent = "已导入 " + added;
};
for (const format of ["csv","json"]) $(format).onclick = () => {
  const text = serialize(format, repo.all(), $("filter").value, $("fields").value.split(",").map(f => f.trim()));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text]));
  link.download = "tasks." + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
};
