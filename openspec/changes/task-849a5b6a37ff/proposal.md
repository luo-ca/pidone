# Proposal

## Why

Main Chat 把普通点击获得的焦点也当成了消息跳转。用户阅读或拖选正文时，整条消息会出现浅蓝底和短线，容易误认为已选中。

## What Changes

- 普通进入 Chat、切换会话、点击和拖选消息不显示跳转提示。
- 仅从顶栏「消息」条目或系统通知跳转成功后，按已选原型 v2 为原消息显示 2px 灰蓝色圆角边框，取消额外底色和左侧短线。
- 原消息自身失焦立即去框，再次直接点击不恢复。保留文本选择、控件的键盘焦点及原卡操作。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-workbench`: 收紧 Main Chat 原消息提示的触发条件，并用边框替换旧提示。

## Impact

仅涉及 `src/web/components/chat.tsx`、`src/web/styles.css`、相关浏览器回归及 `docs/usage.md`。不改消息面板未读样式、左栏导航、Task Chat、通知投递和服务端。截图为问题示例，原型仅用于确认交互与边框，不移植演示控件。