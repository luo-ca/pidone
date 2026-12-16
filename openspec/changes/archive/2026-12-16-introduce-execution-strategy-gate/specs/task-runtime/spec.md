# Spec Delta

## MODIFIED Requirements

### Requirement: Fixed layers and role execution

每个已启动项目的 Runtime MUST 独立具有固定的 Main Layer 和 Task Layer，Main 会话、Task Scope、Actor、执行状态及工程上下文归该项目，不跨项目复用。Main、TaskLead 和 Worker SHALL 使用同一种完整功能的 Agent，保留正常读取、搜索、命令执行、编辑与创建能力；应用 MUST NOT 根据角色、Review 分工、委派模式或 Task 状态裁剪基础工具。各角色 SHALL 加载对应 Harness package，以职责和方法组织协作；同一项目的所有 Worker 共用 Worker 配置，并以任务说明区分实际分工。默认 Main 理解和确认需求后创建 Task；每个 Task Scope 由 TaskLead 负责交付，按策略直接实施或组织 Workers 完成工程工作。协作工具 SHALL 在完整基础能力上追加。

#### Scenario: Create a scope without creating another layer
- **WHEN** 一个新 Task 获准创建
- **THEN** 系统在所属项目的既有 Task Layer 中建立唯一对应的 Scope，创建完整功能的 TaskLead 执行上下文，并按需组织完整功能的 Workers
- **AND** 不为每个 Task 或 Worker 新增 Layer 或独立流程所有者

#### Scenario: Direct task conversations share the responsible lead
- **WHEN** 用户从不同界面入口打开同一个 Task 的对话
- **THEN** 指令均路由到该 Task 的同一个 TaskLead，而不是按聊天入口再创建交付负责人

#### Scenario: Every role performs ordinary project work
- **WHEN** 系统创建 Main、TaskLead 或 Worker 的 Agent
- **THEN** 各角色均具有实际读写文件和运行命令的能力，默认工作分工由各自 Harness 指导
- **AND** Main 不接替 Task 实施，TaskLead 在 Single 自行实施，在 Multi 沿用真实分工与复核职责

#### Scenario: A review assignment is followed by a requested fix
- **WHEN** 承担 Review 的 Worker 随后收到修复所发现问题的明确分工
- **THEN** 同一 Agent 能直接编辑文件并运行验证，无需切换权限模式或重建为另一种 Agent

#### Scenario: A project is not another execution layer
- **WHEN** 同一个 PiDone 服务打开两个已登记项目，并分别执行 Main 和 Task
- **THEN** 两项目各自拥有 Main Layer、Task Layer 与所属 Scope，保留同一种完整 Agent 和 Harness 方法
- **AND** 项目管理只协调实例生命周期，不增加跨项目的 Main、TaskLead 或执行 Scope，也不将任务转交到另一项目的 Layer

### Requirement: Confirmed goals create stable tasks

系统 MUST 在 Main 理解并与用户明确确认当前项目变更目标后创建正式 Task。默认 Main SHALL 调查并澄清影响结果的需求，整理目标和验收条件。讨论、确认事实和认可方案 MUST NOT 自动启动实施。调查需求、查询事实或提供已有入口 MUST NOT 创建 Task。Task SHALL 具有稳定身份并唯一对应一个 Scope。切换会话、替换模型或重建上下文 MUST NOT 改变 Task 身份。确认范围内的实施、测试和修复 SHALL 由 TaskLead 按所选策略自动推进，无需逐步骤审批。

用户明确要求运行既有项目或启停、重启指定服务时，默认 Main SHALL 直接执行并核对结果。该指令 SHALL 授权本次运行操作。运行 MUST NOT 创建正式 Task、change、worktree 或实施 Workers。运行 SHALL 保持源码、依赖声明、锁文件、项目配置和规格工件不变，停止或重启前 SHALL 核对进程与目标项目的关联。失败 SHALL 如实报告。Task 正式交付中的启动与行为验收 SHALL 由团队按原流程完成。

#### Scenario: Discussion alone does not start work
- **WHEN** 用户仍与 Main 讨论需求、文档或方案，尚未明确确认实施
- **THEN** Main 可以调查现状并保存讨论和候选目标，项目实施不开始，不创建正式 Task 或启动实施 Workers

#### Scenario: Confirmed work continues after the browser disconnects
- **WHEN** 用户确认持续交付目标后关闭 Web UI，而 Server 仍在运行
- **THEN** Task 继续执行并记录真实状态；重新连接后用户能读取同一 Task 的进展

