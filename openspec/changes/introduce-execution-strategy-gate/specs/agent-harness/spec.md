# Spec Delta

## MODIFIED Requirements

### Requirement: Default behavior has one package-owned source

Main、TaskLead、Worker 的默认职责、需求理解、执行授权判断、委派原则、反馈处理与交付方法 SHALL 由对应 Harness package 维护。应用 MUST NOT 另行注入与包并行维护的内建角色 Prompt，或在启动、续接、暂停、失败、完成及目标更新消息中重新规定角色工作方法。运行时 SHALL 提供当前任务、目标版本、路径、分工、控制阶段及事件事实；工具接口的参数、输出、错误和状态校验仍 SHALL 如实提供。

#### Scenario: Change a role method by maintaining its package
- **WHEN** 维护者只修改某 Harness 的工作方法并重新加载 Agent
- **THEN** 后续实际调用体现更新后的方法，无需同步修改应用中的另一份角色指令

#### Scenario: A control event reaches an agent
- **WHEN** 已创建、暂停、失败、完成或待更新目标的事实进入 Agent 上下文
- **THEN** 上下文准确标明对象和实际状态，Agent 根据自身 Harness 处理该事件，不被隐藏的旧角色指令引导到另一种执行方式

### Requirement: TaskLead verifies the plan before delegating implementation

默认 TaskLead SHALL 接收 Main 交接的已确认目标、验收条件、材料和已评审的 OpenSpec 计划。首次直接实施或委派前，TaskLead MUST 在 Task Worktree 读回真实工件与可追踪 TODO，核对其覆盖已确认目标且有验证方式，结合实际代码选择执行策略，负责实现、测试和修复。计划粒度随实际工作调整，已确认范围内的工作自动继续。已有 Task 的计划补齐、续接修订和经确认的目标更新由 TaskLead 处理。

默认 TaskLead SHALL 利用当前输入中的真实清单、工件引用、分工状态与 Worker Skill 候选，合并互不依赖的必要读取。计划和现场核对充分后按选定策略开工。仅在信息缺失、存在歧义、可能失效或需要复核时补查。

#### Scenario: Plan a multi-part change
- **WHEN** 用户从有效提案创建一个涉及多个独立行为且并行收益明确的 Task
- **THEN** TaskLead 读取由 Main 写好的计划及 TODO，选择 Multi 并按实际清单委派实施
- **AND** Worker 的分工有可追溯的计划依据，Worker 发现范围或计划缺口时将事实交回 TaskLead

#### Scenario: Continue from an existing plan
- **WHEN** 同一 Task 续接时已有计划和部分验证结果
- **THEN** TaskLead 读取计划并按当前目标与证据复核，亲自修订有差异的部分，沿用仍然适用的任务项和成果

#### Scenario: Revise a confirmed goal
- **WHEN** Main 将用户已确认的目标变更交给同一 TaskLead
- **THEN** TaskLead 亲自更新受影响的规划工件并提交校验，新目标生效后按新计划重新判断执行策略

#### Scenario: Current start facts already cover discovery
- **WHEN** 启动输入已有当前目标、实际 TODO 和可用 Worker Skill 索引，工件路径明确
- **THEN** TaskLead 在工作区核对实际工件、覆盖范围与验证方式后安排就绪工作，无需仅为相同清单或候选再取概览
- **AND** 工件与摘要矛盾时先核对最新内容，不凭摘要越过计划校验

#### Scenario: An existing plan mixes two verification stages
- **WHEN** 旧计划把整合前实施和整合后才能完成的验收写成一个待勾选项
- **THEN** TaskLead 在当前 change 内按原目标拆清可在整合前验证的工作与待办的交付验收，保留原行为、通过标准、阶段及可追溯的已验证成果
- **AND** 不提前勾选未来结果、不生成空清单、不改写历史成功。若调整会改变已确认范围或验收条件，按原目标更新流程交给 Main

### Requirement: Default TaskLead selects Worker assignments from outstanding acceptance criteria

