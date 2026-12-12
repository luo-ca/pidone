# Tasks

## 1. 让 Main 提案阅读区独立于 Chat 宽度

- [x] 1.1 移除 `ProposalReviewCard` 的 Chat 测宽及对应的 CSS 限制，保留居中 `Sheet` 尺寸和 `ChangeReader` 行为。在 `tests/browser/z-chat.spec.ts` 更新现有并排用例：同一桌面视口比较独立 Chat、并排 Chat 及用分隔线进一步调窄后的弹窗与阅读区宽度，断言阅读区充满弹窗内宽且仍目录/正文并排；保留文件选择、旧快照不回填、关闭回焦、草稿及无误确认断言。历史状态在并排下也应验证等宽、只读且无底栏。
- [x] 1.2 复用 `tests/browser/prototype-reader-layout.spec.ts` 与 `z-chat.spec.ts` 的既有回归，核对待确认提案保留可达底栏、历史提案可切换文件与原型、原型返回恢复文件/滚读/焦点；确认 360px 仍用目录按钮逐层阅读且页面无横向溢出，保留已有简中/英文覆盖。不更动 Task Change 的布局断言。
- [x] 1.3 同步 `docs/usage.md` 中提案文件与附带原型的两处布局说明，核对与 `task-workbench` 规格增量一致，不再以「较窄的并排 Chat」解释逐层阅读。

## 2. 集成验证

- [ ] 2.1 执行 `pnpm typecheck`、`pnpm build`，构建后用 `pnpm test:e2e` 隔离运行 `tests/browser/z-chat.spec.ts` 的相关提案用例及 `tests/browser/prototype-reader-layout.spec.ts`。保留实装桌面并排及 360px 截图或布局测量，报告实际执行命令和结果；用 `openspec validate task-4544284fb487 --type change --strict --no-interactive` 校验变更。
