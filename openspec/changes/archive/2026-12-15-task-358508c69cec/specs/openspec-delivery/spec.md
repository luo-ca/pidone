# Spec Delta

## ADDED Requirements

### Requirement: Verify the actual isolated candidate before submission

交付 SHALL 在保护已登记实施工作区的前提下，核实实际仓库、目标、计划、完成的非空 TODO 和当前任务来源提交的最新正式测试，按需同步规格及归档，在隔离工作区构造将被应用的真实候选。候选目录是交付使用的受管隔离资源，不是另一份 Task 实施工作区或新的 change。准备、检查、运行和提交本身 MUST NOT 更新目标分支、覆盖原任务工作区、发布正式整合结果或宣称已交付。候选在待审核期间须可核实、运行及复验。

#### Scenario: Review the merged contents before publication
- **WHEN** 已验证的任务来源和目标各有独立改动，候选还包含必要归档
- **THEN** 正式候选检查和运行针对合并了两边改动及归档的实际版本；待审时项目目标未前移，实施工作区仍可用于退改，版本记录可区分原提交、归档来源、目标和候选
- **AND** 停止和按需重启候选只影响该版本，不能借用其他任务或已整合版本的进程

#### Scenario: Preparation fails or inputs drift
- **WHEN** 校验或归档失败、合并冲突、来源变脏、目标或工作区归属改变，或候选检查前后输入不一致
- **THEN** 未验证的成果不提交、不应用，报告具体缺项，保留用户文件及可续接工作；新成果须重新准备和验证

### Requirement: Evidence is an inspectable versioned submission

两种模式 SHALL 经过同一结构化提交，包含实际成果与用法摘要、非空证据、已知限制和未验证项。每项证据关联任务、目标、交付版本、阶段、来源、时间、标题、证明内容和查看方式。系统 MUST 核实真实检查、材料或运行实例的存在、归属、版本、完整性及可读性；说明文本或任意 URL 不作验证结果。静态材料与历史版本独立保留，动态入口按实际可用性展示。

#### Scenario: Select evidence appropriate to the goal
- **WHEN** TaskLead 为界面、文件、CLI、文档或对比任务提交与目标有关的材料
- **THEN** 可引用实际浏览器报告与截图、录屏、产物文件、文档、命令输出、测试结果、配对的前后材料或受管理运行入口，不要求每种都提供
- **AND** 对比明确区分基线和本版；停止进程、修改工作区或同名文件重新生成后仍可读取已提交的静态内容

#### Scenario: Reject unverifiable evidence
- **WHEN** 两种模式任一提交只有自述、伪造通过结果、原型冒充运行截图、越界路径、跨任务或错版引用、丢失或内容不符的文件
- **THEN** 无效来源不能获得相应证据身份，提交明确失败，不进入待审或应用；合法历史引用不被覆盖
- **AND** 此后发现必需证据已损坏或无法重新核实，阻止决定、应用或完成，历史本身不改写为新结果

### Requirement: Verification matches the deliverable and the phase

工程交付 MUST 按已确认的成果约束分别验证候选及实际合入版本。Web 成果各阶段均需正式测试、真实可用的受管运行入口和浏览器行为断言。明确为非应用的文件、文档或命令行成果须有针对真实产物的正式检查与打开或执行证据，不要求虚设 Web 服务。不能通过提交字段、证据类型或未启动预览降低验证要求。任一阶段的最新必需检查失败均阻止该阶段通过。

#### Scenario: Use the reviewed verification target
- **WHEN** 用户审阅新提案或目标变更，交付对象明确仅为非应用成果
- **THEN** 相应验证约束在审阅中可见，确认后随目标修订绑定。未声明、混合或无法确认时保留 Web 门槛；交付工具、证据、任务恢复及过期目标不得改动它

#### Scenario: Recheck even when the code identity matches
- **WHEN** 候选恰为实际整合提交，已有成功浏览器或命令报告
- **THEN** 合并后仍须取得本阶段独立的实际结果，来源检查、候选检查和旧目标记录不能充当最终结果；最新失败优先，修复或同版有效复测后再判定

#### Scenario: A web result cannot opt out by attaching a file
- **WHEN** 需验收页面行为但 Agent 只给文件或 HTTP 成功记录，或者未确定是否可免除浏览器验证
- **THEN** 保留 Web 要求，不允许提交或完成；未满足的条件可见

