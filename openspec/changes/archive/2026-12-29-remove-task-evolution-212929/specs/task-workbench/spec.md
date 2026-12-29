# Spec Delta

## REMOVED Requirements

### Requirement: Evolution represents actual related deliveries
**Reason**: 用户以看板查看并行任务，不再需要跨任务版本关系图。
**Migration**: 使用原任务详情和验收记录核对成果；保留任务关联、原交付、Git 历史与正式交付判定，不另设画图入口。

### Requirement: Evolution speaks in tasks updates and outcomes
**Reason**: 任务演进画布与图例不再提供。
**Migration**: 删除图专属文案和可访问名称，其他页面继续保留任务标题、公开日志、真实证据原文及双语产品文案。

### Requirement: Evolution opens the existing board task details directly
**Reason**: 独立图上不再有任务标牌。
**Migration**: 从看板任务卡等既有入口查看同一任务的详情，保留键盘操作和回焦。

### Requirement: Evolution provides a canvas without update detail surfaces
**Reason**: 不再显示任务分出、汇回画布。
**Migration**: 看板维持现状，不添加新视图、子菜单、替代图或监控面板。

### Requirement: Evolution remains usable with absent or changing history
**Reason**: 演进历史及其加载、缺失和刷新状态随画布一起移除。
**Migration**: 下线只读历史接口，不保留空响应替代；任务状态、详情和日志仍按原有来源展示。

### Requirement: Evolution canvas navigation works across supported viewports
**Reason**: 专用取景、平移和缩放不再适用。
**Migration**: 旧并排布局改为 Chat 与任务看板并排；窄屏暂时仅展示看板。其他阅读器缩放不变。

### Requirement: 演进图区分执行状态和公开输出
**Reason**: 演进连线、动画和标牌输出已无展示对象。
**Migration**: 停用画布专属输出。继续通过原有看板查看 Worker 反馈和任务动态，在团队页核对公开日志和连接状态。

### Requirement: Evolution lays out relationships at readable local scale
**Reason**: 不再进行演进图轨道和标牌排布。
**Migration**: 不把排布算法移到看板；并行工作按既有任务状态与实际成员呈现。

## MODIFIED Requirements

### Requirement: Reference-based workbench reflects real objects

Web UI SHALL 采用用户确认的 A 紧凑看板/Card、H2 Header 与最终 D1 一体输入框，提供独立或按需并排的 Chat 与项目文件、Session 列表、四列 Task 看板、任务详情与记忆库。工作台 MUST NOT 提供独立或隐藏的任务演进图、替代监控页或演进历史读取。项目服务 MUST NOT 再提供演进专用历史接口或专用输出推送。Layer 和 Scope SHALL 作为内部组织结构，不为其增加管理页面。界面 MUST 使用真实服务端记录，不将原型演示任务、假进度或假日志作为真实执行数据。

#### Scenario: Open an unused workbench
- **WHEN** 用户进入已打开且尚未创建任何 Task 的项目
- **THEN** 看板展示真实空状态，用户通过 Main Chat 开始讨论和确认目标，而不是看到原型预置的运行任务

#### Scenario: Observe parallel work without a graph
- **WHEN** 当前项目有多个正在实施的任务，各自的活跃 Worker 产生新的公开输出
- **THEN** 看板按原规则显示活跃人数、头像和对应任务的动态，打开各任务的团队页能核对其成员和公开日志，不混用任务、执行或历史证据
- **AND** 断线时活跃数不可确认显示「—」，团队页提示断线并保留上次记录；重连后恢复真实状态并能接收后续动态

#### Scenario: Dedicated graph data is retired
- **WHEN** 打开工作台、切换视图、接收任务变化或重连
- **THEN** 工作台不请求演进历史，项目实时事件不再发送 `worker-output`，现有 `active-workers` 和任务变更事件继续工作
- **AND** 对有效项目直接请求原 `GET /api/projects/<ProjectID>/evolution` 按不存在的 API 处理，不返回版本图数据

#### Scenario: Iterations do not replace verified deliveries
- **WHEN** 用户查看已交付任务及其关联后续任务
- **THEN** 原交付记录和证据仍可查询，后续任务按自身真实状态显示，单有合入记录不能视为完成正式交付验证

### Requirement: Deferred log rendering preserves available content and interaction

用户 SHALL 能在同一详情中读取当前数据窗口内全部可用公开记录，按执行身份或 Runtime 筛选并打开完整内容；可在筛选结果中切换到相邻记录。顺序、计数、时间、归属和公开边界 SHALL 保留。视口外或暂时隐藏不清除仍在数据窗口内的阅读选择。跟随只移动日志区，且遵守底部跟随规则；历史正文的阅读位置不被新输出抢占。

#### Scenario: Read earlier records from the current window
- **WHEN** 用户滚到较早记录并打开正文
- **THEN** 可完整阅读该条可用的公开命令、消息、输出及归属，可在同一阅读区切换上一条或下一条筛选结果，无须分页或新窗口；计数不因渲染范围缩减

#### Scenario: An expanded record leaves and returns to the viewport
- **WHEN** 用户打开一条记录的正文，列表滚离该行或用户切到任务页再返回，且记录仍在数据窗口内
- **THEN** 保留仍可用的阅读选择、成员筛选及对应列表滚动位置，列表行不重叠；关闭正文时焦点回到原日志入口，不再可用时回到同一日志区域的可用控件

