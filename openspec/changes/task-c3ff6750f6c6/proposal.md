# Proposal

## Why

双语 README 的工作台图仍显示旧三列看板，团队执行图是单独截取的 520 × 1000 竖图。将四张图一并换成当前界面的横屏实拍，使文档各步骤展示同一版本，并在正文宽度内看清团队、日志及完整输出。

## What Changes

- 原样采用已评审的「README 四张横屏截图」A · 展开日志详情 v1：看板与 Main、提案评审、团队执行、任务演进。四张都是同一个 Notebook 演示项目的 1600 × 1000 英文截图。
- `README.md` 和 `README.zh-CN.md` 继续共用原四个图片路径；两处团队执行图改为与其余图片相同的 Markdown 引用，不再限制为 520px。保留现有替代文本、正文、顺序和受控演示声明。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

无。此为文档及素材变更，使用 `skip_specs: true`。

## Impact

除本次 OpenSpec 规划与归档工件外，仅修改两份 README 和四张 PNG。不改产品、正式规格、依赖和发行流程，不提交预览代码、演示数据或采集脚本。交付物是仓库里的双语 README；浏览器仅用于核对实际文档渲染，不交付应用或运行服务。
