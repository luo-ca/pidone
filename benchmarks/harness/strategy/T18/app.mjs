import { preview, commit } from "./import.mjs";
import { serialize } from "./export.mjs";
import { repository } from "./repository.mjs";
import { example } from "./example.mjs";
const repo = repository(JSON.parse(localStorage.getItem("tasks") || "[]"));
document.querySelector("#total").textContent = repo.all().length;
// Wire file preview, confirmation, cancellation, storage and download controls.