#### Scenario: New public output follows the latest record
- **WHEN** 用户首次进团队、改变筛选、主动跳到最新，或列表在底部时收到匹配输出
- **THEN** 最新匹配记录在列表可见；上翻后的列表及已打开的历史正文不被新输出拉到底部

#### Scenario: Filter and switch tasks without mixing content
- **WHEN** 用户筛选后关闭详情并打开同一或另一个任务
- **THEN** 筛选及数量依据当前任务的数据窗口，重新查看使用默认筛选且不打开单条正文，未知归属不被补猜

#### Scenario: Read and operate the log with the keyboard
- **WHEN** 用户聚焦日志区域并以键盘滚到较早记录、聚焦或打开执行详情
- **THEN** 不仅因按需呈现而丢失焦点；在正文按 Escape 先返回列表，再按原规则离开任务详情

#### Scenario: Preserve the shared detail context on constrained viewports
- **WHEN** 用户在桌面或 360px 窄屏查看团队、改变可用空间或打开再关闭「运行详情」
- **THEN** 记录不重叠、不撑宽，保留筛选、阅读选择和滚动位置；从看板打开详情再关闭仍返回看板原位置和可用入口焦点

### Requirement: Home task cards use compact equal-column presentation

看板 SHALL 从左到右展示待开始、进行中、待审核、已完成四个等宽列，正式完成、待审优先，其余依首次实际开工归列，沿用 A 的紧凑间距。卡片 SHALL 保留完整可换行的任务标题、右上角复制完整 Task ID 的纯图标按钮、明确状态和阶段。待审以摘要、证据数及送审时间代替动态日志和成员进度区，其他卡片保留独立单行执行日志、最多三个真实 Worker 头像及额外人数、真实检查项数量和有依据的进度；有标签时 SHALL 按用户选定的标签布局 A，在标题下方、执行元信息上方增加独立标签行。标题 SHALL 保持主视觉。四列新旧任务卡片 MUST NOT 展示 Task ID 字段的完整值、缩写或尾码，也不得为其保留占位。状态行 SHALL 紧接标签行，无标签时紧接标题，保留原有耗时展示。日志下面的成员与检查项区域 SHALL 避免重复占行。卡片及其键盘入口 SHALL 继续打开同一任务详情；除上述待审卡摘要替代外，压缩布局 MUST NOT 删除日志、成员身份/模型/Thinking 提示或检查项数据，也不得通过全局缩小文字制造密度。

#### Scenario: Inspect long titles and real execution metadata
- **WHEN** 看板同时存在长标题、暂停/失败任务、多个 Worker 及长公开输出
- **THEN** 标题可换行，状态明确，日志保持单行，成员与检查项仍来自各自真实任务
- **AND** 长输出不会持续增加卡片高度，复制 ID 不误打开详情，卡片点击和键盘激活仍进入对应详情

#### Scenario: Scan empty or constrained columns
- **WHEN** 某一列没有任务，或左侧 Chat 占用空间后任务区不足以同时容纳四列
- **THEN** 空列展示简短真实提示，四列仍保持相同宽度规则，必要时只在看板内部横向滚动
- **AND** 任务工具、Chat 与页面本身不会因列宽或日志长度而横向溢出

#### Scenario: Planning is visible before implementation
- **WHEN** 用户从有效提案创建 Task，仍在准备、读取计划、判断策略或等待实际开工
- **THEN** Card 位于「待开始」，创建后即显示实际的 TODO 数量，阶段反映已就绪计划及真实启动进度
- **AND** 用户可以查看日志并暂停活动任务；首次实施准入被拒或首次初始化失败时仍归「待开始」并显示实际原因

#### Scenario: Starting implementation moves the same card
- **WHEN** Single 的 TaskLead 开始获准的首个实施动作，或 Multi 的首个实施 Worker 完成初始化并真正开始执行所属分工
- **THEN** 同一 Card 进入「进行中」，看板列计数随之更新，刷新及正常重启后能恢复该归列
- **AND** 后续执行者结束或任务暂停、失败时保留已开工事实并显示真实状态

#### Scenario: Revising the goal of a started task
- **WHEN** 已开工的同一 Task 因已确认的新目标暂停旧执行，TaskLead 在同一 change 修订计划
- **THEN** Card 留在「进行中」，显示「正在更新计划」或更具体的故障、停止原因；新目标校验成功后按新计划继续

#### Scenario: Route a submitted candidate
- **WHEN** 人工模式提交、补证、退改、再次送审及获批
- **THEN** 同一任务在待审核期间以静态送审摘要呈现，补证同版更新数量，退改和批准回到进行中，新提交重新待审核；自动路径跳过待审核
- **AND** 搜索、标签、已完成最近五条及展开规则保持，等待不算活跃执行，时长停止增长，点击待审核卡默认打开对应验收页

#### Scenario: Completed checklist awaits verified delivery
- **WHEN** 所有 TODO 已勾选但正式交付仍在验证
- **THEN** Card 留在「进行中」并显示实际进度；正式交付完成后进入「已完成」并关联已验证成果

