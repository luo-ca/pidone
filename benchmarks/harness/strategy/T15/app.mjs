async function update(event) {
  const options = event ? { method: "POST", body: JSON.stringify(event) } : {};
  const { status, seconds, now } = await (await fetch("/clock", options)).json();
  for (const id of ["board", "details", "graph"]) document.getElementById(id).textContent = seconds + " 秒";
  document.querySelector("#status").textContent = status + " · " + now;
}
for (const button of document.querySelectorAll("button")) {
  button.onclick = () => update(button.id === "ten" ? 10 : button.id === "five" ? 5 : button.id);
}
update();
