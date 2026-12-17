# Design

## Context

两份 README 共用 `docs/assets/screenshots/` 下的四个 PNG 路径。执行图目前通过 HTML 指定 `width="520"`，其他图用 Markdown 语法，不设固定宽度。

## Goals / Non-Goals

准确交接用户已选定的四张原图，在双语文档中沿用相同的图片展示方式。不重拍、裁切、转码、拆分语言素材或新增截图自动化。

## Decisions

取提案所附「README 横屏截图 · 取景样稿」v1 的 `assets/` 中四个同名文件，原样覆盖 `docs/assets/screenshots/`。只复制 PNG，不复制预览目录的页面和脚本，也不使用未选的 B 版。

| 文件 | 画面 | 已评审原图 SHA-256 |
| --- | --- | --- |
| `01-workbench.png` | 四列看板与 Main 并排 | `7a9f805114c5a49536ca8c88672df6b0c235c1ce268d7c1b95c37159c4931ff5` |
| `02-planning.png` | OpenSpec 提案清单和创建操作 | `8675d43be30ba152ba3d728f9233a5937a8707380a44a1f386a0a2fd4a028ed6` |
| `03-execution.png` | 团队、公开日志及选中命令的完整输出 | `fde31edea8d1ab12de625bd2cfdf410ad9b8c1327376d70219501410c3705123` |
| `04-evolution.png` | 基于实际 Git 分支与合并的演进画布 | `b618b9346e83be17411c772bb08713dd677edaaf463c596f7801a3e0f6f72acd` |

两份 README 的执行图从限定宽度的 HTML 块换成单行 Markdown 图片，保留原路径和各语言的替代文本，沿用其余截图的适宽展示，不新增尺寸样式。无需为这次文档更新运行 PiDone 应用或调用模型。

## Risks / Trade-offs

- 选错预览版本或图像损坏 → 核对上表 SHA-256，完整解码四图，逐张确认 1600 × 1000、英文内容、可读及无真实个人数据或凭据。
- 固定尺寸仍影响正文显示、相对路径断开 → 候选与整合后均用 GitHub 兼容 Markdown 渲染实际双语文件，在 Chromium 检查两份均加载四图，且同一页面上执行图与其他图等宽；用足够宽的正文（如 850px）确认执行图实际宽于 520px。保留受控演示声明；只把浏览器结果用作文件交付证据。

## Migration Plan

无部署或数据迁移；回退时由版本控制还原两份 README 与四张 PNG。
