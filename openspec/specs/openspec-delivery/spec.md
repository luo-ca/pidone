# openspec-delivery Specification

## Purpose

将每个 Task 的需求、设计、实现计划、代码变更和运行成果连成可核对的交付路径。通过真实工件、测试、受控整合和应用运行验证，保证系统报告完成时，用户能够打开符合已确认目标的成果，而非只得到模型的完成自述。

## Requirements

### Requirement: Each task owns one change and workspace

每个 Task MUST 唯一关联一个 OpenSpec change 和一个独立 Git Worktree，TaskLead 与 Workers 在该工作区内协作。系统 SHALL 按当前项目的实际 OpenSpec schema、工件路径和依赖执行方法，不额外强制所有 Task 生成不适用的工件或走固定交付阶段。

新 Task 的 Worktree MUST 在确认创建时准备，实际路径为 `<目标项目根>/.pidone/worktrees/<TaskID>`，由所属项目登记的实际仓库根目录决定。系统 MUST 先核实 Worktree 可用、已评审版本的工件与所选材料交接成功，并核实当前 schema 的适用规划工件及至少一条有效 TODO 可读，再发布 Task Card、创建成功消息并调度。准备或交接失败时，系统 SHALL 在原确认入口提供具体原因并保留当前提案；无法继续使用原版本时，由 Main 提交新版评审。继续任务或更新目标时，系统 MUST 复用该 Task 已记录的工作区。

#### Scenario: Queued tasks have their own registered worktrees
- **WHEN** Task A 正在执行，用户从当前有效提案创建 Task B
- **THEN** B 的卡片出现时，B 在项目的 `.pidone/worktrees/<B 的 TaskID>` 下已有可通过 Git 查询的独立 Worktree，且与 A 的工作区不同
- **AND** A 仍在运行时，B 的 TaskLead 在 B 的工作区核对已就绪计划并组织实施。项目运行数据位于 PiDone 受管的数据目录，B 的工作区仍在其登记的 Git 仓库下

#### Scenario: A failed confirmation can be retried from the same proposal
- **WHEN** 用户确认创建新 Task，Worktree 无法创建或验证，或所审工件与必要材料无法完成交接
- **THEN** 原确认入口显示实际阻塞，看板与 Main 仅在准备成功后发布新 Task
- **AND** 原评审版本仍有效且问题修正时可在同一入口重试。对同一确认重复提交最多生成一个 Task 及其工作区

#### Scenario: Existing tasks retain their saved worktrees
- **WHEN** 用户继续 Task 或更新其目标，且该 Task 已有记录的工作区
- **THEN** Task 沿用同一工作区，包括仍位于旧位置的有效目录

#### Scenario: A confirmed task obtains real engineering references
- **WHEN** Task 开始工程执行
- **THEN** 其 change 和 Worktree 已真实存在并可查询，所有执行和证据能追溯到该 Task
- **AND** 首次展示的 TODO 与用户审阅的任务追踪文件一致，工作区或 change 建立失败时不生成虚假的执行成功记录

#### Scenario: Conditional artifacts follow the active schema
- **WHEN** 当前 schema 或 change 明确允许跳过某个工件
- **THEN** 系统按实际条件处理，不为满足固定流程而制造无必要的需求或文档

#### Scenario: Tasks in different registered projects use their own repositories
- **WHEN** 项目 A、B 在同一 PiDone 服务分别确认 Task
- **THEN** 各 Task 在所属仓库下准备可验证的独立 Worktree 和 OpenSpec change；确认与整合均不作用于另一项目的仓库，已记录的 Worktree 路径继续保留

### Requirement: PiDone provides the OpenSpec CLI used by its workflow

PiDone SHALL 提供锁定版本的 OpenSpec CLI，供源码启动、构建后启动和原生发行包使用。服务端发起的 OpenSpec 工程操作及 Agent 在 PiDone 命令环境中调用的 `openspec` SHALL 使用同一发行版本，依据工作目录解析项目的 OpenSpec 配置、schema 和工件。需要 CLI 时，随包入口缺失或不可用 MUST 明确报告。

