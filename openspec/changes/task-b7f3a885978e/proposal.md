# Proposal

## Why

Skills 页把分配矩阵、可展开的文件树和常驻预览放在一起。未打开文件时空白区也占宽，展开与预览的两个入口不易区分，全局维护操作散在页头和列表底部。

## What Changes

- 按已选 B v1「一张统一清单」重排「全局设置 → Skills」：默认列表独占内容区，搜索、筛选和角色就地勾选保留；来源简明可辨，完整路径按需查看。
- 点名称在同一设置窗口进入该 Skill 的文件视图，直接查看 `SKILL.md`。返回或先按 Esc 回到列表，恢复筛选、滚动和入口焦点。
- 刷新、管理全局加载、导入目录、新建集中到列表工具栏；工具栏与文件视图操作使用带简中／英文名称及焦点提示的纯图标。保留真实资源维护、逐文件草稿、外部只读、换源确认和已有写入校验。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-workbench`：更新 Skills 列表、同窗文件视图、目录操作和页头工具栏布局契约。

## Impact

- 主要涉及 `src/web/components/agent-resources.tsx`、相关样式和设置窗口的 Escape 处理、双语文案、`tests/browser/` 和 `docs/usage.md`。
- 不改 Agent 页、首次引导、其他设置分类、角色加载机制、API、存储或资源保护规则；不采用 A 的双页签，不带入示例数据或模拟写入。
- 设计依据：会话预览 `msg-79ae1a967d69` 的 B v1 `skills-unified-list-v1/`；用户原截图 `A-d67dba45cce6` 为改前对照。
