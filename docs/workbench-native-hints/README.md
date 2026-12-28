# Workbench hover-hint migration / 工作台悬停提示迁移盘点

以 `bce70a1153e6c18ba9a1f90ae7ac4ca2c06e6d6c` 为基线。25 个前端文件中的 68 处候选（58 处元素属性、8 处组件属性、2 处动态赋值）均已逐项处置；这不是运行时气泡数，也不是以后扫描的固定配额。三张表区分逐项浏览器断言、附近行为回归及源码核对。

| 基线范围 / Baseline area | 候选 / Entries |
| --- | ---: |
| [项目管理、顶栏、会话及编辑 / Projects, header, Chat and editor](audit-project-chat.md) | 6 + 12 |
| [看板、演进、日志、文件与阅读器 / Board, evolution, logs, files and readers](audit-task-readers.md) | 13 + 11 |
| [资源、模型、执行方案、MCP 与用量 / Resources, models, execution plans, MCP and usage](audit-settings.md) | 13 + 13 |

这些表也记录了运行时入口：插入和恢复引用、Chat／范围／提案／Change 与 Skill／指令的 Markdown，以及受限验收资料。受限阅读只为原本可见的链接文字保留提示，不增加外链、媒体或外部请求。业务标题和标题插槽、浏览器标签页标题、沙箱 iframe 的无障碍命名、独立 HTML 原型及浏览器系统控件不是待迁移的提示。[早期操作提示盘点](../workbench-action-hints-audit.md)仅为历史对照。

The three tables account for all 68 baseline entries across 25 files, including two imperative editor writes. They also record runtime Markdown and component forwarding, and distinguish direct browser assertions from source inspection. The AST guard is not a proof about arbitrary runtime spreads, third-party output or sandbox contents. The isolated Chromium checks test actual hit targets and their ancestors, visible hint text and uniqueness, accessible semantics, and the original operation. Screenshots alone cannot identify a browser-native bubble. For exact commands, evidence boundaries and a disposable trial entry, see [验证指南](../validation.md#统一悬停提示) / [Validation guide](../validation.en.md#unified-hover-hints).
