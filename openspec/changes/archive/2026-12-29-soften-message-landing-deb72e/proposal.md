# Proposal

## Why

从「消息」或系统通知跳回 Main 时，长问题卡已有一圈边线，整条消息外又多出一圈粗框，连发送人和时间也被框住。用户选定 A「单层细边」v1，希望一眼找到原卡，开始操作后只看到当前控件的焦点。

## What Changes

- 普通配色下，已有卡片边界时只将原有 1px 边线加深为灰蓝色；纯文字等无卡片边界的消息才沿整条显示一圈 1px 灰蓝细边。保持原底色，不加短线、动画或占位。
- 两个入口仍须成功定位且原消息自身持有本次焦点才显示提示。移焦即恢复，控件的键盘焦点不减弱，强制颜色下仍可辨认。
- 对照原截图与 A 版的新版视图，更新两条入口的浏览器回归和双语使用说明。原型里的对照、重新定位和试选工具不进入产品。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-workbench`: 更新「Opening a message leads to its exact source in Main Chat」中原消息定位边线的承载位置和粗细，并将「工作台只对当前操作目标显示一圈贴边焦点」中的“原有定位框”改为引用上述规则，保留已有跳转、移焦与控件键盘焦点要求。

## Impact

调整 `src/web/styles.css` 中 Main 原消息定位样式，复用 `src/web/components/chat.tsx` 现有定位标记和卡片结构。同步 `tests/browser/z-chat.spec.ts`、`tests/browser/workbench.spec.ts`、`docs/usage.md` 和 `docs/usage.en.md`。不修改未读提示、会话与滚动逻辑、卡片流程、交付审核路由、全局焦点样式、服务端或依赖。
