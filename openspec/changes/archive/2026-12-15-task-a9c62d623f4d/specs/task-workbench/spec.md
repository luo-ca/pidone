# Spec Delta

## ADDED Requirements

### Requirement: Compare Worker objectives and health without reading logs

团队页 SHALL 按 A 纵向对照版独立呈现 Worker 功能名、交付目标、当前活动、最近活动、执行时长、当前上下文占用与窗口、百分比、成功压缩次数及生命周期缓存命中率。上下文条以未舍入比例分为小于 60%、60% 至不足 85%、85% 及以上三档，不单靠颜色表达。未知数值用 —，不得以累计消耗替代上下文。未开工分工及原因与成员分开。看板、头像提示、团队、运行详情、监视器、日志、已有分工关系及报告中可确认的成员引用 SHALL 与该执行同名，不重写历史正文。

#### Scenario: Check pressure before and after compaction
- **WHEN** 同一执行依次观测到 59%、60%、85%，随后成功压缩但尚未回传新快照
- **THEN** 依次呈现三档，压缩后计数增加且未知占用不保留旧条；不影响其他同名成员

#### Scenario: Read long text and old executions
- **WHEN** 用户在 520px 抽屉、360px 窄屏或并排布局查看团队
- **THEN** 简中和英文、浅色和深色均可辨认，完整长文可用键盘查看；历史缺字段、加载中、无记录、读取失败和断线分别表达，不伪造活动或数值

#### Scenario: Open one execution without filtering
- **WHEN** 用户通过鼠标或键盘激活 Worker 主体
- **THEN** 同一运行详情定位该执行，完整可读公开分工及约束、模型、指标明细、公开日志、工具、重试、错误及真实结果；不改变日志筛选，关闭后回到原卡和原阅读位置

## MODIFIED Requirements

### Requirement: Worker Team keeps member information readable

团队页 SHALL 直接显示同一任务的真实 TaskLead、Worker 执行记录及人数，保留历史成员。成员条 SHALL 依次显示 TaskLead、状态为 `running` 的 Worker、其他 Worker（`completed`、`paused`、`failed`），同组内沿用原执行记录顺序。成员卡在限高列表纵向排列，常显像素头像、状态标记、名称和已记录档位，Worker 显示目标、动作与执行摘要，不常显模型或逐卡复制按钮。完整名称、状态和有记录的最近活动 SHALL 可通过悬停或聚焦辨认。成员列表与日志独立纵向滚动；查看成员 MUST NOT 新开页面或扩大详情宽度。

#### Scenario: A long model name is displayed with the worker's level
- **WHEN** 历史执行记录包含长模型标识或长成员名，用户查看团队成员卡
- **THEN** 模型标识不占卡片空间，名称缩略不挡住状态及真实档位，悬停或聚焦可读完整名称；模型信息仍可从已有执行明细读取

#### Scenario: Select a member by execution identity
- **WHEN** 用户通过独立漏斗或原下拉选择某位成员（包括同名成员）
- **THEN** 选中以执行 ID 为准，仅显示该执行日志，再点漏斗或选全部可取消，不打开详情
- **AND** 选择成员后可从日志工具复制该成员 ID，不在每张卡常驻复制控件

#### Scenario: A large team is inspected alongside the running log
- **WHEN** 成员超出列表可见高度，或用户在日志筛选器选择条外的成员
- **THEN** 可以纵向滚动成员列表并查看总人数；显式选择会定位对应卡片，已完成或暂停的执行仍可查
- **AND** 成员换组和更新不挤出日志区；不溢出时不显示多余翻页控件，无成员时不影响 Runtime 日志与运行详情访问

#### Scenario: A member receives a live update while the team is displayed
- **WHEN** 当前团队页收到能确认归属的真实新公开活动或执行状态更新
- **THEN** 只有对应的可见成员卡提供轻跳反馈；普通公开活动或不改变排序分组的更新不重排、不移动成员条或日志阅读位置；减少动态模式不播放反馈动画
- **AND** 首次打开、重开及切回团队不重播历史；未知身份或 Runtime 不使成员卡跳动

