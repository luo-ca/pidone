# Design

## Context

GitHub 将根目录 `README.md` 作为仓库首页。`scripts/package-npm.mjs` 也复制这份 README，但不包含另一语言的文档或截图。现有截图是笔记演示项目的真实中文界面，采用受控执行记录；详细指南仍为中文。

## Goals / Non-Goals

使用 GitHub Markdown 和受支持的图片尺寸、`<details>` 等少量 HTML 还原已审预览的文档层次，不引入预览专用 CSS/JS、README 生成器、自动翻译或新增 CI 检查。产品和发行流程不变。

## Decisions

1. **两份根目录文件**：用英文 `README.md` 和中文 `README.zh-CN.md`，一次读一种语言。英文标题区的「简体中文」指向 `https://github.com/pphboy/pidone/blob/main/README.zh-CN.md`，不依赖 npm 包内存在中文文件；中文标题区的 `English` 用相对链接返回 `README.md`。不根据浏览器语言重定向。
2. **优先上手**：英文依次为小 Logo、产品简介、顶部链接和看板截图，随后是 `Quick start`、`How it works`、`Data and runtime boundaries` 与 `Documentation`。npm 命令、本机地址和三步上手默认可见；仅将替代启动方式及项目准备/浏览器检查细节折叠。中文保留详细内容，快速开始移到工作方式之前。以随任务关联的「英文默认 · 中英互跳」预览第 1 版为参考。
3. **复用文档材料**：两页复用现有 Logo 和截图，英文补英文替代文字；保留受控演示说明，不将截图视为真实模型自主交付或性能证据。标注现有详细指南的语言。中文指南的「返回 README」回到中文 README；原中文章节链接指向有效的中文文件和锚点，例如 `AGENTS.md` 的 `README.md#启动` 更新为 `README.zh-CN.md#启动`。不重写具体指南。

## Risks / Trade-offs

- 翻译可能改变启动要求或按钮语义：对照发行说明、脚本、版本声明及实际英文 UI 资源，核对平台、命令、项目前提和首次使用步骤。
- 更换根文档可能留下断链：核对受影响的仓库文档引用、图片路径与互链，用 GitHub 兼容渲染检查两页和折叠说明。绝对中文链接可对照候选目录核对目标，不要求在远端预先发布。本任务不新增旧锚点兼容层、不发版。