#### Scenario: Follow a TaskLead implementing alone
- **WHEN** 用户在看板和任务详情查看正在实施的 Single 任务
- **THEN** 两处沿用同一已开工事实、任务状态和累计运行时长，成员列表保留真实 TaskLead，不出现虚构的 Worker、头像、工作量或并发数
- **AND** 用户可在原入口查看执行证据或暂停任务

#### Scenario: Read a semantic ID in a narrow column
- **WHEN** 用户在桌面或窄列查看带长标题、多个标签和语义化 ID 的任务，以及无标签的历史任务
- **THEN** 两张卡都不显示任务标识值或空行，状态分别紧接标签和标题，复制操作、状态和既有执行信息不被挤出或遮挡
- **AND** 需要核对标识时，用户打开详情即可读到完整 Task ID，长值可换行

#### Scenario: Find and copy a task by its ID without displaying it on the card
- **WHEN** 用户在看板搜索框输入仅匹配某任务 ID 的片段，再点击结果卡片右上角的复制图标
- **THEN** 搜索命中正确任务，卡片仍不显示 ID 字段，复制的内容是该任务完整原值，且没有打开详情
- **AND** 用户主动打开该任务详情后，仍能查看和复制同一完整 Task ID

### Requirement: Exact tag filters compose with ordinary task search

用户 SHALL 能通过点击卡片标签对当前看板应用一个完整名称匹配、不区分大小写的标签筛选。点击不同标签 SHALL 替换当前精确标签，点击同一已选标签 SHALL 取消该条件；标签操作 MUST NOT 触发卡片详情。当前精确标签 SHALL 在搜索附近可见，并提供单独移除入口。文字搜索在标题、ID、全部标签之间取任一匹配，文字条件与精确标签条件 SHALL 取交集。清空文字 SHALL 保留精确标签，移除标签 SHALL 保留文字；清除全部 SHALL 重置两者。筛选 SHALL 仅影响当前看板，不发送消息、修改任务或筛选其他会话，并在页面刷新后重置。

筛选时 SHALL 展示结果数量与总量，各列数量按可见任务计算，原全部／执行中／已完成统计保留当前项目未删除任务总量的含义，不把回收站任务计入正常统计。零结果 SHALL 明确说明没有符合条件的任务并允许清除条件，不误用“尚未创建任务”的引导。

#### Scenario: Filter one exact tag without matching a longer name
- **WHEN** 项目有标签 `修复` 和 `修复计划`，用户点击 `修复`
- **THEN** 只展示包含完整标签 `修复` 的 Task，`修复计划` 不因前缀相同而命中，任务详情未打开

#### Scenario: Combine and independently clear conditions
- **WHEN** 用户选择精确标签 `修复` 并输入文字 `聊天`，随后只移除标签条件
- **THEN** 先展示同时满足两项条件的任务，移除标签后继续按 `聊天` 搜索
- **AND** 再次选择标签后只清空文字，仍按该精确标签筛选；清除全部恢复全部任务

#### Scenario: Recover from a zero-result query
- **WHEN** 输入文字与精确标签的交集为空
- **THEN** 界面显示零结果及当前条件，各列数量为零，清除条件后能返回相应任务
- **AND** 未删除任务的项目总量统计不被误标为零，也不要求新建 Task 来退出空结果

#### Scenario: Use labels with a keyboard on narrow screens
- **WHEN** 用户在 360px 窄屏通过搜索入口、标签按钮、展开入口或筛选移除入口操作
- **THEN** 操作均有明确可访问名称和可见焦点，Enter／Space 操作标签不会误开任务详情
- **AND** 清除导致当前控件消失时，焦点回到就近可用的搜索或筛选入口

### Requirement: Task monitoring opens only from the final task detail entry

TaskDetails SHALL 仅在共用任务详情顶部累计运行时长旁提供一个任务级「运行详情」入口，任务页、团队页和各自阅读态均可用，不在日志栏重复或另设主页签。初次进入、重开详情或切换任务时 SHALL 默认关闭，明确触发后才加载和显示当前任务的现有 Dialog。团队可见时允许轻量执行摘要和 Worker 主体定向打开同一 Dialog，其他页面 MUST NOT 常驻用量或资料摘要；查看 MUST NOT 创建会话或触发工程执行。

#### Scenario: Open the unchanged board and existing task detail
- **WHEN** 用户从看板打开详情，在任务与团队页之间切换或阅读正文
- **THEN** 主页不新增用量展示，顶部唯一任务级入口无需滚到日志末尾或返回列表；未打开前只允许可见团队的轻量摘要
- **AND** 时长为「尚未开始」或「未记录」时同样可用，保留时长本身的含义和显示

#### Scenario: Inspect another task or reopen the detail
- **WHEN** 用户关闭监视器和详情，随后打开同一或另一个 Task
- **THEN** 监视器保持关闭，明确触发后只查询并展示当前 Task，不遗留另一任务的数据或窗口阅读状态

### Requirement: Workbench localizes product-owned presentation without changing content
The workbench SHALL render product-owned copy and accessible names in the active language, use locale-aware date, time, and number formats, and update the document language. Language changes SHALL preserve working state, execution, and source content.

#### Scenario: Localized workbench surfaces
- **WHEN** users view the board, detail, monitor, chat, product controls, settings, or browser notifications
- **THEN** fixed product labels, statuses, instructions, empty states, errors, and tooltips use the active language, while known operation errors preserve available raw diagnostics and do not guess translations of third-party feedback