#### Scenario: A direct instruction needs no formal delivery task
- **WHEN** 用户明确要求运行既有项目，或启动、停止、重启指定项目服务
- **THEN** Main 直接处理该次运行并检查实际结果，无需再次确认目标，过程沿用 Main 的命令工具能力
- **AND** 普通启动可以复用已核对的运行服务。用户要求保持服务运行时，正常回复结束后入口仍可访问，Main 仍可处理后续消息
- **AND** Main MUST NOT 将角色分工解释为缺少命令工具权限

#### Scenario: Acknowledging understanding does not authorize execution
- **WHEN** 用户确认 Main 对需求理解正确，但未确认开始实施当前候选项目变更目标
- **THEN** 对话继续保持需求沟通，不把一句普通确认直接转换为创建 Task

#### Scenario: Query a running application
- **WHEN** 用户询问已有成果的当前状态或入口
- **THEN** Main 查询当前事实并返回真实结果，查询本身不创建 Task 或修改项目

#### Scenario: A confirmed project change uses the delivery team
- **WHEN** 用户提出新增功能、修改源码、功能修复或其他需要实施交付的项目变更，Main 已对齐目标且用户明确确认实施
- **THEN** 系统创建 Task 交给 TaskLead 负责实施与交付，Main 不直接修改项目完成需求
- **AND** 对已确认的同一目标不重复索取普通工程操作许可

#### Scenario: Prepare an existing project without changing its definition
- **WHEN** 用户明确要求运行既有项目，本次运行需安装依赖或构建
- **THEN** Main 按项目已有脚本、依赖声明和锁文件完成必要准备并尝试运行
- **AND** 运行日志、进程信息、依赖安装目录和构建产物属于本次运行，MUST NOT 作为新项目变更需求创建 Task

#### Scenario: Restart an explicitly identified project service
- **WHEN** 用户明确要求停止并重新启动已有项目服务
- **THEN** Main 核对并停止该目标服务，再执行启动和可访问性检查，返回实际结果，不以“已经运行”代替重启，也不停止无关服务
- **AND** 停止或重启服务时，端口相同不足以确认进程属于目标项目

#### Scenario: A runtime failure requires a project fix
- **WHEN** 运行失败，继续需要修改源码、依赖声明、锁文件、项目配置或规格工件
- **THEN** Main 报告具体阻塞，明确需要的修复目标并等待用户确认执行。运行指令仅授权该次运行，修复 Task 仍须按确认流程创建

#### Scenario: Run existing code without resuming a historical task
- **WHEN** 项目存在历史 Task，用户在 Main 中明确要求运行既有项目或启停、重启指定服务
- **THEN** Main 直接处理该次运行操作。已暂停 Task 继续暂停，已完成 Task 保有完成状态，保留原目标、版本和验收证据
- **AND** 正式交付验收沿用原流程及对应版本的验证记录

### Requirement: Shared scope results preserve role responsibility

同一 Scope 内的 Workers SHALL 按需读取其他成员提交的结果摘要及产物引用，各 Agent SHALL 保留独立上下文。默认 TaskLead SHALL 核对 Main 交接的首次规划工件并维护当前目标的计划，负责复核成果、核对证据及调用正式检查和交付工具。Single 由 TaskLead 在同一会话完成实现、测试和修复。Multi 由 TaskLead 拆解、委派和协调，按可读回的计划将实现、测试和修复分配给 Workers，其管理复核不替代 Worker 产出。职责 MUST NOT 转化为基础工具权限等级。Worker 自述 MUST NOT 直接将 Task 标为完成。

#### Scenario: A worker consumes another worker's output
- **WHEN** Worker A 已向 Scope 提交结果，Worker B 需要它进行测试或 Review
- **THEN** B 可以读取带有来源与产物引用的共享结果，TaskLead 仍组织工作决策
- **AND** 系统不会把 A 的完整模型对话自动复制给 B

#### Scenario: The lead handles implementation directly
- **WHEN** 已确认 Task 采用 Single
- **THEN** TaskLead 在原工作区直接完成修改和定向验证，核对结果并按缺口自行修复，不产生实施分工
- **AND** 不为满足团队形式固定增加无实际分工的成员

#### Scenario: A Worker result needs correction
- **WHEN** Multi 中 TaskLead 核对 Worker 成果发现实现或验证不满足已确认目标
- **THEN** TaskLead 明确问题并委派 Worker 修复和复测，保持实际执行与结果归属

### Requirement: TaskLead conversations progress during Worker execution

合法的 Worker 委派 SHALL 在完成既有准入校验和分工登记后返回受理结果与分工 ID。分工执行及结算 SHALL 由所属 Task 管理，TaskLead SHALL 能查询当前分工状态、结果和失败原因。TaskLead 可以进入下一次模型调用时，系统 SHALL 将已受理的用户消息及其材料交给原 TaskLead 会话，分工是否结算 MUST NOT 成为该次交付的前提。Multi 的首次开工 SHALL 以首个实施 Worker 实际开始执行为准。

