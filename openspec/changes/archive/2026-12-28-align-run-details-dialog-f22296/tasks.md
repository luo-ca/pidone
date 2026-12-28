# Tasks

## 1. 顶栏及三个页签

- [x] 1.1 用现有受控工作台在相同数据和视口记录改前运行详情、普通项目选择弹窗顶栏及会话记忆的对照截图或尺寸；确认能复现标题和成员正文起点差异、原截图模型名折行。
- [x] 1.2 在 `task-monitor.tsx` 及局部样式中限定运行详情作用域，沿用 `DialogHeader` 和 `DialogCloseButton`；核对 36px 单行白底无底线、两端 12px 内距及关闭按钮常态、悬停与焦点样式和通用弹窗一致。
- [x] 1.3 以 A v2 和主题令牌对齐任务说明、页签组、三页主内容及加载、空态、错误反馈的起点、文字层级、间距和分隔线；逐页检查任务合计与逐成员用量布局、任务执行概览及资料展开均保留。
- [x] 1.4 在 `tests/browser/monitor.spec.ts` 补充实际顶栏、各页起点、滚动可达与窄屏边距断言，运行构建后的定向回归；对照 `tests/browser/memory.spec.ts` 的会话记忆用例和改前记录，验证共享样式未外溢。

## 2. 单次执行的紧凑分组

- [x] 2.1 在 `worker-execution-detail.tsx` 及其样式中对齐团队头像与状态，保留名称、执行 ID 和时长，按模型与上下文、累计用量、活动分组；对照原字段逐项核实含义、精确计数、零值与未知状态，检查公开分工和后续记录仍完整可达。
- [x] 2.2 使用弹性宽列和窄屏重排实现 A v2，扩展 `tests/browser/worker-execution-detail.spec.ts`：在桌面已完成样例实测原图模型名单行、首屏可读交付目标和分工正文；在 360/390px 实测执行中成员、长模型与活动换行、无裁切或横向溢出，保留原超长文本用例。
- [x] 2.3 在 `docs/usage.md` 与 `docs/usage.en.md` 的运行详情说明中同步成员分组和窄屏阅读方式，对照两语入口、术语及实际界面；核对两语 README 和验证指南，仅同步确受影响的表述或命令，不改历史记录。

## 3. 整合前跨入口回归

- [x] 3.1 运行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build` 和 `git diff --check`，确认检查通过且产品未包含原型数据、切换器或无关的全局样式变更。
- [x] 3.2 对上述构建运行 `pnpm test:e2e tests/browser/monitor.spec.ts tests/browser/worker-execution-detail.spec.ts --workers=1` 和 `pnpm test:e2e tests/browser/memory.spec.ts --grep 'session memory is scoped|failed memory refresh' --workers=1`。核对桌面及 360/390px 简中、英文代表场景的实装前后截图和测量，验证任务与成员入口、按需读取、键盘切页、两个关闭方式、回焦及原筛选和阅读位置保留。