#### Scenario: Switching during active work
- **WHEN** a user changes language while working
- **THEN** the current view and conversation, draft, pending attachments, unsaved form values, and background work survive; task names, tags, messages, Agent output, attachments and raw logs are unchanged

### Requirement: Existing workbench surfaces share presentation conventions

看板、聊天、任务详情、运行数据和设置 SHALL 共用同一灰蓝主题，使用一致的表面、边框、文字层级和焦点反馈。主按钮 SHALL 使用深灰，执行状态 SHALL 保留绿色和可读状态文字。操作图标和头像 SHALL 保持源图形比例。设置和运行数据窗口 SHALL 在视口内居中，窄屏侧边留白一致。任务详情 SHALL 继续从右侧打开。

#### Scenario: Compare normal and narrow workbench surfaces
- **WHEN** 用户在桌面和 360px 窄屏打开看板、聊天、详情和设置
- **THEN** 相同用途的控件呈现一致的颜色、边框和焦点反馈，标题与所属内容左边缘对齐
- **AND** 看板、聊天和文件树中的图标以及 Agent 头像保持原始比例

#### Scenario: Open centered dialogs from their existing entries
- **WHEN** 用户依次打开设置或任务详情里的运行数据窗口
- **THEN** 窗口居中，标题与关闭入口紧凑且可见，窄屏两侧留白一致
- **AND** 长内容可在窗体内滚动，关闭后返回原操作上下文和可用焦点入口

#### Scenario: Inspect titles across dialogs and the task drawer
- **WHEN** 用户在桌面或窄屏打开设置、运行数据、任务详情、资源弹窗或图片预览
- **THEN** 顶栏统一为 36px 单行，使用纯白背景，底部没有分隔线，标题和关闭入口分别在左右两端
- **AND** 长标题在单行省略并保留可访问全名，副标题或任务上下文在正文呈现，原有关闭方式和焦点契约继续适用

### Requirement: Workbench switches between four primary views

项目顶栏 SHALL 保留项目身份和设置。固定左栏 SHALL 仅按 Chat、任务看板、项目文件、记忆库顺序显示可用键盘与指针操作的纯图标，支持悬停、聚焦名称提示及视觉与可访问选中标记。普通进入无有效布局偏好时 SHALL 默认看板；导航 MUST NOT 重置状态或发送消息。Chat SHALL 保留会话历史、回复、选择与新建会话、草稿和附件、目标与交付卡、停止及暂停语义。

#### Scenario: Switch views and open explicit conversations
- **WHEN** 用户重复激活当前导航或在各视图往返
- **THEN** 保留会话、草稿及附件、看板筛选、文件和阅读位置；从任务详情或消息行主动打开会话、点击通知时仍到达正确的 Chat，新待确认目标本身不触发导航

#### Scenario: Enter Evolution through the workbench rail
- **WHEN** 用户在简中或英文工作台的桌面或窄屏上用指针或键盘遍历左栏，寻找旧版任务演进入口
- **THEN** 不再提供该入口，也没有占位、焦点停靠点或空白视图；只有 Chat、任务看板、项目文件、记忆库四项，均可进入对应视图，有本地化名称、提示和当前视图标记

#### Scenario: Enter Memory through the workbench rail
- **WHEN** 用户激活左栏记忆库
- **THEN** 工作区显示记忆库并标记当前入口，不发送消息或改变当前会话

### Requirement: Chat can share the work area on demand

空间足够时，Chat SHALL 明示与最近查看的看板、项目文件或记忆库并排的动作，默认目标是看板。原「Chat + 任务演进」偏好 SHALL 按「Chat + 任务看板」恢复。进入和退出 SHALL 使用不同的图标和操作提示，进入提示指明实际并排目标。并排 SHALL 使用同一个 Chat 在左，工作视图在右；三种工作视图切换不关闭 Chat，选 Chat 图标转独立 Chat；从独立 Chat 切到工作视图不自动并排，退出并排留在工作视图。桌面分隔线 SHALL 可调并使用既有宽度偏好限幅；窄屏 MUST NOT 提供并排，不因缩窄丢失工作视图或会话内容，也不引起整页横向滚动。

#### Scenario: Start, resize and leave split layout
- **WHEN** 用户从文件返回 Chat 并明确开启并排、调宽，再切看板或缩窄窗口
- **THEN** 文件先在右侧打开，切看板可保留 Chat，窄屏保留工作视图及会话内容

#### Scenario: Use the last work view alongside Chat
- **WHEN** 用户从独立 Chat 查看记忆库，返回 Chat 后明确开启并排
- **THEN** 首次跳转不自动并排，明确开启后右侧显示记忆库；切换看板、记忆库或文件仅替换右侧，退出并排留在当前工作视图

#### Scenario: Chat alongside Evolution
- **WHEN** 同一项目普通刷新时，浏览器保存的并排目标为旧版任务演进（`splitWork: "evolution"`）
- **THEN** 有足够空间时左侧为原 Chat，右侧为看板；保留有效会话、对应草稿及按现有规则限幅的宽度，最近工作视图为看板，不出现失效入口或空白区域
- **AND** 在 360px 窄屏先显示看板，空间恢复且未主动退出时回到 Chat 与看板并排，不清空其他偏好；之后按用户新选择恢复布局

