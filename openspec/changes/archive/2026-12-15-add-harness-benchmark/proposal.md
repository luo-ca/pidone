# Proposal

## Why

仓库已有真实模型配对验收和逐任务历史数据。维护者需要固定的题库、评分和发布方式，才能复测 Harness 改动、比较本机模型，并让 GitHub 读者核对每项成绩的条件和来源。

## What Changes

- 提供 `pnpm benchmark models`、`run` 和 `export`。维护者可从本机已保存的连接中选一个模型运行，查看终端摘要和本地报告，再选择一轮实测结果导出到仓库。
- 首批固定 T01 单点对照、T04 纯并行、T05 DAG 依赖、T06 强制冲突。每题都跑单 Agent 和多 Agent，单 Agent 由基准专用 TaskLead 独立完成。后续加入 T02、T03、T07、T08，保留原四题的独立比较。
- 以同一成果验收为前提，分别计算耗时和已记录 Token 的节省百分比。保留失败、超时及用量缺口，并发布逐题结果。
- 支持逐个追加模型，分别以固定参照模型的单 Agent 与多 Agent 成绩为基准。另提供同模型的协作收益，以及同一批次旧版与当前版 Harness 的对照。
- 在 GitHub 仓库维护可阅读的成绩入口和可复算的历史数据。发布由维护者选择本地实测批次后提交。

## Capabilities

### New Capabilities

- `harness-benchmark` 提供题库、隔离的真实模型运行、可复查的评分、模型及 Harness 对照和结果导出。

### Modified Capabilities

## Impact

涉及仓库 CLI、现有真实模型配对与运行采集脚本、基准样例及验证文档。单 Agent 对照使用基准专用角色包和配置。常规 PiDone 角色、调度、交付门槛和模型设置沿用现有行为。