#### Scenario: Inspect active and historical members
- **WHEN** 用户打开含 TaskLead、执行和非活跃 Worker 的团队页，包括执行中 Worker 晚于历史 Worker 创建的情况
- **THEN** 按规定的三组顺序显示全部成员，无论最近一次输出时间如何；尚未结束的模型等待仍按真实 `running` 状态显示，不能因长时间无输出判定为不活跃
- **AND** 各组内部沿用原顺序；没有活跃 Worker 时直接显示负责人和历史成员，不增加空组占位

#### Scenario: Membership or execution status changes during review
- **WHEN** 团队通过现有实时更新接收新成员或 Worker 在执行与非活跃状态间变化
- **THEN** 成员条立即采用最新分组次序，不需要刷新；留在首组的用户看到新的首组排列，正查看历史的用户不被自动拉回首组，阅读锚点及总人数正确
- **AND** 成员选中、可用焦点仍对应同一执行 ID；日志筛选、列表与当前正文阅读上下文不因重排而改变，显式选择条外成员仍可定位
- **AND** 此排序仅作用于成员条，不改变筛选下拉顺序、看板成员、其他执行列表或日志顺序

### Requirement: Task details reserve visible space for logs

任务页 SHALL 使用一个竖向阅读区，团队页 SHALL 使用独立的日志阅读区。长目标、长待办、原型、成员数量或视口变化 MUST NOT 阻止在团队页直接查看日志。两个页签及关闭入口 SHALL 保持可操作，不靠缩小正文获得可见空间。

#### Scenario: A task has a long plan and an expanded team
- **WHEN** 任务有长目标、长待办和多名成员，用户从任务页切到团队页
- **THEN** 不必滚过任务内容或展开团队就能看成员和日志；成员列表限高竖滚、日志区独立竖滚，不撑宽详情

### Requirement: Task monitoring opens only from the final task detail entry

TaskDetails SHALL 仅在共用任务详情顶部累计运行时长旁提供一个任务级「运行详情」入口，任务页、团队页和各自阅读态均可用，不在日志栏重复或另设主页签。初次进入、重开详情或切换任务时 SHALL 默认关闭，明确触发后才加载和显示当前任务的现有 Dialog。团队可见时允许轻量执行摘要和 Worker 主体定向打开同一 Dialog，其他页面 MUST NOT 常驻用量或资料摘要；查看 MUST NOT 创建会话或触发工程执行。

#### Scenario: Open the unchanged board and existing task detail
- **WHEN** 用户从看板或演进打开详情，在任务与团队页之间切换或阅读正文
- **THEN** 主页不新增用量展示，顶部唯一任务级入口无需滚到日志末尾或返回列表；未打开前只允许可见团队的轻量摘要
- **AND** 时长为「尚未开始」或「未记录」时同样可用，保留时长本身的含义和显示

#### Scenario: Inspect another task or reopen the detail
- **WHEN** 用户关闭监视器和详情，随后打开同一或另一个 Task
- **THEN** 监视器保持关闭，明确触发后只查询并展示当前 Task，不遗留另一任务的数据或窗口阅读状态

### Requirement: The selected B dialog prioritizes whole-task and per-agent token attribution

监视器的任务级 Token 用量 SHALL 采用用户选定的 B 分组账页：在可读、紧凑且受视口约束的弹窗中，左侧呈现任务合计，右侧按总 Token 从高到低逐 Agent 呈现用量。有数值时，每个执行 SHALL 直接显示名称、模型、状态、总 Token、输入、输出、缓存读取、缓存写入和命中率，已结束或被替换的成员仍保留。身份与头像 SHALL 与原执行记录一致。输入 SHALL 明确包含缓存，输出包含推理；同一计量单位的显示保持一致。对比条形 SHALL 表示消耗数量，而不是任务完成进度。主要内容 SHALL 直接可读，不为查阅每个 Agent 的缓存额外切换页面，也不通过缩小正文制造密度。

