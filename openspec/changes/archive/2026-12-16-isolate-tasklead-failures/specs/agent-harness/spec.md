# Spec Delta

## ADDED Requirements

### Requirement: The lead reconciles work after an authorized restart

故障后获准继续原 Task 时，默认 TaskLead SHALL 在原会话核对当前目标版本、实际计划、工作区、分工结算及有效检查，区分已完成产物、部分写入和待确认副作用。仅对仍缺失的工作用新分工 ID 委派，保留已有成果及新旧分工归属。实际结果无法确认的操作 MUST NOT 直接重放。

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