#### Scenario: Restore split and its work view
- **WHEN** 在看板、项目文件或记忆库旁并排 Chat 后普通刷新
- **THEN** 同一浏览器在相同项目恢复并排及原右侧视图，使用现有宽度偏好并限幅
- **AND** 明确退出并排并停留在工作视图后，刷新默认进入看板；每个项目独立恢复布局，缺失或无效布局记录不影响其他项目或偏好，本地存储不可用不妨碍当前页切换

#### Scenario: Restore standalone Chat and its session
- **WHEN** 用户在同一项目的独立 Chat 普通刷新，包括从并排通过 Chat 导航转入独立 Chat 后
- **THEN** 桌面和窄屏均直接选中独立 Chat，无看板闪现，不恢复并排；恢复原有效 Main 或 Task 会话及该会话文字草稿
- **AND** 会话失效时沿用既有会话回退且不离开 Chat；主动离开独立 Chat 或没有有效布局记录时，刷新不自动进入 Chat

#### Scenario: Temporarily hide split Chat when space is insufficient
- **WHEN** 缩窄窗口或在窄屏刷新已记住的并排布局
- **THEN** 单栏显示原工作视图且页面不横向溢出，不清除并排偏好；空间恢复且未主动退出时重新并排

#### Scenario: Goal confirmation arrives without moving visible Chat
- **WHEN** 当前会话收到新的待确认目标
- **THEN** 可见 Chat 在原位置展示确认卡，出现、确认及拒绝均不改变并排、右侧视图或分隔线
- **AND** Chat 不可见时仍保持隐藏，包括窄屏暂不显示的并排 Chat；用户可以通过铃铛或 Notify 主动打开原卡片

#### Scenario: Task details leave split layout intact
- **WHEN** 在并排工作区打开并关闭任务详情
- **THEN** 原并排、宽度及右侧视图保持，关闭保留入口焦点返回；用户主动从详情打开会话仍沿用原行为

### Requirement: Task details reflow to available space

看板 SHALL 打开对应 Task 的共用详情。「任务 / 团队 / 验收」页签在通常详情布局中常驻，支持指针、方向键、Home 和 End。三个页签默认宽度 SHALL 为 520 CSS px，不超过视口，使用 A v2 的共用紧凑头部。打开目标全文、Change、原型或日志正文后，普通阅读抽屉可扩至 1120 CSS px，不超过视口；空间足够时来源与阅读区并排，空间不足时显示当前内容且能返回来源，文件目录按需打开。主动放大 Change 或原型阅读区时可临时覆盖普通详情。布局按实际可用空间适配，不按设备或缩放标签判断、不靠缩小字号。

#### Scenario: Switch ordinary tabs without moving the header
- **WHEN** 同一任务、内容和可用空间不变，用户在未展开阅读或对话的三个页签之间切换
- **THEN** 抽屉宽度、标题与右侧操作、页签位置及正文区域起点保持一致，验收不再单独加宽或隐藏阶段、暂停原因等任务信息
- **AND** 标题下第一行是完整可选的 Task ID、复制入口及标签，第二行是状态、阶段、累计时长和运行详情；不展示独立 Change Name 行，不为缺失项留空栏，不以多余分隔线隔开各行
- **AND** 长标题、长 ID、多标签或窄屏允许自然换行，不截断标识或遮挡操作；暂停原因、回收站状态及操作反馈按实际情况保留

#### Scenario: Open a task or change available space
- **WHEN** 用户新打开或切换 Task，或通过浏览器放大、调整窗口、并排 Chat 改变空间
- **THEN** 从待审核卡或审核提醒进入对应验收页，其他普通新开或切换默认进入任务页；仅尺寸变化不切换 Task、当前页签或所读内容，标题及退出入口仍可操作

#### Scenario: Return to the execution log tab
- **WHEN** 用户从团队切到任务再返回，或反向切换后回任务页
- **THEN** 不重新打开详情；保留任务阅读选择和位置、团队成员条位置、筛选、单条阅读选择及阅读位置；首次进入团队仍一键显示最近日志
- **AND** 仅当前页签的展开状态影响宽度；返回已展开的阅读页仍按阅读布局显示

#### Scenario: Return one step from a reader
- **WHEN** 用户通过返回或 Escape 退出任务中的目标、Change、原型或日志正文
- **THEN** 返回来源时恢复默认宽度，保留原页签、相关文件选择及阅读位置，恢复触发入口焦点；临时目录打开时先返回正文，大屏先还原普通阅读
- **AND** 不关闭整个任务或切换对话

### Requirement: Task detail actions belong to the selected task

三个页签 SHALL 在标题右侧提供本任务的 TaskLead 对话入口；任务和团队跳转原会话，验收在详情内开关原对话。仅在有已确认原型时在任务页提供其名称、版本以及原有预览和导出。三个页签使用纯文字，头部操作、资料阅读工具操作及任务级运行详情入口使用纯图标；详情操作采用纯文字或纯图标，不在同一按钮混搭（Worker 成员主体、原型与 OpenSpec Change 资料整行入口除外），保留中英双语、可访问名称、图标悬停和焦点提示、可见焦点及足够热区。原运行详情 Dialog 保留任务级控件与内容，包括「使用的资料」中的记忆来源、索引、采集状态与 Skills，允许 Worker 主体作为独立的执行阅读入口，漏斗按钮与主体分开。

