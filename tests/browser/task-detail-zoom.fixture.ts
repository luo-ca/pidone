import { chromium, expect, test as base, type Page } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Opt-in: full Chromium supports extensions in new headless mode. This uses
// Chromium's own per-tab browser zoom, not CSS zoom or a resized CSS viewport.
const zoomSetting = process.env.PIDONE_DETAIL_REAL_ZOOM;
const zoom = zoomSetting === "125" ? 1.25 : zoomSetting === "1" || zoomSetting === "150" ? 1.5 : undefined;
const windowWidth = 1440;

export const test = zoom ? base.extend({
  context: async ({ baseURL, locale }, use) => {
    const dir = await mkdtemp(join(tmpdir(), "pidone-detail-zoom-"));
    try {
      await writeFile(join(dir, "manifest.json"), JSON.stringify({
        manifest_version: 3, name: "PiDone detail zoom test", version: "1.0", permissions: ["tabs"],
        background: { service_worker: "zoom.js" },
      }));
      await writeFile(join(dir, "zoom.js"), `chrome.tabs.onUpdated.addListener((id, change, tab) => {
        if (change.status === "loading" && tab.url?.startsWith(${JSON.stringify(`${baseURL}/`)})) chrome.tabs.setZoom(id, ${zoom});
      });`);
      const context = await chromium.launchPersistentContext(join(dir, "profile"), {
        channel: "chromium", baseURL, locale, viewport: null,
        args: [`--window-size=${windowWidth},1000`, `--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
      });
      try {
        if (!context.serviceWorkers().length) await context.waitForEvent("serviceworker", { timeout: 10_000 });
        await use(context);
      } finally { await context.close(); }
    } finally { await rm(dir, { recursive: true, force: true }); }
  },
}) : base;

export async function expectBrowserZoom(page: Page) {
  if (!zoom) return;
  const worker = page.context().serviceWorkers()[0];
  if (!worker) throw new Error("Chromium zoom extension service worker is missing");
  await expect.poll(() => worker.evaluate(async (url) => {
    const { tabs } = (globalThis as typeof globalThis & { chrome: { tabs: {
      query(filters: object): Promise<{ url?: string; id: number }[]>;
      getZoom(id: number): Promise<number>;
    } } }).chrome;
    const tab = (await tabs.query({})).find(candidate => candidate.url === url);
    return tab ? tabs.getZoom(tab.id) : null;
  }, page.url())).toBe(zoom);
  await expect.poll(() => page.evaluate(() => ({ dpr: devicePixelRatio, width: innerWidth, scale: visualViewport?.scale })))
    .toEqual({ dpr: zoom, width: Math.round(windowWidth / zoom), scale: 1 });
}
