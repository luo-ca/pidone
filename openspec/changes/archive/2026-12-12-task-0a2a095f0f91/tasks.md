# Tasks

## 1. 会话列表复制

- [x] 1.1 按 A 版在 `SessionPicker` 拆分打开与复制按钮并调整局部样式，保留原打开行为及行元数据；用浏览器断言与画面对照验证桌面、320px 并排栏和 360px 独立 Chat，覆盖长标题、时间、当前标记、回复状态、热区、键盘焦点和触屏操作。
- [x] 1.2 实现按该行 `ChatSession.id` 写入剪贴板，以及行内成功勾、非视觉播报和列表下方失败提示；补充中英文资源并运行 `pnpm exec vitest run tests/i18n.test.ts`。在 Playwright 中校验 Main/Task、当前/未选中行写入完整 ID，覆盖键盘触发、剪贴板不可用或拒绝、重试和反馈回落，并断言列表上方不出现复制提示、复制不关闭列表或切换会话，不重置分类、查询、滚动或草稿。同步 `docs/usage.md` 的会话列表段落，与规格核对。

## 2. 集成检查

- [x] 2.1 运行 `pnpm typecheck`、`pnpm build`、本 change 的 OpenSpec strict 校验及会话列表、新建 Main 相关定向 Playwright 回归，确认原会话打开、关闭、焦点回交及新建流程正常；保留实际工作台预览的操作证据，注明受控场景。

## Workflow follow-up

- 按项目 OpenSpec 交付流程归档变更并验证正式 `task-workbench` 规格；保留其他变更和工作区改动。
