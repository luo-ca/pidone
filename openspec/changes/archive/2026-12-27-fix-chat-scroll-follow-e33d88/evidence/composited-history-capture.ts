// Copied by run-composited-history.sh to the isolated test checkout only.
import type { CDPSession, Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function captureDirectory() {
  return join(process.env.PIDONE_COMPOSITE_RAW!, process.env.PIDONE_COMPOSITE_ROUND!);
}

export async function referenceHistory(page: Page, cdp: CDPSession, marker: string) {
  const reference = await page.evaluate(marker => {
    const list = document.querySelector<HTMLElement>(".workspace-chat .messages")!;
    const msg = [...list.querySelectorAll<HTMLElement>("[data-message-id]")].find(el => el.textContent?.includes(marker))!;
    const walk = document.createTreeWalker(msg, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode())) {
      const start = node.textContent?.indexOf(marker) ?? -1;
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + marker.length);
      const text = range.getBoundingClientRect();
      const clip = list.getBoundingClientRect();
      if (text.top < clip.top || text.bottom > clip.bottom || text.left < clip.left || text.right > clip.right)
        throw new Error("Reference text does not fit inside message viewport");
      return { marker, text: text.toJSON(), clip: clip.toJSON(), width: innerWidth, height: innerHeight, dpr: devicePixelRatio };
    }
    throw new Error("Marker text node unavailable in reference history");
  }, marker);
  const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false });
  const dir = captureDirectory();
  await mkdir(dir);
  await writeFile(join(dir, "reference.png"), Buffer.from(screenshot.data, "base64"));
  await writeFile(join(dir, "reference.json"), JSON.stringify(reference, null, 2) + "\n");
}

async function clock(page: Page, cdp: CDPSession) {
  const sample = () => page.evaluate(() => ({ origin: performance.timeOrigin, now: performance.now(), date: Date.now() }));
  const before = await sample();
  const metrics = await cdp.send("Performance.getMetrics");
  const after = await sample();
  return { before, after, monotonicSeconds: metrics.metrics.find(metric => metric.name === "Timestamp")?.value };
}

export async function startHistoryCapture(page: Page, cdp: CDPSession) {
  const before = await clock(page, cdp);
  type Frame = { data: string; sessionId: number; metadata: object; receivedEpochMs: number };
  const frames: Frame[] = [];
  const acks: Promise<void>[] = [];
  const ackErrors: string[] = [];
  let firstFrame!: () => void;
  const ready = new Promise<void>(resolve => { firstFrame = resolve; });
  const collect = (event: Omit<Frame, "receivedEpochMs">) => {
    frames.push({ ...event, receivedEpochMs: performance.timeOrigin + performance.now() });
    acks.push(cdp.send("Page.screencastFrameAck", { sessionId: event.sessionId }).catch(error => { ackErrors.push(String(error)); }));
    firstFrame();
  };
  cdp.on("Page.screencastFrame", collect);
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  let timer: NodeJS.Timeout | undefined;
  const receivedFirst = await Promise.race([ready.then(() => true), new Promise<false>(resolve => {
    timer = setTimeout(() => resolve(false), 1000);
  })]);
  clearTimeout(timer);
  return async (phase: unknown, input: unknown, switchSample: unknown) => {
    await cdp.send("Page.stopScreencast");
    cdp.off("Page.screencastFrame", collect);
    await Promise.all(acks);
    const after = await clock(page, cdp);
    const dir = captureDirectory();
    const rows = [];
    for (const [i, { data, ...frame }] of frames.entries()) {
      const file = `frame-${String(i + 1).padStart(3, "0")}.png`;
      await writeFile(join(dir, file), Buffer.from(data, "base64"));
      rows.push({ file, ...frame });
    }
    await writeFile(join(dir, "capture.json"), JSON.stringify({ before, after, receivedFirst, ackErrors, phase, input, switchSample, frames: rows }, null, 2) + "\n");
  };
}