#### Scenario: Deliver an actual non-application result
- **WHEN** 已确认成果仅为报告或 CLI，候选与整合后均完成针对实际内容或执行行为的正式验证
- **THEN** 用户可打开对应文件或查阅命令、输出和检查结果，正式交付指向实际成果，不生成虚假 URL 或错误的服务停止提示

### Requirement: Apply only the authorized candidate

写入前系统 MUST 重获目标分支整合权，复核当前项目及 Task 归属、目标与交付修订、工作区状态、已验证任务来源、归档后来源、目标分支与提交、候选提交及对应授权和验证。仅可应用同一份获授权候选。未提交、未获授权、失效、已停止或无法核实状态的请求不得更新目标。工程写入与同步中断后 SHALL 以真实引用核对已发生的步骤。

#### Scenario: A stale decision cannot follow another candidate
- **WHEN** 目标修订、任务分支、来源、目标提交或候选在提交或批准后发生变化
- **THEN** 原授权失效，不用新提交替换已批准版本；重新准备、验证及提交，人工模式再次待审

#### Scenario: Reconcile an interrupted application
- **WHEN** 写入结果不明，或目标已包含授权候选但任务工作区尚未同步
- **THEN** 先查目标和工作区，确认已应用则仅续办缺失同步或验证；不明时保留阻塞，不盲目重放、回滚或宣称完成
- **AND** 合并后验证失败保留已合并事实，若修复改变成果则新候选须重新经过策略授权

## MODIFIED Requirements

### Requirement: Shared writes and verification preserve evidence integrity

默认 TaskLead SHALL 在同一 Worktree 核对 Main 交接的真实规划工件，按当前目标维护计划，并组织 Workers 在计划就绪后完成实现、测试和修复，协调修改以避免覆盖已有工作。TaskLead SHALL 复核真实成果并调用正式验证和交付控制工具。协作安排 MUST NOT 通过裁剪基础工具实现。验证 MUST 针对当前目标和实际代码执行，报告真实命令、结果及版本；执行中的普通失败 SHALL 由 TaskLead 安排 Worker 修复与复测，不因内置额度中断。等待人工验收期间发现问题仅报告事实、阻止批准，不擅自恢复开发。失败或证据不足 MUST NOT 标为完成。

#### Scenario: Verification fails and work is corrected
- **WHEN** 在实施或正式交付执行中，测试或行为检查发现未满足已确认目标
- **THEN** 系统保留失败结果，TaskLead 安排 Worker 修复和复测并核对新证据，Task 保持未完成

#### Scenario: Worker self-report is insufficient
- **WHEN** Worker 仅声称实现或测试已通过，但缺少对应实际执行结果
- **THEN** 系统不得据此推进到已完成

#### Scenario: Work changes after an earlier successful check
- **WHEN** 已有成功验证记录之后，同一目标下的代码再次发生修改
- **THEN** 交付依据当前目标和实际代码重新核对证据，不将旧版本检查结果当作新代码已通过

### Requirement: Delivery merge commits describe the verified task changes

PiDone 正式交付在目标分支新建的双父合并提交 MUST 使用 `type(scope): subject` 或省略 scope 的 Conventional Commits 消息。Subject MUST 非空、最多 50 字符且末尾无句号。消息 SHALL 支持用空行分隔的可选正文和 footer，以及通过 `!` 或 `BREAKING CHANGE:` 标明破坏性变更。默认 TaskLead SHALL 根据当前目标的实际已验证改动选择 type，使用动词原形开头的祈使句概括成果，并在调用 `prepare_delivery` 时传入完整的 `message`。

#### Scenario: Inspect the merge commit after local integration

- **WHEN** 已验证的 Task 使用含有效标题及可选正文或 footer 的消息完成正式整合，且 Git hooks 未改写消息
- **THEN** 目标分支上的新提交有两个父提交，实际消息包含该标题及传入的正文和 footer

#### Scenario: Correct malformed input before integration

- **WHEN** TaskLead 调用 `prepare_delivery` 时缺少消息，或消息不满足可校验的格式
- **THEN** 工具在停止预览或执行整合写入前返回可修正的输入错误
- **AND** TaskLead 提交修正后的消息即可按既有验证和整合条件继续

