# Tasks

## 1. Main Chat 跳转聚焦

- [x] 1.1 在 `src/web/components/chat.tsx` 区分成功跳转与普通点击，并在消息自身失焦时清除标记；核对两个跳转入口均能聚焦正确目标，失焦后再次直接点击不会恢复标记。
- [x] 1.2 在 `src/web/styles.css` 仅为本次跳转且仍聚焦的 Main 消息绘制 v2 边框；对照原型核对 2px 灰蓝圆角、无新增填色或短线、无布局位移、控件键盘焦点及强制颜色模式。
- [x] 1.3 更新 `tests/browser/z-chat.spec.ts`、`tests/browser/workbench.spec.ts` 中的旧样式和直接聚焦断言。覆盖正常进入和切换、用户与 Main 消息点击、拖选复制、仅开面板、消息行及受控通知跳转、Tab 或点击输入框、再次点击与重新跳转，确认边框出现和消失符合规格。
- [x] 1.4 更新 `docs/usage.md` 的消息定位说明，对照规格确认跳转边框与面板未读提示明确区分，原卡操作说明保持正确。

## 2. 联合验证

- [x] 2.1 执行 `pnpm typecheck`、`pnpm build` 后运行上述定向 Playwright 用例与 `tests/browser/message-center.spec.ts`，核对桌面并排与 390px 窄屏截图、长卡及纯文本边框无横溢，确认原定位、草稿、未读和卡片操作不回退。记录实际结果并通过 `openspec validate task-849a5b6a37ff --type change --strict --no-interactive`。

验证：Node 24.20.0 下类型检查、生产构建、23 项 Chromium 定向回归和变更严格校验通过（`check-3421209c3c79`）。已复核 1440px 并排和 390px 的文本、长卡及强制颜色截图；其两种视口的专项用例在 HTTPS 下另经 Chromium、Firefox 共 4 项通过。