上下文、Reasoning、公开执行步骤、经过时间及交付证据 SHALL 位于任务级入口默认收起的“执行与交付”，使用相同任务和执行来源；从 Worker 进入时直接展开定位该执行，允许查阅已有公开工具记录。文字 SHALL 用于辨认字段、对象与必要边界，不常驻教程、重复合计或无意义提示。正式视图 MUST NOT 包含 A/C 方案、原型切换栏、演示数据、场景控制、成本、编排、工具调用监控或底部“返回任务详情”栏。

#### Scenario: Compare all agents without opening each row
- **WHEN** 用户从有用量的 Task 打开监视器
- **THEN** 能直接看到任务合计及每个 Agent 的六项用量，识别主要消耗者并比较缓存
- **AND** 已完成成员的数据仍参与合计，条形与数值表达相同消耗关系

#### Scenario: Read optional technical and delivery detail
- **WHEN** 用户展开“执行与交付”
- **THEN** 可以查看当前或最后记录的上下文估算、成功压缩次数、可用 Reasoning、公开步骤、经过时间和真实交付证据
- **AND** 缺少某项证据不会被演示内容替换，也不改变原交付与验收结果

### Requirement: Monitor interaction preserves readability and the original detail context

完整监视查询 SHALL 按弹窗打开状态启用，并通过已有实时数据更新刷新对应任务。更新 SHALL 保持弹窗打开状态、次要内容的展开选择及正在阅读的位置，不强制展开信息。弹窗 SHALL 有明确任务身份、键盘可访问的关闭入口、焦点约束和窄屏布局；主要阅读只使用一个纵向滚动区域，不能嵌回原详情底部的小滚动框。关闭或 Escape SHALL 仅关闭监视器，保留原 TaskDetails、其展开状态和日志阅读位置，并将焦点交回入口。原详情仍按既有方式独立关闭。

#### Scenario: Close monitoring while retaining the original task detail
- **WHEN** 用户在团队页筛选或阅读日志，打开并关闭监视器
- **THEN** 回到同一团队页，成员条位置、日志筛选、展开和阅读上下文保留，焦点回到入口
- **AND** 关闭不暂停任务、不停止模型或重建会话

#### Scenario: Usage updates during inspection
- **WHEN** 用户正在监视某 Task，实际新用量到达
- **THEN** 同一视图的任务合计和 Agent 数字更新，不需要重开弹窗
- **AND** 不重置阅读位置或强制展开“执行与交付”，其他 Task 的数据显示保持各自归属

#### Scenario: Read on desktop and narrow screens
- **WHEN** 用户在桌面或 360px 宽视口打开监视器
- **THEN** 数字、字段、成员身份和关闭入口可读可操作，窗口受视口约束且页面不横向溢出
- **AND** 同屏比较在空间允许时直接呈现，窄屏以相同分组顺序阅读，不为塞进旧详情而缩小字级

### Requirement: Task detail actions belong to the selected task

Task 详情 SHALL 在标题右侧提供进入现有 TaskLead Chat 的入口；仅在有已确认原型时在任务页提供其名称、版本以及原有预览和导出。两页签及任务级运行详情入口使用纯文字；详情操作采用纯文字或纯图标，不在同一按钮混搭（Worker 成员主体、原型与 OpenSpec Change 资料整行入口、原型阅读工具栏的模式切换除外），保留中英双语、可访问名称、图标悬停和焦点提示、可见焦点及足够热区。原运行详情 Dialog 保留任务级控件与内容，包括「使用的资料」中的记忆来源、索引、采集状态与 Skills，允许 Worker 主体作为独立的执行阅读入口，漏斗按钮与主体分开。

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
