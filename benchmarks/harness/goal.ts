import { efficiencyGoal, efficiencyTasks, type EfficiencyId } from "./efficiency.js";
import { suites, tasks, type TaskId } from "./tasks.js";

export function taskGoal(id: TaskId, neutral = false) {
  if (id in efficiencyTasks) return efficiencyGoal(id as EfficiencyId);
  const task = tasks[id];
  const command = `node check.mjs ${id}` + (id === "T03" ? " && node --test regression.test.mjs" : "");
  if (task.browser) {
    return {
      title: `${id} · ${task.title}`,
      goal: `${task.title}。保留 check.mjs、服务入口和已有控件 ID。用 ${command} 检查来源、候选和正式版本。使用 node server.mjs 启动，在候选和正式版本实际验证：${task.browser}。按自动交付流程完成。`,
      criteria: [...task.criteria], verification: "web" as const,
    };
  }
  if (suites.modules.some(key => key === id)) {
    const team = neutral ? "" : " In team mode delegate implementation to Workers and choose the decomposition based on the actual dependencies.";
    return {
      title: `${id} · ${task.title}`,
      goal: `${task.title}. Deliver Node.js modules, not a UI.${team} Preserve check.mjs. Run ${command} for source, candidate and integrated checks with automatic delivery.`,
      criteria: [...task.criteria],
      verification: "non_application" as const,
    };
  }
  const workPlan = task.work?.map(work => {
    const dependencies = work.after?.length ? work.after.join(", ") : "none";
    return `${work.id} owns ${work.paths.join(", ")} and depends on ${dependencies}.`;
  }).join(" ");
  const work = workPlan ? [
    "If executing with Workers, use structured WorkItems with the following exact IDs, write paths, and dependencies.",
    workPlan,
    id === "T06" ? "Submit A, B, and C in the same delegation. A and B deliberately declare the same file without dependencies; let the scheduler arbitrate writes." : undefined,
    id === "T04" || id === "T08" ? "Submit all independent items in the same batch so they can overlap." : undefined,
    id === "T05" ? "Submit the whole graph in one batch and let the scheduler release dependents." : undefined,
  ].filter(Boolean).join(" ") : "";
  const run = task.web ? " Run the application with node server.mjs and verify #tip with a real click on #works in both candidate and integrated phases." : "";
  return {
    title: `${id} · ${task.title}`,
    goal: `${task.title}. ${work} Run ${command} for formal checks. Preserve the supplied check.mjs and use the normal automatic delivery workflow.${run}`,
    criteria: [...task.criteria, `Use ${command} for the source, candidate and integrated checks.${run}`],
    verification: task.web ? "web" as const : "non_application" as const,
  };
}
