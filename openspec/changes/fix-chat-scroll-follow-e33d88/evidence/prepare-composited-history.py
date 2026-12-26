#!/usr/bin/env python3
"""After phase-balanced preparation + phase patch, instrument an isolated checkout."""
from pathlib import Path

fixture = Path("tests/browser/workbench-updates-benchmark.spec.ts")
source = fixture.read_text()


def replace(old, new):
    global source
    assert source.count(old) == 1, old
    source = source.replace(old, new)


replace('import { atBottom,', 'import { referenceHistory, startHistoryCapture } from "./composited-history-capture.js";\nimport { atBottom,')
replace('  switchMs?: Promise<number>;', '''  switchMs?: Promise<number>;
  captureInput?: { key: number; trusted: boolean; clickTrusted?: boolean };''')
replace('''    window.__workbenchBench.switchMs = new Promise<number>((resolve, reject) => {
      item.addEventListener("click", event => {
        const start = event.timeStamp;''', '''    item.addEventListener("keydown", event => {
      if (event.key === "Enter") window.__workbenchBench.captureInput = { key: event.timeStamp, trusted: event.isTrusted };
    }, { capture: true, once: true });
    window.__workbenchBench.switchMs = new Promise<number>((resolve, reject) => {
      item.addEventListener("click", event => {
        if (window.__workbenchBench.captureInput) window.__workbenchBench.captureInput.clickTrusted = event.isTrusted;
        const start = event.timeStamp;''')
replace('''    await expect(page.locator(".workspace-chat .messages")).toContainText(b.switchMessage);
    await row(page, seed.current).click();''', '''    await expect(page.locator(".workspace-chat .messages")).toContainText(b.switchMessage);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await referenceHistory(page, cdp, b.switchMessage);
    await row(page, seed.current).click();''')
replace('''    const switching = await take("keyboard-switch-during-30hz", async () => {''', '''    const stopCapture = await startHistoryCapture(page, cdp);
    const switching = await take("keyboard-switch-during-30hz", async () => {''')
replace('''      await row(page, seed.current).click();
      await expect(editor(page)).toHaveText("draft");''', '''      const replayDoneMs = await page.evaluate(() => performance.now());
      await row(page, seed.current).click();
      await expect(editor(page)).toHaveText("draft");''')
replace('''      return { delivery, switchToHistoryMs };
    });
    const switchPhase = await page.evaluate(() => window.__workbenchBench.switchPhase);''', '''      return { delivery, switchToHistoryMs, replayDoneMs };
    });
    const switchPhase = await page.evaluate(() => window.__workbenchBench.switchPhase);
    const input = await page.evaluate(() => window.__workbenchBench.captureInput);
    await stopCapture(switchPhase, input, switching);''')
replace('''        const result = await runRound(browser, version === primary ? baseURL : secondURL, seeds[version]!, rate);''', '''        process.env.PIDONE_COMPOSITE_ROUND = `${round}-${version}`;
        const result = await runRound(browser, version === primary ? baseURL : secondURL, seeds[version]!, rate);''')
fixture.write_text(source)
