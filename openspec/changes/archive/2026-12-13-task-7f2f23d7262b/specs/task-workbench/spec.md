# Spec Delta

## MODIFIED Requirements

### Requirement: Opening a message leads to its exact source in Main Chat

点消息行或点击系统 Notify SHALL 按所属 Main 会话及消息身份打开并聚焦原消息或卡片。历史异步加载、首屏定位及实时回复跟随 MUST NOT 把这次定位直接覆盖为最新消息。跳转 SHALL 保留会话草稿及待发送附件；回答、审阅、确认或拒绝仍走原卡片流程。无法读取目标或确认目标不存在时 SHALL 就地说明，不以其他会话或最新消息代替。两个入口 SHALL 使用同样的落点提示，仅在原消息自身拥有焦点时显示，不形成常驻选中态。

#### Scenario: Open an old card in another conversation
- **WHEN** 会话 B 正在编辑，用户从面板或 Notify 选择会话 A 一条远早于最新消息的卡片
- **THEN** 聚焦且显示 A 的对应消息，读取或新回复不会立刻抢走位置；A 和 B 各自的草稿与待发送附件保持原归属
- **AND** 若卡片已处理，仍可回查原记录，但不能再次提交；若仍待处理，用户在原卡片按既有流程操作

#### Scenario: The source cannot be opened
- **WHEN** 消息条目已显示或 Notify 已发出，而原会话或原消息无法读取、已经不存在或不再匹配
- **THEN** 用户在消息条目附近或 Notify 对应的工作台位置得到明确反馈，仍能继续原工作，不误跳到同会话最新消息或无关会话

#### Scenario: The source is visually identifiable after navigation
- **WHEN** 用户从顶栏「消息」或系统 Notify 打开普通文本消息或嵌有卡片的消息，原消息获得焦点
- **THEN** 仅该消息显示浅灰蓝圆角底和左侧短灰蓝标记，而非亮紫直角框；内嵌的范围卡等保留白底，相邻消息不受影响
- **AND** 样式切换没有动效或布局位移；系统强制颜色时仍能辨认焦点落点

#### Scenario: Focus moves from the source to another control
- **WHEN** 焦点离开原消息自身，例如按 Tab 移到卡片按钮
- **THEN** 消息落点提示消失；通过键盘聚焦的按钮仍显示自身焦点提示，可以按原有流程操作
