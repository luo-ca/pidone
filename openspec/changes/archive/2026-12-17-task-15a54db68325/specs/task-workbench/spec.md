# task-workbench Spec Delta

## MODIFIED Requirements

### Requirement: Chat session picker filters Main and Task conversations

普通 Main 与 Task Chat SHALL 共用一个会话选择器。打开 SHALL 显示当前会话所属分类并使当前行可见。无查询时 SHALL 以“Main 讨论”和“Task 会话”两类浏览，分类内按更新时间倒序。非空查询 SHALL 对两个分类的会话名称和任务 ID 做不区分大小写的部分匹配，按分类分组、组内按更新时间倒序；清空恢复分类浏览。无会话和无匹配 SHALL 分别说明。

会话行 SHALL 展示对应的 Agent 头像、会话名称、可用的回复状态，并通过选中样式与标记识别当前会话。名称和更新时间同行，长名称单行省略，保留完整的可访问名称与查看全名的途径。列表 SHALL 独立滚动，搜索、分类和新建 Main 保持可达。浏览、搜索和返回 MUST NOT 改变会话归属或发送消息。

#### Scenario: Open the picker in the current category
- **WHEN** 用户从较旧的 Task 会话打开列表
- **THEN** “Task 会话”被选中，当前行标记明确且在视野内，其他行保持时间顺序
- **AND** 切至“Main 讨论”仅改变列表，当前聊天仍是原 Task 会话

#### Scenario: Find a conversation within the selected category
- **WHEN** 用户清空搜索并选中某个分类
- **THEN** 退出跨分类结果，恢复所选分类的完整列表，当前会话不变

#### Scenario: Find a conversation across categories
- **WHEN** 用户从 Main 分类搜索命中两个分类的部分名称，或输入 Task 的完整或部分任务 ID
- **THEN** 无需先切分类即可看到匹配的分组结果；清空回到浏览，未命中时提示调整或清空查询
- **AND** 搜索框只有一个匹配项时可用 Enter 选择；输入法组字期间不得误触发

#### Scenario: Select or dismiss without disturbing work in progress
- **WHEN** 用户的原会话有草稿、引用、待发送附件或在途回复，并选择另一会话或关闭列表
- **THEN** 只有点选会话才改变当前收件人；切回仍可继续原草稿和待发材料，后台回复与任务继续
- **AND** 列表的留置、关闭及回焦由 “Chat session picker adapts to the available layout” 规定

#### Scenario: Browse a long session list on a narrow screen
- **WHEN** 用户在 360px 宽的视口打开含多个长标题的列表
- **THEN** 列表独立滚动，搜索、分类、新建和每行操作保持可用，所有会话可用键盘选择；页面无横向溢出，名称与时间可辨

### Requirement: 独立 Chat 共用居中阅读列

Main 与 Task 的独立 Chat SHALL 使用同一条居中限宽列容纳历史消息、流式回复、消息卡片和底部输入框。宽屏以 768px 为参考；会话栏展开时列在剩余聊天区居中，窄屏按原侧边距收缩。正文 SHALL 左对齐。阅读列 MUST NOT 改变项目顶栏、主导航、会话栏开合或并排工作区宽度与调宽行为。

#### Scenario: 宽屏独立阅读和编辑
- **WHEN** 用户在宽屏独立 Chat 阅读 Main 或 Task 的历史或流式消息，并展开或收起左侧会话栏
- **THEN** 消息及卡片留在聊天可用区的居中限宽列内，消息列边缘与输入框对齐，正文保持左对齐

#### Scenario: 窄屏包含宽内容
- **WHEN** 用户在 360px 视口查看含宽表格或代码的独立 Chat
- **THEN** 宽内容仅在各自内容区横向滚动，Chat 和页面不横向溢出，消息仍可纵向滚动且输入操作可达

#### Scenario: 切换布局或改变宽度
- **WHEN** 用户切换独立与并排布局或调整窗口宽度
- **THEN** 保留草稿和待发送附件，不中断生成，并排宽度和调宽仍遵循现有规则

### Requirement: Chat header prioritizes the current conversation

