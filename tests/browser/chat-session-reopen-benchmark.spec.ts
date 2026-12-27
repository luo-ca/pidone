import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus, platform, release } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { workbenchBench as b } from "./workbench-updates.fixture.js";

test.skip(process.env.PIDONE_REOPEN_BENCH !== "1", "opt-in reopen benchmark");
test("session picker real input measurements", async ({ browser, request }, info) => {
  test.setTimeout(360_000);
  const count = process.env.PIDONE_REOPEN_SHORT === "1" ? 10 : b.mainCount;
  const seed = await (await request.post("/__test/workbench-updates/seed")).json();
  const samples: any[] = [];
  for (const rate of [1, 4]) for (let round = 0; round <= 5; round++) {
    const context = await browser.newContext({ viewport: b.viewport, locale: "zh-CN", hasTouch: true });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate });
    await page.addInitScript(({ id, project }) => {
      localStorage.setItem(`pidone-ui:${project}`, JSON.stringify({ state: { sessionId: id, standaloneChat: true }, version: 0 }));
      localStorage.setItem("pidone.modelSetupSkipped", "true");
      const tasks: { start: number; duration: number }[] = [];
      new PerformanceObserver(list => { for (const entry of list.getEntries()) tasks.push({ start: entry.startTime, duration: entry.duration }); }).observe({ type: "longtask" });
      (window as any).__reopen = { tasks };
    }, { id: seed.current, project: b.projectId });
    await page.goto(`/projects/${b.projectId}`);
    const picker = page.locator(".session-picker"), trigger = page.locator(".session-trigger");
    const row = page.locator(`.session-row-open[data-session-id="${seed.current}"]`);
    await expect(picker.locator("[data-session-id]")).toHaveCount(count);
    await expect(page.locator(".workspace-chat .messages [data-message-id]")).toHaveCount(b.messageCount);
    await picker.getByRole("tab", { name: "Task 会话" }).click();
    await expect(picker.locator("[data-session-id]")).toHaveCount(b.taskCount);
    await picker.getByRole("tab", { name: "Main 讨论" }).click();
    await expect(row).toHaveAttribute("aria-current", "true");

    async function measure(open: boolean) {
      await page.evaluate(({ id, open }) => {
        const state = (window as any).__reopen;
        const trigger = document.querySelector<HTMLElement>(".session-trigger")!;
        state.result = new Promise((resolve, reject) => trigger.addEventListener("click", event => {
          if (!event.isTrusted) return;
          const start = event.timeStamp;
          let syncMs: number | null = null;
          document.addEventListener("click", () => queueMicrotask(() => {
            const committed = open ? !!document.querySelector(`.session-row-open[data-session-id="${CSS.escape(id)}"][aria-current="true"]`) : !document.querySelector(".session-picker");
            if (committed) syncMs = performance.now() - start;
          }), { once: true });
          const poll = () => {
            const target = document.querySelector<HTMLElement>(open ? `.session-row-open[data-session-id="${CSS.escape(id)}"]` : '.workspace-chat [role="textbox"][contenteditable="true"]');
            const rect = target?.getBoundingClientRect();
            const scroll = document.querySelector<HTMLElement>(".session-picker-list")?.getBoundingClientRect();
            const x = rect ? rect.left + rect.width / 2 : -1, y = rect ? rect.top + rect.height / 2 : -1;
            const hit = document.elementFromPoint(x, y);
            const ready = !!target && !!rect && rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight && (hit === target || target.contains(hit)) && (open ? target.getAttribute("aria-current") === "true" && !!scroll && rect.top >= scroll.top && rect.bottom <= scroll.bottom : !document.querySelector(".session-picker"));
            if (ready) {
              if (syncMs === null) reject(Error("React commit not observable at post-bubble microtask"));
              else resolve({ syncMs, paintOpportunityMs: performance.now() - start, start });
            } else if (performance.now() - start > 10000) reject(Error("readiness timeout"));
            else requestAnimationFrame(poll);
          };
          requestAnimationFrame(poll);
        }, { capture: true, once: true }));
      }, { id: seed.current, open });
      await trigger.click();
      const result = await page.evaluate(() => (window as any).__reopen.result);
      await page.waitForTimeout(650);
      const longTasks = await page.evaluate((start: number) => (window as any).__reopen.tasks.filter((t: { start: number; duration: number }) => t.start < start + 600 && t.start + t.duration > start).map((t: { start: number; duration: number }) => ({ start: t.start - start, duration: t.duration })), result.start);
      return { ...result, longTasks };
    }
    async function armAction(kind: "hover" | "touch") {
      await page.evaluate(({ id, kind }) => {
        const row = document.querySelector<HTMLElement>(`.session-row-open[data-session-id="${CSS.escape(id)}"]`)!.parentElement!;
        const entry = kind === "hover" ? row : row.querySelector<HTMLElement>(".session-row-time")!;
        const hasToolbar = !!row.querySelector(".session-row-more");
        const readiness = !hasToolbar ? "legacy-inline-first-action" : kind === "hover" ? "more-trigger" : "vertical-toolbar-four-actions";
        (window as any).__reopen.action = new Promise((resolve, reject) => {
          entry.addEventListener(kind === "hover" ? "pointerover" : "click", event => {
            if (!event.isTrusted || (kind === "touch" && !(event as PointerEvent).pointerType?.includes("touch"))) return;
            const start = event.timeStamp;
            const poll = () => {
              const buttons = readiness === "more-trigger"
                ? Array.from(row.querySelectorAll<HTMLButtonElement>(".session-row-more:has(.session-more-icon)"))
                : readiness === "vertical-toolbar-four-actions"
                  ? Array.from(document.getElementById(`session-toolbar-${id}`)?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])
                  : Array.from(row.querySelectorAll<HTMLButtonElement>(".session-row-actions button:not(:disabled)")).slice(0, 1);
              const ready = buttons.length === (readiness === "vertical-toolbar-four-actions" ? 4 : 1) && buttons.every(button => {
                const rect = button.getBoundingClientRect();
                const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                return rect.width > 0 && rect.height > 0 && button.contains(hit);
              });
              if (ready) resolve({ opportunityMs: performance.now() - start, event: event.type, readiness });
              else if (performance.now() - start > 10000) reject(Error(`${kind} action readiness timeout`));
              else requestAnimationFrame(poll);
            };
            requestAnimationFrame(poll);
          }, { capture: true, once: true });
        });
      }, { id: seed.current, kind });
    }
    await page.mouse.move(1, 1);
    const close = await measure(false);
    const open = await measure(true);
    await armAction("hover");
    await row.hover();
    const hover = await page.evaluate(() => (window as any).__reopen.action);
    await page.mouse.move(1, 1);
    await trigger.click(); await trigger.click();
    const time = row.locator("xpath=..").locator(".session-row-time");
    await armAction("touch");
    await time.tap();
    const touch = await page.evaluate(() => (window as any).__reopen.action);
    if (round) samples.push({ rate, round, open, close, hover, touch });
    await context.close();
  }
  const summarize = (values: number[]) => {
    values.sort((a, b) => a - b);
    return { median: values[Math.floor(values.length / 2)], min: values[0], max: values.at(-1) };
  };
  const summary = [1, 4].map(rate => {
    const group = samples.filter(s => s.rate === rate);
    return { rate, n: group.length, hoverReadiness: group[0]?.hover.readiness, touchReadiness: group[0]?.touch.readiness, openSyncMs: summarize(group.map(s => s.open.syncMs)), openOpportunityMs: summarize(group.map(s => s.open.paintOpportunityMs)), closeSyncMs: summarize(group.map(s => s.close.syncMs)), closeOpportunityMs: summarize(group.map(s => s.close.paintOpportunityMs)), hoverOpportunityMs: summarize(group.map(s => s.hover.opportunityMs)), touchOpportunityMs: summarize(group.map(s => s.touch.opportunityMs)) };
  });
  const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const bundles = Object.fromEntries(readdirSync("dist/web/assets").filter(name => /\.(js|css)$/.test(name)).sort().map(name => [name, sha256(`dist/web/assets/${name}`)]));
  const report = { environment: { revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), worktreeStatus: execFileSync("git", ["status", "--short"], { encoding: "utf8" }).trim(), benchmarkSha256: sha256("tests/browser/chat-session-reopen-benchmark.spec.ts"), bundles, node: process.version, chromium: browser.version(), cpu: cpus()[0]?.model, platform: platform(), release: release(), viewport: b.viewport, locale: "zh-CN", cache: "fresh context per round; HTTP cache disabled; one discarded warmup per CPU", fixture: { main: count, task: b.taskCount, messages: b.messageCount } }, summary, samples };
  const path = `${info.outputDir}/session-reopen-${count}.json`;
  await mkdir(info.outputDir, { recursive: true });
  await writeFile(path, JSON.stringify(report, null, 2));
  await info.attach("session-reopen.json", { path, contentType: "application/json" });
  console.log(`reopen report: ${path}`);
});
