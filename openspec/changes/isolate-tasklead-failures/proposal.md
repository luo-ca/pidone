# Proposal

## Why

后台 TaskLead 的模型调用最终失败时，当前 Runtime 会中止整个 Scope，已独立开工的 Worker 也会被取消。长任务恢复后需要核对这些未结算的改动，可能重复实施和复测。

## What Changes

- 仅当后台 TaskLead 的模型调用已确认失败且可以安全分离时，关闭本轮新派工和新开工，取消未开工项，让已开工的 Worker 继续按原规则交回实际结果。
- 收尾期间保留用户的暂停能力和真实执行状态，禁止自动续跑、正式工程操作和交付。收尾结束后沿用需处理状态，保留最初的故障原因。
- 单个 Worker 失败继续按分工处理。暂停、删除、目标更新、服务关闭和不安全的工程异常仍优先停止所属工作。
- 获明确继续授权后，原 TaskLead 从原工作区、计划、分工结算和检查证据核对剩余工作。结果未知的操作先确认实际影响，避免重复写入。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-runtime` 区分后台 Lead 调用失败与 Scope 停止，定义收尾边界和竞争处理。
- `agent-harness` 明确默认 TaskLead 恢复时如何处理已完成、被取消和中断的工作。
- `openspec-delivery` 将回合结束后的自动交付限定在正常结束的调用，保护已经提交的交付记录。

## Impact

涉及 Runtime、WorkerPool、必要的 Agent 错误归属、默认 TaskLead 包、测试及使用、Harness、验证指南。沿用现有 Task 状态、存储、会话及恢复授权。无需新增检查点服务、自动重放或独立恢复界面。建议在 `improve-worker-orchestration` 后实施，故障规则对三槽和八槽均适用。
