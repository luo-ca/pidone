## MODIFIED Requirements

### Requirement: Proposal preview starts with the change's task checklist

Main Chat 的「查看提案」SHALL 在同会话的居中弹窗中打开只读提案快照。待确认与历史提案的阅读区 SHALL 填满弹窗内宽，不受来源 Chat 宽度限制。目录 SHALL 按相对路径展示该快照允许读取的完整文件范围，包括 `.openspec.yaml`、嵌套和附加文件；默认选择实际任务追踪文件（默认 schema 为 `tasks.md`）。阅读区空间足够时目录与正文并排，空间不足时只显示当前内容并可按需打开目录。原型入口仅显示已引用版本。目录、正文和原型 MUST 对应本提案版本。旧提案缺少完整快照时仅展示已保存且允许读取的文件，并说明范围。

Markdown SHALL 保留标题、段落、列表、表格、代码、链接和只读待办语义；文本和源码按原文展示，支持的图片只读显示。不支持、过大或读取失败的文件 SHALL 说明限制。长路径和宽内容不得撑宽阅读区；不得执行 Change 文件或解压归档。

提案及 Task Change 的文件选中 SHALL 以柔和灰蓝圆角底色和文字强调区分当前项，不使用硬左侧描边；悬停与焦点仍可辨，保留追踪文件标记。

#### Scenario: Read the exact checklist and navigate current change files
- **WHEN** 用户打开具有完整快照的提案或打开本任务的 Change
- **THEN** 默认读取实际任务追踪文件（不可用时明示），目录可切换规格、元数据、嵌套文件和附加文件；文件类型有对应只读显示或限制提示
- **AND** 不从项目文件浏览器或其他来源查文件，不以另写的改动或验收摘要替代工件正文

#### Scenario: Use the full dialog reading width in split Chat
- **WHEN** 用户在同一宽桌面视口下从独立 Chat 或左侧并排 Chat 打开待确认或历史提案，包括将并排 Chat 调至较窄宽度后再打开
- **THEN** 弹窗保持居中及既有尺寸上限，阅读区填满弹窗内宽且在两种 Chat 布局中等宽，文件目录与正文或选中的原型并排
- **AND** 只有弹窗内阅读区空间不足时才改用既有逐层导航，不能因左侧 Chat 较窄而单独切换

#### Scenario: Read the Markdown hierarchy and task states
- **WHEN** 工件包含多层标题、`- [ ]` / `- [x]` 任务项和宽表格或长代码
- **THEN** 标题与正文层次清楚，两种状态不是裸 Markdown 标记，不可勾改且可由辅助技术辨识
- **AND** 长路径在阅读区内折行，宽表格和代码可在阅读区内横向滚动，正文可纵向读完

#### Scenario: Try the referenced prototype without issuing confirmation
- **WHEN** 提案明确引用某版原型，用户在同一弹窗试用其交互
- **THEN** 所选版本可操作，演示操作不产生评审回答、创建请求或工程执行
- **AND** 使用既有原型隔离与取件规则

#### Scenario: Return to the conversation on desktop or narrow screens
- **WHEN** 用户用键盘选取目录条目、打开工件，或在 360px 窄屏退出提案
- **THEN** 目录、预览和适用确认动作可达且不撑宽页面；目录浮层可先关闭并回焦
- **AND** 待确认时可点「返回聊天」，两态均可点关闭或按 Esc；回到发起会话并保留聊天草稿和待发附件，焦点回到对应入口或输入框

#### Scenario: Selection follows the current proposal reading object
- **WHEN** 用户在已读到某个工件位置的提案中打开或切换原型
- **THEN** 只有当前原型行标为选中，原文件选择及滚读位置仍被保留；文件和原型行均具备可辨认的悬停、选中及键盘焦点
- **AND** 返回或按 Escape 恢复原文件及滚读位置，焦点回到触发原型行或窄屏可见目录入口；主动选择其他文件直接打开该文件