#### Scenario: Use the released application without a global OpenSpec install
- **WHEN** 用户在没有全局 `openspec` 的受支持系统上，启动解包后的 PiDone 并打开已配置 OpenSpec 的 Git 项目
- **THEN** 默认 Main 可读取项目 OpenSpec 上下文，在范围确认后写完和校验提案，服务端可将已审 change 交接给新 Task
- **AND** Agent 与服务端使用同一随包 CLI

#### Scenario: Prefer the shipped OpenSpec version in the PiDone workflow
- **WHEN** 宿主机的 `PATH` 中另有不同版本的 `openspec`
- **THEN** PiDone 的工程命令和 Agent 的 `openspec` 调用仍采用随包版本

#### Scenario: Report an unavailable bundled CLI
- **WHEN** 一项 OpenSpec 操作所需的随包 CLI 遗失或无法执行
- **THEN** PiDone 报告随包 CLI 的具体故障，尚未校验完成的提案或 Task 不会被发布为成功

### Requirement: Project Git operations recover a verified working directory

创建任务工作区及本地整合遇到 Git 工作目录异常时，系统 MUST 先核对当前绑定项目与 Git 元数据的归属。若工作目录配置已失效且能验证原绑定目录，系统 SHALL 在本次应用管理的 Git 操作中校正工作目录并继续。若无法核实归属或需要用户决定，系统 SHALL 在发起 Main 会话说明阻塞原因和待确认或修正的事项。路径恢复 MUST 保留 Git 配置、已有文件、已记录的工作区及交付证据。

#### Scenario: A stale Git path can be recovered within the bound project
- **WHEN** Git 的工作目录配置指向不存在的路径，原绑定项目和对应 Git 元数据仍可验证
- **THEN** PiDone 在原绑定项目准备工作区，并能通过同样的路径核验对该项目执行受控整合，无需用户介入或修改 Git 配置
- **AND** 整合仍须通过既有的分支、未提交改动和交付证据校验

#### Scenario: An ambiguous project path needs the user's decision
- **WHEN** 绑定项目目录不可用，或系统无法验证目录与 Git 元数据的归属
- **THEN** PiDone 停止有风险的 Git 写入，在发起 Main 会话说明实际阻塞，并请用户确认或修正项目路径
- **AND** 如尚在首次创建阶段，原目标仍可重试。如 Task 已存在，其身份、工作区和交付历史保留

### Requirement: OpenSpec tracking is the Todo authority

Task Todos 的完成状态 MUST 来自 OpenSpec 实际追踪的检查项；当前默认 schema 使用 tasks.md。系统 SHALL 以当前分工补充执行中状态，不再维护另一份可独立勾选的权威清单。归档后 SHALL 继续能追溯这些检查项和交付依据。

#### Scenario: Plans update the displayed Todos
- **WHEN** 已授权的任务计划修改或检查项完成状态发生变化
- **THEN** Task 查询和 Web UI 展示实际工件中的内容与进度

#### Scenario: Archived tasks remain inspectable
- **WHEN** change 已归档并移动到实际归档位置
- **THEN** 已完成 Task 仍能通过正确工件引用展示其检查项和验收依据

### Requirement: Shared writes and verification preserve evidence integrity

默认 TaskLead SHALL 在同一 Worktree 核对 Main 交接的真实规划工件，按当前目标维护计划，在计划就绪后按策略直接完成或组织 Workers 完成实现、测试和修复，协调修改以避免覆盖已有工作。TaskLead SHALL 复核真实成果并调用正式验证和交付控制工具。协作安排 MUST NOT 通过裁剪基础工具实现。验证 MUST 针对当前目标和实际代码执行，报告真实命令、结果及版本；执行中的普通失败 SHALL 由 TaskLead 按当前策略自行或安排 Worker 修复与复测，不因内置额度中断。等待人工验收期间发现问题仅报告事实、阻止批准，不擅自恢复开发。失败或证据不足 MUST NOT 标为完成。

