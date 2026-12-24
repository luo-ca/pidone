# 修复中英文 README 图标的棋盘格背景

## Why

两份 README 使用的 JPG 把灰白棋盘格存成了图像像素，读者在 GitHub 上会看到方形杂边。用户选择了 B 版，保留白色圆角底板，只让外部区域透明。

## What Changes

- 两份 README 的页首共用本地 SVG，按 B 版呈现像素蓝星、绿勾和带细描边的白色圆角底板。
- 保持 112 px 宽、居中及各语言原有替代文本，标题和正文排版不变。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

无。仅修正文档插图，工作台品牌展示和资源隔离要求不变。

## Impact

涉及 `README.md`、`README.zh-CN.md` 的首图引用和 `docs/assets/pidone-logo.svg`。不修改工作台、标签页图标、依赖或打包流程。交付时实际打开整合版本两份 README 的渲染结果，检查浅色、深色和窄屏下的图标与布局。