任务目标 SHALL 在摘要下方提供「查看全文」文字入口。任务资料 SHALL 以左侧类型图标、对齐的名称和右侧统一箭头构成整行按钮。团队日志 SHALL 保留整行阅读入口，将箭头置于时间旁，并在阅读区头部紧凑排列返回、标题与前后导航，保留当前筛选上下文。

对话、移入回收站、关闭 SHALL 按下述场景与整个标题垂直居中。

#### Scenario: Align the title actions across shared detail views
- **WHEN** 用户从看板打开任务详情，在简中或英文的桌面与 360px、390px 窄屏下查看短标题或多行标题
- **THEN** 可用操作依次为对话、移入回收站、关闭，使用等距、等大、同热区的纯图标，常态同色且透明无框；三者中心在同一水平线上并与标题块纵向中心对齐；长标题只在左列换行，按钮不换行、不挤压，页面不横溢
- **AND** 悬停或键盘聚焦时有相应提示，键盘焦点可见，仅移入回收站操作在这两种状态下用警示色区分，移出并失焦后恢复常态
- **AND** 验收页也保留顶部对话入口；已删除任务不显示移入回收站入口，对话入口如显示则禁用；管理操作在途时仍防止重复提交

#### Scenario: Inspect or act on the selected task
- **WHEN** 用户检查 Task、预览其附件、进入对话、打开运行详情或关闭详情
- **THEN** 入口始终使用当前 Task，不复制会话消息；没有原型时不显示空原型区
- **AND** 保留已删除任务限制、任务管理行为以及关闭回到发起控件的行为

#### Scenario: Open and return from either material
- **WHEN** 用户点击未选中原型或 Change 行的图标、文字、行内空白或箭头，或聚焦后按 Enter 或空格
- **THEN** 对应资料在同一任务内打开，两类行的悬停、聚焦、选中反馈一致，只有当前资料标为选中；宽屏来源与阅读区并排，可直接切换
- **AND** 来源可见时不再显示阅读区的返回左箭头，再次激活任务中当前资料行只收起阅读区并回焦该行
- **AND** 窄屏只显示当前阅读层并提供可见的返回入口；返回或 Escape 逐层退出，临时目录打开时先返回正文，退出阅读时恢复资料滚动位置及触发行焦点

#### Scenario: Read the full goal and a filtered record
- **WHEN** 用户从摘要下方查看全文并返回，或在团队筛选成员后打开某条日志并切换相邻记录
- **THEN** 目标全文沿用原阅读区并可回到文字入口，原标题旁不再有重复的眼睛按钮；日志导航限于当前筛选，返回保留筛选和阅读位置
- **AND** 中英文桌面与 360px、390px 窄屏下，长标题不遮挡入口，操作不重叠或撑宽页面

#### Scenario: Inspect task memory independently of Skills
- **WHEN** 用户通过团队页唯一的任务级运行详情入口打开「使用的资料」
- **THEN** 本 Task 的自动加载正文和主动读取快照标出来源，索引单列且无法展开为当时正文，已有快照仍可阅读
- **AND** 记忆与 Skills 分别处理加载和失败，可单独重试，不在打开运行详情前预取，不因刷新重置展开或日志阅读位置

### Requirement: Task materials include the task's own OpenSpec change

「资料」SHALL 提供当前 Task 自身 Change 的只读入口，标明「任务工作区」或「交付归档」；不得用 Main 提案快照替代。目录和正文遵循提案 Change 的只读阅读规则。各 Task、工作区／归档和各提案 MUST 隔离文件选择与读滚状态。记录缺失或来源不可读时 SHALL 明示不可用，保留任务其他内容和返回入口。

#### Scenario: Inspect the task after creation and after delivery
- **WHEN** 用户从看板进入任务详情打开 Task 的 Change，且执行中增加了一个允许查看的证据文件
- **THEN** 只有该 Task 的对应 Change 显示该证据，Main 提案仍为发布版本
- **AND** 交付后再次打开该入口时读取实际归档，并显示归档来源；切换另一 Task 不串读

#### Scenario: Worktree, archive or selected file is unavailable
- **WHEN** 对应目录不可用，或列出后所选文件消失、受保护、过大或不支持预览
- **THEN** 受影响部分显示实际限制并允许返回该来源的已有目录或任务页，不把缺失显示成正常空目录，也不寻找其他来源的同名文件

### Requirement: Task surfaces share the task's cumulative execution time

工作台 SHALL 在看板任务卡和共用任务详情展示同一 Task 的累计执行时长。任务卡 SHALL 使用紧凑时间；详情 SHALL 常显实际时长或对应状态，在时长处按需提供「累计执行时长」及适用的计时说明或对应翻译，不为说明常驻独立一行。有记录且仍在执行时 SHALL 随时间刷新；停止计时时 SHALL 显示服务端保存的值。计时更新 MUST NOT 改变任务归列或当前阅读位置。

