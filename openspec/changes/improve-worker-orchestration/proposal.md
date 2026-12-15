# Proposal

## Why

一次多模块任务中，TaskLead 引用上一批已受理的前置项被拒绝，较早登记的持久化分工在契约结算后又等了近 25 分钟才获得执行机会。扩大并发前需要让真实依赖可以表达，让每次补位都考虑刚就绪的工作，并能核实等待时间、交付质量和成本。

## What Changes

- TaskLead 按最早能验证的真实行为安排首批工作，先登记能解除关键依赖的最小产物，同时委派独立工作。区分修复归属和同一问题的当前复测负责人。
- `delegate_worker` 沿用 `workItems[].dependencies`，允许引用同一 Task、同一目标版本内已受理的结构化分工。后继收到准确的直接前置结果和产物线索。
- 清理与结算后统一补位。符合依赖和写入条件的分工按原受理顺序获得槽位，等待依赖不丢失排位。
- 单 Task 支持最多 8 个并发 Worker。用相同任务对照旧版 3 槽、新版 3 槽和新版 8 槽，依据交付时间、通过情况和成本确定发布默认值。
- 在现有任务导出中补齐调度耗时归因。复用模型、Token 和正式检查记录做离线验收，单列无法判定的样本。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `task-runtime` 扩展前置引用、结算后选槽顺序与并发上限。
- `agent-harness` 明确首批顺序、跨批交接和定向复测归属。
- `task-execution-monitor` 让任务导出的分工记录能够区分依赖等待、路径互斥、等待槽位及初始化。

## Impact

涉及默认 TaskLead 和 Worker 包、服务端 WorkerPool、Runtime、Store、公开任务事件、验证脚本、测试及使用、Harness、验证指南。保留单项委派、已有报告格式、自定义主包、正式检查的工作区互斥和原有交付门槛。无需新增服务、页面或运行时优先级参数。Lead 失败后的收尾策略由独立变更 `isolate-tasklead-failures` 处理。
