# Spec Delta

## ADDED Requirements

### Requirement: A terminal background lead model failure preserves started Workers

仅当正常交付中的后台 TaskLead 模型调用已最终失败、该调用已结束、无未确认的 Lead 工具副作用且 Task 仍可安全执行时，系统 SHALL 隔离该故障。系统 MUST 立即停止本轮新委派与新开工，允许故障边界前已实际开工的 Worker 继续并按自身真实结果结算。未实际开工的已受理项 SHALL 撤销并完成清理。独立 Task 保持原有执行。

#### Scenario: A model error is final after recovery
- **WHEN** 后台 Lead 遇到最终模型错误或阻止本次生成完成的压缩失败，A 已开工，B 等待 A，C 在排队，D 仍在初始化
- **THEN** A 可继续写入、验证、提交和清理，B、C、D 均不得开始模型工作，撤销项可查原因
- **AND** D 确认停止前保留其占用，A 即使随后成功也不再放行 B，A 的结果只结算一次

#### Scenario: Admission races with the failure
- **WHEN** 模型失败边界到来时，另一次委派还在核对计划或载入资源，或已有预约尚未实际开工
- **THEN** 未受理调用被拒绝并释放资源，已受理但未开工项走撤销收尾，迟到回调不触发开工或成功

#### Scenario: A Worker fails independently
- **WHEN** 同一上游也使已开工 Worker 的模型请求最终失败，但其他 Worker 正常完成
- **THEN** 该 Worker 保留自身失败原因，其他 Worker 按真实结果结算，Lead 的失败不会把所有结果统一改为撤销或成功

#### Scenario: Recovery or a different invocation is still in progress
- **WHEN** Lead 正处于 HTTP 503 等待、有限重试、预防性压缩或用户问题等待，或失败来自前台对话、目标更新控制或单个 Worker
- **THEN** 这些事件本身不触发后台 Lead 故障隔离，各自遵守原有的等待、失败和取消范围

#### Scenario: The workspace or an engineering operation is unsafe
- **WHEN** 工作区归属失效、Lead 操作尚未确认停写、无法确认异常来源或正式工程操作的副作用仍不明确
- **THEN** 沿用原有停止、清理和工程状态核对规则，不授予继续写入的例外

### Requirement: Lead failure cleanup remains visible and stoppable

故障收尾期间 Task SHALL 保持 `running` 并公开故障及等待 Worker 收尾的事实，仍允许查阅和暂停。系统 MUST 阻止该轮后台续跑和新增正式工程操作，保留已受理用户输入及其原有归属。全部所属工作收尾后，若没有更高优先级的停止或已提交终态，Task SHALL 以原始可公开原因进入已有 `failed` 状态，按现有规则向发起 Main 去重反馈。重新开始后台工作仍须有效授权。

#### Scenario: The last Worker returns
- **WHEN** 原 Lead 已最终失败，最后一个 Worker 正在清理，另有原会话的普通消息或答案到达
- **THEN** 仍可看到真实收尾进展，消息和答案按原会话规则处理，不重开派工、不触发正式操作，Worker 完成不会自动接续 Lead
- **AND** 确认全部释放后显示需处理及原始原因，后到的重复通知不会重复结算、反馈或调度

#### Scenario: No Worker has started
- **WHEN** Lead 最终失败时没有在途 Worker，仅有尚未受理或排队的委派
- **THEN** 终止未开工工作并完成清理后进入需处理，不等待一个永远不会发生的前置结算

#### Scenario: Explicit stopping supersedes draining
- **WHEN** 收尾期间用户暂停、删除、发起已确认的目标更新或服务关闭
- **THEN** 对应停止立即生效，取消在途 Worker 和受管工具，确认停止后才报告收尾，旧故障处理不会覆盖暂停、删除、目标变更或服务中断的结果

#### Scenario: Restart does not replay the failed run
- **WHEN** 收尾中服务退出并重启，随后用户明确继续原任务
- **THEN** 重启本身不恢复写入，已提交的结果保留，未结算且失去执行的项可识别为中断；获授权后原 Scope 同时至多有一轮后台执行
