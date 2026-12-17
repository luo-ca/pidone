# Tasks

## 1. 会话入口与布局

- [x] 1.1 普通 Main / Task Chat 改用当前会话标题作为可展开控件，保留身份、回复、记忆和右侧纯图标操作；以候选应用检查双语可访问名称、键盘与长名称，确认验收页绑定 Chat 不出现切换入口。
- [x] 1.2 在 Chat 内接入左侧常驻与临时列表两种布局，保持限宽阅读列和同一输入；用 Playwright 覆盖宽屏连续点选、320px 并排不动右侧视图及筛选/滚动、360px/390px 临时打开和选后返回。同步 `docs/usage.md` 的顶栏与布局段落。

## 2. 打开、搜索与既有操作

- [x] 2.1 在同一列表实现当前分类/当前行定位、名称与任务 ID 的跨分类分组搜索、清空和无结果；补浏览器用例核对长列表定位、在 Main 下查 Task、唯一结果 Enter 及输入法保护。同步 `docs/usage.md` 的搜索与分类段落。
- [x] 2.2 校正选择、关闭、改名及新建的焦点和命令路径；更新受影响的 Playwright 断言并运行复制、改名、新建、Split 恢复与相关聊天回归，覆盖同名字不同会话、原草稿/引用/附件恢复、在途回复、右侧工作视图不移动及原消息定位。

## 3. 候选整体验证

- [x] 3.1 运行 TypeScript 检查、双语资源测试、生产构建、变更严格校验及前两组涉及的浏览器用例，记录实际命令及结果；以隔离、可操作的真实应用样例和代表截图对照 A v3，核对桌面、320px Split 和窄屏。

实施复核（Node 24.20.0、隔离测试服务）：`pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build` 及 `openspec validate task-15a54db68325 --strict` 通过。`pnpm exec playwright test tests/browser/chat-column.spec.ts` 阅读列 8 项通过；`pnpm test:e2e tests/browser/chat-sessions-v3.spec.ts` 专项 3 项通过；关闭／返回文案修正后复制与双语图标回归 3 项通过。`delivery-review.spec.ts` 两项通过，绑定对话无会话切换入口。正式候选仍须从隔离提交重新执行检查与浏览器断言，以交付记录为准。

## Workflow follow-up

- 按工作台交付流程整合并归档；在实际交付版本、隔离数据和工作台浏览器入口复验切换会话、跨分类搜索、Split 回到聊天及草稿回归，记录运行入口、验证结果与样例截图。原型或单独的静态页面不作为实装验收。