#### Scenario: A repository hook leaves an invalid merge message

- **WHEN** Git 在临时工作区创建合并提交后，实际消息不满足可校验的格式
- **THEN** 工具报告具体格式错误，目标分支保持在原提交

#### Scenario: Resume the synchronization of a published merge

- **WHEN** 合并提交已应用到目标分支，Task 工作区同步中断，随后使用有效工具参数续接
- **THEN** 系统核对该次应用事实及授权，复用同一合并提交及其消息，完成剩余同步和验证

### Requirement: Concurrent deliveries integrate sequentially into the same target branch

同一项目内向同一目标分支交付的 Task MUST 依次整合。每个 Task SHALL 在轮到自己时读取最新目标提交，并在写入前重核目标分支、目标提交、已验证的来源提交及授权候选。旧候选不再匹配时释放整合权，重新准备、验证、提交和授权；验证、人工等待及补证不占用整合权。等待合入仅影响本次整合请求。各 Task SHALL 针对自己实际合入的版本分别完成后续验证。

#### Scenario: Compatible concurrent deliveries preserve both changes

- **WHEN** 两个 Task 从同一目标提交出发，各自验证了互不冲突的修改，并同时请求合入同一目标分支
- **THEN** 先获整合权的有效版本先应用，后一项基于新目标重建并验证提交。自动模式无须用户操作即可继续，人工模式在用户批准新版后继续，成功后最终分支包含两项修改
- **AND** 每个 Task 的合入记录、工作区同步和随后产生的验证证据均对应其自己的整合版本

#### Scenario: A stopped task abandons its pending integration

- **WHEN** A 正在整合，B 等待整合同一分支，用户暂停 B
- **THEN** B 的等待可随暂停结束，无需等待 A 完成。即使随后轮到 B，这次已停止的请求也不会写入目标分支
- **AND** A 的整合和其他有效的整合请求可以继续

### Requirement: Integration blockers stop automatic delivery retries

系统在准备及应用候选时 SHALL 记录每次未确认成功的交付尝试，包括预览停止失败、未知工程异常及单次工具中断。系统 SHALL 保留已确认的应用状态和诊断。Task 的暂停、删除和服务关闭遵循各自的生命周期。TaskLead SHALL 说明原因、拟采取的做法及预期结果，并在确认范围内处理。需要用户取舍时，AI SHALL 用产品语言给出选项和推荐，接手用户选定后的工程操作。对状态未变的整合阻塞，系统 MUST 停止重复自动调用及同一整合尝试。既有用户回答、Worker 修复和交付验证规则 SHALL 继续生效。

#### Scenario: A confirmed blocker remains at the end of a lead turn

- **WHEN** 整合工具确认无法安全应用，当前 TaskLead 回合结束，且没有正在处理该问题的分工或待处理的用户回答
- **THEN** 同一阻塞下重复调用返回已有结果，系统保留原因、下一步及交付记录，通知发起该 Task 的 Main 一次并停止该 Task 的自动续跑。其他 Task 仍可执行和交付
- **AND** 普通输出和重复汇报不会启动同一阻塞的下一次尝试

#### Scenario: A product decision is needed to continue delivery

- **WHEN** 两个有效方案会产生不同的产品行为，当前目标无法确定取舍
- **THEN** AI 提出一个说明具体影响、推荐做法及后续操作的产品问题
- **AND** 等待期间该 TaskLead 停止自动续跑，有效回答交给同一任务处理一次，由 AI 继续完成适用的工程操作和验证

#### Scenario: A Task waits for a decision from Main before integration

- **WHEN** 受调度的 TaskLead 在调用 `prepare_delivery` 前通过 `ask_main` 将阻碍当前工作的决定交给发起 Main
- **THEN** Runtime SHALL 允许已派 Worker 收尾，在回合结束时记录等待事项，只通知 Main 一次，停止该 Task 的自动续跑。其他 Task 可以同时推进
- **AND** 用户作出对应决定或明确要求继续后，Main 可续接同一 Task 一次。仅重读状态或汇报相同等待时，该 Task 再次进入等待
- **AND** 同一目标和提交上重复已有的成功检查，不能凭新的记录编号或时间开启自动续跑。确实补齐验证后可以再推进一轮，若随后只汇报原等待则再次停下
- **AND** TaskLead 显式标记为仅转告时，当前已授权工作继续按既有规则推进

