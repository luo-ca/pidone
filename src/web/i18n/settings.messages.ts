import { defineMessages } from "./index";

export const settingsMessages = defineMessages(
  { globalSettings: "全局设置", projectSettings: "项目设置", scope: "设置范围", sharedScope: "跨项目与浏览器偏好", projectScope: "仅当前项目", usage: "模型用量", records: "任务执行记录", exportTasks: "导出任务", logs: "服务日志", about: "关于", settings: "设置", description: "设置分类按范围显示。按 Escape 关闭。", closeSettings: "关闭设置", close: "关闭", categories: "设置分类", models: "模型", skills: "Skills", agent: "Agent", notifications: "通知", trash: "回收站", serviceLogs: "服务日志", logRecent: "最近输出", logFormat: "文件格式：.log", logScope: "整个 PiDone 进程服务输出的末尾（不是项目 Task 日志）。完整导出包含仍保留的全部日志。", logRefresh: "刷新", logExport: "导出完整日志", logLoading: "正在读取日志…", logEmpty: "暂无日志。", logIncomplete: "日志采集已中断；显示和导出仅包含已保存的内容，可能不完整。", logReadError: "无法读取日志，请重试。",  logExportError: "无法导出日志，日志可能为空或不可用。", languageScope: "语言选择保存在当前浏览器和访问地址，清除网站数据后恢复跟随浏览器。" },
  { globalSettings: "Global settings", projectSettings: "Project settings", scope: "Settings scope", sharedScope: "Cross-project and browser preferences", projectScope: "Current project only", usage: "Model usage", records: "Task execution records", exportTasks: "Export tasks", logs: "Service logs", about: "About", settings: "Settings", description: "Settings categories are shown by scope. Press Escape to close.", closeSettings: "Close settings", close: "Close", categories: "Settings categories", models: "Models", skills: "Skills", agent: "Agent", notifications: "Notifications", trash: "Trash", serviceLogs: "Service logs", logRecent: "Recent output", logFormat: "File format: .log", logScope: "The tail of the entire PiDone process output (not project task logs). Export includes all retained logs.", logRefresh: "Refresh", logExport: "Export full log", logLoading: "Loading logs…", logEmpty: "No logs yet.", logIncomplete: "Log capture stopped; the displayed and exported saved output may be incomplete.", logReadError: "Could not read logs. Please retry.", logExportError: "Could not export logs. The log may be empty or unavailable.", languageScope: "Your language choice is saved in this browser for this address. Clearing site data restores the browser default." },
);

export const mcpCategoryMessages = defineMessages({ mcp: "MCP" }, { mcp: "MCP" });

export const aboutMessages = defineMessages(
  { version: "版本 {version}", intro: "PiDone 是在本机与 AI 协作开发和交付任务的工作台。", guide: "使用指南", repository: "GitHub 仓库" },
  { version: "Version {version}", intro: "PiDone is a local workbench for developing and delivering tasks with AI.", guide: "User guide", repository: "GitHub repository" },
);
