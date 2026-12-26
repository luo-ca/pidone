import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const project = "/projects/P-000000000001";
export const chatApi = `/api${project}`;
export const messages = (page: Page) => page.locator(".workspace-chat .messages");
export const editor = (page: Page) => page.locator(".workspace-chat #chat-draft");
export const latest = (page: Page) => page.getByRole("button", { name: "回到最新", exact: true });

export async function seedScroll(request: APIRequestContext) {
  const response = await request.post("/__test/chat-scroll/seed");
  expect(response.ok()).toBeTruthy();
  return await response.json() as { main: string; other: string; task: string; taskId: string; sourceId: string };
}

export async function openScroll(page: Page, id: string, split = false) {
  await page.addInitScript(({ id, split, project }) => {
    if (sessionStorage.getItem("scroll-seeded")) return;
    localStorage.setItem(`pidone-ui:${project.split("/").at(-1)}`, JSON.stringify({ state: {
      sessionId: id, standaloneChat: !split, ...(split ? { splitWork: "board" } : {}),
    }, version: 0 }));
    sessionStorage.setItem("scroll-seeded", "1");
  }, { id, split, project });
  await page.goto(project);
}

export async function switchScroll(page: Page, id: string, category = "Main 讨论") {
  const picker = page.locator(".session-picker");
  if (!await picker.isVisible()) await page.locator(".session-trigger").click();
  await picker.getByRole("tab", { name: category }).click();
  await picker.locator(`button.session-row-open[data-session-id="${id}"]`).click();
}

export async function position(page: Page) {
  return messages(page).evaluate(list => ({ top: list.scrollTop, end: list.scrollHeight - list.clientHeight }));
}
export async function atBottom(page: Page) {
  await expect.poll(async () => { const { top, end } = await position(page); return end - top; }).toBeLessThanOrEqual(2);
}

export async function readHistory(page: Page, delta = -580) {
  const box = (await messages(page).boundingBox())!;
  const { top } = await position(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, delta);
  await expect.poll(async () => (await position(page)).top).toBeLessThan(top - 10);
}

export type ScrollWrite = { method: string; from: number; to: number; end: number };
declare global {
  interface Window { scrollWrites: ScrollWrite[] }
}
export async function probeScroll(page: Page) {
  await page.addInitScript(() => {
    const writes: ScrollWrite[] = window.scrollWrites = [];
    const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
    const measure = (el: Element | null, method: string, write: () => void) => {
      if (!el?.matches(".workspace-chat .messages")) { write(); return; }
      const from = top.get!.call(el) as number;
      write();
      writes.push({ method, from, to: top.get!.call(el), end: el.scrollHeight - el.clientHeight });
    };
    Object.defineProperty(Element.prototype, "scrollTop", {
      ...top, set(this: Element, value: number) { measure(this, "scrollTop", () => top.set!.call(this, value)); },
    });
    for (const method of ["scroll", "scrollTo", "scrollBy", "scrollIntoView"] as const) {
      const original = Element.prototype[method];
      Object.defineProperty(Element.prototype, method, { configurable: true, writable: true, value(this: Element, ...args: unknown[]) {
        measure(method === "scrollIntoView" ? this.closest(".messages") : this, method, () => Reflect.apply(original, this, args));
      } });
    }
  });
}

export async function output(request: APIRequestContext, id: string, text: string) {
  expect((await request.post(`/__test/messages/${id}/delta`, { data: { text } })).ok()).toBeTruthy();
}

export function paint(page: Page) {
  return page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}
