# Design

## Context

`README.md` 和 `README.zh-CN.md` 已引用同一组 PNG；其中执行日志图使用宽度为 520 的 HTML 图片标签。采用现有引用即可保持两页排版，不需要第二套图或截图生成机制。

## Goals / Non-Goals

精确采用已评审的位图，不重新采集、裁剪或转码；不引入持久脚本、演示入口或运行时变更。

## Decisions

素材以提案所附「README 全英文截图预览」v1 的 `assets/` 为源。仅将下列 PNG 原样复制到 `docs/assets/screenshots/` 的同名路径，不复制预览 HTML、CSS、JS 或任何演示数据。英文说明只修正截图语言；中文说明不含与新图冲突的语言描述，无需修改。

| 文件 | 画面 | 评审原图 SHA-256 |
| --- | --- | --- |
| `01-workbench.png` | 看板与 Main 对话 | `f660f5b6eb9e6d028dec06ea7f199405c357ca37ccdbe1d0a62cfd8066b6ef9d` |
| `02-planning.png` | OpenSpec 提案评审 | `fc928ff61ee5735313f03ca5444ee0230eba648c786785895923fcb310299419` |
| `03-execution.png` | 团队与公开执行日志 | `5418350fe3e81346ea91c806dd45859a8a7f522e8b2f581adb0b72ea5cf882bb` |
| `04-evolution.png` | 任务演进 | `7cd6e0da082f07ddc95d50031e523c56b2f7dcf6b5a1c7bc76b4f1120df160c5` |

## Risks / Trade-offs

- 拿错素材或图片打不开 → 以附件和上表校验和为准，渲染两份 README 验证四个引用均加载；逐张检查可见文字与隐私边界。
- 将文档演示误认为模型验收 → 保留两份 README 的受控数据说明；本次验收核对图片、渲染与差异，不运行真实模型或改动发行流程。

## Migration Plan

无部署或数据迁移。若需回退，按版本控制还原本次文案与四个素材文件。
