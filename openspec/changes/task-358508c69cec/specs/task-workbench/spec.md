# Spec Delta

## ADDED Requirements

### Requirement: Review puts the selected result beside the original TaskLead

共享任务详情的「验收」页 SHALL 采用已选 A v1。按真实交付版本显示状态、策略、提交时间、成果与用法、已知限制及未验证项，证据为主。空间足够时左侧证据与右侧可收起的原 TaskLead 对话并排；空间不足可往返。版本、返回入口和适用的决策操作保持可达。验收正文 MUST NOT 混入 Git 差异、提交历史、分支操作、增删行数、内部调度、无关日志或用量统计。

#### Scenario: Ask while inspecting a result
- **WHEN** 用户从待审卡进入验收页，阅读长文后在原 TaskLead 对话提问、请求运行或补证
- **THEN** 不离开任务详情，同一会话接收一次请求；返回保留草稿、当前版本、阅读位置和焦点；新证据原位更新数量并可定位，不切换版本
- **AND** 桌面、停靠 Chat、360px 和 390px 窄屏的简中及英文均能切换、返回和关闭，键盘可达，无页面横向溢出

#### Scenario: Inspect the material itself
- **WHEN** 用户打开包含不同类型证据的待审或已完成版本
- **THEN** 可查看标题和证明说明，放大真实截图，播放可安全播放的录屏，预览、打开或下载文件，阅读渲染文档，展开命令与测试详情，按前后标识对照材料，打开可用入口
- **AND** 无法安全内嵌的内容只提供安全读取方式；缺失、不可用、失败及尚未提交分别如实提示，不用演示内容替代

#### Scenario: Run the selected candidate
- **WHEN** 用户点击「运行此版本」或向原 TaskLead 请求运行
- **THEN** 显示受理及实际结果，只提供对应版本已核实入口或非应用打开与执行方式；停止或失败后不继续显示可用链接，可按需重试

#### Scenario: View old and automatic deliveries
- **WHEN** 用户查看自动交付、已完成或已退改版本，或从旧提醒进入历史
- **THEN** 可查对应摘要、证据、反馈与决定，清楚区分历史和当前版本，可回到当前版；历史无可执行的审核、退改或运行候选动作
- **AND** 缺少记录的旧任务仅展示可核实材料和缺失说明，不把旧版标记为用户已批准

### Requirement: Only current eligible versions expose review decisions

工作台 SHALL 在当前可决定的验收页稳定提供主操作「验收通过并合并」及次操作「要求修改」，始终标明动作针对的版本。不以通用确认、对话或已读替代决定。状态不明时不得执行决定。界面 SHALL 按真实状态展示待审、修改、合并、同步、合并后验证以及失败或完成，不能乐观宣告交付。

#### Scenario: Request changes and revisit the superseded version
- **WHEN** 用户提交非空意见或在原会话明确要求修改
- **THEN** 原卡回到进行中，意见和旧版证据可回看；新版本送审后显示新的可决定版本，不自动切换用户正在阅读的旧版去执行动作
- **AND** 空反馈不提交，提交失败保留输入，取消不改变决定

#### Scenario: Activity or a stale page blocks approval
- **WHEN** 检查或决定正在进行、连接丢失、审批不可用、版本已变或必需证据失效
- **THEN** 防止重复操作，显示具体原因及适用的重新读取、复验或重新准备途径；旧响应不能覆盖较新状态，不自动重发批准请求

#### Scenario: Show the actual outcome after approval
- **WHEN** 审批已受理，随后合并失败、同步受阻或合并后验证失败
- **THEN** 显示未合并或已合并但未完成的真实原因和后续处理方式，不进入已完成、不发布成功卡；只有最终成功才可查看正式交付

#### Scenario: A failed recheck permits feedback but not approval
- **WHEN** 同版补证过程中的最新必需检查失败，本次调用已结束，候选没有变更
- **THEN** 仍在待审核，显示实际失败和复测途径，允许要求修改而不允许批准；同版复测通过后按当前真实条件重判