选择 Multi 后，默认 TaskLead SHALL 从当前目标、实际 TODO 和已核实的证据中优先选择会影响后续交付的缺口。对可并行的就绪分工，TaskLead SHALL 组织同批执行，在每项说明中引用对应 TODO 的编号或原文、具体缺口和完成证据。局部修改在同一写入范围内可完成时，默认 TaskLead SHALL 优先由同一 Worker 负责实现、必要修复和定向复测。拆出串行分工时须指出真实依赖、写入冲突或独立验收需要。

对于有直接后继的分工，默认 TaskLead SHALL 在既有验收条件和预期产物中写清后继开工所需的产物及可核对的验证。TaskLead SHALL 为其余必需验证指明负责人和适用时点。若某项较广的验证确为后继开工的前提，委派 SHALL 说明该依赖。

默认 TaskLead SHALL 根据可独立验收的行为、写入归属和实际并行机会决定分工粒度。连续小步骤能由同一 Worker 在授权范围内完成且分开没有独立价值时，优先合并并保留各项验收依据。

#### Scenario: Review a candidate while collecting independent baseline evidence
- **WHEN** 已知一次生产控件审查会决定当前候选是否需要修改，另有固定基线的核对可独立执行，两项的写入范围互不冲突且具备并发容量
- **THEN** TaskLead 将审查和基线核对并行委派，两项分别给出可核对的产物
- **AND** 将依赖审查结论的最终全量验收留到候选确定后安排

#### Scenario: Keep a repair and its targeted verification together
- **WHEN** 某条 TODO 只缺一个可复现行为，定位、修复和定向复测都在同一分工的授权及写入范围内
- **THEN** TaskLead 为该 Worker 一并交代预期行为、适用的修复范围和复测证据
- **AND** 若已知修复必须修改另一分工拥有的文件，TaskLead 协调写入归属后再安排修改

#### Scenario: Bound the upstream assignment by its downstream needs
- **WHEN** 浏览器验收分工需要一处功能修复及其定向复测结果才能开工，任务交付还需要更广的最终回归
- **THEN** 上游委派列明具体修复产物和定向通过条件。整项最终回归由已明确的验证负责人对确定的候选版本执行

#### Scenario: A local fix needs only one engineering handoff
- **WHEN** Multi 中一个模块的悬停提示定位及相关的定向浏览器断言可以由一个 Worker 在同一授权范围完成，项目无独立复核要求
- **THEN** 默认 TaskLead 组织一个包含实现、定向回归和必要修复的分工，保持计划读回、最终复核、正式整合与验收
- **AND** 单纯运行既定构建命令无需另起一名串行 Worker

#### Scenario: Distinct work really needs coordination
- **WHEN** 旧版截图尚未取得就会因修改界面而失效，文档可独立编写，最终验收依赖修正版
- **THEN** TaskLead 说明基线与实现的先后要求，安排独立文档与基线并行，最终验收在修正版就绪后执行

#### Scenario: Several small steps complete one behavior
- **WHEN** Multi 中某个模块的契约、存储和调用方改动连续依赖，均可归同一人，拆开不能解锁其他工作，也无独立复核要求
- **THEN** TaskLead 优先用一个分工覆盖相关 TODO、写入范围及各段定向检查，避免逐文件串行交接

#### Scenario: An early contract unblocks independent work
- **WHEN** 最小契约验证完成即可让多个独立模块并行推进，另有不依赖契约的就绪工作
- **THEN** TaskLead 优先安排可验证的契约并登记后继的真实依赖，同批放行独立工作，保留路径冲突与独立复核约束

### Requirement: TaskLead determines dependencies and ownership before delegation

采用 Multi 时，默认 TaskLead SHALL 亲自基于已确认目标、OpenSpec TODO 和已提供的共享材料拆分 WorkItem。每项 SHALL 指明稳定 ID、目标、所依赖的 WorkItem ID、验收条件、拥有的文件或目录、预期产物，并选择本项 Worker 的名称和 ThinkingLevel。已有材料足以开工的分工 SHALL 一并委派；实际需要其他项产物的分工 SHALL 声明其前置项，包括此前已受理的跨批前置。TaskLead SHALL 按预期执行先后排列分工，优先登记让关键行为可验证的最小产物及其已知后继，保留独立工作的并行机会。Worker SHALL 在自己的会话中接收本项分工，按需读取共享上下文，只在分配范围内实施，并在结束组委派分工时报告明确的完成状态和摘要。

