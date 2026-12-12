# Design

## Context

`ProposalReviewCard` 位于 `src/web/components/proposal-review.tsx`。弹窗自身居中、最大宽 944px；但组件观察 `.workspace-chat` 并把宽度传给 `proposal-review.css`，使 `.proposal-workspace` 另受 Chat 限制。共用 `ChangeReader` 已按自身宽度排版，达到现有 620px 断点时采用并排布局。

## Goals / Non-Goals

在提案的专属容器里解除宽度限制，不更换阅读器、变更断点或重新挂载阅读内容。不改 Task Change 的容器、通用 `Sheet` 或已有的高度、确认与预览规则。

## Decisions

- 去掉 `ProposalReviewCard` 中专用于测量 Chat 的 state、effect 和内联宽度变量；专属样式让阅读区填满弹窗内宽。卡片 ref 仍用于原型返回回焦，不能随测宽代码删除。相比让弹窗也跟随 Chat 收窄，采用用户选定的 A v1 保留桌面阅读空间；也无需新增一套视口测量逻辑。
- 保留 `ChangeReader` 自身测宽和 `split`/`focus` 行为。保留已有 Markdown 行宽、独立滚动和原型画布适配；填满的是阅读区，不强制拉长每行正文。原型控件和调试状态仅用于试稿，不新增到产品。

## Risks / Trade-offs

- 去掉内部约束后若局部宽内容撑开页面，优先保留阅读区内既有换行/滚动约束，使用实际浏览器断言区分页面溢出与正文正常局部滚动。
- 现有 `z-chat.spec.ts` 的并排用例明确期待 `focus`，应替换为新几何与可操作性断言，保留旧快照不回填检查。其它窄视口回归仍期待逐层阅读；不把所有场景统一改成 `split`。