#### Scenario: Verification fails and work is corrected
- **WHEN** 在实施或正式交付执行中，测试或行为检查发现未满足已确认目标
- **THEN** 系统保留失败结果，TaskLead 在 Single 自行修复和复测，在 Multi 委派 Worker 修复和复测，均须核对新证据，Task 保持未完成

#### Scenario: Worker self-report is insufficient
- **WHEN** TaskLead 或 Worker 仅声称实现或测试已通过，但缺少对应实际执行结果
- **THEN** 系统不得据此推进到已完成

#### Scenario: Work changes after an earlier successful check
- **WHEN** 已有成功验证记录之后，同一目标下的代码再次发生修改
- **THEN** 交付依据当前目标和实际代码重新核对证据，不将旧版本检查结果当作新代码已通过

#### Scenario: Deliver without implementation Workers
- **WHEN** Single 已完成非空 TODO 且没有 Worker，TaskLead 请求正式交付
- **THEN** 零 Worker 不妨碍交付，也不豁免任何检查。仍按目标验证类型核对来源、隔离候选、提交证据、对应版本的自动或人工授权、受控应用和同步、实际整合版本上的独立复验及完成条件
- **AND** 定向测试、策略说明和候选测试不能替代正式复验，缺少必需证据时任务保持未完成

#### Scenario: Handle human feedback in Single
- **WHEN** Single 的候选已送人工验收，用户仅要求检查或补证
- **THEN** 只按原版受理请求核对和补证，不能擅自修复或批准，获准的临时验收检查不改变实施策略
- **AND** 明确要求在原范围修正时先按既有退改规则使旧版失效，再由 TaskLead 在原工作区处理，验证和提交新版本，重新取得授权

### Requirement: Integration uses actual repository state

交付 MUST 包含必要的 Spec 同步与归档、提交、本地受控整合和合入后验证证据。系统 SHALL 核对实际 Git 和 OpenSpec 状态，仅在能够保护已有内容时应用当前任务的成果。无关的已暂存、未暂存、未跟踪及被忽略内容 SHALL 保留原样，且 MUST NOT 被纳入交付提交。超时或中断 MUST NOT 被当作操作未发生的证明。TaskLead SHALL 组织整合与复核，项目实现冲突按当前策略由 TaskLead 自行处理或交 Worker 处理，涉及当前规划内容的冲突由 TaskLead 在确认范围内亲自处理。

#### Scenario: Local integration completes

- **WHEN** 任务修改通过验证并完成本地整合
- **THEN** 记录包含实际代码提交、整合版本、工件处理结果和合入后验证结果
- **AND** 正式检查与首次交付在创建检查点时核实并保护任务来源分支，发布前确认已验证的来源提交仍属于该分支
- **AND** Task 同步写入绑定创建时的 Task 分支和已验证来源提交，保护重叠的本地修改与删除。核实该工作区仍签出预期分支且分支已到达整合提交后，记录同步成功

#### Scenario: Integration or post-integration checks are unresolved

- **WHEN** 工作区存在可能被覆盖的用户改动、整合失败或合入后检查未通过
- **THEN** 系统保留真实原因和用户改动，Task 保持未完成
- **AND** TaskLead 组织确认范围内的修复，或向 Main 汇报需要决策的阻塞

#### Scenario: Unrelated local work coexists with delivery

- **WHEN** 目标工作区有与本次交付无关的本地改动，已确认的任务成果可安全应用
- **THEN** AI 说明保留用户改动并验证成果的计划，随后完成整合和验收
- **AND** 本地修改和暂存状态保持原样，交付提交只包含任务成果及必要的交付工件

#### Scenario: Applying the delivery would overwrite local work

- **WHEN** 应用任务成果将覆盖目标工作区中的用户文件，包括未跟踪或已被忽略的文件
- **THEN** 系统保护原文件和暂存状态，返回具体风险，并保留可供续接的任务成果
- **AND** TaskLead 在独立工作区准备确认范围内可兼容的方案。涉及用户未授权的内容时，AI 说明影响并获得对应授权再继续

