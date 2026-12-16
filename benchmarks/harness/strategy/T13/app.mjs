import { position } from "./tooltip.mjs";
const button = document.querySelector("#remove"), tip = document.querySelector("#tip");
function place() {
  const { x, y } = position(button.getBoundingClientRect(), tip.getBoundingClientRect(), innerWidth);
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}
button.onmouseenter = () => { tip.hidden = false; place(); };
button.onmouseleave = () => { tip.hidden = true; };
button.onclick = () => { document.querySelector("#confirm").hidden = false; };