### Requirement: A Main review reminder opens its submitted version

每次正式送审 SHALL 在发起 Main 展示独立的需关注卡片，含任务名、交付摘要、关键证据及「查看审核详情」入口。原卡、消息面板和系统通知的审核入口 MUST 直达同一项目、任务和交付版本的验收页，不能直接代替用户决定。

#### Scenario: Open one of multiple pending reviews
- **WHEN** 同一 Main 有两个审核提醒及一条待回答问题，用户从任一审核入口打开其中一项
- **THEN** 直接进入该版验收页，不误跳其他会话，关闭后保留来源上下文和草稿；处理该项仅移除其待办，另一审核与问题仍可用
- **AND** 已过期但存在的旧版只读；查询失败说明原因，不替换为最新可批准版本

## MODIFIED Requirements

### Requirement: Reference-based workbench reflects real objects

Web UI SHALL 采用用户确认的 A 紧凑看板/Card、H2 Header 与最终 D1 一体输入框，提供独立或按需并排的 Chat 与项目文件、Session 列表、四列 Task 看板、详情及独立任务演进入口。Layer 和 Scope SHALL 作为内部组织结构，不为其增加管理页面。界面 MUST 使用真实服务端记录，不将原型演示任务、假进度或假日志作为真实执行数据。

#### Scenario: Open an unused workbench
- **WHEN** 用户进入已打开且尚未创建任何 Task 的项目
- **THEN** 看板展示真实空状态，用户通过 Main Chat 开始讨论和确认目标，而不是看到原型预置的运行任务

### Requirement: Home task cards keep worker information current

待审核卡片以送审摘要代替执行动态，成员历史仍可从团队页读取。其他首页任务卡片中的 Workers SHALL 随所属 Task 的实际成员创建或成员信息变化自动更新，无需手动刷新页面、切换页面或先打开 Task 详情。已有头像、额外人数 `+N`、名称 / 模型提示 MUST 与详情 Worker Team 使用相同的实际成员记录；继续最多显示三个头像，其余成员以 `+N` 表示。此更新 MUST 保留既有团队历史口径，不因成员完成或暂停就把已有执行记录从团队中移除，也不得混入其他 Task 的成员。

#### Scenario: A new worker appears while only the home page is open
- **WHEN** 用户停留首页且尚未打开 Task 详情，执行中的 TaskLead 创建了新的 Worker
- **THEN** 对应任务卡片自动显示实际成员头像及名称 / 模型提示，原来的等待团队就绪提示随实际情况更新
- **AND** 当成员数超过三个时，额外人数 `+N` 自动更新，其他 Task 的卡片不受影响

#### Scenario: Worker information changes and execution ends
- **WHEN** 显示成员的卡片中已有 Worker 的实际信息更新，或执行进入完成、暂停等状态
- **THEN** 首页已有的成员信息自动与实际记录同步，随后打开详情可看到一致的成员身份和真实状态
- **AND** 完成或暂停的成员记录仍保留在团队历史中，首页人数口径与详情保持一致，不重复增加同一个成员

### Requirement: Home task cards display execution logs at their actual arrival rate

待审核卡片使用交付摘要，实际检查活动在团队页和会话中查阅。其他首页 Task 卡片 SHALL 在紧凑卡片的元信息与成员/检查项区域之间保留独立的单行执行日志，包含实际执行者的头像、名称、可读动作或最新公开输出摘要及事件发生时间。卡片 SHALL 随所属 Task 的真实公开事件到达而更新，无需打开详情或手动刷新，并在对应调用结束前显示已经产生的内容。同一动作的输出增量 SHALL 更新当前内容，新动作 SHALL 按实际发生顺序向上滚入；展示 MUST NOT 等待固定播放间隔、排队播放过时内容或循环播放旧日志。日志数量或内容长度 MUST NOT 使卡片持续增高；用户 SHALL 能从该卡片进入对应 Task 详情查看可用的完整公开记录。卡片 SHALL 沿用详情日志的正文合并与分类口径，正文归为步骤「说明」时不以「公开消息」呈现。