#### Scenario: A delivery attempt is interrupted during application

- **WHEN** 应用整合版本期间收到停止或命令结果不明
- **THEN** 系统按实际目标版本及工作区状态确认已经发生的操作，保留可确认的结果
- **AND** 未确认的交付保持未完成，续接从实际状态重新核对
- **AND** 若快进写入了文件但目标分支仍在原提交，释放索引锁前恢复原暂存状态并撤回可安全还原的交付文件。期间出现的新编辑保留并报告
- **AND** 更新已有文件时，候选内容转换失败应保留旧文件以及期间发生的用户编辑或删除
- **AND** 用户暂停仍在准备转换或检出的 Task 时，系统中止 Git 及其过滤器子进程，等待退出后清理临时内容并释放索引锁。已有文件无法按有效的工作区编码转换时，应保留原内容并报告阻塞
- **AND** 回退绕过用户配置的 Git 过滤器，使用检出前的工作区字节恢复可安全撤回的文件。保留并报告并发编辑及来源无法确认的文件
- **AND** 确认项目已合入后，若仅 Task 同步工具中断，工具和卡片保留项目已更新的事实，Task 的同步结果待续接核对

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

系统在准备及应用候选时 SHALL 记录每次未确认成功的交付尝试，包括预览停止失败、未知工程异常及单次工具中断。系统 SHALL 保留已确认的应用状态和诊断。Task 的暂停、删除和服务关闭遵循各自的生命周期。TaskLead SHALL 说明原因、拟采取的做法及预期结果，并在确认范围内处理。需要用户取舍时，AI SHALL 用产品语言给出选项和推荐，接手用户选定后的工程操作。对状态未变的整合阻塞，系统 MUST 停止重复自动调用及同一整合尝试。既有用户回答、按策略修复和交付验证规则 SHALL 继续生效。

交付或复验受阻时，系统 SHALL 在可继续执行的安全边界，先交给 TaskLead 复核已释放占用且尚未处理的分工结果，再判定是否仍须停止。一次结果至多触发一次复核，不是验证通过、重试或写入授权。真实未决决定和用户控制优先。

#### Scenario: A confirmed blocker remains at the end of a lead turn

- **WHEN** 整合工具确认无法安全应用，当前 TaskLead 回合结束，且没有正在处理该问题的分工、未复核的结算、待处理的用户回答或其他可推进的工作
- **THEN** 同一阻塞下重复调用返回已有结果，系统保留原因、下一步及交付记录，通知发起该 Task 的 Main 一次并停止该 Task 的自动续跑。其他 Task 仍可执行和交付
- **AND** 普通输出和重复汇报不会启动同一阻塞的下一次尝试，不轮询、重复派发相同工作或反复汇报等待

#### Scenario: A product decision is needed to continue delivery

- **WHEN** 两个有效方案会产生不同的产品行为，当前目标无法确定取舍
- **THEN** AI 提出一个说明具体影响、推荐做法及后续操作的产品问题
- **AND** 等待期间该 TaskLead 停止自动续跑，有效回答交给同一任务处理一次，由 AI 继续完成适用的工程操作和验证

#### Scenario: A Task waits for a decision from Main before integration

- **WHEN** 受调度的 TaskLead 在调用 `prepare_delivery` 前通过 `ask_main` 将阻碍当前工作的决定交给发起 Main，尚无匹配答复且没有其他可推进的工作
- **THEN** Runtime SHALL 允许已派 Worker 收尾，在回合结束时记录等待事项，只通知 Main 一次，停止该 Task 的自动续跑。其他 Task 可以同时推进
- **AND** 用户作出对应决定或明确要求继续后，Main 可按现有控制条件续接同一 Task 一次。仅重读状态或汇报相同等待时，该 Task 再次进入等待
- **AND** 同一目标和提交上重复已有的成功检查，不能凭新的记录编号或时间开启自动续跑。确实补齐验证后可以再推进一轮，若随后只汇报原等待则再次停下
- **AND** TaskLead 显式标记为仅转告时，当前已授权工作继续按既有规则推进；若具体事项已有有效答复则处理该答复，不再因同一事项停止索要答复

