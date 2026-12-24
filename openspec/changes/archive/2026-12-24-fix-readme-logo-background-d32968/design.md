# README 图标选材与引用

## Context

两份 README 的第一个 `<img>` 指向 `docs/assets/pidone-logo.jpg`。工作台和 favicon 使用独立的 48×48 PNG，不适合放大到 112 px。

## Goals / Non-Goals

只使用 B「白色圆角底板」v1 的图标，不带入原型的页面、对照按钮、样式或脚本。原截图只用于定位问题。

## Decisions

- 以 `readme-tile-v1/assets/logo.svg` 为基准，核对后将该静态矢量图保存为 `docs/assets/pidone-logo.svg`。保留正方形画布、白色圆角矩形、浅色细描边和两条彩色像素路径。矩形外不绘制背景；不使用 A 版的无底板图形，也不以整张白底遮盖棋盘格。
- 两个 `<img>` 仅替换 `src`。不依赖预览样式或外部资源，也不改旧 JPG，以保留原资产路径。

## Risks / Trade-offs

- 浅色底可能掩盖白色方角，深色底不易发现细描边缺失 → 在两种背景下实际查看两份 README 的本地 GitHub 兼容渲染，分别核对描边与透明外沿，并在窄屏检查居中和裁切。验收使用实际文档而非原型页面。