#### Scenario: Decompose a task with shared reference material
- **WHEN** TaskLead 读回 OpenSpec TODO，已提供的 PDD、SDD 和原型足以分别实现表单 A 与接口 B，使用 Mock 的表单测试 C 需要 A 的组件
- **THEN** TaskLead 在 Worker 启动前自行确定 A、B 可独立执行，C 仅依赖 A，并一次提交三个带有各自写入范围和交付证据要求的分工
- **AND** 三项工作均引用同一 Task 的材料，Worker 无需为 TaskLead 判断依赖或批准分工

#### Scenario: Coordinate a shared write
- **WHEN** 两项实施都需要修改同一依赖清单、锁文件或统一导出文件
- **THEN** TaskLead 指定单一修改者，或在两个分工中如实列出重叠路径供 Runtime 串行安排
- **AND** Worker 执行中发现必须写入分配范围外的文件时，将本项报告为受阻，把所需路径和原因交回 TaskLead 调整后续分工

#### Scenario: A real dependency bounds the first handoff
- **WHEN** 创建接口需要策略字段能实际写入、读回和重开，完整审批事务尚不影响接口，另有独立页面可实施
- **THEN** TaskLead 先安排字段持久化与必要复测，明确创建接口对它的依赖，安排独立页面并行，并指明剩余事务和回归的归属
- **AND** 仅能编译的占位实现明确表示能力不可用，不能作为持久化成功的交回证据

#### Scenario: New work is discovered after the first delegation
- **WHEN** TaskLead 在下一轮确定一项新工作需要已登记但尚未结算的接口
- **THEN** 用现有分工 ID 声明依赖，交代对应 TODO、接口位置、所需结果及写入范围；引用失效时先核对原因，不能清空真实依赖来通过准入

#### Scenario: A local change has no useful split
- **WHEN** 已选 Multi 的一项局部修复与定向复测可在同一写入范围完成，无其他工作等待中间产物
- **THEN** 默认 TaskLead 保持一项分工，不为占满槽位拆出占位实现、独立命令或无实际产物的分工

### Requirement: Default agents read missing evidence on demand

默认 TaskLead 和 Worker SHALL 使用本轮已经提供的事实，只为必要读回、缺失信息、状态变化或证据复核读取共享资料。首次直接实施或委派前仍须核对实际 OpenSpec 工件和可追踪 TODO。不得仅凭摘要认定不可见的检查内容已经通过。

#### Scenario: A Worker has sufficient starting information
- **WHEN** 分工输入已有当前目标、工作区、写入范围、验收条件和所需前置结果
- **THEN** Worker 可直接检查相关文件，无需重复获取整份共享信息
- **AND** 遇到版本变化或缺失依据时，先读取相关最新事实再继续

#### Scenario: The lead resumes with a new failure
- **WHEN** TaskLead 收到一项失败结果或待复核写入，其余已核实工作仍适用
- **THEN** 核对变化、等待的后继与相关证据，按需取得具体结果或日志，仅处理剩余缺口

### Requirement: The lead selects evidence for the user outcome

默认 TaskLead SHALL 对照用户已确认的目标、原型、验收条件和实际候选复核成果，自主选择工具、检查方法、证据组合及必要分工。Worker SHALL 交回本项真实材料与验证线索，TaskLead 可亲自做正式检查和取证，负责核实适用版本、组织最终证据与明确限制。不要求逐人或逐 TODO 填证据模板。角色方法由各自 Harness 维护，不能以运行时提示代替。

#### Scenario: Submit a useful result rather than a build log
- **WHEN** 已完成界面行为、文件生成或命令行改动，候选检查通过
- **THEN** TaskLead 选用能核实目标的真实运行画面、行为结果、成品或执行记录，说明完成了什么、如何使用、已知问题及未验证项，并提交本版
- **AND** 分工自述、样例原型、不同版本的通过记录和不可核实的文件不能冒充成果；不足则先补足，必要修改在原 Task 按所选策略处理

### Requirement: The lead reconciles work after an authorized restart