#### Scenario: Engineering work can resolve the problem within scope

- **WHEN** TaskLead 或受委派的 Worker 能在确认范围内修复问题，或当前代码的验证失败需要修复和复测
- **THEN** TaskLead 按原策略继续实施或组织分工，并依据已修正的成果重新核对交付条件
- **AND** 缺少测试证据时，当前目标的同一提交补齐成功验证即可重新核对。兼容性修复以通过验证的新版本作为重试依据
- **AND** 实际整合和验证证据齐备后，按既有完成规则交付

#### Scenario: The project contains the candidate and the Task index is locked

- **WHEN** 项目已合入候选提交，外部 Git 操作持有 Task 工作区的索引锁，导致同步失败
- **THEN** TaskLead 说明项目已更新及同步受阻的原因，Runtime 停止自动续跑。无关的测试通过或进度汇报均不解除该阻塞
- **AND** 用户明确继续后，系统核对目标引用与已有候选，锁已解除时只续办该版本的同步和验证，仍受阻时再次记录原因并停止自动推进
- **AND** 明确继续后若只读取状态并汇报等待，全程没有再次整合，也应保留原阻塞原因并结束本轮

#### Scenario: Conflict repair settles as the lead enters the wait
- **WHEN** 主线存在可兼容改动，分工在任务工作区完成处理并释放占用，结算先于或晚于 TaskLead 进入等待
- **THEN** 原 TaskLead 取得未处理结果一次，复核实际差异及定向复测，验证修复后的来源再准备候选；不会因先前阻塞直接判失败，也不重复应用旧候选
- **AND** 多项结算可合并复核，接收期间到达的新结算不丢失；尚有分工占用时不能启动正式操作

#### Scenario: A failed repair may leave useful changes
- **WHEN** 修复分工失败或仅写入了部分改动并停止写入，原交付仍受阻
- **THEN** TaskLead 取得实际终态和可查成果，核对尚缺工作，范围内能继续则只补缺口；失败不解锁依赖，不能视作全部完成或直接放行同一合并
- **AND** 迟到、重复或失效的结果不触发第二次复核，不越过暂停、待审、目标更换、故障收尾或未确认写入

#### Scenario: A synchronized delivery needs a code repair
- **WHEN** 实际合入并同步后，正式测试或浏览器复验暴露缺陷，原团队完成定位并在同一目标内修复
- **THEN** 保留原版应用、同步与失败证据。仅定位问题不重复合入；成果改变后重新验证来源、准备和验证新候选、提交并按原策略取得本版授权，应用并同步后独立复验，全部通过才交付
- **AND** 不把旧授权候选、旧版通过记录或 Worker 自述移作新版证明；只有同版缺证据或复测时不制造新候选

### Requirement: Formal checks and previews expose actionable Worker blockers

TaskLead 使用 `run_delivery`、`run_check`、`prepare_delivery`、`start_preview`、`browser_check` 或 `submit_delivery` 时，若分工占用阻止正式操作，工具 SHALL 返回 `WORKERS_ACTIVE`、机器可读的 `blockedBy` 和等待事件的动作。阻塞信息 SHALL 反映当前 Task 和目标版本下正在受理或尚未释放的分工，在已有 ID 时包含 ID 与实际状态。后台 TaskLead SHALL 在工具结果可读后结束当前自动调用，等待阻塞解除或有效复核事实。预览缺少对应候选或实际整合版本时，工具 SHALL 报告缺项和当前阶段允许的下一步，不要求提前合并。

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

Web 应用交付 MUST 在候选及实际合入后分别启动成果、确认入口可访问并验证已确认用户行为。测试通过、产物存在或单次 HTTP 成功 MUST NOT 单独构成完成条件。TaskLead SHALL 按当前策略直接实施或组织 Worker 完成实际工作，并核对正式测试、预览及浏览器验证结果；Runtime SHALL 管理受管理的成果进程并如实表示入口可用性。