#### Scenario: A user message reaches the original lead while the batch runs

- **WHEN** 用户在 TaskLead 即将委派或一批 Workers 正在运行时向原 Task 会话发送普通消息
- **THEN** 委派的受理结果先于 Worker 结算返回，已保存的用户消息在 TaskLead 下一次可处理对话时进入原会话
- **AND** 同一批仍有 Worker 正在执行时，TaskLead 可以使用原会话输出回复

#### Scenario: An accepted assignment fails before a Worker starts

- **WHEN** 已受理的分工在 Worker 开工前初始化失败
- **THEN** 该分工的失败及实际原因在所属 Task 可读，首次开工状态仍依据实际执行记录

#### Scenario: An answer and a Worker outcome arrive during ongoing work

- **WHEN** TaskLead 在 Worker 执行期间于原会话发布问题，有效答案和 Worker 结算结果先后到达或重叠到达
- **THEN** 同一 TaskLead 按原问题归属规则处理答案恰好一次，答案可以在仍有 Worker 执行时交付
- **AND** 后台续接遵循既有问题等待规则，结算结果可查询，当前会话同时至多有一轮模型调用

### Requirement: User control stops active task execution

系统 MUST 支持用户主动暂停整个 Task，停止后台继续调度并中止该 Scope 下正在执行的 TaskLead、Workers 和受管理工具。只有确认旧执行不再写入后，系统 SHALL 报告已暂停。应用 MUST NOT 因内置模型轮数、连续执行时长或命令时长额度自动暂停 Task 或终止操作；旧配置额度 SHALL 不再触发中断。用户后续对话 SHALL 仍使用完整 Agent 及当前 Harness，Task 暂停不构成工具降级，也不自动恢复后台交付；继续或改变目标 SHALL 遵循明确用户意图及既有版本规则。

#### Scenario: Pause is acknowledged only after work stops
- **WHEN** 用户在 Task 会话请求“暂停任务”，但工具尚未停止
- **THEN** 系统显示暂停处理中并等待停止结果，不提前宣称已暂停
- **AND** 确认停止后保存暂停状态和原因，并通知发起该 Task 的 Main 会话

#### Scenario: The execution allowance is exhausted
- **WHEN** 一次执行超过原内置轮数或时长额度，或者读到包含旧执行额度的已有配置
- **THEN** Agent 和命令继续按实际工作运行，不因这些应用额度被停止或要求用户反复继续

#### Scenario: A new request follows a confirmed pause
- **WHEN** Task 已确认暂停，用户在其对话中询问原因或讨论下一步
- **THEN** TaskLead 使用当前 Harness 读取实际信息并回应，Task 保持暂停，Workers 不因讨论自行继续
- **AND** 后续明确继续时，TaskLead 重读目标并按该版本已选策略恢复工作，尚未选择时先完成策略判断

### Requirement: Agent capabilities survive execution state transitions

Agent SHALL 在 Task 暂停、失败或完成后的用户对话中保留完整基础能力并加载当前适用的 Harness；会话恢复或进程重启后的重建 SHALL 遵循同一规则。系统 MUST NOT 因 Task 状态隐藏命令或编辑工具。默认职责和流程 SHALL 继续有效：TaskLead 对话用于沟通、组织与复核，新实施需求交由 Main 确认，已授权工程工作按当前目标版本的执行策略承担。停止当前调用与后续调用的能力 SHALL 分别处理。

#### Scenario: A completed task receives a new ordinary request
- **WHEN** 用户在已完成 Task 对话中提出文件修改和验证请求
- **THEN** TaskLead 保留完整能力，按 Harness 将新目标交 Main 确认并创建关联 Task，原 Task 保持已完成

#### Scenario: Restore a conversation after restarting the server
- **WHEN** Server 重启后用户再次向 Main 或已有 Task 会话发送消息
- **THEN** 重建后的 Agent 保留完整读写与命令能力，使用当前 Harness 的职责处理请求
- **AND** 不继承旧代码中绕过 Main 确认或覆盖当前策略的角色指令

### Requirement: Implementation delegation requires a readable current plan

Runtime MUST 在准入 Single 直接实施或接受实施委派前按当前 Task、目标版本和实际 schema 检查实施所依赖的适用工件就绪，且 Task 的权威追踪工件至少包含一条有内容的 TODO。合法跳过的工件按当前 schema 处理。缺项、无法读取、目标版本过期或实施已取消时 MUST 给出具体原因并阻止该次实施。失败后 TaskLead 可在原 Task 处理所报告的工件问题并重新申请原策略的实施准入。

