import { readFileSync } from "node:fs";
import questions from "./efficiency/questions.json" with { type: "json" };
import { strategyTasks } from "./strategy.js";
import type { BenchmarkTask } from "./tasks.js";

export const efficiencyIds = ["D01", "D03", "D05", "D02", "D04b", "D06b"] as const;
export type EfficiencyId = keyof typeof questions;
export const sourceCommit = "c0c81b62cf06778ffddd26f39c41a63c432c4bf4";
export const original = { D01: "T15", D03: "T13", D05: "T17" } as const;
const read = (file: string) => readFileSync(new URL("./efficiency/" + file, import.meta.url), "utf8");

function fixture(id: EfficiencyId): BenchmarkTask {
  const question = questions[id];
  if (id === "D01" || id === "D03" || id === "D05") {
    const previous = strategyTasks[original[id]];
    return { ...previous, ...question, files: { ...previous.files,
      "README.md": previous.files["README.md"]!.replaceAll(original[id], id) } };
  }
  const files: Record<string,string> = { "README.md": read(id + ".md") };
  if (id === "D06b") return { ...question, files };
  return { ...question, web: true,
    browser: id === "D02" ? "点击 #calendar 后出现 #month 按钮" : "点击 #offline 后 #packageName 含“本地证据包”",
    files: { ...files, "server.mjs": read("server.mjs"), "preview.tsx": read("preview.tsx"),
      "preview.html": '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/preview.tsx"></script></body></html>',
      "src/web/components/panel.tsx": read("panel.tsx") } };
}

export const efficiencyTasks = Object.fromEntries(efficiencyIds.map(id => [id, fixture(id)])) as Record<EfficiencyId,BenchmarkTask>;
export function efficiencyGoal(id: EfficiencyId) {
  const { title, goal, criteria } = questions[id];
  const web = efficiencyTasks[id].browser;
  return { title: id + " · " + title, criteria: [...criteria],
    goal: goal + ` 保留检查器和已有入口。来源、候选和正式版本用 node check.mjs ${id} 检查。` +
      (web ? `用 node server.mjs 启动预览，在候选和正式版本验证${web}。` : "") + "按自动交付流程完成。",
    verification: web ? "web" as const : "non_application" as const };
}
