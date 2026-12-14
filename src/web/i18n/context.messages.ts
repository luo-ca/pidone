import { defineMessages } from "./index";

export const contextMessages = defineMessages({
  title: "上下文设置", edit: "编辑上下文设置", save: "保存上下文设置",
  defaultWindow: "默认上下文窗口", window: "上下文窗口", percent: "压缩触发比例",
  automatic: "自动", custom: "自定义", tokens: "自定义窗口（tokens）", ratio: "自定义比例（%）",
  autoCompact: "自动压缩上下文", disabled: "自动压缩已关闭", enabled: "自动压缩 {percent}%",
  catalog: "自动识别", override: "单独指定", default: "全局默认",
  preview: "预计在 {amount} tokens 时压缩", exact: "{amount} tokens",
  policy: "未识别窗口时使用默认值。所有项目共享，新调用生效。预算不足时可能提前压缩。",
  automaticHint: "保存时优先使用已识别的窗口，未知时使用默认值 {window}。",
  invalidWindow: "请输入有效的正整数 token 数。", invalidPercent: "请输入 1 至 99 的整数。",
}, {
  title: "Context settings", edit: "Edit context settings", save: "Save context settings",
  defaultWindow: "Default context window", window: "Context window", percent: "Compaction threshold",
  automatic: "Automatic", custom: "Custom", tokens: "Custom window (tokens)", ratio: "Custom threshold (%)",
  autoCompact: "Auto-compact context", disabled: "Auto-compaction off", enabled: "Auto-compact at {percent}%",
  catalog: "Detected", override: "Custom", default: "Global default",
  preview: "Compaction expected at {amount} tokens", exact: "{amount} tokens",
  policy: "The default applies to unrecognized windows. All projects share it from the next idle call. Limited space can trigger earlier compaction.",
  automaticHint: "Saving uses the detected window if available, otherwise the default of {window}.",
  invalidWindow: "Enter a valid positive integer token count.", invalidPercent: "Enter a whole percentage from 1 to 99.",
});
