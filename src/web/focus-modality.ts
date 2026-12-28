// Only navigation and shortcuts change editing focus modality; typing and IME do not.
document.addEventListener("pointerdown", () => { document.documentElement.dataset.focusInput = "pointer"; }, true);
document.addEventListener("keydown", event => {
  if (event.key === "Tab" && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    document.documentElement.dataset.focusInput = "keyboard";
  }
}, true);
