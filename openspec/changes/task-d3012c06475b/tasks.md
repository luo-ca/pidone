# Tasks

## 1. 会话列表复制入口

- [x] 1.1 在 `src/web/styles.css` 局部调整既有行尾复制按钮，复用原图标与状态。扩展 `tests/browser/chat-session-copy.spec.ts` 并通过回归：Main/Task 桌面行默认隐藏、悬停/移出、Tab 的纯图标与焦点，320px 并排位置不变，360px 触屏常驻且可一次点按；继续通过真实剪贴板、会话上下文、筛选滚动、成功勾和失败重试用例。按更新后的原型核对效果，右侧看板不变。
- [x] 1.2 更新 `docs/usage.md` 的会话 ID 复制说明，核对桌面悬停、键盘焦点与触屏行为，并保留成功和失败说明。

## 2. 整合验证

- [x] 2.1 通过 OpenSpec change 严格校验、`pnpm typecheck`、`pnpm build` 和生产构建的会话复制 Playwright 套件，记录结果与可复验的桌面/窄屏证据。

## Workflow follow-up

- 按项目交付流程归档已验证 change，并确认正式 `task-workbench` 要求已更新。
