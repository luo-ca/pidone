# Spec Delta

## ADDED Requirements

### Requirement: Review a compact execution team before creating a task

只有当前有效的新任务提案详情 SHALL 按 B · 紧凑版 v3 在创建操作上方提供「执行方案」栏。新提案从默认配置开始，不沿用上一提案。收起时直接显示方案、两角色实际模型和各自可用 Skill 数量；展开后同窗提供两角色各自的连接选择、搜索和双角色可用 Skills 矩阵，标明项目专属项、来源、冲突或不可用项。说明勾选是按需可用，不自动发送正文。调整不改只读提案工件。

#### Scenario: Configure only one role and recover the draft
- **WHEN** 用户选择命名方案，搜索后只为 Worker 增减 Skill 或切换到另一个同名模型连接
- **THEN** 可辨认两个连接，TaskLead 不变，摘要及时反映实际选择和「已调整」；搜索或收起不丢选择，恢复原方案可消除差异
- **AND** 带调整切换方案后可撤销该次切换，恢复切换前的来源和调整；查看或切换方案不改变人工验收选项

#### Scenario: Keep the original proposal readable
- **WHEN** 用户在独立或并排 Chat 从目录、正文或原型进入团队编辑，再逐层返回
- **THEN** 回到原阅读内容、位置和相应焦点；返回聊天不创建任务，重开同一有效提案仍能继续本次选择
- **AND** 另一份提案独立从默认开始；历史、已替换提案及目标变更不提供方案操作

#### Scenario: Use a compact desktop or narrow view
- **WHEN** 用户用简中或英文在桌面和 360px 窄屏，使用指针或键盘操作选择、搜索、勾选、管理和创建
- **THEN** 沿用 v3 的紧凑阅读区、方案栏、桌面同行的角色与模型及对齐的清单，窄屏允许换行和局部滚动，长名称可辨，页面无横向溢出，底栏操作可达
- **AND** 不靠缩小原型字号或热区压缩留白；操作图标有本地化可访问名称、悬停与键盘焦点提示及可见焦点，Escape 先收起当前层再回焦，不误关提案

### Requirement: Manage reusable presets without surrendering the current selection

方案菜单 SHALL 提供同窗管理入口和另存路径，支持新建、编辑、明确删除及应用，说明跨项目影响。另存时 SHALL 可核对保存的模型、两种 Skill 模式和排除的项目专属内容。管理保存不自动替换当前团队，另存成功采用新方案为来源而保留本次实际选择。空库不内置业务示例；示例切换、模拟交接和调试控件 MUST NOT 出现在产品中。

#### Scenario: First save and edit
- **WHEN** 首次使用没有命名方案，用户从本次调整另存仅模型方案，再到管理中编辑或取消删除
- **THEN** 可从空库直接创建或另存，也可不保存直接交接；保存前能看出另一项目会沿用自己的 Skills，编辑或取消删除不改动本次实际选择

#### Scenario: Recover from an unavailable selection
- **WHEN** 方案引用已失效的连接或 Skill、合并后同角色同名，或服务端在确认时拒绝该选择
- **THEN** 显示受影响的角色、资源及具体原因，能在本提案中更换模型或移除问题项并手动重试；未解决时不能按错误配置创建
- **AND** 加载或保存失败不显示虚假成功、空库或替代配置；提交失败保留仍有效提案中的选择、人工验收状态和原有模型设置恢复入口

## MODIFIED Requirements

### Requirement: Goal confirmation shares the question surface and preserves execution semantics

新 Task SHALL 以 Chat 内嵌提案卡进入提案详情，卡片显示目标标题及已选普通参考材料。当前有效详情 SHALL 提供实底主按钮「创建并执行」与次操作「返回聊天」，按 v3 以纯图标、对应的可访问名称和提示区分动作，就近说明按该提案创建并自动安排执行。仅当前有效新提案在主按钮旁 SHALL 展示默认未选的「合并前需要人工验收」轻量复选项，合并规则和核验要求通过同排说明入口按需显示。历史详情 SHALL 收起操作底栏，在阅读区顶部标明「历史提案 · 仅供回看」。目标变更的候选确认 SHALL 使用与通用提问一致的内嵌框，保留目标标题、目标描述、验收条件、参考材料及对应确认和拒绝动作。确认或明确拒绝后，原会话 SHALL 展示相应结果。旧卡不能确认不同版本。

