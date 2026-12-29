import { expect, type Locator, type Page } from "@playwright/test";

const landingBlue = "rgb(86, 122, 155)";
export const landingCard = (message: Locator) => message.locator(":scope > :is(.question-card, .delivery)");

const edgeSides = ["top", "right", "bottom", "left"] as const;

async function expectNoOuterEdge(message: Locator) {
  await expect(message).toHaveCSS("outline-style", "none");
  await expect(message).toHaveCSS("box-shadow", "none");
  expect(await message.evaluate(el => [getComputedStyle(el, "::before").content, getComputedStyle(el, "::after").content])).toEqual(["none", "none"]);
}

export async function expectNoLanding(message: Locator) {
  await expect(message).not.toHaveAttribute("data-landing");
  await expectNoOuterEdge(message);
}

export async function expectTextLanding(message: Locator, color = landingBlue) {
  await expect(message).toBeFocused();
  await expect(message).toHaveCSS("outline-style", "none");
  await expect(message).toHaveCSS("box-shadow", "none");
  expect(await message.evaluate(el => {
    const edge = getComputedStyle(el, "::before");
    return {
      content: edge.content,
      border: [edge.borderTop, edge.borderRight, edge.borderBottom, edge.borderLeft],
      radius: edge.borderRadius,
      transparent: /, 0\)$/.test(edge.backgroundColor),
      shadow: edge.boxShadow,
      outline: edge.outlineStyle,
      pointerEvents: edge.pointerEvents,
      transition: edge.transitionDuration,
      animation: edge.animationName,
      after: getComputedStyle(el, "::after").content,
    };
  })).toEqual({
    content: '""', border: Array(4).fill(`1px solid ${color}`), radius: "9px",
    transparent: true, shadow: "none", outline: "none", pointerEvents: "none",
    transition: "0s", animation: "none", after: "none",
  });
  await expect(landingCard(message)).toHaveCount(0);
}

export async function expectCardLanding(message: Locator, color = landingBlue) {
  await expect(message).toBeFocused();
  await expectNoOuterEdge(message);
  const card = landingCard(message);
  for (const side of edgeSides) await expect(card).toHaveCSS(`border-${side}`, `1px solid ${color}`);
  await expect(card).toHaveCSS("outline-style", "none");
  await expect(card).toHaveCSS("box-shadow", "none");
  await expect(card).toHaveCSS("transition-duration", "0s");
  await expect(card).toHaveCSS("animation-name", "none");
}

export async function systemHighlight(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "Highlight";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
}