#### Scenario: Tool output reaches the home card before the command exits
- **WHEN** 用户只停留首页，执行中任务的一条仍在运行的命令先输出第一段内容，随后输出第二段内容
- **THEN** 所属 Task 卡片在命令退出前随两次公开输出到达而更新摘要，并保留正确的执行者和时间
- **AND** 不把内容等到调用完成后才一次性显示，也不增加固定的轮播等待时间

#### Scenario: A different agent starts the next action
- **WHEN** 执行中任务的 TaskLead 公开动作之后出现另一个 Worker 的新动作
- **THEN** 新动作在该 Task 卡片的单行位置向上滚入，头像和名称随实际执行者切换
- **AND** 其他 Task 的日志和团队信息不受影响

#### Scenario: A narration streams before the next tool call
- **WHEN** 只停留在首页时执行中任务某位执行者的正文片段陆续到达，随后本轮出现工具调用
- **THEN** 卡片单行日志随片段到达更新同一条内容，并在判定到达后以步骤「说明」呈现，不声称是公开消息
- **AND** 卡片高度、归列与其他 Task 的日志不受影响

#### Scenario: No new public output exists
- **WHEN** 执行暂时没有新公开内容，或 Task 已暂停、完成或失败
- **THEN** 卡片停留在最后可用的真实记录，不自行滚动或循环旧记录
- **AND** 尚无执行记录时显示真实空状态；之后实际到达的结束、失败或停止结果仍可如实显示

#### Scenario: Long or rapidly arriving output remains a compact preview
- **WHEN** 运行中的 Task 产生长输出或连续快速更新
- **THEN** 卡片保持单行可读摘要并跟随最新实际内容，不因等待旧动画或播放队列而落后于当前事实
- **AND** 用户进入同一 Task 详情后能读取对应的可用公开记录，不将单行截断视为删除记录

### Requirement: Latest execution logs remain visible automatically

日志 SHALL 按发生顺序排列，旧记录在上、新记录在下。首次进入团队页、更改筛选或显式跳到最新时 SHALL 定位最新匹配记录。后续匹配更新 SHALL 只在读者已在实时底部时跟随，只移动日志区；主动上翻 SHALL 优先于待执行的自动跟随。阅读旧记录时，新事件 MUST NOT 改变所读记录、视口相对位置或焦点。若正在读的记录将退出实时窗口，团队页 SHALL 临时保留一份有界的旧窗口并明确标示正在回看旧记录，后台继续实时接收。旧窗口底部 MUST NOT 被当作实时底部。

#### Scenario: Logs keep arriving in an open task
- **WHEN** 用户进入已有大量记录的团队页后继续收到公开活动
- **THEN** 首次最新记录可见；停在底部时跟随匹配更新，上翻后保持阅读位置，可主动跳到最新继续跟随
- **AND** 不匹配筛选的事件不移动日志区；不循环播放旧记录制造更新效果

#### Scenario: Scroll away while new matching entries arrive
- **WHEN** 在实时底部持续接收匹配日志时，用户用滚轮、触控或键盘主动上翻
- **THEN** 待执行的自动跟随不覆盖主动滚动；用户停止滚动后，后续更新保留同一可见记录及其相对位置，不切换正在看的正文或移动焦点
- **AND** 实时窗口仍可连续回看时，用户自行滚回实时底部即可恢复跟随

#### Scenario: An inspected record leaves the live window
- **WHEN** 用户在当前筛选中阅读较早的条目或其正文，新事件将该记录挤出实时窗口
- **THEN** 所读条目或正文继续可读，保持阅读位置与焦点；当前列表明确提示为有界的旧窗口，不把滚至该窗口末尾当成回到最新
- **AND** 用户点击「跳到最新记录」后回到同一筛选的真实最新并恢复跟随；切换筛选也退出旧窗口并定位新筛选的最新匹配记录

