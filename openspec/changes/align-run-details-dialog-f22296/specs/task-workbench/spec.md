# Spec Delta

## ADDED Requirements

### Requirement: Run details align the shared dialog header with all three panels

「运行详情」SHALL 采用工作台通用 Dialog 的单行标题栏和纯图标关闭按钮。任务说明置于顶栏下；标题、说明、页签组和三个页签的主内容沿同一左边缘起排。各页 SHALL 使用一致的文字层级、间距和分隔线，区分分区标题、字段标签、值和说明。

#### Scenario: Compare the header and switch panels
- **WHEN** 用户从时长旁打开运行详情，在视口充足的桌面依次切换「Token 用量」「执行与交付」「使用的资料」并滚读正文
- **THEN** 弹窗保持 1000 × 486 CSS px，顶栏为 36px 白底单行、无底线，左右内距各 12px；标题居左，右侧关闭按钮的尺寸、图标、悬停和键盘焦点反馈与通用 Dialog 一致，滚动时仍可用
- **AND** 切页后主内容起点不偏移；任务合计和逐成员用量仍在左右两侧直接对照，资料仍可按需读取和展开

#### Scenario: Read on a narrow viewport and return
- **WHEN** 用户在 360px 或 390px 宽的视口用简中或英文界面查看任一页签，使用键盘切页，再点关闭或按 Escape
- **THEN** 弹窗两侧各留至少 16px，标题、说明、页签组及正文的左内距均为 12px，页签可换行且可操作，页面、弹窗和正文无横向溢出
- **AND** 只关闭运行详情并回焦实际入口，原详情的阅读位置、成员列表位置、日志筛选与展开状态保留

### Requirement: Member execution details group related measurements for compact reading

「执行与交付」中的单次执行详情 SHALL 以团队页一致的头像和可读状态标识成员，保留名称、执行 ID 和时长。桌面上 SHALL 分组横排模型与上下文、累计用量、当前与最近活动，再呈现公开分工；模型名使用宽列。空间不足时 SHALL 按组重排，长值可完整换行，不靠缩小正文、裁切字段或隐藏内容实现紧凑布局。

#### Scenario: Read a completed member's assignment without scrolling
- **WHEN** 用户从团队成员行进入一次已完成的执行，在 1000 × 486 CSS px 弹窗以默认缩放查看单行任务说明、单行成员名、模型名 `pidone-MC-e692ff29e4f2/gpt-6.2-sol`、无当前操作及各一行的交付目标与公开分工
- **THEN** 弹窗按执行 ID 打开该成员，完整模型名显示在一行；无需滚动即可读到交付目标和公开分工的第一行正文，而不只是分区标题或版本号
- **AND** 上下文占用和累计消耗各自可辨，Token 缩写保留悬停及可访问精确值，零值与缺失值维持原意

#### Scenario: Inspect a running execution with long values
- **WHEN** 用户在窄屏查看执行中的成员，模型名、当前活动或公开分工超出可用列宽
- **THEN** 状态、时长、各组字段与值不重叠，压力仍有文字说明，模型名、活动说明和完整分工可在原弹窗内纵向读完
- **AND** 成员的公开记录、实际结果及原有操作仍可到达；进入详情不会将任务级用量查询或资料读取提前