故障后获准继续原 Task 时，默认 TaskLead SHALL 在原会话核对当前目标版本、实际计划、工作区、分工结算及有效检查，区分已完成产物、部分写入和待确认副作用。同目标版本沿用已选策略。Single 由 TaskLead 接续剩余工作，Multi 仅对仍缺失的工作用新分工 ID 委派，保留已有成果及新旧分工归属。实际结果无法确认的操作 MUST NOT 直接重放。

#### Scenario: A Worker settled while the lead was unavailable
- **WHEN** 故障收尾时 A 已成功结算，B 因未开工被撤销，用户随后明确继续
- **THEN** TaskLead 核对 A 的产物和适用验证，仍有效时复用，按实际缺口重新安排 B 并交接 A 的依据
- **AND** 不因上轮 Lead 失败而重做 A，不能用撤销或中断的 B 充当成功前置

#### Scenario: A previous operation may have changed the project
- **WHEN** 原分工目标路径已有部分修改，或工程操作中断后无法确定是否已经应用
- **THEN** TaskLead 先核对原工作区、实际目标引用、已有记录及相关产物，已发生的写入不得简单重复；无法判定时报告具体阻塞和所需决定
- **AND** 查阅或普通讨论不授权继续执行，过期或来源不明的证据不用于声明当前通过

#### Scenario: A failure requires a narrower repair
- **WHEN** 原 Worker 分工因缺少上游接口而受阻或验收失败，已有部分产物仍符合现目标
- **THEN** TaskLead 核对阻塞是否解除，保留可用产物，明确剩余修改和复测责任，按原任务的正式交付条件收尾

#### Scenario: Resume an interrupted direct repair
- **WHEN** Single 修改后测试中断，用户明确继续同一目标
- **THEN** TaskLead 读回实际修改和测试结果，核实后只补缺口，不为恢复另派 Worker，也不重做已确认的写入

## ADDED Requirements

### Requirement: The default TaskLead chooses the smallest effective execution team

默认 TaskLead SHALL 在核对已确认目标、真实计划与 TODO、相关代码和验收条件后，在首次实施或委派前选择策略并简短公开说明依据。默认 Single。只有同时具备独立性与明确并行收益时才主动选择 Multi。用户明确要求模型分工、独立复核或上下文隔离时，可按该要求选择 Multi 并说明委派价值。决策 SHALL 与首个动作合为一次工具调用，不引入额外判断请求或分析角色。默认角色 MUST NOT 仅凭 TODO 数、文件数、文档长度、描述复杂度或槽位数路由，不要求预测耗时、提速率或 Token。

#### Scenario: Trace a shared root cause
- **WHEN** 多个文件和 TODO 都依赖同一根因调查，或必须顺序确定存储、接口与调用方行为，用户没有特殊分工要求
- **THEN** TaskLead 选择 Single，在当前会话和 Task 工作区自行实现、定向测试、修复及复核，不生成实施 WorkItem 或启动 Worker

#### Scenario: Independent work has no clear benefit
- **WHEN** 次要工作可以单独验证，但重复调查、交接、协调和整合可能抵消并行收益，且没有明确分工要求
- **THEN** TaskLead 选择 Single，不为形成并发拆出小步骤或既定命令

#### Scenario: Independent modules remove a material wait
- **WHEN** 至少两块有实质工作量的产物目标和接口清晰、写入可分离、无需等待彼此的关键决定且可分别验证，并行能明显缩短交付前的等待并覆盖额外协调成本
- **THEN** TaskLead 选择 Multi，指出可同时推进的产物和收益，沿用既有依赖、归属与复核规则，用满足交付所需的最少 Worker 推进

#### Scenario: The user requests independent review
- **WHEN** 用户明确要求由另一模型独立复核一处局部修复
- **THEN** TaskLead 可因独立复核要求选择 Multi，说明复核目的并保留真实责任归属，不声称已有并行提速

#### Scenario: Explain the decision with the first action
- **WHEN** 默认 TaskLead 已掌握足够事实准备直接实施或发出首批委派
- **THEN** 在已有模型回复的一次工具调用中给出策略、公开理由和相应动作，无需向用户追加确认或专门调用模型作判断
