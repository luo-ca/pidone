# Spec Delta

## MODIFIED Requirements

### Requirement: Model attempt diagnostics are attributable without token reports

任务监视查询和任务导出的监视文件 SHALL 按实际 TaskLead、Worker 执行提供新采集的模型尝试记录。每次尝试可核对身份、用途、开始、首个有效进展、最后有效进展及类别、结束、经过时长、结束原因和可确认的重试关系。HTTP 503 等待与压缩应有可区分的时间边界。模型活动与同一执行的公开事件 SHALL 能区分终止事件前断流、自动摘要超限、其他压缩失败、生成空间不足，以及实际发生的重试或续接。缺失信息 MUST 保持未知，失败或未回传用量不丢弃时间记录，诊断不改变 Token 统计及 Task 累计执行时长。

#### Scenario: A failed attempt reports no usable usage
- **WHEN** 一个 Worker 收到部分工具参数后断连，未回传可用 Token，随后在同一执行中成功重试
- **THEN** 监视查询能区分两次尝试与中间的等待，失败尝试保留最后进展类别和断连原因，用量只统计有依据的数值
- **AND** 导出与查询的已结束记录可按相同标识对齐，重复读取不新增记录

#### Scenario: Concurrent workers and compaction
- **WHEN** TaskLead 正在压缩上下文，一个 Worker 在接收模型响应，另一个 Worker 在等待 HTTP 503 恢复
- **THEN** 三类活动按各自执行和实际时段区分，不将压缩内的请求或重叠执行再次累加为任务时长
- **AND** 只有压缩结束且成功的记录计入既有成功压缩次数

#### Scenario: The second summary request is retried
- **WHEN** TaskLead 历史段成功，前缀段在代理转发中断流并重试成功
- **THEN** 在任务模型活动和 Eval 导出中能对齐三次摘要尝试；断流和恢复属于同一执行，重试关联断流的尝试而非历史段，成功压缩只计一次
- **AND** 仅可确认的用量按来源去重归属，不输出请求、上游原始错误、摘要、参数、私有推理或凭据

#### Scenario: The runtime skips an identical capped request
- **WHEN** 先前超限的同一自动摘要没有再次发送，普通生成在预算允许后继续，或在空间不足时被阻止
- **THEN** 从当前执行的活动和公开记录能区分两种结果；去重、本地预算拦截及仅计划但取消的恢复不新增上游尝试、用量或成功压缩
- **AND** 未实际继续时不声称恢复，旧记录不推断原因，不把 Main 的尝试加入任务统计