#### Scenario: Create a task from the unified confirmation surface
- **WHEN** 用户在当前有效提案详情点击「创建并执行」
- **THEN** 提交中显示「正在准备任务…」且不可重复提交或更改本次团队；会话记录执行确认，准备成功后显示所创建的 Task，原卡成为已处理记录
- **AND** 该 Task 使用所审计划、选定材料和本次团队并自动调度，未操作方案时可直接按默认创建；创建失败时在当前入口显示具体原因，提案仍有效时保留本次选择及既有恢复路径；其他提案不继承选择，目标变更不提供改策略操作

#### Scenario: Decline a proposal or inspect an old card
- **WHEN** 用户在原会话明确暂不创建、拒绝目标变更，或回看已处理及被替换的提案
- **THEN** 用户能辨认已处理或失效状态，能回看旧工件，旧卡无法再次发起确认
- **AND** 在历史提案内切换文件和原型时，阅读区顶部仍有文字状态标识，不出现执行按钮或操作底栏
- **AND** 返回聊天、普通方案确认和任务执行确认有明确区别

#### Scenario: Distinguish the primary action and dismissal
- **WHEN** 用户在桌面或 360px 窄屏用简中或英文打开当前有效提案
- **THEN** 「创建并执行」是底栏唯一的实底主按钮，与「返回聊天」可辨，两个按钮均可达、提示文案不被截断且键盘焦点可见
- **AND** 「返回聊天」只关闭弹窗并保留提案，不确认也不拒绝；明确拒绝沿用原会话入口

#### Scenario: Inspect merge and verification details on demand
- **WHEN** 用户打开当前有效新提案详情，尚未打开说明
- **THEN** 左置复选框和标签与纯图标说明入口成组，组下没有常驻介绍；宽度足够时该组与操作按钮同排，空间不足时换行且控件与文案仍可用
- **WHEN** 用户用鼠标、触屏或键盘激活有可访问名称、操作提示及可见焦点的说明按钮
- **THEN** 就地显示当前提案的正确核验要求，不抬高底栏；说明两种方式均需通过核验并提交证据，未勾选时自动合并，勾选后等待人工批准再合并
- **AND** 查看说明不切换复选框、不提交、不移动阅读位置；说明展开时 Escape 先关闭说明、焦点回到说明按钮，提案仍打开
- **AND** 可通过点击标签或键盘切换复选框，创建提交期间不可更改选择；两种创建策略的含义不变

### Requirement: Project Skills and Agent settings have independent ownership

全局设置 SHALL 提供 Skills，项目设置 SHALL 提供 Agent，不因模型未配置而阻止查看或维护资源。Skills 页 SHALL 管理同一系统用户共享的 PiDone 自管目录库并展示已加载的只读外部资源、提供同一用户级加载管理；从项目打开时还展示本项目发现的外部资源，角色操作只读写当前项目的分配。Agent 页 SHALL 保留用户确认的 C 布局，平行呈现 Main、TaskLead、Worker，分别配置所选 Skills 与“角色指令”，AGENTS.md 作为辅助文件名。仅 TaskLead 栏 SHALL 在「角色指令」下方提供项目级「思考强度」。所有 Worker SHALL 共用 Worker 一列作为项目默认分配。设置界面 MUST NOT 包含 Package 管理、Worker 预设、方案切换、演示数据或原型调试控件。

#### Scenario: Manage a Skill without selecting a role
- **WHEN** 用户直接进入全局设置的 Skills 分类
- **THEN** 可以新建、导入及管理自管全局 Skill 目录，无需先选择项目或 Agent，操作不自动分配角色

#### Scenario: Inspect the three role configurations
- **WHEN** 用户进入当前项目的 Agent 分类
- **THEN** 能看到三套独立的 Skills 选择与角色指令入口，Worker 选择是该项目的默认值，不覆盖已确认任务的独立选择；项目通用指令可就近查看
- **AND** TaskLead 栏从上到下依次为 Skills、角色指令、思考强度

