# 双语首页的叙事、截图与核验设计

## Context

见 `proposal.md`。英文页也被复制到 npm 包，包内没有中文页和 `docs/assets`。现有图片来自 Notebook 受控演示：看板中的并行任务、Saved Searches 提案、Search & Tags 执行记录并非同一任务的连续录屏。仓库主线也可能领先公开发行；安装承诺不能只看本地 HEAD。

## Goals / Non-Goals

**Goals:** 让初访者能说出 PiDone 的输入、产出、模型前提和下一步，并能顺着一个需求看懂控制权、验证证据与试用入口。把能由产品和项目史证明的结论与建议分开。

**Non-Goals:** 不做竞品排行榜、用户研究或增长实验，不新增演示功能、网站、示例工程、常驻检查设施或文档之外的交付物。截图不是实测真实模型自主完成任务的证明。

## Decisions

### 1. 把功能交接放到角色介绍之前

先给保留 Logo 的标题、价值句、简短的输入和输出、语言互链与 Quick Start，再用 `01-workbench.png` 说明读者能在一处管理多项工作。用自然英语和独立撰写的中文，图注讲图中可观察的事实，避免长术语串、装饰性徽章、夸张语、表格墙和重复章节。读者不读架构图也应知道如何开始。

About 起稿：*Turn your models into an AI dev team. PiDone connects directly to model APIs to plan, build, and test features in your local Git repo. No Claude Code or Codex CLI required.* 与当前线上 About、Topics 对照，首句写所得，第二句解释独立工作方式。最终推荐只在交付说明中提供，Topics 选择符合 GitHub 格式和真实能力的词，给出取舍。

