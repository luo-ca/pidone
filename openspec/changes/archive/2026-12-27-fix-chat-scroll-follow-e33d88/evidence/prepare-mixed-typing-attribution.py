#!/usr/bin/env python3
"""Generate a disposable diagnostic copy; never modify the stock benchmark."""

from pathlib import Path

root = Path('tests/browser')
source = (root / 'workbench-updates-benchmark.spec.ts').read_text()


def change(old, new):
    global source
    assert source.count(old) == 1, old
    source = source.replace(old, new)


change('const rounds = 3;', '''const rounds = Number(process.env.PIDONE_ATTRIBUTION_ROUNDS ?? 1);
const attribution = process.env.PIDONE_ATTRIBUTION_MODE === "lean" ? "lean" : "stock";
const traced = process.env.PIDONE_ATTRIBUTION_TRACE === "1";
const snapshots = process.env.PIDONE_ATTRIBUTION_SNAPSHOTS !== "0";
const keyPhases = process.env.PIDONE_ATTRIBUTION_KEY_PHASES === "1" || process.env.PIDONE_ATTRIBUTION_KEY_PHASES === "ticks";
const callbackClock = process.env.PIDONE_ATTRIBUTION_KEY_PHASES === "1";
if (!snapshots) test.use({ trace: { mode: "retain-on-failure", screenshots: true, snapshots: false } });''')
change('collectedAt: new Date().toISOString(), baseline, cpuRate, rounds,',
       'collectedAt: new Date().toISOString(), baseline, cpuRate, rounds, attribution, traced, snapshots, keyPhases,')
change('  keys?: { key: string; ms: number }[];', '''  keys?: { key: string; ms: number }[];
  keyPhases?: { key: string; inputMs: number; appCommitMs: number; frame1Ms: number; frame2Ms: number; frame1CallbackMs?: number }[];''')
change('async function measureKeys(page: Page, text: string) {',
       'async function prepareKeys(page: Page, phases = false) {')
change('''  await page.evaluate(selector => {
    const input = document.querySelector<HTMLElement>(selector);''', '''  await page.evaluate(({ selector, phases, callbackClock }) => {
    const input = document.querySelector<HTMLElement>(selector);''')
change('''    const results: NonNullable<MeasuredPage["keys"]> = window.__workbenchBench.keys = [];''', '''    const results: NonNullable<MeasuredPage["keys"]> = window.__workbenchBench.keys = [];
    const phaseRows = phases ? window.__workbenchBench.keyPhases = [] : undefined;''')
change('''      const expected = key.previous + key.key;
      requestAnimationFrame(() => {''', '''      const expected = key.previous + key.key;
      const inputMs = phaseRows ? performance.now() - key.time : 0;
      let appCommitMs = 0;
      if (phaseRows) document.addEventListener("input", () => {
        // This bounds synchronous input dispatch through React's root.
        // It is not a React commit hook; deferred work may not have run.
        appCommitMs = performance.now() - key.time;
      }, { once: true });
      requestAnimationFrame(frame1 => {''')
change('''        requestAnimationFrame(() => results.push({ key: key.key, ms: performance.now() - key.time }));
      });
    });
  }, editorSelector);''', '''        const frame1CallbackMs = phaseRows && callbackClock ? performance.now() - key.time : undefined;
        requestAnimationFrame(frame2 => {
          results.push({ key: key.key, ms: performance.now() - key.time });
          phaseRows?.push({ key: key.key, inputMs, appCommitMs, frame1Ms: frame1 - key.time, frame2Ms: frame2 - key.time, frame1CallbackMs });
        });
      });
    });
  }, { selector: editorSelector, phases, callbackClock });''')
change('  await page.keyboard.type(text, { delay: 75 });\n  await expect(editor(page)).toHaveText(text);',
       '''}

async function readKeys(page: Page, text: string) {
  await expect(editor(page)).toHaveText(text);''')