#### Scenario: Inspect the same active Task from either work view
- **WHEN** 同一任务开始后台准备，用户从看板打开共用详情
- **THEN** 两处指向同一 Task 的时长，统一到秒，不需要 Worker 开工才显示，并继续沿用当前状态文案与归列
- **AND** 切换入口、刷新或重连不重置时长或启动另一个累计过程

#### Scenario: Visible time follows the confirmed execution boundary
- **WHEN** Task 正在暂停、暂停、恢复后仍在排队、失败或已完成
- **THEN** 两处显示相同口径的已结算时长，不再增长；仅在 Task 实际恢复执行后接续增长
- **AND** 断线时不把推算持续当作已知执行，重连以最新服务端事实为准

#### Scenario: Timing data is absent
- **WHEN** Task 没有计时记录
- **THEN** 看板不显示时长；详情对有明确尚未开始记录的新任务显示「尚未开始」，对无计时记录的旧任务显示「未记录」或相应翻译
- **AND** 不用零时长替代缺失数据，已开始但不足一秒的记录仍可显示为零秒

#### Scenario: Read the timing explanation on demand
- **WHEN** 用户在任一任务详情页签悬停、键盘聚焦或点按时长区域
- **THEN** 可了解累计执行时长的含义、后台开始准备即计时及暂停不计的规则，历史缺失时提供对应未记录说明；查看说明不打开运行详情或推移正文

#### Scenario: Timing does not disturb reading and navigation
- **WHEN** 用户在桌面、窄屏或 Chat 并排下查看时长，或从看板卡片进入任务详情再关闭
- **THEN** 使用 A v2 的展示层次；状态及既有日志区域保留，详情入口、关闭回焦和看板滚动位置不变
- **AND** 中英文均可读，无须只靠图标辨认含义，逐秒变化不抢占焦点或打断日志阅读
- **AND** 仅数字变化不触发新的历史读取或看板重排

### Requirement: Inspect and adjust a task team from the members heading

共用任务详情「团队」页 SHALL 在回收站外任务的「成员」标题旁保留纯滑杆图标。用同一个紧凑浮层查看实际配置、调整团队、浏览和管理方案；按「同表对照」v1 共用提案团队编辑界面。MUST NOT 常驻额外摘要、叠加管理弹窗、改变提案操作或带入原型模拟栏、样例和调试功能。

#### Scenario: Inspect the saved team without changing it
- **WHEN** 用户从看板打开团队页，点成员栏入口（包括没有成员记录的任务）
- **THEN** 首先展示本任务的实际后续配置，不按方案同名推断；无绑定时分别如实展示沿用的模型和 Skills 与默认无权的 MCP；历史成员和日志不替换为新配置
- **AND** 回收站详情没有编辑入口，打开或读取不启动任务、模型或服务器

#### Scenario: Adjust one role and return without losing the selection
- **WHEN** 用户直接编辑或预选方案，在两角色列中调整模型与 Skills、增减或清空 MCP，暂时返回方案界面再打开
- **THEN** 草稿保留，能区分未应用调整；可撤销模型与 Skills 的方案切换，MCP 草稿和已保存值不变。旧任务也可在项目当前授权内首次单独配置 MCP
- **AND** 不把当前没有授权或已失效的项视为可新增权限；关闭只丢弃未应用变化，不回滚已写入的组

#### Scenario: Navigate the compact surface without moving the reader
- **WHEN** 用户在简中或英文的桌面、390px 或 360px 用指针、触屏或键盘查看、搜索、编辑和返回
- **THEN** 紧凑浮层可局部滚动、文字可辨、主操作可达、无横向溢出；返回或 Escape 逐层处理并恢复相应焦点和筛选/滚动
- **AND** 不误关任务详情、不重置成员翻页、日志筛选、展开与阅读位置

### Requirement: 工作台只对当前操作目标显示一圈贴边焦点

PiDone 自有字段由鼠标点击或触控点入时 SHALL 沿编辑边界给出轻细、持续可辨的单圈提示。键盘导航到自有控件时 SHALL 立即在实际目标显示清晰的单层 2px 焦点，不与内框、外壳或同一目标的第二圈高亮叠加。焦点转移 MUST NOT 导致控件或相邻内容跳动、被裁切或改变操作范围。选中、悬停、错误、危险操作和消息定位 SHALL 保持独立含义。

#### Scenario: 在单个字段与组合字段的工具之间移焦
- **WHEN** 用户点入搜索、普通表单、多行文本、记忆正文、行内改名或聊天编辑区，再用 Tab 或 Shift+Tab 移至清空、确认或工具按钮
- **THEN** 编辑时只有字段本身或一体式外壳提示编辑焦点，不留间隙另画外框；工具获得键盘焦点时只标出工具，外壳不再表示编辑中
- **AND** 按键、草稿、提交和取消方式不变；关闭后仍按原约定回焦，不覆盖用户后续移焦

#### Scenario: 键盘穿过多种工作台表面
- **WHEN** 用户用键盘在导航、列表、下拉框、普通和图标按钮、设置、任务详情、弹窗及阅读器的自有控件间移动，或启用系统强制颜色
- **THEN** 焦点随当前目标即时转移，强制颜色下仍能通过系统色辨认；选中项不冒充键盘焦点，错误、禁用和危险提示仍能识别
- **AND** 消息跳转仍只在原消息成功定位并保持该焦点时显示原有定位框，转到卡内控件后仅该控件有焦点提示

