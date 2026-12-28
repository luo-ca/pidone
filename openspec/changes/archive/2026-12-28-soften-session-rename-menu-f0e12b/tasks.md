# Tasks

## 1. 行尾入口与 Main 浮层

- [x] 1.1 按 `ai-workspace-ui` 走查会话行，构建未改版并用现有隔离样例留下菜单、进入编辑及收尾的截图与位置记录；标注数据、语言和视口，确保能同条件复拍。
- [x] 1.2 在 `src/web/styles.css` 与 `src/web/workspace.css` 核对真实浮层作用域，清理不命中的规则，落实 A 版 `⋯`、菜单和删除分隔反馈；实看首尾行四图标顺序、提示、热区及 Task 横排入口不变。
- [x] 1.3 在现有菜单生命周期内实现鼠标淡入淡出，给 `tests/browser/chat-session-actions-v5.spec.ts` 补充开合与切换断言；构建后定向回归，核对淡出时不拦截操作或焦点、无旧提示，触控、键盘和减少动态效果即时可用。
- [x] 1.4 对照 `docs/usage.md`、`docs/usage.en.md` 的会话列表段落同步受影响的菜单说明，核对两语入口、收起和回焦行为与实装一致。

## 2. 原位编辑与保存、取消

- [x] 2.1 在 `src/web/components/chat.tsx` 和会话局部样式中对齐浏览与编辑的文字起点，淡选完整名称并减轻输入边界和 ✓／×；扩充 `chat-session-rename.spec.ts` 核对长短名实际选区、直接替换与局部修改、按钮底色及进出前后的头像、行高和邻行位置。
- [x] 2.2 在同一编辑框验证 Main、Task 和自动命名候选的保存与取消；沿用并按缺口补充 `chat-session-rename.spec.ts`、`chat-session-suggestion.spec.ts`，核对组字、外点零提交、保存防重、无效或失败留值、候选迟到、回焦及查询、草稿、附件、回复连续性。候选单独运行 `PIDONE_NAME_SUGGESTION_PREVIEW=1 pnpm test:e2e tests/browser/chat-session-suggestion.spec.ts --workers=1`，确认未跳过。
- [x] 2.3 同步中英文使用指南中原位全选、局部修改与候选确认的说明，核对两语操作和现有文档入口；如改固定文案，同步双语资源并检查资源键。

## 3. 合并前交叉检查

- [x] 3.1 运行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build`，再以 `pnpm test:e2e` 运行行尾、改名、候选及相关复制、焦点回归（候选按 2.2 单跑）；记录实际结果，确认变更严格校验和 `git diff --check` 通过，Git 提交信息全英文。
- [x] 3.2 在隔离实装对照 1.1，检查简中和英文桌面、实际 320px 并排栏、360／390px 窄屏，覆盖长标题、滚动首尾、快速开合、键鼠与触控、单层焦点、强制颜色和减少动态效果；查看并留存代表性前后截图、文字与行位置测量和交互结果，确认无横溢、遮挡或误切会话。
