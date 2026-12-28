# Spec Delta

## MODIFIED Requirements

### Requirement: Execution log entries identify their actual agent

「团队」中的每条日志 SHALL 常显实际执行者的像素头像和名称、发生时间、可读的公开摘要，并随公开输出更新，不等调用结束。已确认执行者的头像与成员条和首页使用同一执行身份；Runtime 使用系统图标，未知身份使用中性占位。分类、完整公开命令、长输出、模型和执行 ID SHALL 在同一详情的阅读区按需显示。新输出不会自行打开或切换所读记录。日志行的悬停反馈 SHALL 不遮挡其他记录、不改变行尺寸或阅读选择；阅读器 SHALL 区分事件标题与原始命令。

当前阅读行 SHALL 用整行浅灰蓝圆角底色和略深的执行者名称、行尾箭头表示，不使用左侧竖线。底色 SHALL 包含摘要与输出并在内容两侧留白，保留错误提示与正文的区别。选中、悬停和键盘焦点 SHALL 可分别辨认。

#### Scenario: Multiple agents perform different actions
- **WHEN** TaskLead 委派工作，命名为 Frontend Developer 的 Worker 读取文件，另一个 Worker 执行测试
- **THEN** 各条日志分别显示实际执行者的头像、名称、时间和相应动作的公开摘要；打开正文后可辨认消息类型

#### Scenario: Runtime performs a system action
- **WHEN** Runtime 自身建立工作区或记录 Task 状态变化
- **THEN** 该日志显示 `Runtime` 及系统图标，不伪装成某个 Worker

#### Scenario: Existing history cannot identify its actor
- **WHEN** 一条历史执行日志缺少可确认的 Agent 身份
- **THEN** 界面显示中性占位和未知执行者说明，不关联猜测的成员头像或名称

#### Scenario: Execution details remain collapsed while output arrives
- **WHEN** 用户进入团队页，运行中的调用持续产生公开输出
- **THEN** 日志列表保持摘要，头像、名称、时间、动作和最新公开摘要仍可见并更新，不自动铺满长输出

#### Scenario: The user expands a log entry
- **WHEN** 用户主动打开某条日志的执行详情
- **THEN** 可读取该条可用的完整公开命令、输出、模型及执行 ID；更新其他日志不改变当前条目，私有推理和服务端认证字段仍不可见

#### Scenario: Hover or focus on an execution log row
- **WHEN** 用户指针悬停在长或短日志行，或用键盘聚焦该行
- **THEN** 行仍可辨认、可激活并保留可访问名称，聚焦时立即显示清晰焦点；未选中行悬停底色比选中行更淡，悬停当前或相邻行不覆盖当前项的选中反馈
- **AND** 不出现重复长文本浮层，不改变行尺寸、位置或阅读选择；启用减少动态效果时无需等待悬停过渡

#### Scenario: A long public command opens in the shared reader
- **WHEN** 用户打开含长公开命令的记录，或用上一条／下一条切换到该记录
- **THEN** 事件标题简短并本地化，不用完整命令作标题；原始命令在阅读器仅出现于独立等宽命令区，输出与说明、消息正文按区块区分
- **AND** 身份、时间、状态及适用的模型和执行 ID 仍可读取；长文本在桌面及窄屏不横向撑宽，可用原始内容及现有异常长提示不因排版改变而丢失

#### Scenario: Navigate between entries and return to the list
- **WHEN** 用户打开一条日志，在筛选范围内通过上一条或下一条切换，再返回列表
- **THEN** 列表可见时，只有与当前阅读记录对应的行显示选中反馈；原入口仍可用时，返回焦点回到原入口，焦点不冒充阅读选择
- **AND** 着色变化本身不改变文字位置、换行、行高、热区、筛选或滚动锚点，窄屏仍可按原路径返回

### Requirement: Agent questions use one inline chat interaction

Main 与 Task Chat SHALL 在发起 Agent 的消息内使用同一种内嵌交互框承载提问，显示明确的问题和必要说明。文字回答 SHALL 使用同一种支持短文本与多行编辑的文字区域；单选 SHALL 使用单选控件，多选 SHALL 使用复选控件，两者 SHALL 允许补充或直接输入文字回答。单选、多选选项 MUST NOT 因为被推荐而默认提交或默认选中。确认/拒绝及操作按钮 SHALL 使用明确动作名称。

控件 SHALL 位于原聊天上下文，支持独立和并排布局；用户无需打开新页面或弹窗填写答案。界面 SHALL 沿用已确认原型中的清楚文字层级、连续选项列表和选中反馈，正式视图 MUST NOT 包含原型场景切换、演示数据及演示状态控制。

已选项 SHALL 使用覆盖控件、标题和说明的整行浅灰蓝圆角底色，轻强调标题，保留单选圆点或复选勾选，不使用左侧竖线。未选项悬停 SHALL 比选中更淡，键盘焦点 SHALL 独立可见。

#### Scenario: Read and answer a question in either Agent conversation
- **WHEN** Main 或 TaskLead 在自己的会话中提出单选问题
- **THEN** 用户在该 Agent 消息内读到问题、可选项及文字回答入口
- **AND** 推荐项有明确提示，但用户没有操作时保持未选中

#### Scenario: Enter short or multiline text
- **WHEN** 用户回答文字问题，输入短句或多行描述
- **THEN** 同一个文字区域保留完整输入和换行，用户无需切换控件类型

#### Scenario: Operate without leaving the conversation
- **WHEN** 用户在独立或并排 Chat 回答问题
- **THEN** 问题和控件均留在聊天消息中，既有会话切换和底部聊天输入保持可用

#### Scenario: Change a single choice or toggle adjacent checkboxes
- **WHEN** 用户改选一个单选项，或勾选两个相邻的多选项后取消其中一个
- **THEN** 整行底色立即与当前圆点或勾选一致；改选后仅新单选项保留选中底色，取消一项不清除另一项，以上操作均不自动发送答案
- **AND** 悬停相邻项或仅移动键盘焦点不改变选择；选中、悬停和聚焦不改变文字位置、换行、行高、热区或阅读位置，触控和键盘操作无需等待悬停，减少动态效果时取消过渡
