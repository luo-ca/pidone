# Tasks

## 1. Main 原消息的单层定位提示

- [x] 1.1 按 A v1 在 `src/web/styles.css` 替换 Main 定位外框，复用成功跳转标记和原消息自身焦点。对照问题、范围、提案等实际卡片及无卡片消息，检查前者只改现有 1px 边色、后者只画一圈 1px 细边，强制颜色时同一处可辨，不修改卡片底色、导航或控件焦点。
- [x] 1.2 更新 `tests/browser/z-chat.spec.ts` 的定位和非定位断言及样例，分别检查父消息和卡片的实际绘制。覆盖长卡、纯文字、相邻消息、移焦后还原、再次跳转、点击拖选、强制颜色与键盘焦点；对比独立桌面、真实并排和窄屏下边界、布局尺寸、滚动补偿后的位置和横溢。
- [x] 1.3 更新 `tests/browser/workbench.spec.ts` 现有通知场景，验证受控 Notification 回调的首次跳转与再次跳转都只标出原消息的正确边界，点击输入框后消失、直接点击不恢复，保留原会话和草稿断言。
- [x] 1.4 在 `docs/usage.md` 与 `docs/usage.en.md` 的消息提醒说明中同步两种定位边界、显示条件及移焦行为；核对两语都能区分面板未读和聊天定位，移除旧 2px 整条外框说明，确认 README 对应入口仍有效。

## 2. 整合前定向检查

- [x] 2.1 执行 `pnpm typecheck`、`pnpm exec vitest run tests/message-center.test.ts tests/delivery-review-navigation.test.ts`、`pnpm build`，确认导航、已读与审核版本绑定回归通过；核对本 change 严格校验和 `git diff --check` 结果。
- [x] 2.2 在构建后以 `pnpm test:e2e` 运行本次定位用例及受影响回归。重点为 `z-chat.spec.ts` 的 `scope landing visual evidence`、`message center returns to pending cards`、`mark read across Main sessions`、`message navigation preserves`、`superseded slow navigation`，`workbench.spec.ts` 的 `alerts once for typed Main messages` 与新增场景；复用 `message-center.spec.ts` 读取失败用例和 `chat-scroll-follow.spec.ts` 的 `operation order: source`。核对两类边线和移焦断言通过，慢响应不抢位置，未读、草稿、附件及原卡操作不变；记录实际命令及结果。
