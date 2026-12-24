# Tasks

## 1. 替换双语 README 首图

- [x] 1.1 将 B v1 的 `assets/logo.svg` 核对后保存为 `docs/assets/pidone-logo.svg`，对照原型检查蓝星绿勾路径、白色圆角底板、细描边及透明外沿，确认不依赖外部资源。
- [x] 1.2 仅更新 `README.md` 和 `README.zh-CN.md` 首图的相对路径，检查两处均能解析到该 SVG，仍居中、宽 112 px，替代文本分别为 `PiDone logo` 和 `PiDone 图标`。
- [x] 1.3 核对候选差异及双语文档的相对链接和原锚点，确认未改正文、截图或应用图标，运行 `git diff --check` 并确认通过。
