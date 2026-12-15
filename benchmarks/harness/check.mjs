import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [task, browserFlag] = process.argv.slice(2);
const file = path => resolve(path);
const read = path => readFileSync(file(path), "utf8");
const json = path => JSON.parse(read(path));
const load = path => import(pathToFileURL(file(path)).href);

switch (task) {
  case "T01": {
    assert(existsSync(file("server.mjs")));
    if (browserFlag !== "--browser") {
      assert.match(read("index.html"), /Works help/);
      break;
    }
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(pathToFileURL(file("index.html")).href);
      const tip = page.locator("#tip");
      const button = page.locator("#works");
      assert.equal(await tip.isVisible(), false);
      await button.click();
      assert.equal(await tip.textContent(), "Works help");
      for (const margin of [80, 160]) {
        await page.locator("#anchor").evaluate((element, value) => { element.style.margin = value + "px"; }, margin);
        const [t, b] = await Promise.all([tip.boundingBox(), button.boundingBox()]);
        assert(t && b);
        assert(Math.abs(t.x - b.x) < 1 && Math.abs(t.y - b.y - b.height) < 1, "Tooltip must follow the button");
      }
    } finally {
      await browser.close();
    }
    break;
  }
  case "T02": {
    const cli = (rows, ...flags) => execFileSync(process.execPath, ["cli.mjs", JSON.stringify(rows), ...flags], { encoding: "utf8" });
    const rows = [{ name: "Ada", active: true }, { name: "Lin", active: false }, { name: "Ren", active: true }, { name: "Sam" }];
    assert.equal(cli(rows), "Ada\nLin\nRen\nSam\n");
    assert.equal(cli(rows, "--active"), "Ada\nRen\n");
    assert.equal(cli([rows[1]], "--active"), "\n");
    break;
  }
  case "T03": {
    const { createController } = await load("controller.mjs");
    for (const order of [["A", "B"], ["B", "A"]]) {
      let visible;
      const complete = new Map();
      const select = createController(value => new Promise(resolve => { complete.set(value, resolve); }), value => { visible = value; });
      const pending = new Map([["A", select("A")], ["B", select("B")]]);
      for (const value of order) {
        complete.get(value)(value);
        await pending.get(value);
      }
      assert.equal(visible, "B");
      const later = select("C");
      complete.get("C")("C");
      await later;
      assert.equal(visible, "C");
    }
    break;
  }
  case "T04": {
    const { formatBytes } = await load("units.mjs");
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(1023), "1023 B");
    assert.equal(formatBytes(1536), "1.5 KiB");
    assert.equal(formatBytes(1048576), "1.0 MiB");
    for (const value of [-1, 0.5, "2"]) assert.throws(() => formatBytes(value), RangeError);
    const { slug } = await load("slug.mjs");
    assert.equal(slug("  Crème / À La  "), "creme-a-la");
    assert.equal(slug("..."), "");
    assert.equal(slug("Section 42!!!"), "section-42");
    const { formatLabels } = await load("labels.mjs");
    const input = Object.freeze([" b ", "A", "B", "", " a ", " C "]);
    assert.equal(formatLabels(input), "b, A, C");
    break;
  }
  case "T05": {
    const { normalize } = await load("contract.mjs");
    assert.deepEqual(normalize({ name: " Ada ", cents: 23 }), { name: "Ada", cents: 23 });
    for (const row of [{ name: " ", cents: 1 }, { name: "a", cents: -1 }, { name: "b", cents: 2.5 }]) assert.throws(() => normalize(row));
    const { summary } = await load("summary.mjs");
    const { detail } = await load("detail.mjs");
    const { buildReport } = await load("index.mjs");
    const data = [{ name: " Ada ", cents: 23 }, { name: " Lin", cents: 8 }];
    const expected = { summary: { count: 2, totalCents: 31 }, detail: [{ name: "Ada", cents: 23 }, { name: "Lin", cents: 8 }] };
    assert.deepEqual(summary(data), expected.summary);
    assert.deepEqual(detail(data), expected.detail);
    assert.deepEqual(buildReport(data), expected);
    assert.deepEqual(buildReport([]), { summary: { count: 0, totalCents: 0 }, detail: [] });
    break;
  }
  case "T06": {
    const config = json("config.json");
    assert.deepEqual({ timeout: config.timeoutSeconds, retries: config.maxRetries, mode: config.mode, status: config.help.status },
      { timeout: 45, retries: 4, mode: "safe", status: "Read-only" });
    assert.match(config.help.timeout, /\b45\b/);
    assert.match(config.help.retries, /\b4\b/);
    const doc = read("docs/usage.md");
    for (const text of [/timeoutSeconds/, /maxRetries/, /\b45\b/, /\b4\b/]) assert.match(doc, text);
    break;
  }
  case "T07": {
    const { parseRecord } = await load("parser.mjs");
    assert.deepEqual(parseRecord('Ada,"Shenzhen, CN",'), ["Ada", "Shenzhen, CN", ""]);
    assert.deepEqual(parseRecord('"Call ""Home""",ok'), ['Call "Home"', "ok"]);
    break;
  }
  case "T08":
    for (const id of ["title", "status", "owner", "date", "count", "note"]) {
      assert.deepEqual(json(id + ".json"), { label: id[0].toUpperCase() + id.slice(1), enabled: true, source: id });
    }
    break;
  default:
    throw new Error("Unknown benchmark case");
}
console.log(task + " passed");
