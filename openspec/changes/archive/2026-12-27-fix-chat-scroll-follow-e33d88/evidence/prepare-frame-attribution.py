#!/usr/bin/env python3
"""Generate a disposable 4x diagnostic spec in an isolated benchmark copy."""
from pathlib import Path

root = Path('tests/browser')
source = (root / 'workbench-updates-benchmark.spec.ts').read_text()


def change(old, new, count=1):
    global source
    assert source.count(old) == count, old
    source = source.replace(old, new)


change('const rounds = 3;', 'const rounds = 1;')
change('collectedAt: new Date().toISOString(), baseline, cpuRate, rounds,',
       'collectedAt: new Date().toISOString(), baseline, cpuRate, rounds, diagnostic: "frame-attribution",')
change('async function snapshotCounters(page: Page) {\n  return page.evaluate(() => {', '''async function snapshotCounters(page: Page, marker: string) {
  return page.evaluate(marker => {
    performance.mark(marker);''')
change('      replay: { ...state?.replayReceived } };\n  });', '      replay: { ...state?.replayReceived } };\n  }, marker);')
change('before = await snapshotCounters(page)', 'before = await snapshotCounters(page, `frame:window:start:${name}`)')
change('after = await snapshotCounters(page)', 'after = await snapshotCounters(page, `frame:window:end:${name}`)')
change('const actionEnd = await page.evaluate(() => performance.timeOrigin + performance.now());', '''const actionEnd = await page.evaluate(name => {
    performance.mark(`frame:window:action-end:${name}`);
    return performance.timeOrigin + performance.now();
  }, name);''')
change('async function sample<T>(', '''// No page polling, runtime protocol clock, or extra layout reads. Only the
// existing renderer callbacks mark their positions on Chromium's trace clock.
async function frameSample<T>(name: string, page: Page, cdp: CDPSession, network: Network, action: () => Promise<T>) {
  if (!/^(foreground-(switch-during-30hz|keys-during-30hz|keys-only)|keyboard-switch-during-30hz)$/.test(name))
    return sample(name, page, cdp, network, action);
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,blink.user_timing,input,latencyInfo,cc,benchmark,viz,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame",
    transferMode: "ReturnAsStream",
  });
  try {
    return await sample(name, page, cdp, network, action);
  } finally {
    const done = new Promise<{ stream?: string }>(resolve => cdp.once("Tracing.tracingComplete", resolve));
    await cdp.send("Tracing.end");
    const { stream } = await done;
    if (!stream) throw new Error("No trace stream");
    let trace = "";
    for (;;) {
      const chunk = await cdp.send("IO.read", { handle: stream });
      trace += chunk.base64Encoded ? Buffer.from(chunk.data, "base64").toString() : chunk.data;
      if (chunk.eof) break;
    }
    await cdp.send("IO.close", { handle: stream });
    await writeFile(`trace-frame-${name}.json`, trace);
  }
}

async function sample<T>(''')
change('await page.evaluate(selector => {\n    const input = document.querySelector<HTMLElement>(selector);', '''await page.evaluate(({ selector, text }) => {
    const input = document.querySelector<HTMLElement>(selector);''')
change('''      if (event.isTrusted && event.key.length === 1) previousKey = { key: event.key, time: event.timeStamp, previous: input.textContent ?? "" };''', '''      if (event.isTrusted && event.key.length === 1) {
        previousKey = { key: event.key, time: event.timeStamp, previous: input.textContent ?? "" };
        performance.mark(`frame:key:${text}:${previousKey.previous.length}:down`);
      }''')
change('''      const expected = key.previous + key.key;
      requestAnimationFrame(() => {''', '''      const expected = key.previous + key.key;
      const mark = `frame:key:${text}:${key.previous.length}`;
      performance.mark(`${mark}:input`);
      requestAnimationFrame(() => {''')
change('''        requestAnimationFrame(() => results.push({ key: key.key, ms: performance.now() - key.time }));''', '''        performance.mark(`${mark}:ready`);
        requestAnimationFrame(() => {
          results.push({ key: key.key, ms: performance.now() - key.time });
          performance.mark(`${mark}:next`);
        });''')
change('  }, editorSelector);\n  await page.keyboard.type', '  }, { selector: editorSelector, text });\n  await page.keyboard.type')
change('''        const start = event.timeStamp;
        const check = () => {''', '''        const start = event.timeStamp;
        performance.mark("frame:switch:click");
        const check = () => {
          performance.mark("frame:switch:check");''')
change('''          if (item.getAttribute("aria-current") === "true" && msg) requestAnimationFrame(() => resolve(performance.now() - start));
          else if (performance.now() - start > 10_000) reject(new Error("switch did not show target history"));
          else requestAnimationFrame(check);''', '''          if (item.getAttribute("aria-current") === "true" && msg) {
            performance.mark("frame:switch:ready");
            requestAnimationFrame(() => {
              resolve(performance.now() - start);
              performance.mark("frame:switch:next");
            });
          } else {
            performance.mark("frame:switch:absent");
            if (performance.now() - start > 10_000) reject(new Error("switch did not show target history"));
            else requestAnimationFrame(check);
          }''')
change('=> sample(name, page, cdp, network, action);', '=> frameSample(name, page, cdp, network, action);', count=2)
(root / 'frame-attribution-diagnostic.spec.ts').write_text(source)
