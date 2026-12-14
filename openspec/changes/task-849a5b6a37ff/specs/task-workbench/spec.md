# Spec Delta

## MODIFIED Requirements

### Requirement: Opening a message leads to its exact source in Main Chat

点消息行或点击系统 Notify SHALL 按所属 Main 会话及消息身份打开并聚焦原消息或卡片。历史异步加载、首屏定位及实时回复跟随 MUST NOT 把这次定位直接覆盖为最新消息。跳转 SHALL 保留会话草稿及待发送附件；回答、审阅、确认或拒绝仍走原卡片流程。无法读取目标或确认目标不存在时 SHALL 就地说明，不以其他会话或最新消息代替。两个入口 SHALL 使用同样的聚焦边框，仅在上述跳转成功且原消息自身保持本次焦点期间显示，不形成常驻选中态。普通阅读、点击或拖选消息 MUST NOT 触发整条消息的聚焦提示。

#### Scenario: Open an old card in another conversation
- **WHEN** 会话 B 正在编辑，用户从面板或 Notify 选择会话 A 一条远早于最新消息的卡片
- **THEN** 聚焦且显示 A 的对应消息，读取或新回复不会立刻抢走位置；A 和 B 各自的草稿与待发送附件保持原归属
- **AND** 若卡片已处理，仍可回查原记录，但不能再次提交；若仍待处理，用户在原卡片按既有流程操作

#### Scenario: The source cannot be opened
- **WHEN** 消息条目已显示或 Notify 已发出，而原会话或原消息无法读取、已经不存在或不再匹配
- **THEN** 用户在消息条目附近或 Notify 对应的工作台位置得到明确反馈，仍能继续原工作，不误跳到同会话最新消息或无关会话

#### Scenario: The source is visually identifiable after navigation
- **WHEN** 用户从顶栏「消息」或系统 Notify 打开普通文本消息或嵌有卡片的消息，原消息获得焦点
- **THEN** 仅该消息外周显示 2px 灰蓝色圆角边框，不添加底色、左侧短线或第二层焦点框；内嵌的范围卡等保留白底，相邻消息不受影响
- **AND** 样式切换没有动效或布局位移；系统强制颜色时仍能辨认焦点落点

#### Scenario: Focus moves from the source to another control
- **WHEN** 焦点离开原消息自身，例如按 Tab 移到卡片按钮或点击输入框
- **THEN** 消息聚焦边框立即消失；通过键盘聚焦的按钮仍显示自身焦点提示，可以按原有流程操作
- **AND** 再直接点击同一条消息不会恢复边框，从消息条目或系统通知重新跳转时才会再显示

#### Scenario: Ordinary reading does not select a message
- **WHEN** 用户正常进入 Main Chat、切换会话、仅打开消息面板，或在聊天中点击或拖选用户消息及 Main 回复的正文
- **THEN** 不触发整条聊天消息的聚焦边框、额外底色或短线；原有气泡背景、文本选择与复制及卡片交互保持正常
