# Spec Delta

## MODIFIED Requirements

### Requirement: A lead can submit known delivery steps together

有权执行正式交付的后台 TaskLead SHALL 可调用 `run_delivery` 连续完成当前阶段已确定的检查。首次调用依次核对计划、验证来源、准备隔离候选并验证候选。TaskLead 根据回执选择并提交证据。Runtime 依照既有策略授权、应用及同步后，可再次调用 `run_delivery` 独立复验正式合入版本。Web 在相应阶段的正式测试通过后启动受管预览，可在同一调用执行已确定的浏览器断言。各步骤 MUST 沿用单步工具的准入、版本核对、工作区保护和留证规则，在工程副作用前校验参数。既有单步工具仍可用。

组合交付回执 SHALL 保留已执行的各步事实，并明确标识本次检查中可供当前提交选取的受管引用及其用途。来源测试不得列为候选提交的测试引用。该提示仅反映回执当时的事实，提交时仍须校验目标、阶段、版本、最新结果、适用的运行实例与授权。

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
