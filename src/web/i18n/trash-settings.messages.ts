import { defineMessages } from "./index";
export const trashMessages = defineMessages({
  title: "回收站",
  movedResult: "「{title}」已移入回收站，可在项目设置 → 回收站中恢复。",
  restoredResult: "「{title}」已恢复，仍保持原执行状态。",
  purgedResult: "「{title}」的任务管理记录已永久删除；对话、附件与工程文件保留。",
  scope: "只显示当前项目已删除的任务。任务保留目标、材料、对话、检查、用量与工程引用；恢复后仍保持删除前的执行状态，不会自动继续。",
  readFailed: "回收站读取失败：", retry: "重新读取回收站", loading: "正在读取回收站…", empty: "回收站是空的。删除的任务会出现在这里。", deleted: "已删除",
  copyId: "复制任务 ID {id}", confirm: "永久删除确认",
  warning: "「{title}」的任务管理记录将永久删除，无法恢复；对话、附件与工程文件保留。", cancel: "取消", deleting: "正在永久删除任务管理记录…", purge: "永久删除", restore: "恢复", delete: "彻底删除", restoring: "正在恢复任务…",
  unknown: "未能确认操作结果。请核对当前任务状态后再试。", unexpectedReceipt: "返回结果与请求的任务操作不符。", dismissError: "关闭操作提示",
}, {
  title: "Trash",
  movedResult: "Moved “{title}” to Trash. Restore it from Project settings → Trash.",
  restoredResult: "“{title}” was restored with its previous execution state.",
  purgedResult: "Task records for “{title}” were permanently deleted. Conversations, attachments and project files remain.",
  scope: "Only deleted tasks from this project are shown. Goals, materials, conversations, checks, usage and project references are retained. Restored tasks keep their previous execution state and do not resume automatically.",
  readFailed: "Could not load Trash: ", retry: "Reload Trash", loading: "Loading Trash…", empty: "Trash is empty. Deleted tasks appear here.", deleted: "Deleted",
  copyId: "Copy task ID {id}", confirm: "Confirm permanent deletion",
  warning: "Task records for “{title}” will be permanently deleted and cannot be restored. Conversations, attachments and project files remain.", cancel: "Cancel", deleting: "Permanently deleting task records…", purge: "Delete permanently", restore: "Restore", delete: "Delete permanently", restoring: "Restoring task…",
  unknown: "The outcome could not be confirmed. Check the current task state before trying again.", unexpectedReceipt: "The response did not match the requested task action.", dismissError: "Dismiss task operation notice",
});