#### Scenario: The example app is actually usable
- **WHEN** 待办应用进入最终交付检查
- **THEN** 系统已在实际运行的应用中验证新增、完成、删除待办，并记录行为验证结果和运行地址

#### Scenario: Preview cannot run or fails behavior checks
- **WHEN** Web 成果无法启动、入口不可访问或任一验收行为未通过
- **THEN** Task 保持未完成，不返回虚假入口。执行中由 TaskLead 按当前策略自行修复、委派修复或向 Main 说明阻塞；待审按需检查只报告实际结果，不能擅自恢复开发

### Requirement: Verified delivery completes automatically

当 Task 未处于后台 TaskLead 故障收尾且本版已经提交证据、按策略授权并实际整合、同步且通过适用的合并后验证，系统 SHALL 自动完成 Task，发起 Main 汇报可打开的成果、版本及证据，不再要求完成确认。

显式完成和自动收尾 MUST 都核对目标与授权版本、实际整合成果、非空且全部完成的 TODO，以及是否仍有分工、控制工作或用户问题及回答待处理。条件齐备时在下次自动续跑前完成。

每类必需检查 SHALL 使用当前目标、交付版本和实际合入阶段的最新结果，全部通过才可完成。不得先过滤失败；新失败覆盖旧成功，允许复测，其他版本不参与，保留历史。

后台 TaskLead 最终失败后，未交付 Task 在本轮收尾及等待明确恢复期间 MUST NOT 接受显式完成或自动交付。故障前已提交的交付终态 SHALL 保留。

完成后 SHALL 维持 `completed` 终态、成果引用和历史，退出本任务执行，卡片与 Main 消息一致，不停止正式入口或影响其他 Task。

#### Scenario: Main reports a real completed delivery
- **WHEN** Web 应用所有交付条件成立
- **THEN** Task 自动进入已完成，Main 的交付消息包含可直接打开的运行入口、版本和验证结果
- **AND** 待办应用验收样例必须由真实 Agent 与工程工具产出，不以预制模板或模拟事件冒充自动交付

#### Scenario: Finish a verified goal before another automatic invocation
- **WHEN** TaskLead 的整次调用正常结束，尚未显式完成 Task，但当前目标的正式交付条件全部成立且没有团队工作或用户问题及回答待处理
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

#### Scenario: Failure prevents delivery on the last settlement
- **WHEN** 后台 TaskLead 最终失败，最后一个在途 Worker 随后成功，已保存的其他正式证据看似齐备
- **THEN** 失败回合、迟到回调或显式完成请求均不能发布交付或通知 Main 已完成
- **AND** 仅在明确恢复并重新核对当前目标和实际交付条件后，原有完成流程才可生效

#### Scenario: A completed delivery precedes the failure
- **WHEN** 系统已提交交付终态，随后收到该次后台调用的模型错误或清理异常
- **THEN** 保留原结果、交付依据和通知归属，不改为失败，不因该异常重复应用或再发完成消息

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

### Requirement: Delivery blockers identify the unmet condition

正式交付工具 SHALL 在既有阻塞代码和语义上提供当前目标版本、失败阶段与可核实的缺口。信息不足时明确未知或不可读，MUST NOT 推测缺失 ID、泄露其他任务内容或以诊断代替证据。相同未解除的整合阻塞仍沿用原停止与恢复规则。

当能在当前授权范围内确认来源测试被误作候选测试提交时，系统 SHALL 保留原引用拒绝语义并指出所需的检查阶段，帮助调用者修正引用。未知、越界或过期引用不得泄露其他对象是否存在。

#### Scenario: Explain an unfinished checklist
- **WHEN** 整合所依据的权威清单仍有未完成项
- **THEN** `TODOS_UNFINISHED` 反馈能定位实际未完成项，标明截断或无有效条目的情况，允许回到原工件复核
- **AND** 追踪工件无法读取时保留相应错误，不把未知状态解释为已通过

