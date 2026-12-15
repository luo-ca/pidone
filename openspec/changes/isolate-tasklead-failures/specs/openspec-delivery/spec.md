# Spec Delta

## MODIFIED Requirements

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