#### Scenario: Switch tasks or reopen the log
- **WHEN** 用户切换到另一个 Task 或关闭详情再打开
- **THEN** 从待审核卡或审核提醒打开时从对应版本验收页开始，其他入口默认从任务页开始；首次进入团队页显示所选任务的最新全队日志，与上一轮筛选、阅读位置及旧窗口隔离

### Requirement: Task details reserve visible space for logs

任务页 SHALL 使用一个竖向阅读区，团队页 SHALL 使用独立的日志阅读区。长目标、长待办、原型、成员数量或视口变化 MUST NOT 阻止在团队页直接查看日志。三个页签及关闭入口 SHALL 保持可操作，不靠缩小正文获得可见空间。

#### Scenario: A task has a long plan and an expanded team
- **WHEN** 任务有长目标、长待办和多名成员，用户从任务页切到团队页
- **THEN** 不必滚过任务内容或展开团队就能看成员和日志；成员列表限高竖滚、日志区独立竖滚，不撑宽详情

### Requirement: Typed messages and notifications preserve conversation context

聊天 SHALL 为 `completion` 和 `attention` 分别显示可读的“已完成”“需关注”标签，不仅以颜色区分。系统通知 SHALL 包含所属项目名称、Main 会话名称、消息类型和公开正文摘要。消息到达时 MUST 保留用户当前会话；用户点击通知时 SHALL 尝试使工作台回到前台，并在该消息所属项目的 Tab 按「Opening a message leads to its exact source in Main Chat」定位原消息（交付审核提醒直达对应版本验收页），保留各会话未发送草稿。通知内容 MUST 使用该消息的公开内容边界，不额外带入私有推理、模型配置或认证字段。

#### Scenario: A message arrives in another Main conversation
- **WHEN** 用户正在会话 B，发起任务的会话 A 收到 `completion` 消息
- **THEN** 通知展示所属项目、会话 A 的名称、完成类型和结果摘要，当前会话仍为 B；点击通知后定位并聚焦会话 A 的原交付消息，交付成果仍可打开，两个会话各自的草稿保留

#### Scenario: The user reads typed messages without system notification permission
- **WHEN** 用户未授权系统通知并打开包含完成及需关注消息的会话
- **THEN** 完整正文与对应文字标签可读，消息仍属于原 Main 会话

#### Scenario: Project ownership is preserved across tabs
- **WHEN** A、B 项目分别打开在不同 Tab，A 收到符合提醒条件的 Main 消息
- **THEN** 提醒来自 A 的连接并明确展示 A 项目；点击通知尝试定位 A 的对应会话和原消息或绑定的验收页，不改变 B Tab 的项目、会话或草稿
- **AND** B 的事件、历史重放和游标不会触发或抑制 A 的提醒

### Requirement: Home task cards use compact equal-column presentation

看板 SHALL 从左到右展示待开始、进行中、待审核、已完成四个等宽列，正式完成、待审优先，其余依首次实际开工归列，沿用 A 的紧凑间距。卡片 SHALL 保留完整可换行的任务标题、可复制 ID、明确状态和阶段。待审以摘要、证据数及送审时间代替动态日志和成员进度区，其他卡片保留独立单行执行日志、最多三个真实 Worker 头像及额外人数、真实检查项数量和有依据的进度；有标签时 SHALL 按用户选定的标签布局 A，在标题下方、执行元信息上方增加独立标签行。ID、状态及阶段 SHALL 合并为紧凑元信息，日志下面的成员与检查项区域 SHALL 避免重复占行。卡片及其键盘入口 SHALL 继续打开同一任务详情；除上述待审卡摘要替代外，压缩布局 MUST NOT 删除日志、成员身份/模型/Thinking 提示或检查项数据，也不得通过全局缩小文字制造密度。