#### Scenario: Engineering work can resolve the problem within scope

- **WHEN** Worker 能在确认范围内修复问题，或当前代码的验证失败需要修复和复测
- **THEN** TaskLead 继续组织实际工作，并依据已修正的成果重新核对交付条件
- **AND** 缺少测试证据时，当前目标的同一提交补齐成功验证即可重新核对。兼容性修复以通过验证的新版本作为重试依据
- **AND** 实际整合和验证证据齐备后，按既有完成规则交付

#### Scenario: The project contains the candidate and the Task index is locked

- **WHEN** 项目已合入候选提交，外部 Git 操作持有 Task 工作区的索引锁，导致同步失败
- **THEN** TaskLead 说明项目已更新及同步受阻的原因，Runtime 停止自动续跑。无关的测试通过或进度汇报均不解除该阻塞
- **AND** 用户明确继续后，系统核对目标引用与已有候选，锁已解除时只续办该版本的同步和验证，仍受阻时再次记录原因并停止自动推进
- **AND** 明确继续后若只读取状态并汇报等待，全程没有再次整合，也应保留原阻塞原因并结束本轮

### Requirement: Formal checks and previews expose actionable Worker blockers

TaskLead 使用 `run_check`、`prepare_delivery`、`start_preview`、`browser_check` 或 `submit_delivery` 时，若分工占用阻止正式操作，工具 SHALL 返回 `WORKERS_ACTIVE`、机器可读的 `blockedBy` 和等待事件的动作。阻塞信息 SHALL 反映当前 Task 和目标版本下正在受理或尚未释放的分工，在已有 ID 时包含 ID 与实际状态。后台 TaskLead SHALL 在工具结果可读后结束当前自动调用，等待阻塞解除或有效复核事实。预览缺少对应候选或实际整合版本时，工具 SHALL 报告缺项和当前阶段允许的下一步，不要求提前合并。

#### Scenario: A check or preview is requested while the worktree is reserved by Workers

- **WHEN** 受调度的 TaskLead 请求正式检查或预览，当前有排队、启动、执行或撤销收尾中的分工，或有尚在受理的委派
- **THEN** 工具返回 `WORKERS_ACTIVE`、实际阻塞清单和 `action: wait_for_events`。尚未产生分工 ID 的受理过程按其已知阶段表示
- **AND** 这次请求不产生 Git 快照、检查命令、检查记录或预览进程。在相同阻塞下，等待本身不触发新的模型请求或重复工程操作

#### Scenario: Review while a gate is still blocked

- **WHEN** 等待期间产生有效的 Worker 写入复核或分工结算事实
- **THEN** 原 TaskLead 可在既有调度规则下消费事实。再次请求门禁时以当时的分工占用为准，复核不会放宽工作区互斥或正式交付条件

#### Scenario: Integration is the next available action

- **WHEN** 当前工作区可用于正式操作，TaskLead 调用 `start_preview`，该任务尚未准备候选且尚未整合
- **THEN** 工具提示先准备候选；具备已核实候选后即可在隔离工作区启动，正式合入后只允许用实际整合版本进行最终运行验证

### Requirement: Delivery includes a running verified application

Web 应用交付 MUST 在候选及实际合入后分别启动成果、确认入口可访问并验证已确认用户行为。测试通过、产物存在或单次 HTTP 成功 MUST NOT 单独构成完成条件。TaskLead SHALL 组织 Worker 完成实际工作，并核对正式测试、预览及浏览器验证结果；Runtime SHALL 管理受管理的成果进程并如实表示入口可用性。

#### Scenario: The example app is actually usable
- **WHEN** 待办应用进入最终交付检查
- **THEN** 系统已在实际运行的应用中验证新增、完成、删除待办，并记录行为验证结果和运行地址

#### Scenario: Preview cannot run or fails behavior checks
- **WHEN** Web 成果无法启动、入口不可访问或任一验收行为未通过
- **THEN** Task 保持未完成，不返回虚假入口。执行中由 TaskLead 安排 Worker 修复或向 Main 说明阻塞；待审按需检查只报告实际结果，不能擅自恢复开发

### Requirement: Verified delivery completes automatically

