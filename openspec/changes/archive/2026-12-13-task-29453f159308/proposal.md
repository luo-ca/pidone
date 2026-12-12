# Proposal

## Why

PiDone 的仓库首页目前只有中文 README。让英文读者打开仓库即可了解产品并启动，同时让中文读者从页首直接进入原有详细内容。

## What Changes

- 将根目录 `README.md` 改为完整英文版，保留中文内容于同级 `README.zh-CN.md`，两页顶部互链。
- 按已审范围和会话排版预览组织英文首页：产品简介和实机截图、快速上手、工作流程、数据与运行边界、文档导航；进阶安装说明可展开。
- 复用现有图片和指南；仅更新必要的文档回链和因章节语言变化而失效的引用。

## Capabilities

### New Capabilities

无。仅调整仓库入口文档。

### Modified Capabilities

无。发行方式、启动行为、产品 UI 和 OpenSpec 正式要求不变。

## Impact

`README.md`、新增的 `README.zh-CN.md` 和少量受影响的 Markdown 文档引用。现行 npm 发行仍读取根 `README.md`，不改打包脚本、应用代码、依赖或产品规格。本任务不发布版本或部署服务。
