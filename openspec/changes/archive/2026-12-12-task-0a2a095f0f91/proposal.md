# Proposal

## Why

用户需要在 Chat 会话列表中直接取得任一 Main 或 Task 会话的完整 Session ID，无需先打开该会话，也不会误把任务 ID 当成会话 ID。

## What Changes

- 按已确认原型 A 的第 3 次修订，为每个会话行增加独立、常驻的轻量复制图标，将该行完整的 `S-…` 写入剪贴板。
- 列表上方不显示复制相关提示；成功后只在对应行用短暂勾形反馈并提供非视觉播报，失败在列表下方提示，用户可再次点击或按键重试。
- 保留列表、当前会话及草稿，保留搜索、分类、滚动和紧凑的行内信息。Chat 顶栏及其他复制入口不变。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-workbench`: 在既有 Chat 会话列表中提供复制该行会话 ID 的独立操作与反馈。

## Impact

涉及 Chat 会话列表组件、局部样式、中英文资源、浏览器回归及使用指南。复用现有 `ChatSession.id`，不改后端、契约、搜索规则或依赖。
