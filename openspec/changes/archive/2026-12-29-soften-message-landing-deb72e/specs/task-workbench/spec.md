# Spec Delta

## MODIFIED Requirements

### Requirement: Opening a message leads to its exact source in Main Chat

交付审核消息行及系统 Notify SHALL 按原消息绑定的任务与版本直接进入验收页。其他消息行或系统 Notify SHALL 按所属 Main 会话及消息身份打开并聚焦原消息或卡片。历史异步加载、首屏定位及实时回复跟随 MUST NOT 把这次定位直接覆盖为最新消息。跳转 SHALL 保留会话草稿及待发送附件；回答、审阅、确认或拒绝仍走原卡片流程。无法读取目标或确认目标不存在时 SHALL 就地说明，不以其他会话或最新消息代替。定位原消息时两个入口 SHALL 沿用同一套单层细边提示，仅在上述跳转成功且原消息自身保持本次焦点期间显示，不形成常驻选中态。普通阅读、点击或拖选消息 MUST NOT 触发定位提示。

#### Scenario: Open an old card in another conversation
- **WHEN** 会话 B 正在编辑，用户从面板或 Notify 选择会话 A 一条远早于最新消息的非交付审核卡片
- **THEN** 聚焦且显示 A 的对应消息，读取或新回复不会立刻抢走位置；A 和 B 各自的草稿与待发送附件保持原归属
- **AND** 若卡片已处理，仍可回查原记录，但不能再次提交；若仍待处理，用户在原卡片按既有流程操作

#### Scenario: The source cannot be opened
- **WHEN** 消息条目已显示或 Notify 已发出，而原会话或原消息无法读取、已经不存在或不再匹配
- **THEN** 用户在消息条目附近或 Notify 对应的工作台位置得到明确反馈，仍能继续原工作，不误跳到同会话最新消息或无关会话

#### Scenario: The source is visually identifiable after navigation
- **WHEN** 用户从顶栏「消息」或系统 Notify 打开问题卡、范围卡、提案、目标变更等已有卡片边界的消息，原消息获得焦点
- **THEN** 普通配色下仅将原卡片的 1px 边线加深为灰蓝色，不另画消息外框，不框住卡片上方的发送人、状态、时间或说明
- **AND** 保留卡片原有的底色和圆角，不加底色、左侧短线或第二层焦点框，相邻消息不受影响

#### Scenario: A source without a card has a single message boundary
- **WHEN** 从任一入口成功跳到纯文字提醒等没有卡片边界的原消息，原消息获得焦点
- **THEN** 普通配色下仅在整条目标消息外周显示一圈 1px 灰蓝色圆角细边，包含发送人和时间，不改变原底色、不加左侧短线或第二层焦点框，不标记相邻消息

#### Scenario: The cue stays visible without moving the content
- **WHEN** 在桌面独立 Chat、并排 Chat 或窄屏上显示或撤掉长卡片或纯文字消息的定位提示
- **THEN** 提示本身没有动效，不改变内容布局或引入横向滚动；可视区内的边线不被裁切，不与相邻消息重叠
- **AND** 系统强制颜色时仍能辨认唯一的定位边界，有卡片时不再额外框住整条消息

#### Scenario: Focus moves from the source to another control
- **WHEN** 焦点离开原消息自身，例如按 Tab 移到卡片选项或按钮，或点击输入框
- **THEN** 卡片边线立即恢复原状或文字消息的定位细边立即消失；通过键盘聚焦的控件仍显示自身焦点提示，可以按原有流程操作
- **AND** 再直接点击同一条消息不会恢复定位提示，从消息条目或系统通知重新成功跳转时才会再显示

#### Scenario: Ordinary reading does not select a message
- **WHEN** 用户正常进入 Main Chat、切换会话、仅打开消息面板，或在聊天中点击或拖选用户消息及 Main 回复的正文
- **THEN** 不加深卡片边线，不触发整条聊天消息的聚焦边框、额外底色或短线；原有气泡背景、文本选择与复制及卡片交互保持正常

### Requirement: 工作台只对当前操作目标显示一圈贴边焦点

PiDone 自有字段由鼠标点击或触控点入时 SHALL 沿编辑边界给出轻细、持续可辨的单圈提示。键盘导航到自有控件时 SHALL 立即在实际目标显示清晰的单层 2px 焦点，不与内框、外壳或同一目标的第二圈高亮叠加。焦点转移 MUST NOT 导致控件或相邻内容跳动、被裁切或改变操作范围。选中、悬停、错误、危险操作和消息定位 SHALL 保持独立含义。

#### Scenario: 在单个字段与组合字段的工具之间移焦
- **WHEN** 用户点入搜索、普通表单、多行文本、记忆正文、行内改名或聊天编辑区，再用 Tab 或 Shift+Tab 移至清空、确认或工具按钮
- **THEN** 编辑时只有字段本身或一体式外壳提示编辑焦点，不留间隙另画外框；工具获得键盘焦点时只标出工具，外壳不再表示编辑中
- **AND** 按键、草稿、提交和取消方式不变；关闭后仍按原约定回焦，不覆盖用户后续移焦

#### Scenario: 键盘穿过多种工作台表面
- **WHEN** 用户用键盘在导航、列表、下拉框、普通和图标按钮、设置、任务详情、弹窗及阅读器的自有控件间移动，或启用系统强制颜色
- **THEN** 焦点随当前目标即时转移，强制颜色下仍能通过系统色辨认；选中项不冒充键盘焦点，错误、禁用和危险提示仍能识别
- **AND** 消息跳转只在原消息成功定位并保持该焦点时按「Opening a message leads to its exact source in Main Chat」显示单层定位提示，转到卡内控件后仅该控件有焦点提示
