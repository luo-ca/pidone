import { compactionLabels } from "../../shared/contracts";
import { defineMessages, translate, type Locale } from "./index";

// Only exact runtime-owned strings; arbitrary summaries and diagnostics pass through.
export const replyFailureMessages = defineMessages({
  length: "回复失败，模型输出被截断",
  error: "回复失败，模型请求出错",
  recovery_error: "回复失败，截断后的恢复请求出错",
}, {
  length: "Reply failed. Model output was cut short.",
  error: "Reply failed. The model request returned an error.",
  recovery_error: "Reply failed during recovery from truncated output.",
});

export const compactionMessages = defineMessages(compactionLabels, {
  compaction_limit: "Compaction failed because the summary reached the output limit",
  stream_disconnect: "The model response stream ended early",
  model_retry: "Retrying the model request",
  generation_resumed: "Generation resumed after the summary reached the output limit",
  context_exhausted: "Not enough context space to generate a reply",
  compaction_start: "Compacting context", compaction_done: "Context compacted", compaction_failed: "Context compaction failed",
});
export const runtimeMessages = defineMessages({
  "操作未完成：模型连续输出被截断，本轮未完成": "操作未完成：模型连续输出被截断，本轮未完成",
  "操作未完成：达到压缩阈值，上下文压缩未完成": "操作未完成：达到压缩阈值，上下文压缩未完成",
  "操作未完成：上下文空间不足，未能完成压缩": "操作未完成：上下文空间不足，未能完成压缩",
  "操作未完成：上下文空间不足，自动压缩已关闭": "操作未完成：上下文空间不足，自动压缩已关闭",
  "操作未完成：压缩后上下文空间仍不足": "操作未完成：压缩后上下文空间仍不足",
  "操作未完成：模型回复被截断，上下文压缩失败": "操作未完成：模型回复被截断，上下文压缩失败",
  "操作未完成：模型回复达到输出上限，本轮未完成": "操作未完成：模型回复达到输出上限，本轮未完成",
  "目标已确认，等待启动": "目标已确认，等待启动", "正在启动交付成果": "正在启动交付成果",
  "正在准备工程工作区": "正在准备工程工作区", "制定计划中": "制定计划中", "TaskLead 正在组织交付": "TaskLead 正在组织交付",
  "等待 Main 决定": "等待 Main 决定", "Main 决定已交回，等待任务推进": "Main 决定已交回，等待任务推进",
  "交付受阻": "交付受阻", "执行需要处理": "执行需要处理", "计划就绪，等待实施": "计划就绪，等待实施",
  "候选已准备，等待验证": "候选已准备，等待验证", "等待验收": "等待验收",
  "交付已提交，等待整合": "交付已提交，等待整合", "验收通过，等待整合": "验收通过，等待整合",
  "已收到修改意见，继续实施": "已收到修改意见，继续实施",
  "候选已失效，需重新准备": "候选已失效，需重新准备", "候选已失效，等待继续": "候选已失效，等待继续",
  "正在整合获授权候选": "正在整合获授权候选", "已合并，等待同步": "已合并，等待同步",
  "已核实未合并，等待整合": "已核实未合并，等待整合", "已合并，交付受阻": "已合并，交付受阻",
  "整合受阻": "整合受阻", "已合并并同步，等待正式复验": "已合并并同步，等待正式复验",
  "已验证并交付": "已验证并交付",
  "正在停止 Task 与 Workers": "正在停止 Task 与 Workers", "已暂停": "已暂停",
  "已停止，正在移入回收站": "已停止，正在移入回收站", "任务已停止并移入回收站": "任务已停止并移入回收站",
  "等待继续执行": "等待继续执行", "正在更新计划": "正在更新计划", "目标工件已更新": "目标工件已更新", "工件更新未完成": "工件更新未完成",
}, {
  "操作未完成：模型连续输出被截断，本轮未完成": "Could not finish. The model output was cut short twice in a row.",
  "操作未完成：达到压缩阈值，上下文压缩未完成": "Could not finish. The compaction threshold was reached, but compaction did not complete.",
  "操作未完成：上下文空间不足，未能完成压缩": "Could not finish. The context window is full and compaction could not finish.",
  "操作未完成：上下文空间不足，自动压缩已关闭": "Could not finish. The context window is full and auto-compaction is off.",
  "操作未完成：压缩后上下文空间仍不足": "Could not finish. The context window is still full after compaction.",
  "操作未完成：模型回复被截断，上下文压缩失败": "Could not finish. The reply was cut short and context compaction failed.",
  "操作未完成：模型回复达到输出上限，本轮未完成": "Could not finish. The reply reached the output limit before it could finish.",
  "目标已确认，等待启动": "Goal confirmed; waiting to start", "正在启动交付成果": "Starting the delivered application",
  "正在准备工程工作区": "Preparing the project workspace", "制定计划中": "Planning", "TaskLead 正在组织交付": "TaskLead is organizing delivery",
  "等待 Main 决定": "Waiting for Main's decision", "Main 决定已交回，等待任务推进": "Main's decision received; waiting to proceed",
  "交付受阻": "Delivery blocked", "执行需要处理": "Execution needs attention", "计划就绪，等待实施": "Plan ready; waiting for implementation",
  "候选已准备，等待验证": "Candidate ready for verification", "等待验收": "Waiting for review",
  "交付已提交，等待整合": "Delivery submitted; waiting to merge", "验收通过，等待整合": "Approved; waiting to merge",
  "已收到修改意见，继续实施": "Changes requested; implementation resumed",
  "候选已失效，需重新准备": "Candidate is no longer valid; prepare a new one", "候选已失效，等待继续": "Candidate is no longer valid; waiting to resume",
  "正在整合获授权候选": "Merging the authorized candidate", "已合并，等待同步": "Merged; waiting to synchronize",
  "已核实未合并，等待整合": "Confirmed not merged; waiting to merge", "已合并，交付受阻": "Merged; delivery blocked",
  "整合受阻": "Merge blocked", "已合并并同步，等待正式复验": "Merged and synchronized; waiting for post-merge verification",
  "已验证并交付": "Verified and delivered",
  "正在停止 Task 与 Workers": "Stopping Task and Workers", "已暂停": "Paused",
  "已停止，正在移入回收站": "Stopped; moving to trash", "任务已停止并移入回收站": "Task stopped and moved to trash",
  "等待继续执行": "Waiting to resume", "正在更新计划": "Updating the plan", "目标工件已更新": "Goal artifacts updated", "工件更新未完成": "Artifact update incomplete",
});

export function presentRuntimeFact(locale: Locale, value: string): string {
  return Object.hasOwn(runtimeMessages.zh, value)
    ? translate(locale, runtimeMessages, value as keyof typeof runtimeMessages.zh)
    : value;
}
