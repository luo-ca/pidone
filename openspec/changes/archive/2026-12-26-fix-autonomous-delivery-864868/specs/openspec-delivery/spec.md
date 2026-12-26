# Spec Delta

## MODIFIED Requirements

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
