#!/usr/bin/env python3
"""Create a disposable single-round copy of the stock Playwright benchmark.

Run in an isolated checkout with its own dist/web and test-results.
The stock test is left unchanged. Optional probes are diagnostic only.
"""

import argparse
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--probe', action='store_true')
args = parser.parse_args()
root = Path('tests/browser')
source = (root / 'workbench-updates-benchmark.spec.ts').read_text()
assert source.count('const rounds = 3;') == 1
source = source.replace('const rounds = 3;', 'const rounds = 1;')
if args.probe:
    origin = '    const keys = await take("foreground-keys-during-30hz", async () => {'
    probe = '''    await page.evaluate(() => {
      let batch: { heightBefore: string; heightAfter: string; endpointReads: number } | undefined;
      const input = document.querySelector<HTMLElement>("#chat-draft")!;
      const samples: NonNullable<typeof batch>[] = [];
      for (const [owner, property] of [[Element.prototype, "scrollHeight"], [Element.prototype, "clientHeight"]] as const) {
        const descriptor = Object.getOwnPropertyDescriptor(owner, property)!;
        Object.defineProperty(owner, property, { ...descriptor, get() {
          if (batch && (this as Element).matches(".workspace-chat .messages")) batch.endpointReads++;
          return descriptor.get!.call(this);
        } });
      }
      input.addEventListener("input", event => {
        if (!event.isTrusted) return;
        const sample = batch = { heightBefore: input.style.height, heightAfter: "", endpointReads: 0 };
        samples.push(sample);
        // Read only the inline height after bubbling React input handlers, not
        // geometry. The document listener runs after the app's root handler.
        document.addEventListener("input", () => {
          sample.heightAfter = input.style.height;
          batch = undefined;
        }, { once: true });
      }, true);
      Object.assign(window, { typingProbe: samples });
    });
    const trace = async <T,>(name: string, action: () => Promise<T>) => {
      await cdp.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing,disabled-by-default-devtools.timeline,v8.execute", transferMode: "ReturnAsStream" });
      const result = await action();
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
      await writeFile(`trace-wb-${name}.json`, text);
      return result;
    };
    const keys = await trace("mixed", () => take("foreground-keys-during-30hz", async () => {'''
    assert source.count(origin) == 1
    source = source.replace(origin, probe)
    origin = '''      return { delivery, keyToPaintMs };
    });
    // A separate draft-only window'''
    replacement = '''      return { delivery, keyToPaintMs };
    }));
    const geometry = await page.evaluate(() => Reflect.get(window, "typingProbe"));
    // A separate draft-only window'''
    assert source.count(origin) == 1
    source = source.replace(origin, replacement)
    origin = '    const keysOnly = await take("foreground-keys-only", () => measureKeys(page, "draft"));'
    assert source.count(origin) == 1
    source = source.replace(origin, '    const keysOnly = await trace("only", () => take("foreground-keys-only", () => measureKeys(page, "draft")));\n    const keysOnlyGeometry = await page.evaluate(() => Reflect.get(window, "typingProbe")).then(rows => rows.slice(geometry.length));\n    await writeFile("trace-wb-geometry.json", JSON.stringify({ mixed: geometry, only: keysOnlyGeometry }, null, 2) + "\\n");')
(root / 'workbench-updates-benchmark.spec.height-paired.spec.ts').write_text(source)
