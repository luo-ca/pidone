export function position(button, tip, viewportWidth) {
  return { x: Math.max(0, Math.min(button.left, viewportWidth - tip.width)), y: button.bottom };
}