#### Scenario: Inspect long titles and real execution metadata
- **WHEN** 看板同时存在长标题、暂停/失败任务、多个 Worker 及长公开输出
- **THEN** 标题可换行，状态明确，日志保持单行，成员与检查项仍来自各自真实任务
- **AND** 长输出不会持续增加卡片高度，复制 ID 不误打开详情，卡片点击和键盘激活仍进入对应详情

#### Scenario: Scan empty or constrained columns
- **WHEN** 某一列没有任务，或左侧 Chat 占用空间后任务区不足以同时容纳四列
- **THEN** 空列展示简短真实提示，四列仍保持相同宽度规则，必要时只在看板内部横向滚动
- **AND** 任务工具、Chat 与页面本身不会因列宽或日志长度而横向溢出

#### Scenario: Planning is visible before implementation
- **WHEN** 用户从有效提案创建 Task，首个实施 Worker 尚未实际开工
- **THEN** Card 位于「待开始」，创建后即显示实际的 TODO 数量，阶段反映已就绪计划及真实启动进度
- **AND** 用户可以查看日志并暂停活动任务；委派被拒或首次初始化失败时仍归「待开始」并显示实际原因

#### Scenario: Starting implementation moves the same card
- **WHEN** 首个实施 Worker 完成初始化并真正开始执行所属分工
- **THEN** 同一 Card 进入「进行中」，看板列计数随之更新，刷新及正常重启后能恢复该归列
- **AND** 后续 Worker 结束或任务暂停、失败时保留已开工事实并显示真实状态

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

### Requirement: Goal confirmation shares the question surface and preserves execution semantics

新 Task SHALL 以 Chat 内嵌提案卡进入提案详情，卡片显示目标标题及已选普通参考材料。当前有效详情 SHALL 提供实底主按钮「创建并执行」与次操作「返回聊天」，就近说明按该提案创建并自动安排执行。仅当前有效新提案在主按钮旁 SHALL 展示默认未选的「合并前需要人工验收」轻量复选项，说明两种方式均提供证据。历史详情 SHALL 收起操作底栏，在阅读区顶部标明「历史提案 · 仅供回看」。目标变更的候选确认 SHALL 使用与通用提问一致的内嵌框，保留目标标题、目标描述、验收条件、参考材料及对应确认和拒绝动作。确认或明确拒绝后，原会话 SHALL 展示相应结果。旧卡不能确认不同版本。

#### Scenario: Create a task from the unified confirmation surface
- **WHEN** 用户在当前有效提案详情点击「创建并执行」
- **THEN** 提交中显示「正在准备任务…」且不可重复提交；会话记录执行确认，准备成功后显示所创建的 Task，原卡成为已处理记录
- **AND** 该 Task 使用所审计划及选定材料并自动调度，创建失败时在当前入口显示具体原因，提案仍有效时保留本次选择及既有恢复路径；其他提案不继承选择，目标变更不提供改策略操作

#### Scenario: Decline a proposal or inspect an old card
- **WHEN** 用户在原会话明确暂不创建、拒绝目标变更，或回看已处理及被替换的提案
- **THEN** 用户能辨认已处理或失效状态，能回看旧工件，旧卡无法再次发起确认
- **AND** 在历史提案内切换文件和原型时，阅读区顶部仍有文字状态标识，不出现执行按钮或操作底栏
- **AND** 返回聊天、普通方案确认和任务执行确认有明确区别

#### Scenario: Distinguish the primary action and dismissal
- **WHEN** 用户在桌面或 360px 窄屏用简中或英文打开当前有效提案
- **THEN** 「创建并执行」是底栏唯一的实底主按钮，与「返回聊天」可辨，两个按钮均可达、文案不被截断且键盘焦点可见
- **AND** 「返回聊天」只关闭弹窗并保留提案，不确认也不拒绝；明确拒绝沿用原会话入口

### Requirement: Evolution opens the existing board task details directly