用公开一手资料检验定位：[Claude Code](https://code.claude.com/docs/en/agent-teams)、[Codex](https://github.com/openai/codex)、[OpenCode](https://opencode.ai/docs/agents/) 也有协作能力；对照 [T3 Code](https://github.com/pingdotgg/t3code)、[Orca](https://github.com/stablyai/orca)、[Multica](https://github.com/multica-ai/multica) 的接入对象与交付责任。比较 OpenCode、Claude Code、Codex、Continue、Cline、OpenHands 官方 README 的价值句、演示与首次行动顺序，不复刻品牌。把证据、限制和定位分析留在交付说明。回应单 Agent 足够处理的情形，以及整项委托减少的拆工、转述、并行协调、追踪测试与整理证据工作。即使模型更强，明确验收条件、项目决策、版本与结果的对应关系仍有用；不保证必然更快或更省钱。

### 2. 用一次读者会做的操作说明交付

优先选择与 `02-planning.png` 呼应的「保存搜索」：例如保存查询与标签，刷新后再次打开，看列表是否仍匹配。先讲用户如何选方向、确认方案并在创建时选择人审，展示能操作的成果，再解释分工。`03-execution.png` 的索引和筛选、`04-evolution.png` 的多个分支各自作独立说明。Why PiDone 以读者问题呈现角色选模、委托、并行、控制与试用，靠近首屏展示 `05-settings.png`，避免连续堆放六张大图；次要细节可折叠。首屏、示例与图注不要让人误以为聊天中的一句认可就能创建任务或批准合并。

两份新图均从**当前构建的英文实装**采集，沿用 1600×1000 PNG 横图。准备独立 HOME、XDG、浏览器环境、临时 Git 仓库和仅监听回环的服务；用合成数据，不读写日常项目、私有会话或凭据。参考 `tests/browser/model-settings.spec.ts` 及 `tests/browser/delivery-review.fixture.ts`、`delivery-review.spec.ts` 的真实路径，在临时目录组织采集和样例，不改项目测试。只保留脱敏原图、操作结果与图源对应记录作为验收材料，清理临时服务。不要用真实上游验收脚本。

- `05-settings.png`：使用公开目录或提供方文档可查的具体示例 ID，优先 Main → GPT、TaskLead → Claude、Worker → DeepSeek。使用无效示例密钥、脱敏示例地址，真实保存并重新打开 Global settings → Models 核对。让角色与分配一眼可见。只展示配置，未测试供应商、未证明三者联合交付。文案同时解释一条默认连接足够，角色可覆盖而非每个 Worker 自动选模。
- `07-review.png`：现有测试演示的是计数器而非笔记应用，复用其受控 Agent 驱动真实 Git、Runtime、候选检查、预览和浏览器核验的方法，在临时项目准备有可见结果的可运行样例。进入人工待审的 Review，核对版本和证据，从真实 Open preview 打开并操作该候选，记录预期与实际状态、候选版本和对应检查，核对仍为待审。图片展示结果、验收证据、预览和批准/退改入口；可用真实证据缩略图，或清楚分开的工作台与应用窗口并标明关系。不得拼成产品不存在的嵌入界面、改写 DOM 文案、伪造记录或把试用当审批。若使用非 Notebook 样例，明确切换情境，不混用名称与证据。

### 3. 从真实工程记录解释可信度

在 How it works 用短标签、可折行且兼容 GitHub 主题的 Mermaid 说明用户交给 Main，经范围与提案确认进入 Task；TaskLead 组织一名或多名 Workers，在同一任务工作区按依赖与可写范围协作。每个 Task 有单独 Git worktree 与 OpenSpec change；不同任务可并行，不能画成每个 Worker 一个分支。候选验证、默认自动或可选人工批准、合入与独立复验再交付；退改回到团队。验证是阶段，不是另一个自动选模角色。配一句文字让非 Mermaid 渲染器也能读懂。Web 验证涉及测试、运行及浏览器行为，非应用核验实际文件或命令。

Built with PiDone 首选以下可交叉核实的历史，引用确实支撑表述的公开链接：

- `openspec/changes/archive/2026-12-18-task-dcfa26222ea2/` 的需求与任务清单 → `89a81ad` → [v0.9.0](https://github.com/pphboy/pidone/releases/tag/v0.9.0)，提案交接时复用团队配置。
- `2026-12-25-switch-task-execution-plans-764476` 和 `2026-12-25-add-native-mcp-d3a9cc` 两项归档 → `aed4b5f`、[分支整合 923e5a4](https://github.com/pphboy/pidone/commit/923e5a4526a790d7408f059d3a41462f4f4bc356)、`98b5339`、键盘焦点修正 `25495ce` → [v0.13.0](https://github.com/pphboy/pidone/releases/tag/v0.13.0)。对照公开检查记录和发布说明，解释如何在已有任务调整团队并独立管理 MCP 授权。

查看真实父链和标签包含关系；不要用并行测试充当开发分工、以合并推断人工审批或把发布归因于 Agent。缺乏公开佐证的具体审核人、对话、人数或自动化程度不写入 README，只写有依据的复核过程。

### 4. 上手按实际阻力分层

先从公开 npm 元数据、`scripts/package-npm.mjs`、`scripts/npm-platforms.mjs`、`src/server/cli.ts`、Git 版本校验、`package.json`、锁文件和 Releases 核对。探索时公开版为 0.14.0，实施时重查。默认入口 `npx @pphboy/pidone`、Node.js 24 与 npm、PATH 中 Git ≥2.43.0、支持平台、`http://127.0.0.1:14310` 与停止方式；先配置一个支持工具调用的兼容模型（接口类型、地址、Key 或环境引用、模型 ID，Skills 可选），打开仓库。说明仅打开项目与创建任务的区别，在首次拟提案前给出可用分支、初始提交、复查并提交 `openspec/config.yaml` 的步骤。按发行版说明未配置时使用的 OpenSpec 初始化与 Web 检查 Chromium 安装命令，已配置不重做。首个可复制需求不依赖读者拥有 Notebook，明确适用项目、可验证行为和创建前勾选人工验收的方式。

保留替代安装、旧端口与浏览器草稿、配置、项目/会话与资料导航、原型、附件限制、数据及恢复、指南、许可和致谢等重要信息或直接深链。对照修改前清单检查旧入口，尤其 `AGENTS.md` 引用的 `README.zh-CN.md#启动`。兼顾 npm 英文入口，包外资源能定位到仓库，不能把尚未推送的文件写成已在线。Technical Highlights 以已核查的 Pi SDK 接入、任务编排、角色路由和预设、Git、Skills、按项目和角色授权 MCP、用户维护的记忆、任务恢复、核验及本机存储为依据。说明服务端会向所配模型发请求、可能计费，worktree 不是沙箱、中断后不自动续跑。Vision 只讲未来希望人专注创造与判断、团队持续理解项目、积累经验并承担更多交付工作。

## Risks / Trade-offs

- 图多挤压行动入口 → 快速开始链接放在第一张图前，正文保留关键结果，图注及替代文本本地化；在桌面和窄屏、浅色和深色实际打开两页，渲染 Mermaid 而不只看源码，检查尺寸、解码、关键信息与链接。
- 外部内容、版本和主线有差异 → 记录核验时间、版本、代表来源和无法确认项。公开只读核查，不上传本地草稿。临时渲染与 npm 路径检查不等同线上核验；回环入口自行启动后检查，不访问不属于本次的服务。
- 兴趣、安装、Star 和留存不是文档检查能证明的指标 → 用四类读者能否找到明确答案和下一步来复审，记录实际修改和剩余摩擦，标明推断，不宣称真实转化结果。