#### Scenario: Explain a missing check for the current source
- **WHEN** 当前来源提交没有通过的最新正式检查
- **THEN** `CHECK_REQUIRED` 反馈标明实际来源提交，区分缺少记录与最新失败并定位已知检查。其他目标、版本和阶段的检查不计入

#### Scenario: Identify the required version for managed previews
- **WHEN** Task 已空闲，但没有可核实的隔离候选或已同步的正式合入版本
- **THEN** 返回 `DELIVERY_NOT_READY`，提示准备候选或核对应用及同步，不启动进程或生成运行证据

#### Scenario: Reject a mixed submission without silently fixing it
- **WHEN** TaskLead 把同一任务的来源检查和有效候选检查一起作为本次候选测试证据提交
- **THEN** 整次提交仍然失败，明确本次需要有效候选证据，不自动删项、改绑、补交或重试，不生成已提交版本或批准决定
- **AND** 纠正引用后按原条件重新校验。最新失败、已更换的运行实例、失效版本、跨任务和伪造的引用均不能通过

### Requirement: A lead can submit known delivery steps together

有权执行正式交付的后台 TaskLead SHALL 可调用 `run_delivery` 连续完成当前阶段已确定的检查。首次调用依次核对计划、验证来源、准备隔离候选并验证候选。TaskLead 根据回执选择并提交证据。Runtime 依照既有策略授权、应用及同步后，可再次调用 `run_delivery` 独立复验正式合入版本。Web 在相应阶段的正式测试通过后启动受管预览，可在同一调用执行已确定的浏览器断言。各步骤 MUST 沿用单步工具的准入、版本核对、工作区保护和留证规则，在工程副作用前校验参数。既有单步工具仍可用。

组合交付回执 SHALL 保留已执行的各步事实，并明确标识本次检查中可供当前提交选取的受管引用及其用途。来源测试不得列为候选提交的测试引用。该提示仅反映回执当时的事实，提交时仍须校验目标、阶段、版本、最新结果、适用的运行实例与授权。

组合交付 SHALL 允许单独指定 `sourceCheck`，省略时沿用 `candidateCheck` 验证来源。`candidateCheck` 与 `mergedCheck` 仍分别负责实际候选和正式合入版本。

#### Scenario: All inputs for the delivery are known
- **WHEN** 当前目标、计划和工作区符合条件，TaskLead 提供各阶段的正式测试和合并消息，Web 同时提供启动命令及已知断言
- **THEN** 系统在一次调用中依次执行当前阶段的步骤并返回真实结果和证据引用，保留原有证据提交及审批规则
- **AND** 来源、隔离候选和正式合入的检查各按其阶段及版本记录，正式预览及浏览器证据绑定实际运行实例
- **AND** 非应用交付使用实际文件或命令结果，在适用阶段通过 `submit_delivery` 提交或追加

#### Scenario: Determine browser steps after inspection
- **WHEN** TaskLead 尚需查看实际页面，提交合法的交付参数但省略浏览器步骤
- **THEN** 成功执行至预览后返回真实入口和仍缺浏览器验证的事实，TaskLead 可通过原工具检查页面并验证
- **AND** 该次调用不产生浏览器通过记录，也不能用成功预览代替交付证据

#### Scenario: Invalid late arguments cause no early side effects
- **WHEN** 提交了无效合并消息、空的验证命令、非法浏览器参数或不受支持的跳步指令
- **THEN** 调用在任何快照、命令、整合、预览启停或检查记录之前被拒绝，反馈指出对应参数，不默默忽略有误的步骤

#### Scenario: A reservation blocks the entire call
- **WHEN** 尚有正在受理、排队、初始化、执行或清理中的分工
- **THEN** 调用返回 `WORKERS_ACTIVE`、实际阻塞项和等待事件动作，无工程副作用，沿用原后台等待与唤醒语义
- **AND** 组合操作已占用工作区时，其他委派、正式操作或第二个组合调用不得插入，独立 Task 仍按原规则推进

