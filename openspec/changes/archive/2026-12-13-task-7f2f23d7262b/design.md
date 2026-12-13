# Design

## Context

`src/web/components/chat.tsx` 的原消息定位逻辑通过 `data-message-id` 找到消息，滚动到目标并调用 `focus({ preventScroll: true })`。两个入口共用此逻辑。`src/web/styles.css` 对该消息容器的 `:focus-visible` 单独绘制亮紫轮廓；全局交互控件另有主题键盘焦点样式。

## Goals / Non-Goals

采用 B v1 的外观，保持普通文本和内嵌卡片原有布局。只使用现有消息焦点作为样式依据，不新增 React 选中态、定时器或定位分支。

## Decisions

- 将焦点样式限定在 Main Chat 中自身获得焦点的消息容器（`:focus`，不是 `:focus-within`）。这样鼠标和键盘触发的程序化聚焦都能看到落点；Tab 进入内嵌按钮后，消息自身立即失焦，不覆盖按钮的 `:focus-visible`。
- 沿用 `src/web/theme.css` 的 `--aw-selected`、`--aw-focus`、`--aw-radius-lg`，用背景和不参与排版的短标记替换紫框。只在消息外层绘制，内嵌卡片保留自己的背景；不要靠增减边框、边距或内边距腾位置。
- 在 `forced-colors: active` 下保留局部可见指示，采用系统颜色（例如 `Highlight` 的轮廓或边线），不在消息层或卡片层禁用系统颜色适配。

## Risks / Trade-offs

- 窄屏标记可能遮挡正文、被裁切或让消息区横向滚动；检查 390px 和桌面并排的长卡片与普通文本，比较聚焦前后的消息与内嵌卡片边界。
- 强制颜色可能替换背景并去掉阴影；不能只依赖主题填色或阴影表达落点。检查落点和移动到按钮后的焦点可见性。
