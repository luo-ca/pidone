# Design

## Context

`src/web/components/chat.tsx` 的会话行已经有独立的 `.session-row-open` 和 `.session-row-copy`，维护写入、成功勾和失效定时器；`src/web/styles.css` 已预留复制按钮空间，并提供焦点样式和触屏热区。技术取舍是如何隐藏视觉入口而不破坏键盘顺序、触屏点击和位置稳定性。

## Goals / Non-Goals

只改变既有复制按钮的呈现，沿用其图标、无障碍名称、焦点、剪贴板实现与状态。无新控件、状态、依赖或接口；不移植原型模拟数据和演示控件。

## Decisions

- 在 `.session-row` / `.session-row-copy` 现有样式局部处理：仅在主输入支持精确悬停时隐藏未交互的按钮。保留行尾空间与 Tab 顺序，隐藏时关闭指针命中；行级 `:hover` 或按钮的 `:focus-visible` 使其可见。不要条件渲染按钮或用 `display: none`，否则会改变布局或跳过 Tab。
- 非悬停设备沿用常驻按钮和既有触控热区。保持当前成功态优先可见，让用户在点击后移开鼠标仍能看到短暂成功反馈；到期后回到相应的悬停或焦点状态。

## Risks / Trade-offs

不新增 hover 状态管理。避免不可见的焦点、隐藏区域误拦截鼠标和窄栏几何变化，由既有会话复制 Playwright 用例扩展覆盖；与其他控件共用的样式不调整。