演进图上的任务卡片 SHALL 单击直接打开该卡片对应的现有看板任务详情。两个入口 MUST 使用相同 Task 身份、数据和详情界面，保留既有进度、成员、执行日志与可用操作，不增加简化详情、预览弹窗或中间确认步骤。关闭由演进图打开的任务详情 SHALL 回到原演进图，保留画布查看位置及缩放，并将焦点恢复到原任务入口；从看板打开的详情 SHALL 保持原有返回行为。

#### Scenario: Both entries show the same task
- **WHEN** 用户分别从演进图任务卡片和看板同一 Task 的卡片打开详情
- **THEN** 两处直接显示同一任务详情，其进度、成员和日志来自相同记录，不经过独立摘要或再次确认

#### Scenario: Return to the graph after inspecting a task
- **WHEN** 用户移动、缩放演进图，打开任务详情后关闭
- **THEN** 原演进图仍处于刚才的查看位置和缩放，键盘焦点回到触发该详情的任务卡片

#### Scenario: Use the same details with the keyboard
- **WHEN** 用户通过键盘聚焦演进图任务卡片并激活
- **THEN** 可以通过键盘使用同一详情的三个页签、成员定位、日志筛选和关闭操作

### Requirement: Task details reflow to available space

看板和演进 SHALL 使用同一 Task 详情。「任务 / 团队 / 验收」页签在通常详情布局中常驻，支持指针、方向键、Home 和 End。打开目标、Change、原型或日志后，空间足够时来源与阅读区并排；空间不足时显示当前内容且能返回来源，文件目录按需打开。布局按实际可用空间适配，不按设备或缩放标签判断、不靠缩小字号。

#### Scenario: Open a task or change available space
- **WHEN** 用户新打开或切换 Task，或通过浏览器放大、调整窗口、并排 Chat 改变空间
- **THEN** 从待审核卡或审核提醒进入对应验收页，其他普通新开或切换默认进入任务页；仅尺寸变化不切换 Task、当前页签或所读内容，标题及退出入口仍可操作

#### Scenario: Return to the execution log tab
- **WHEN** 用户从团队切到任务再返回，或反向切换后回任务页
- **THEN** 不重新打开详情；保留任务阅读选择和位置、团队成员条位置、筛选、单条阅读选择及阅读位置；首次进入团队仍一键显示最近日志

#### Scenario: Return one step from a reader
- **WHEN** 用户退出任务中的目标、Change、原型或日志正文
- **THEN** 返回来源时保留原页签、相关文件选择及阅读位置，恢复触发入口焦点；目录打开时先返回正文
- **AND** 不关闭整个任务或切换对话

### Requirement: Task detail actions belong to the selected task

Task 详情 SHALL 在标题右侧提供进入现有 TaskLead Chat 的入口；仅在有已确认原型时在任务页提供其名称、版本以及原有预览和导出。三个页签及任务级运行详情入口使用纯文字，验收内对话不关闭任务详情；详情操作采用纯文字或纯图标，不在同一按钮混搭（Worker 成员主体、原型与 OpenSpec Change 资料整行入口、原型阅读工具栏的模式切换除外），保留中英双语、可访问名称、图标悬停和焦点提示、可见焦点及足够热区。原运行详情 Dialog 保留任务级控件与内容，包括「使用的资料」中的记忆来源、索引、采集状态与 Skills，允许 Worker 主体作为独立的执行阅读入口，漏斗按钮与主体分开。

任务目标 SHALL 在摘要下方提供「查看全文」文字入口。任务资料 SHALL 以左侧类型图标、对齐的名称和右侧统一箭头构成整行按钮。团队日志 SHALL 保留整行阅读入口，将箭头置于时间旁，并在阅读区头部紧凑排列返回、标题与前后导航，保留当前筛选上下文。

#### Scenario: Inspect or act on the selected task
- **WHEN** 用户检查 Task、预览其附件、进入对话、打开运行详情或关闭详情
- **THEN** 入口始终使用当前 Task，不复制会话消息；没有原型时不显示空原型区
- **AND** 保留已删除任务限制、任务管理行为以及关闭回到发起控件的行为

