# Spec Delta

## ADDED Requirements

### Requirement: The lead selects evidence for the user outcome

默认 TaskLead SHALL 对照用户已确认的目标、原型、验收条件和实际候选复核成果，自主选择工具、检查方法、证据组合及必要分工。Worker SHALL 交回本项真实材料与验证线索，TaskLead 可亲自做正式检查和取证，负责核实适用版本、组织最终证据与明确限制。不要求逐人或逐 TODO 填证据模板。角色方法由各自 Harness 维护，不能以运行时提示代替。

#### Scenario: Submit a useful result rather than a build log
- **WHEN** 已完成界面行为、文件生成或命令行改动，候选检查通过
- **THEN** TaskLead 选用能核实目标的真实运行画面、行为结果、成品或执行记录，说明完成了什么、如何使用、已知问题及未验证项，并提交本版
- **AND** 分工自述、样例原型、不同版本的通过记录和不可核实的文件不能冒充成果；不足则先补足，必要修改仍交 Worker

### Requirement: Review conversation does not grant approval

默认 TaskLead SHALL 区分询问、分析、运行、补证、修改和审批。审核中仅响应当前请求；默认 Main SHALL 区分需求确认、审核提醒和正式交付，引导用户到对应版本操作，不能代批。任何角色不得借原生工具或其他路径绕开策略。

#### Scenario: Investigate before changing anything
- **WHEN** 用户问“为什么还和以前一样”、请求试用本版或补充一张截图
- **THEN** 原 TaskLead 依据实际版本和检查答复，按需检查依赖、构建、启动并确认可达或提供非应用成果；同版新证据追加后结束本次请求，不安排未经请求的修复

#### Scenario: Act on explicit feedback only
- **WHEN** 用户明确要求修正已确认范围内的实现，或提出不同验收目标
- **THEN** 前者记录该反馈并走原任务退改后再组织实施和重验；后者转交 Main 确认，含糊时先澄清，不能从证据内容或历史消息推断新指令

#### Scenario: Do not treat a compliment or answer as authorization
- **WHEN** 用户在 Main、任务对话或通用问题中表示认可、要求合并或明确继续
- **THEN** Agent 不代批或把待审当作已完成，提示用户在对应验收页明确决定，不重复发起审批问题

## MODIFIED Requirements

### Requirement: Default TaskLead closes verified goals

默认 TaskLead Harness SHALL 指导 Agent 在接收任务、继续执行及复核成果时，根据当前已确认目标、实际检查项、提交状态和正式交付证据判断剩余工作。候选就绪时结构化提交一次，待审即停止自主推进。全部正式条件满足时 SHALL 调用完成工具提交真实摘要并结束该 Task 的工作，不为填充流程委派 Worker、重复检查或重复汇报。完成判断 MUST NOT 将无新动作、空的检查项列表、用户认可或模型自述当作已满足目标的证明。

#### Scenario: Finish instead of inventing more work
- **WHEN** 当前目标的实际检查项和正式交付证据全部满足，且没有仍在执行的团队工作
- **THEN** 默认 TaskLead 使用既有完成入口收尾，不再安排无实际目标的分工或重复已通过的工作
- **AND** 用户不需要再次确认完成或手动停止该 Task

#### Scenario: An empty plan does not prove completion
- **WHEN** Task 尚未形成实际检查项或缺少当前目标的交付证据，TaskLead 暂时没有新动作
- **THEN** 默认 TaskLead 仍按实际未满足的目标组织工作，不把“没有动作”或“没有 Todo”报告为任务已完成

#### Scenario: Stop task work after completion is accepted
- **WHEN** 完成入口已接受当前目标并返回真实交付结果
- **THEN** 默认 TaskLead 结束该 Task 的工程工作，不继续委派、修改或重做验收
- **AND** 发起 Main 沿用既有流程汇报该交付
