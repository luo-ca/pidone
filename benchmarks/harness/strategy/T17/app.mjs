import { csv } from "./export.mjs";
import { records } from "./storage.mjs";
const file = csv(records);
document.querySelector("#download").href = URL.createObjectURL(new Blob([file], { type: "text/csv" }));
document.querySelector("#preview").onclick = () => { document.querySelector("#output").textContent = file; };