#### Scenario: Open and return from either material
- **WHEN** 用户点击原型或 Change 行的图标、文字、行内空白或箭头，或聚焦后按 Enter 或空格
- **THEN** 对应资料在同一任务内打开，两类行的悬停、聚焦、选中反馈一致，只有当前资料标为选中；宽屏来源与阅读区并排，可直接切换
- **AND** 窄屏只显示当前阅读层；返回或 Escape 逐层退出，目录打开时先返回正文，退出阅读时恢复资料滚动位置及触发行焦点

#### Scenario: Read the full goal and a filtered record
- **WHEN** 用户从摘要下方查看全文并返回，或在团队筛选成员后打开某条日志并切换相邻记录
- **THEN** 目标全文沿用原阅读区并可回到文字入口，原标题旁不再有重复的眼睛按钮；日志导航限于当前筛选，返回保留筛选和阅读位置
- **AND** 中英文桌面与 360px、390px 窄屏下，长标题不遮挡入口，操作不重叠或撑宽页面

#### Scenario: Inspect task memory independently of Skills
- **WHEN** 用户通过团队页唯一的任务级运行详情入口打开「使用的资料」
- **THEN** 本 Task 的自动加载正文和主动读取快照标出来源，索引单列且无法展开为当时正文，已有快照仍可阅读
- **AND** 记忆与 Skills 分别处理加载和失败，可单独重试，不在打开运行详情前预取，不因刷新重置展开或日志阅读位置

### Requirement: The Messages bell indicates current Main actions

设置旁 SHALL 提供纯铃铛图标的「消息」入口，支持中英文提示、可访问名称和非视觉未读状态。当前项目任一 Main 会话有尚未标为已读、仍可操作的已保存结构化问题、任务提案、目标变更或交付审核时，且仅在此时，铃铛 SHALL 显示单个无数字红点。消息面板标题栏关闭按钮旁 SHALL 提供纯双勾图标「全部标为已读」，无常驻文字；支持中英文悬停、键盘聚焦提示与可访问名称，无未读时不可执行。已读 SHALL 与原卡可操作状态独立。

#### Scenario: Miss an alert or disable notifications
- **WHEN** 普通提醒、交付与尚未标为已读且仍待答的 Main 问题已保存，但用户错过 Notify、拒绝权限或关闭提醒
- **THEN** 铃铛仍有红点，用户可主动打开面板回查；新到达的消息不切换当前会话或工作视图，也不自行打开面板、全局 Alert、Toast、横幅或弹窗
- **AND** 纯提醒与交付可回查但不参与未读，不触发红点；刷新后可回查真实待处理与历史，不补发 Notify 或提示音

#### Scenario: Reading does not resolve an action
- **WHEN** 多个 Main 会话有待处理卡片，用户打开、查看、关闭面板，从消息行或 Notify 跳转，或随后在原卡处理一项
- **THEN** 浏览、关闭和跳转不标记已读；原卡处理只移出相应待处理项，红点取决于剩余未读且仍可操作的事项
- **AND** 替换、撤回或失效的旧卡片不再计入待处理；只有依既有流程重新可操作的原卡才重新计入待处理，原卡已读状态不因刷新、重连或重取列表而丢失

#### Scenario: Acknowledge pending actions across Main sessions
- **WHEN** 用户点击或用键盘触发「全部标为已读」
- **THEN** 一次将当前工作台已知的该项目全部待处理事项标为已读，不弹二次确认；没有未读事项时红点熄灭，面板与待处理卡片保留，不回答、不接受、不拒绝任何原卡，也不授予交付许可
- **AND** 此后到达的不同待处理事项仍是未读并重新亮点，不受前次操作影响

