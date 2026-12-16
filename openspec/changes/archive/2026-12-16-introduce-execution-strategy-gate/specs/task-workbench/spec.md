# Spec Delta

## MODIFIED Requirements

### Requirement: Main conversations remain independent and correctly routed

用户 SHALL 能创建和切换多路独立 Main 对话，各自连接使用 Main Harness 的完整 Agent。Main SHALL 负责需求理解、项目变更目标确认、创建 Task 及汇报，实施由 TaskLead 直接完成或组织 Workers 完成。切换 SHALL 不停止后台对话或 Task。Task 进展、暂停原因和交付消息 MUST 仅自动投递给发起 Main。其他 Main 可主动查询当前事实。进展、运行和入口回复 SHALL 依据本次实际操作或查询。

用户明确要求运行既有项目或启停、重启指定服务时，Main SHALL 沿用当前会话的输入、反馈与回复路径，先说明将执行的操作，再直接执行并反馈实际状态及适用的访问入口。临时运行 SHALL 使用普通操作反馈，MUST NOT 添加模式选择、目标确认卡或任务卡，亦不得生成正式交付或替换原交付卡片。需要用户判断的修复目标或实际歧义 SHALL 依现有流程沟通。明确的运行指令无需再次确认。

#### Scenario: Delivery returns to the initiating conversation
- **WHEN** 会话 A 创建 Task，用户切到会话 B，而该 Task 完成交付
- **THEN** 交付消息属于会话 A；会话 B 仍保留独立上下文，并可主动查询该 Task

#### Scenario: Another conversation asks for the current result
- **WHEN** 会话 B 曾讨论某 Task，之后该 Task 已在会话 A 完成交付，用户又在 B 请求查看或运行成果
- **THEN** B 能查询最新状态并检查实际入口；若用户明确要求运行且需要启动，B 直接执行该次运行操作，不继续把旧进度当作当前事实，也不要求先切回 A

#### Scenario: Start a project within the current Main conversation
- **WHEN** 用户在 Main 中明确输入“运行 TODO Demo”，现有项目可直接启动
- **THEN** Main 在原对话说明正在执行的操作，实际检查运行状态后返回可用入口，过程无需重复确认
- **AND** 其他 Main 的会话、草稿和 Task 状态不因该次运行操作改变

#### Scenario: Show an actual runtime failure
- **WHEN** 用户要求运行项目，但启动命令失败或入口未就绪
- **THEN** 当前 Main 说明实际失败原因，MUST NOT 声称运行成功或返回不可用入口。若需修改项目，先明确修复目标供用户确认

#### Scenario: A restart request reports a new runtime result
- **WHEN** 用户在当前 Main 要求将指定项目服务停掉并重新启动
- **THEN** 同一对话反馈实际停止与启动结果，返回经过本次检查的入口，而不是只展示原服务链接或要求创建 Task

### Requirement: Task conversations address their responsible lead

选择 Task 会话 SHALL 将输入投递给同一个使用 TaskLead Harness 的完整 Agent；Task 状态 MUST NOT 导致基础工具降级。运行中确认范围内的实施请求 SHALL 由该 TaskLead 按当前目标版本的执行策略处理；正式目标变更 SHALL 交 Main 明确并遵循既有版本规则。暂停或失败时 SHALL 先明确继续或变更意图，已完成后的新实施需求 SHALL 交 Main 确认关联 Task。普通对话不自动替换已确认目标或恢复后台交付。

#### Scenario: Inspect and direct a running task
- **WHEN** 用户从 Task 进入聊天并询问进展或调整范围内执行顺序
- **THEN** 回复来自该 TaskLead，Task 的身份和负责人不因界面入口变化而改变

#### Scenario: Use a completed or paused task conversation
- **WHEN** 用户在已完成或已暂停 Task 对话中讨论后续修改
- **THEN** 同一个 TaskLead 查询现状、解释处理方式并将需确认的新目标交 Main，完整能力仍在
- **AND** 讨论不自动恢复旧后台交付或覆盖原记录

### Requirement: Chat completes ordinary requests with actual results

Main 与 Task Chat SHALL 沿用现有输入区承接需求，调查查询提供当前事实，项目变更在目标确认和提案获准后由 TaskLead 按执行策略实施并交付。默认 Main SHALL 先理解并对齐目标与验收条件，不自行修改项目；已明确执行确认的同一目标不反复要求普通步骤许可。临时运行已有项目由 Main 沿用原会话处理。正式 Task 中的服务启动 SHALL 根据当前项目与确认目标检查已有进程，复用有效入口或按执行策略启动并验证；已运行成果的入口查询不创建 Task。结果 SHALL 依据实际操作或具体失败原因，普通工具成功不自动等于正式交付完成。

#### Scenario: Start an existing service from Main
- **WHEN** 用户从 Main 确认并创建包含启动现有服务和验收要求的项目变更 Task，目标服务尚未运行
- **THEN** TaskLead 按所选策略检查实际入口、启动服务并核对可访问性及正式行为验证结果，随后由 Main 返回实际结果
- **AND** 不因每个普通执行步骤重复询问许可

#### Scenario: Reuse an application that is already running
- **WHEN** 用户请求查看的目标服务已运行且入口可访问
- **THEN** Agent 返回当前有效入口，不因重复启动请求重启该进程或丢失其当前运行状态

#### Scenario: Report an actual ordinary-operation failure
- **WHEN** 用户请求的命令或服务启动实际失败
- **THEN** 原会话能读取失败原因和已产生的公开结果，Agent 不编造成功、可用链接或已完成交付

#### Scenario: Keep demand alignment inside the current conversation
- **WHEN** Main 需要澄清影响结果的需求并给出当前目标摘要
- **THEN** 用户可在原 Chat 补充或修改需求，通过明确执行确认开始 Task，已有确认卡和归属规则继续可用

#### Scenario: Confirm understanding without starting a task
- **WHEN** 存在待确认摘要，但用户只确认某个事实或表达理解正确
- **THEN** 消息作为对话交给 Main 解释，不因单独的普通确认词自动开工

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
- **WHEN** 用户在看板、任务详情及演进图查看正在实施的 Single 任务
- **THEN** 三处沿用同一已开工事实、任务状态和累计运行时长，成员列表保留真实 TaskLead，不出现虚构的 Worker、头像、工作量或并发数
- **AND** 仅存在真实版本关系时才按原规则绘制轨道，用户可在原入口查看执行证据或暂停任务