Main 与 Task 的 Chat 顶栏 SHALL 保留当前会话头像，首行显示会话名，次行显示收件人（TaskLead 保留任务短 ID）和适用回复状态。在普通 Chat 中，会话名和展开箭头 SHALL 作为同一个会话选择入口，替代旧的独立会话列表图标；必须可查完整名称、支持键盘，并表达展开状态。Split 与新建 Main 保留独立图标。列表的新建、返回、关闭及清空搜索保持纯图标；入口和图标操作 SHALL 有简中／英文提示、可访问名称及可见焦点。顶栏新建 Main 提示 SHALL 包含当前平台快捷键，默认与同组工具样式一致。

#### Scenario: Identify current conversation with constrained width
- **WHEN** 用户在独立 Chat、320px 并排 Chat 或 360px 视口打开长标题会话
- **THEN** 会话名可辨并可查全名，收件人、适用回复状态与右侧工具不互相遮挡，页面不横向溢出

#### Scenario: Invoke a compact action
- **WHEN** 用户在任一支持语言下用键盘聚焦或鼠标悬停会话入口或图标按钮
- **THEN** 有本地化提示与可访问名称，聚焦样式可见，并可用键盘触发对应操作；会话切换和 Split 不混用

#### Scenario: New Main uses the normal header action appearance
- **WHEN** 用户在 Main 或 Task 的独立、并排或窄屏 Chat 中查看未交互且可用的新建 Main 按钮
- **THEN** 该按钮与同组普通图标按钮具有一致的图标颜色、透明背景和容器样式，保留原图形、尺寸和右侧工具区位置
- **AND** 悬停时显示同组按钮的反馈，移开且未聚焦时恢复默认样式，键盘焦点和请求期间的禁用状态仍有效

### Requirement: Main Chat exposes the current session's memory records

Main Chat SHALL 在会话顶栏提供独立的纯图标「会话记忆」入口，按需打开当前项目、当前 Main 会话的只读记录。视图 SHALL 区分自动加载、主动读取及索引可见，展示当时的标题、类型、范围、版本和时间，仅对送达的正文提供折叠快照。固定文案、提示及可访问名称提供简中与英文，条目原文保持不变。

#### Scenario: Inspect a session without affecting the conversation
- **WHEN** 用户在独立或并排 Main Chat 中用键盘或指针打开记录，再按 Escape 或关闭
- **THEN** 仅在打开后读取所属会话的资料，关闭回到入口，保留草稿、收件人、消息和阅读位置，不产生消息、提案、任务或模型请求
- **AND** 320px 并排列和 360px 窗口下会话身份、会话记忆和新建 Main 等操作互不遮挡，图标有可见焦点和悬停、聚焦提示

#### Scenario: Switch targets during a query
- **WHEN** 用户从 Main A 切换至其他项目、Main B 或 Task Chat，A 的查询随后才返回
- **THEN** 新目标不显示 A 的记录或错误，Task Chat 不出现 Main 会话记忆入口

## ADDED Requirements

### Requirement: Chat session picker adapts to the available layout

宽屏独立 Chat SHALL 在主导航旁默认展开可收起的会话栏，列表和聊天共存、独立滚动，选中后列表不关闭。Split 与窄屏独立 Chat SHALL 通过同一入口在 Chat 内临时显示列表并保留当前会话顶栏，选中后回到聊天；返回或 Escape 不换会话。关闭列表及紧凑模式选中后 SHALL 回焦会话选择入口，新建 Main 仍回焦输入区。Split 不新增列，不改变调宽、右侧工作区或窄屏回退；交付验收页的绑定聊天 MUST NOT 获得会话切换入口。

#### Scenario: Switch several times in standalone Chat
- **WHEN** 用户在宽屏打开独立 Chat 并连续选择不同会话
- **THEN** 左侧列表与当前聊天同时可见，选中标记、顶栏、正文和输入随会话更新；列表不收起，键盘可以留在列表继续选择
- **AND** 用户可以主动收起并通过同一入口重开

#### Scenario: Choose or return within split Chat
- **WHEN** 用户在 320px 左侧并排栏打开列表，选择另一会话或按返回或 Escape
- **THEN** 列表只占左侧 Chat 正文和输入空间，顶栏仍可见；选中才换会话，随后或主动返回时收起列表并回焦入口
- **AND** 并排宽度、右侧视图、筛选和滚动不变；窗口不足时仍按既有 Split 规则回退

#### Scenario: Return to chat on a narrow screen
- **WHEN** 用户在窄屏独立 Chat 通过标题打开列表并选中会话
- **THEN** 不并排挤压阅读区，选中即返回该会话正文，入口和输入仍可访问
