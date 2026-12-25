import { defineMessages } from "./index";

export const workerExecutionMessages = defineMessages({
  notFound: "未找到该执行记录。",
  modelHistory: "模型请求与重试", modelAttempt: "模型请求", summaryAttempt: "摘要请求", retryOf: "重试请求", retryWait: "SDK 重试等待", retry503: "等待模型重试 · 503", compaction: "上下文压缩",
  interval_active: "进行中", interval_ended: "已结束", interval_incomplete: "记录不完整",
  model_stop: "正常结束", model_tool_use: "转入工具调用", model_length: "达到输出上限", model_deferred: "已推迟", model_pending: "待处理", model_disconnect: "连接中断", model_error: "请求错误", model_cancelled: "已取消", model_stalled: "进展停滞", model_repeated: "重复响应", model_invalid_arguments: "工具参数无效",
  input: "未缓存输入", output: "输出", cacheRead: "缓存读取", cacheWrite: "缓存写入", reasoning: "推理 Token", currentActivity: "当前动作", settlement_completed: "已完成", settlement_failed: "失败", settlement_blocked: "受阻", settlement_cancelled: "已取消",
  title: "执行详情", assignment: "公开分工", objective: "交付目标", paths: "责任路径", dependencies: "依赖", criteria: "验收标准", artifacts: "预期产物", revision: "目标版本", unavailable: "历史记录未提供", result: "执行结果", settlement: "分工结算", delivery: "任务正式交付", deliveryNote: "任务正式交付由任务状态单独判定。", events: "公开日志", retry: "重试", activity: "最近活动", model: "模型", thinking: "思考档位", execution: "执行状态", loading: "正在读取执行详情…", failed: "无法读取执行详情", none: "未记录", elapsed: "执行时长", context: "上下文", compactions: "成功压缩次数", usage: "Token 用量", hitRate: "缓存命中率"
}, {
  notFound: "No record found for this execution.",
  modelHistory: "Model requests and retries", modelAttempt: "Model request", summaryAttempt: "Summary request", retryOf: "Retry of request", retryWait: "SDK retry wait", retry503: "Waiting to retry · 503", compaction: "Context compaction",
  interval_active: "In progress", interval_ended: "Ended", interval_incomplete: "Incomplete record",
  model_stop: "Finished normally", model_tool_use: "Tool call followed", model_length: "Output limit reached", model_deferred: "Deferred", model_pending: "Pending", model_disconnect: "Disconnected", model_error: "Request error", model_cancelled: "Cancelled", model_stalled: "Stalled", model_repeated: "Repetitive response", model_invalid_arguments: "Invalid tool arguments",
  input: "Uncached input", output: "Output", cacheRead: "Cache read", cacheWrite: "Cache write", reasoning: "Reasoning tokens", currentActivity: "Current activity", settlement_completed: "Completed", settlement_failed: "Failed", settlement_blocked: "Blocked", settlement_cancelled: "Cancelled",
  title: "Execution details", assignment: "Public assignment", objective: "Objective", paths: "Owned paths", dependencies: "Dependencies", criteria: "Acceptance criteria", artifacts: "Expected artifacts", revision: "Goal revision", unavailable: "Not available in this historical record", result: "Execution result", settlement: "Work item settlement", delivery: "Task delivery", deliveryNote: "Formal task delivery is determined separately by task status.", events: "Public log", retry: "Retry", activity: "Last activity", model: "Model", thinking: "Thinking level", execution: "Execution status", loading: "Loading execution details…", failed: "Could not load execution details", none: "Not recorded", elapsed: "Execution duration", context: "Context", compactions: "Successful compactions", usage: "Token usage", hitRate: "Cache hit rate"
});