change('async function switchSession(page: Page,', '''async function measureKeys(page: Page, text: string) {
  await prepareKeys(page);
  await page.keyboard.type(text, { delay: 75 });
  return readKeys(page, text);
}

async function switchSession(page: Page,''')
change('async function runRound(browser: Browser,', '''// Chromium TimeTicks and the CDP Performance.Timestamp share the trace
// clock. Bound the node wall-clock offset by the complete command RTT.
async function clock(cdp: CDPSession, name: string) {
  const start = Date.now();
  const { metrics } = await cdp.send("Performance.getMetrics");
  const end = Date.now();
  console.log("WB-CLOCK " + JSON.stringify({ name, start, end, traceMs: metrics.find(metric => metric.name === "Timestamp")!.value * 1000 }));
}

async function cdTrace<T>(cdp: CDPSession, name: string, action: () => Promise<T>) {
  if (!traced) return action();
  await cdp.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,v8.execute", transferMode: "ReturnAsStream" });
  await clock(cdp, `${name}-begin`);
  const result = await action();
  await clock(cdp, `${name}-end`);
  const done = new Promise<{ stream?: string }>(resolve => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  const { stream } = await done;
  if (!stream) throw new Error("No trace stream");
  let text = "";
  for (;;) {
    const chunk = await cdp.send("IO.read", { handle: stream });
    text += chunk.base64Encoded ? Buffer.from(chunk.data, "base64").toString() : chunk.data;
    if (chunk.eof) break;
  }
  await cdp.send("IO.close", { handle: stream });
  await writeFile(`trace-attribution-${name}.json`, text);
  return result;
}

async function runRound(browser: Browser,''')
change('''    const keys = await take("foreground-keys-during-30hz", async () => {
      const [delivery, keyToPaintMs] = await Promise.all([
        replay(page, textFrames(seed, 90, true), 3000), measureKeys(page, "benchmarkdraft"),
      ]);
      return { delivery, keyToPaintMs };
    });''', '''    const draftText = "benchmarkdraft";
    if (keyPhases && attribution !== "lean") throw new Error("Key phases require the lean diagnostic mode");
    if (attribution === "lean") await prepareKeys(page, keyPhases);
    const keys = await cdTrace(cdp, "mixed", () => take("foreground-keys-during-30hz", async () => {
      const [delivery, keyToPaintMs] = await Promise.all([
        replay(page, textFrames(seed, 90, true), 3000),
        attribution === "stock" ? measureKeys(page, draftText)
          : page.keyboard.type(draftText, { delay: 75 }).then(() => [] as number[]),
      ]);
      return { delivery, keyToPaintMs, keyPhases: undefined as MeasuredPage["keyPhases"] };
    }));
    if (attribution === "lean") keys.result.keyToPaintMs = await readKeys(page, draftText);
    if (keyPhases) {
      keys.result.keyPhases = await page.evaluate(() => window.__workbenchBench.keyPhases);
      expect(keys.result.keyPhases?.map(row => row.key).join("")).toBe(draftText);
    }
    expect(keys.replayReceived.delta).toBe(90);
    expect(keys.storage.changed).toBe(draftText.length);''')
change('''    const keysOnly = await take("foreground-keys-only", () => measureKeys(page, "draft"));
    const switching =''', '''    const keysOnly = await take("foreground-keys-only", () => measureKeys(page, "draft"));
    // Read the exact mixed stream from the UI before the next replay can
    // replace it. Only the separate switch phase below sees this warm-up.
    await row(page, seed.background).click();
    await expect(page.locator(".workspace-chat .messages").getByText(b.text, { exact: true })).toHaveCount(1);
    await row(page, seed.current).click();
    await expect(editor(page)).toHaveText("draft");
    await network.settle();
    const switching =''')
(root / 'workbench-updates-benchmark.spec.attribution.spec.ts').write_text(source)
