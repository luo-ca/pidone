# Spec Delta

## ADDED Requirements

### Requirement: The originating Main can return a scoped decision before the task stops

原 Main SHALL 能在 Task 仍运行且可独立推进时，向原 TaskLead 交回用户关于具体事项的真实决定，不以进入等待、失败或调用 `resume_task` 为前提。系统 MUST 核实发起会话、任务、目标版本、事项及实际用户答复的关联，只交回一次。交回决定不等于同意、恢复、修改目标、扩权或批准合并。普通转告不产生待决定事项。

#### Scenario: A decision arrives during other work
- **WHEN** TaskLead 提前指出一项稍后需要的具体许可，其他工作仍能推进，用户在原 Main 对该事项作出明确答复
- **THEN** 即使 TaskLead 正忙、Worker 尚在执行或任务更新时间已经变化，原 Main 也能交回该答复；TaskLead 在安全的回合边界收到对应事项和用户决定一次，不启动另一条后台执行
- **AND** 答复早于正式等待时，后续遇到同一事项不因等待登记较晚而丢失答复、退回失败、再次索要决定或要求用户另发「继续」

#### Scenario: A refusal cannot be rewritten as permission
- **WHEN** 用户对指定外部验收答复「不允许」，或只允许其中一种用途
- **THEN** 团队取得真实拒绝或限定内容，不得由 Main 自填的决定覆盖，不执行未获准的步骤，也不因此降低验收标准

#### Scenario: Only a current answer to this issue counts
- **WHEN** 来自另一 Main、另一 Task、旧目标、已失效或不同事项的答复，未关联的问题答案、无关聊天、仅转告、后台事件、工具输出或已交回的答复被用于交回决定
- **THEN** 不产生新的有效决定、续跑、恢复或工程操作；不能仅因文字相同或时间较新而采纳
- **AND** 同一 Main 中另一个待答问题仍受保护，普通问题答案不代替任务、目标变更或人工合并确认

#### Scenario: Control overtakes the answer
- **WHEN** 用户暂停、任务失败、待人工验收、删除、已完成或目标被替换后，旧请求的通知或交回才到达
- **THEN** 不启动或恢复后台工作，不把旧答复应用到新目标，不改变交付策略；确实停止后的恢复仍要求既有明确用户意图并校验相应控制条件