### Requirement: Agent Skill selection reuses the project library

角色 Skills 选择 SHALL 提供当前项目可见的自管和外部 Skill 的选择与按需只读查看，来源和范围可辨，与 Skills 页共用同一份角色分配，引用整个 Skill 目录，不在 Agent 页创建、导入、编辑或删除资源。选择窗口 SHALL 默认只显示选择列表，用户主动触发后在原窗口显示主说明与支持文件，不叠加预览窗口。宽屏列表与阅读区并排，窄屏在原窗口内切换；返回 SHALL 保留搜索、滚动位置和暂存勾选，并恢复触发入口焦点。窄屏阅读时 Esc SHALL 先返回列表，关闭选择窗口仍恢复原入口焦点。取消选择 SHALL 只解除该角色的项目分配，不更改任务已保存的选择。角色指令 SHALL 可单独编辑、保存或清空，保存后仍属于该角色。普通资源维护 MUST NOT 创建 Task、触发模型调用或自动发送用户草稿。

#### Scenario: Unselect for Worker while retaining the resource
- **WHEN** 用户取消 Worker 对某个共享 Skill 的选择
- **THEN** 项目目录及其他角色的选择保留，后续采用项目默认值的 Worker 清单更新，系统不删除支持文件或发起任务

#### Scenario: Edit Main supplementary instructions
- **WHEN** 用户保存 Main 的角色指令
- **THEN** 后台保存其 AGENTS.md，TaskLead 与 Worker 的内容不变；保存失败时原文和编辑输入保留

#### Scenario: Inspect a Skill without changing selection
- **WHEN** 用户在桌面或 360px 窄屏打开技能文件，再返回列表
- **THEN** 只读内容在同一窗口显示，返回保持搜索、位置与勾选并回焦；读取失败时仍可返回，查看不改变角色分配

### Requirement: Chat offers inline candidates for commands, files and Skills

Main 和 Task 的可编辑 Chat SHALL 共用输入框候选菜单。`/` 在草稿开头匹配工作台命令，`@`、`$` 在光标处的独立标记分别搜索文件和 Skills。候选 SHALL 随当前会话和查询更新，展示文件名及相对路径或 Skill 名称及描述。菜单 SHALL 支持方向键、点击、Tab 和 Enter，并提供可读的高亮项和无匹配反馈。Esc SHALL 关闭菜单并保留草稿。

`$` 菜单 SHALL 仅展示候选列表及必要的搜索反馈，不显示标题、范围切换或底栏。候选 SHALL 按当前会话有效清单过滤（Main 的项目选择或本任务 TaskLead 的实际选择），每项第一行显示名称、第二行显示简介；长文本不得撑宽列表。选中 Skill SHALL 仅插入草稿，不发送消息。

#### Scenario: Filter candidates while editing the middle of a draft
- **WHEN** 用户在任意已有正文之间键入独立的 `@cha` 或 `$rev`，继续输入并用方向键移动高亮
- **THEN** 候选按当前标记、输入和会话更新，用户能够区分同名文件
- **AND** 按 Enter 或 Tab 只替换光标处的未完成标记为相应行内标签，保留周围正文和现有标签

#### Scenario: Dismiss candidates without changing the draft
- **WHEN** 用户在候选打开或查无匹配时按 Esc
- **THEN** 菜单关闭，焦点与草稿保留，原查询未编辑时菜单不立即重开

#### Scenario: Use suggestions in the existing layouts
- **WHEN** 用户在独立或并排 Chat 中打开候选，包括 360px 宽视口
- **THEN** 菜单就近于输入框显示，可用键盘和指针操作，视口内保留输入和发送入口

#### Scenario: Open the compact Skill list in either chat
- **WHEN** 用户在 Main 或 Task Chat 输入 `$` 或继续输入查询
- **THEN** 只展示对应角色有效清单中匹配的候选，当前候选高亮，名称和简介分占两行；无结果或失败时只显示相应反馈