#### Scenario: A placeholder cannot start a Worker
- **WHEN** 已有 Task 的 change 缺少必需规格、追踪文件没有有效检查项，或 TaskLead 委派时当前计划已不可读取
- **THEN** 调用返回具体缺项，尚未创建该次 Worker 执行、启动模型调用或记录实施开始
- **AND** TaskLead 可处理所报告的缺项，用户仍可暂停 Task

#### Scenario: A complete plan admits work on the confirmed goal
- **WHEN** 新 Task 的已评审计划或已有 Task 的适用工件就绪，当前目标的 TODO 已可从 Task 详情读回
- **THEN** Runtime 接受已授权的实施委派，包括 schema 合法跳过条件工件的情况

#### Scenario: A stop or newer goal supersedes an in-flight admission
- **WHEN** 检查计划或初始化首个 Worker 期间，Task 被暂停或旧目标被新目标取代
- **THEN** 旧分工不会开始执行或留下虚假的首次开工事实，后续委派使用有效的目标和计划

#### Scenario: Direct work needs the same plan
- **WHEN** TaskLead 选择 Single，但当前计划缺失、校验失败、没有有效 TODO 或准入期间已停止或换版
- **THEN** 系统返回真实原因，不放行该次直接实施动作，不因声明策略而记录开工
- **AND** 同一回复中排在被拒声明后的实施动作不能继续执行，核对或修订计划仍按原授权处理

## ADDED Requirements

### Requirement: Execution strategy belongs to one confirmed goal revision

系统 SHALL 接受当前 TaskLead 对当前获准执行目标的策略事实，仅保存合法的 `single` 或 `multi` 及非空简短公开理由，按 Task 和目标版本关联真实执行。默认 TaskLead 须在一次工具调用中提交策略与首个动作，策略先于对应的首个实施或委派动作生效。策略由 Harness 判断，Runtime MUST NOT 另行评分或发起路由请求。普通进展、前台讨论、目标更新控制或待审检查不得产生实施决定。未参与此约定的既有自定义 Harness 的合法调用方式保持可用。

#### Scenario: Keep the first valid decision
- **WHEN** 同一版本重复提交相同决定、试图修改决定，或 Single 尝试发出实施委派
- **THEN** 相同决定不重复写入，冲突或不相符的实施委派在受理前被拒绝，不产生新的实施 Worker 或覆盖原理由

#### Scenario: Bind the first action to the declaration
- **WHEN** 后台 TaskLead 一次提交策略、公开理由及匹配的首个动作
- **THEN** 系统通过既有工具执行该动作并在同一调用返回真实结果，重复声明不得重放已启动的副作用
- **AND** 仅报告进展仍可用。缺少动作、动作与策略不符或将动作另作同回复的并列调用时，拒绝该组合，不触发实施

#### Scenario: Restore the confirmed route
- **WHEN** 同一目标因暂停、故障、重启或人工退改获准继续
- **THEN** TaskLead 能读取原决定，核对仍有效的成果后继续，不能因失败、等待或恢复自动切换策略
- **AND** 已经开展分工的旧任务沿用已有分工及结算事实，不伪造历史决策

#### Scenario: Bind a new decision only after a goal update
- **WHEN** Main 确认变更，旧执行停止并由 TaskLead 完成计划更新校验，目标版本推进
- **THEN** 新版本在需要实施时重新选择策略，保留旧版历史，迟到的旧决定或动作不能应用到新版本
- **AND** 更新过程中及失败时不能借策略声明启动新实施

### Requirement: The first actual implementation action starts the Task once

系统 SHALL 在 Single 的 TaskLead 首次真实开始获准的实施动作或 Multi 的首个实施 Worker 真正执行分工时，持久记录该 Task 已开工。计划核对、普通进展、策略声明、分工登记及初始化 MUST NOT 独自触发开工。开工事实不得重置或改变按 Task 的 `running` 状态累计的时长。

#### Scenario: Start direct implementation without a Worker
- **WHEN** TaskLead 已核对计划、选择 Single 并开始获准的首个实现或定向测试动作
- **THEN** 原 Task 记录一次真实开工，没有占用 Worker 槽位或合成 Worker 执行，后续修改、重试和恢复不重复开工

#### Scenario: A decision alone cannot start work
- **WHEN** 任务仅选择了策略就被暂停，或首个实施动作尚未开始就被拒绝
- **THEN** 仍可核对已受理的策略和真实阻塞，原先未开工的任务保持未开工，之前的运行时长照常保留
