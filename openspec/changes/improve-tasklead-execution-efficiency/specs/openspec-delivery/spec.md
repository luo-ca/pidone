# Spec Delta

## ADDED Requirements

### Requirement: Delivery blockers identify the unmet condition

正式交付工具 SHALL 在既有阻塞代码和语义上提供当前目标版本、失败阶段与可核实的缺口。信息不足时明确未知或不可读，MUST NOT 推测缺失 ID、泄露其他任务内容或以诊断代替证据。相同未解除的整合阻塞仍沿用原停止与恢复规则。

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

### Requirement: A lead can submit known delivery steps together

有权执行正式交付的后台 TaskLead SHALL 可调用 `run_delivery` 连续完成当前阶段已确定的检查。首次调用依次核对计划、验证来源、准备隔离候选并验证候选。TaskLead 根据回执选择并提交证据。Runtime 依照既有策略授权、应用及同步后，可再次调用 `run_delivery` 独立复验正式合入版本。Web 在相应阶段的正式测试通过后启动受管预览，可在同一调用执行已确定的浏览器断言。各步骤 MUST 沿用单步工具的准入、版本核对、工作区保护和留证规则，在工程副作用前校验参数。既有单步工具仍可用。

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
