# Proposal

## Why

当前默认 TaskLead 遇到强依赖或不值得并行的任务会选择 Single 自行实施，失去独立的 Worker 执行上下文。现有委派流程已能从一名 Worker 开始并按需追加分工，改进角色指导和交接摘要就能保留排障连续性，让 TaskLead 专注决策、纠偏和独立验收。

## What Changes

- 新目标开始实施时，默认 TaskLead 沿用现有 `multi` 委派路径，优先使用能完成工作的最少 Worker。一人能完成时交给一人，强依赖、连续排障和大量共享上下文尽量留在同一分工内。只有清晰独立的工作才安排并行，无需占满槽位。
- 在已有续接时机按新事实增减分工。遇到阻塞，结合现场选择继续、协助、恢复或重新委派。Worker 需要超出写入范围时主动交回，TaskLead 核实已有改动后再安排。保留原唤醒规则。
- 用现有 `status` 和 `summary` 或普通文本摘要交代已完成工作、关键决策、修改范围、验证结果与证据、未解决问题和必要的后续上下文。TaskLead 复用可核实的已有结果，针对缺口补查，保留必要的独立验证和正式交付检查。
- 以授权范围内无需用户催促即可继续、完整验收与减少重复劳动为目标。决策不依赖模型、Provider、价格或可用槽位数。通过本地受控检查验证指令加载和交接流程，不运行大规模模型 Benchmark。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-harness` 调整默认 TaskLead 的派工、续接和证据复用原则，完善 Worker 交接内容。

## Impact

实施范围集中在 `src/harness/task-lead/instructions.md`、`src/harness/worker/instructions.md`、相关本地测试和现行使用说明。沿用既有 Multi-Agent Runtime、CoreFlow、角色、工具、事件、执行生命周期和验收权限。保留已有策略值、已选 Single 的续接、自定义包、历史记录和基准专用包。变更名沿用原标识，不新增执行模式、分类器、调度器、专用分支、UI 或交付门槛。