### Requirement: Workbench actions use a single shared visual hint

项目首页和工作台各视图、面板、抽屉及弹窗中的常规纯图标工具操作、既有按钮说明和信息补全提示 SHALL 使用和 Chat「并排」「新建 Main」一致的深色自绘提示样式及悬停、键盘规则。PiDone 自有界面 MUST NOT 通过目标、子元素或祖先触发浏览器原生悬停气泡，或同时叠加另一份提示。提示 SHALL 对应当前目标、内容及语言，保留可访问名称、必要状态、操作限制及原有信息查看途径。提示的出现和消失 MUST NOT 改变布局、拦截点按、转移焦点或改变业务行为。页面及业务标题、预览框架的无障碍名称 SHALL 保留；沙箱内的用户原型和浏览器自身界面不属于此规则的控制范围。

#### Scenario: Compare header actions in both languages
- **WHEN** 用户在简中或英文界面打开项目首页或项目内 Main Chat，依次在首页全局设置、项目顶栏消息与设置、会话记忆以及可见的并排、新建 Main 上停留或用 Tab 聚焦
- **THEN** 各入口只出现一个与其用途相符的同款提示；首页和项目齿轮名称可区分，消息提示及可访问名称反映原未读状态，新建 Main 保留平台快捷键
- **AND** 打开消息、设置或会话记忆时原提示立即消失；按原方式关闭后仍能回到对应入口，查看提示本身不修改未读状态

#### Scenario: Move between previously inconsistent controls
- **WHEN** 用户在消息面板及弹窗关闭、文件或设置搜索清词、任务资料返回与目录、读取失败重试、团队日志前后导航、Skill 卡片确认与拒绝等可用操作间移动
- **THEN** 底色不等待提示；快速经过不弹，同一目标停留满 450ms 后提示渐显 160ms，换目标从头计算。移出、激活、关闭或目标失效时立即取消原提示，不延后补弹
- **AND** 切换到键盘聚焦即显示当前提示；减少动态效果时保留指针停留门槛但取消过渡。直接点按不等待提示，不误触相邻操作，原确认与禁用条件不变

#### Scenario: Keep instructions distinct from content completion
- **WHEN** 用户查看 Chat 附件、展开或收起多行输入、普通或验收对话发送等操作说明，再查看头像、文件路径、完整时间或截断的名称
- **THEN** 操作说明保留原有附件数量与大小限制、对应展开状态以及发送和换行快捷键；不可用操作仍不可执行，已有不可用原因仍可获知
- **AND** 身份和完整内容仍可按原用途查看，信息与操作使用同款提示且不重叠；没有额外说明的明确文字按钮不因统一样式普遍增加提示

#### Scenario: Read and activate controls at constrained edges
- **WHEN** 在桌面独立视图、实际并排栏或 360px、390px 窄屏的边缘、滚动区和弹窗内查看长提示并操作按钮
- **THEN** 提示在可见范围内完整可读，不被面板裁切或遮住相邻操作；按钮位置、热区、特殊轮廓、焦点顺序和阅读位置不因提示改变
- **AND** 触屏可一次点按执行原操作，无需先唤出或消除提示，不遗留模拟悬停提示

#### Scenario: Inspect the current project before opening the switcher
- **WHEN** 用户在项目顶栏的文件夹、项目名、下拉箭头任一部分停留，或用键盘聚焦该入口
- **THEN** 三部分视作同一目标，显示唯一的深色完整路径提示，路径不可用时显示项目名；长路径可换行，入口仍有原有的操作名称
- **AND** 直接点击或键盘激活仍打开项目选择框，旧提示消失，关闭后按原方式回焦，不补弹旧提示

#### Scenario: Resolve nested information and action targets
- **WHEN** 指针从会话入口移到其头像再移回，或从活跃成员计数移到具体成员头像，再用键盘聚焦入口
- **THEN** 停在有独立说明的头像时只显示该身份；回到外层时只显示对应入口或计数说明，换目标重新计时，键盘聚焦已有控件即时显示该控件提示
- **AND** 不为静态内容增加多余的键盘停靠点，不覆盖原有会话长按、成员详情、时长说明与行内操作

#### Scenario: Keep exact values and reading paths available
- **WHEN** 用户查看项目文件、标签、附件、会话时间、任务摘要、执行日志、状态、模型或 Token 缩写等既有信息提示
- **THEN** 唯一的自绘提示保留所属对象的原值和含义，包括可换行的完整名称与路径、完整时间、身份和精确数值；切换对象后不显示上一个对象的内容
- **AND** 超长日志的提示不铺满或撑开工作台，原详情仍能按既有权限和展示边界读取完整公开原文；原本只做底色反馈的日志行不增加重复长文本气泡

#### Scenario: Render dynamic references and titled Markdown without native bubbles
- **WHEN** 用户查看刚插入或恢复的编辑器引用、PiDone 所呈现的带标题 Markdown 链接或图片
- **THEN** 原提示文字以同款提示显示，不多出原生气泡；无标题的内容不凭空添加说明
- **AND** 不改变引用和 Markdown 原文、链接去向、图片替代文本或只读与安全限制；预览外框命名保持，沙箱内的内容不受修改