#### Scenario: Separate source diagnostics from candidate submission references
- **WHEN** 同一次组合调用产生来源测试 A、候选测试 B，以及绑定候选实例 P 的浏览器检查 C
- **THEN** 过程记录保留 A、B、C 的原始身份和阶段，当前提交可引用的检查中明确列出 B 及 C 与 P 的关系，不将 A 当作候选测试，即使来源与候选提交 SHA 相同
- **AND** 单步检查返回的引用、必要的非应用成品材料和已获准的前后对比证据仍遵守各自原有规则

#### Scenario: A receipt is not a durable grant
- **WHEN** 当前回执只到预览、出现阻塞、检查未通过，或实际应用和同步后取得新的正式验证结果
- **THEN** 没有成功浏览器断言时不产生可用运行证据。回执不得把未执行步骤标为通过，受阻时保留原失败位置和后续操作
- **AND** 整合后只提示本次正式复验适用的引用，不能把候选引用当作正式复验，已有提交的追加规则和人工授权入口不变

#### Scenario: The change is active only in the source
- **WHEN** `sourceCheck` 验证实现及活跃 change，而 `candidateCheck` 验证归档后的实际交付内容
- **THEN** 来源命令仅在来源执行，候选命令在隔离候选执行，正式合入并同步后单独执行 `mergedCheck`；不把已归档 change 当作活跃 change 检查
- **AND** 非法来源参数在工程副作用前被拒绝，来源命令失败则保留来源诊断，不准备候选，也不回退到其他命令冒充通过

#### Scenario: An existing caller provides no separate source command
- **WHEN** 合法旧调用只给出 `candidateCheck` 和 `mergedCheck` 作为测试参数
- **THEN** 仍按原先顺序和阶段执行并分别留证，未省略来源检查或合入后复验

### Requirement: Combined delivery stops at the first unresolved step

组合交付 MUST 在首个失败、阻塞、控制状态失效或副作用未确认处停止，说明已完成、未完成与待核实的步骤。恢复 SHALL 依赖当前工程事实、原有记录与有效授权，不能从头自动重放。一次组合调用本身不授予完成资格，显式和自动完成继续使用同一套现有条件。

#### Scenario: Source verification fails or the candidate changes
- **WHEN** 来源或候选测试非零退出，或检查后来源提交、工作区改动或目标版本使证据失效
- **THEN** 在当前步骤停止，不启动后续验证或预览。保留真实检查结果或输入变化错误，修复后按当前版本重新检查

#### Scenario: An integration attempt is blocked or uncertain
- **WHEN** 本地整合遇到目标冲突、来源归属异常或中断后无法判明是否已写入
- **THEN** 依照现有整合规则保留尝试及已知应用状态，不自动重试或执行后续验证，未确认时先核实 Git 引用与工作区
- **AND** 原阻塞未解除时，改用单步或组合调用均不能绕过阻塞。已合入但同步未完成时只续办必要的同步与验证

#### Scenario: A later step fails after a confirmed merge
- **WHEN** 已确认本地整合，随后整合后检查失败、预览未启动或浏览器断言失败
- **THEN** 返回实际整合提交和失败位置，保留已发生的副作用与证据，不自动回滚、重复合并或宣布交付
- **AND** 当前版本未变时可用单步工具补足未通过的环节。需要改动代码时重新验证新候选，较新失败仍覆盖旧成功

#### Scenario: Control changes during execution
- **WHEN** 组合执行期间发生暂停、删除、目标更新、工具取消或服务关闭
- **THEN** 中止可取消的活动，不再开始后续步骤，等待所属活动停止并按原规则核实已发生的动作，释放占用且不以迟到结果推进旧目标
- **AND** 处于后台 Lead 故障收尾、前台讨论或目标更新控制中的调用不能借此入口发起交付

#### Scenario: Completion still uses current evidence and input ownership
- **WHEN** 组合操作返回，当前尚有待处理的用户问题或回答、失效入口、较新失败，或后台 Lead 本轮最终失败
- **THEN** 组合回执不会越过原完成条件，也不自行消费用户回答或提交完成
- **AND** 正常调用中证据完整且无阻塞时，沿用原显式或回合结束后的自动完成和 Main 通知去重规则