#### Scenario: Restore a saved acknowledgement
- **WHEN** 用户在同一浏览器和访问地址刷新工作台，或事件流重新连接并刷新数据
- **THEN** 有效的已读状态继续适用，未确认且仍可操作的事项仍显示红点；没有有效记录时，现有可操作事项视为未读
- **AND** 浏览器无法写入已读记录时，仅在当前页面生效，并在消息面板说明未能保存；不改变原卡状态

### Requirement: The Messages panel prioritizes actionable cards above bounded history

「消息」面板 SHALL 由用户主动打开，按选定原型第 5 版先展示全部「待处理」，再展示同项目 Main 已保存的其余 `attention` 与 `completion` 消息（包括已处理的相应卡片）。各组时间倒序，按消息 ID 在两组间去重；历史首批有界，可继续加载较早消息。每行 SHALL 有语义图标、公开摘要、来源会话、状态文字和时间，整行可打开原消息或审核提醒绑定的验收版本；不设页签或代替原卡片的操作。读取中、空、失败和重试 SHALL 在面板内表达。待处理行 SHALL 按现有已读状态区分视觉与非视觉呈现，不以已读代替已处理。

#### Scenario: Recover older pending work alongside newer deliveries
- **WHEN** 未处理的老问题早于多批提醒或交付，且混有普通聊天、TaskLead / Worker、系统或日志记录
- **THEN** 老问题仍在首组，历史仅显示符合条件的 Main 记录；加载较早记录不会挤掉待处理、混入无关消息或重复展示同一消息
- **AND** 失效或已处理且符合历史条件的卡片可在最近消息中回查，不恢复操作

#### Scenario: Operate the panel with a keyboard or a narrow viewport
- **WHEN** 用户在桌面或 360px 视口用键盘打开面板、移动到条目或关闭
- **THEN** 开关、列表及适用的加载与重试动作均可达，焦点可见，Escape 或关闭按钮将焦点还给铃铛，页面不横向溢出
- **AND** 成功打开原消息时焦点进入原消息；读取失败时可就地重试，不将失败冒充空列表

#### Scenario: Distinguish unread actions from acknowledged pending actions
- **WHEN** 面板同时展示尚未标为已读与已标为已读的可操作待处理项，以及历史消息
- **THEN** 仅未读待处理行使用浅蓝整行底色和左侧短线；已读待处理行保持普通底色和正常文字对比度，两者均保留待处理状态和打开原卡的操作
- **AND** 简中与英文均提供非视觉未读状态，历史消息（含交付与纯重要提醒）保持原样，不标为已读或未读

#### Scenario: Update the unread row treatment without handling the source
- **WHEN** 用户在面板触发「全部标为已读」
- **THEN** 已读行立即取消未读高亮且不移位、不移除；原卡仍待处理，打开面板、关闭或跳转不自动改变已读状态
- **AND** 同一浏览器和访问地址刷新或重连后维持已读行样式；后到且仍可操作的未读消息显示高亮并点亮铃铛

### Requirement: Opening a message leads to its exact source in Main Chat

交付审核消息行及系统 Notify SHALL 按原消息绑定的任务与版本直接进入验收页。其他消息行或系统 Notify SHALL 按所属 Main 会话及消息身份打开并聚焦原消息或卡片。历史异步加载、首屏定位及实时回复跟随 MUST NOT 把这次定位直接覆盖为最新消息。跳转 SHALL 保留会话草稿及待发送附件；回答、审阅、确认或拒绝仍走原卡片流程。无法读取目标或确认目标不存在时 SHALL 就地说明，不以其他会话或最新消息代替。定位原消息时两个入口 SHALL 使用同样的聚焦边框，仅在上述跳转成功且原消息自身保持本次焦点期间显示，不形成常驻选中态。普通阅读、点击或拖选消息 MUST NOT 触发整条消息的聚焦提示。

#### Scenario: Open an old card in another conversation
- **WHEN** 会话 B 正在编辑，用户从面板或 Notify 选择会话 A 一条远早于最新消息的非交付审核卡片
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