当本版已经提交证据、按策略授权并实际整合、同步且通过适用的合并后验证，系统 SHALL 自动完成 Task，发起 Main 汇报可打开的成果、版本及证据，不再要求完成确认。

显式完成和回合结束自动收尾 MUST 核对同一套正式交付条件：当前目标与授权版本一致、实际整合版本及成果有效、真实 TODO 非空且全部完成，无未结分工、控制工作、用户问题或待交接回答。条件齐备时在下次自动续跑前完成；否则按真实状态等待或继续。空转、空计划、旧证据、模型自述或批准本身不能替代正式条件。

每类必需检查 SHALL 使用当前目标、交付版本和实际合入阶段的最新结果，全部通过才可完成。不得先过滤失败；新失败覆盖旧成功，允许复测，其他版本不参与，保留历史。

完成后 SHALL 维持 `completed` 终态、成果引用和历史，退出本任务执行，卡片与 Main 消息一致，不停止正式入口或影响其他 Task。

#### Scenario: Main reports a real completed delivery
- **WHEN** Web 应用所有交付条件成立
- **THEN** Task 自动进入已完成，Main 的交付消息包含可直接打开的运行入口、版本和验证结果
- **AND** 待办应用验收样例必须由真实 Agent 与工程工具产出，不以预制模板或模拟事件冒充自动交付

#### Scenario: Finish a verified goal before another automatic invocation
- **WHEN** TaskLead 的整次调用结束，尚未显式完成 Task，但当前目标的正式交付条件全部成立且没有团队工作或用户问题及回答待处理
- **THEN** 系统在下一轮自动调用前将该 Task 标为已完成并保留真实交付结果
- **AND** 不为补一次完成动作而继续调用模型或要求用户介入

#### Scenario: Missing or outdated evidence keeps the goal unfinished
- **WHEN** 当前目标仍有未完成检查项、实际检查项为空，或正式交付所需的版本、成功验证及运行成果不齐或不匹配
- **THEN** 系统不自动完成该 Task，保留原有未完成目标的执行规则
- **AND** 重复回复、没有新动作或一次普通命令成功不能代替正式完成条件

#### Scenario: A newer failed check prevents completion
- **WHEN** 当前目标和整合版本的一类必需检查曾成功，但该类最新检查失败，其他完成条件已满足
- **THEN** 显式完成及自动收尾均不将 Task 标为已完成，保留正常修复和复测路径
- **AND** 旧成功不能掩盖较新的失败，也不生成交付结果

#### Scenario: A successful recheck permits completion
- **WHEN** 上述失败之后，该类检查在当前目标和整合版本复测成功，其他适用检查的最新结果及其他完成条件也满足
- **THEN** Task 可以正常完成，交付引用当前生效的检查，完整验证历史仍然可查
- **AND** 其他目标或版本的失败不阻止本次完成

#### Scenario: Active team work and user answers retain their ownership
- **WHEN** TaskLead 调用结束时仍有 Worker 初始化或执行，或该 TaskLead 有待处理的用户问题及回答
- **THEN** 自动完成判断不提前结束这些工作，也不越过用户回答处理
- **AND** 用户问题继续按既有规则阻止自动续跑，Worker 的完成不会代替用户回答

#### Scenario: An early answer is consumed before completion
- **WHEN** 用户在提问的 TaskLead 本轮调用结束前已提交有效回答，而当前目标的其他完成条件均已满足
- **THEN** 界面保存已回答状态，执行方在结束当前调用后收到该答案恰好一次
- **AND** 显式完成及自动收尾均不得越过尚未交接的回答；答案处理后才按当前目标判断完成

#### Scenario: A completed task releases its execution slot
- **WHEN** 两个 Task 并行执行，其中一个完成了收尾
- **THEN** 已完成 Task 释放自身的后台执行，另一个 Task 持续推进，用户无需清理或再次确认
- **AND** 已完成 Task 保留真实进度、交付历史与有效运行入口

#### Scenario: Explicit and automatic completion publish one delivery
- **WHEN** 同一目标已通过显式完成动作或自动完成判断进入已完成，完成事实随后再次被查询或处理
- **THEN** 系统保持原完成状态和成果，不重新执行该 Task 或制造第二份交付
- **AND** 发起 Main 的既有完成消息去重规则继续生效
