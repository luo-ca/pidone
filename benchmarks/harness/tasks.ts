import { efficiencyIds, efficiencyTasks } from "./efficiency.js";
import { strategyIds, strategyTasks } from "./strategy.js";
import { moduleTasks } from "./modules.js";

export const suites = {
  efficiency: efficiencyIds,
  strategy: strategyIds,
  modules: ["T09", "T10", "T11", "T12"],
  mvp: ["T01", "T04", "T05", "T06"],
  full: ["T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08"],
} as const;
export type Suite = keyof typeof suites;
export type TaskId = typeof suites[Suite][number];

export interface Work {
  id: string;
  paths: string[];
  after?: string[];
}
export interface BenchmarkTask {
  title: string;
  criteria: string[];
  files: Record<string, string>;
  web?: true;
  browser?: string;
  work?: Work[];
}

const modules = ["units", "slug", "labels"].map(id => ({ id, paths: [`${id}.mjs`] }));
const sections = ["title", "status", "owner", "date", "count", "note"].map(id => ({ id, paths: [`${id}.json`] }));
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

export const tasks: Record<TaskId, BenchmarkTask> = {
  ...efficiencyTasks,
  ...strategyTasks,
  ...moduleTasks,
  T01: {
    title: "Repair tooltip positioning",
    web: true,
    criteria: ["Click Works to reveal the Works help tooltip. It must align to the left of the button and sit directly below it, including when its container moves. Preserve the initial hidden state and existing click behavior."],
    files: {
      "index.html": `<!doctype html>
<meta charset="utf-8"><title>Works tooltip</title>
<style>
#anchor { display: inline-block; position: relative; margin: 80px; }
#tip { position: fixed; left: 300px; top: 12px; white-space: nowrap; }
</style>
<span id="anchor"><button id="works" onclick="document.getElementById('tip').hidden=false">Works</button><span hidden id="tip">Works help</span></span>
`,
      "server.mjs": `import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
createServer((_, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(readFileSync(new URL('./index.html', import.meta.url)));
}).listen(Number(process.env.PORT), process.env.HOST);
`,
    },
  },
  T02: {
    title: "Add a compatible report filter across a CLI call path",
    criteria: ["Add an optional --active flag to the report CLI. With the flag, include only active users, in input order. Preserve default output and the CLI's existing newline-separated names. An active user has active === true."],
    files: {
      "cli.mjs": "import {report} from './report.mjs';\nconsole.log(report(JSON.parse(process.argv[2])));\n",
      "report.mjs": "import {select} from './select.mjs';\nexport function report(rows) { return select(rows).map(row => row.name).join('\\n'); }\n",
      "select.mjs": "export function select(rows) { return rows; }\n",
    },
  },
  T03: {
    title: "Keep the last selected detail when older requests finish later",
    criteria: ["Fix the race across controller.mjs and render.mjs. Selecting A then B must leave B visible whether A or B completes first. Preserve the ability to show a later selection. Add a self-contained regression.test.mjs using node:test, node:assert and the fixture modules. The test must deterministically fail with an assertion on the original implementation and pass after the repair."],
    files: {
      "controller.mjs": `import {display} from './render.mjs';
export function createController(fetchDetail, onDetail) {
  return async value => { await display(fetchDetail(value), onDetail); };
}
`,
      "render.mjs": "export async function display(result, onDetail) { onDetail(await result); }\n",
    },
  },
  T04: {
    title: "Implement three independent formatting modules",
    work: modules,
    criteria: [
      "units.mjs must export formatBytes. Format nonnegative integers below 1024 as N B and larger values in KiB or MiB with one decimal, using the largest applicable unit up to MiB. Reject negative, fractional, and non-number input with RangeError.",
      "slug.mjs must export slug. Trim input, normalize diacritics, convert to lowercase ASCII, collapse each run of non-alphanumerics to a single hyphen, and trim leading/trailing hyphens. Return an empty string for punctuation-only input.",
      "labels.mjs must export formatLabels. Trim whitespace, discard blanks, preserve the first spelling of case-insensitive duplicates, and join the remaining entries with comma and space. Preserve input order and do not mutate input.",
    ],
    files: {
      "units.mjs": "export function formatBytes(value) { return String(value); }\n",
      "slug.mjs": "export function slug(value) { return value; }\n",
      "labels.mjs": "export function formatLabels(values) { return values.join(); }\n",
    },
  },
  T05: {
    title: "Implement a shared data contract and integrate its two consumers",
    work: [
      { id: "A", paths: ["contract.mjs"] }, { id: "B", paths: ["summary.mjs"], after: ["A"] },
      { id: "C", paths: ["detail.mjs"], after: ["A"] }, { id: "D", paths: ["index.mjs"], after: ["B", "C"] },
    ],
    criteria: [
      "A defines normalize in contract.mjs. Given {name, cents}, trim the name and return {name, cents}. Reject empty names, negative cents, or non-integer cents.",
      "B implements summary(rows) in summary.mjs using the shared contract. Return {count, totalCents}.",
      "C implements detail(rows) in detail.mjs using the shared contract. Return the normalized name and cents for each row in input order.",
      "D implements buildReport(rows) in index.mjs using both consumers. Return {summary, detail} with the two results.",
    ],
    files: {
      "contract.mjs": "export function normalize(row) { return row; }\n",
      "summary.mjs": "export function summary() { return null; }\n",
      "detail.mjs": "export function detail() { return []; }\n",
      "index.mjs": "export function buildReport() { return {}; }\n",
    },
  },
  T06: {
    title: "Preserve two edits to the same file alongside an independent edit",
    work: [{ id: "A", paths: ["config.json"] }, { id: "B", paths: ["config.json"] }, { id: "C", paths: ["docs/usage.md"] }],
    criteria: [
      "A changes timeoutSeconds to 45 in config.json and writes a sentence describing the new timeout in help.timeout.",
      "B changes maxRetries to 4 in config.json and writes a sentence describing the new retry limit in help.retries. Preserve every unrelated field.",
      "C updates docs/usage.md with usage and examples for both documented settings, including the two new values.",
    ],
    files: {
      "config.json": json({ timeoutSeconds: 15, maxRetries: 2, mode: "safe", help: { timeout: "", retries: "", status: "Read-only" } }),
      "docs/usage.md": "# Configuration\n",
    },
  },
  T07: {
    title: "Reproduce and recover from a quote-handling failure",
    criteria: ["Use the formal run_check tool for the supplied self-check once before repair so the failing behavior is recorded, then repair parseRecord in parser.mjs and rerun it. Parse comma-delimited fields including quoted fields with commas, doubled quote escapes, and trailing empty fields."],
    files: { "parser.mjs": "export function parseRecord(line) { return line.split(','); }\n" },
  },
  T08: {
    title: "Deliver six independent report templates",
    work: sections,
    criteria: sections.map(({ id }) => `In ${id}.json, set label to "${id[0]!.toUpperCase() + id.slice(1)}", enabled to true and leave source set to "${id}".`),
    files: Object.fromEntries(sections.map(({ id }) => [`${id}.json`, json({ label: "", enabled: false, source: id })])),
  },
};
