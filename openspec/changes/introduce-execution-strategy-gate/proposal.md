# Proposal

## Why

目前 TaskLead 即使只需修复一个局部问题，也要把调查结论交给 Worker，再收回结果复核。PiDone 已能调度有真实依赖和写入约束的团队，现在需要让 TaskLead 在实施前判断并行能否缩短交付时间，并通过同条件实测检验这项判断。

## What Changes

- 默认 TaskLead 核对已确认的 OpenSpec、代码与验收条件后，按目标版本一次选择执行策略。默认 Single，只有存在可独立验证且并行收益明确的工作，或用户明确要求分工、独立复核或上下文隔离时，选择 Multi。决策和首次动作合为同一次工具调用。
- Single 由 TaskLead 在原会话自行实现、定向测试和修复，零实施 Worker。Multi 沿用 WorkItem、依赖、写入互斥和默认三槽调度。两条路径共用现有验收、授权、整合和正式复验。
- 区分策略决定与真实开工，让看板和演进图正确呈现零 Worker 的实施。在「运行详情 → 执行与交付」展示当前策略、公开理由及实际实施 Worker 数。
- 扩展多模块基准。Auto、Solo、Team 共用生产 TaskLead 认知，仅改变策略选择规则。先核对交付成功率，再比较耗时、Token、可核实费用和离线路由损失。保留原有双组、旧版对照和历史结果。
- 本次真实验收只用 `gpt-6.1-terra`，固定 `medium`，T09–T12 每题每组三轮，共 36 个正式 Task。保留失败和不完整记录，不预设哪一组更快。按首批实测反馈修正工具调用方式后，只做受控复验，保留原始批次。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `agent-harness`：TaskLead 选择策略并按所选方式实施、修复及恢复，Main 保留需求与授权职责。
- `task-runtime`：校验和记录当前版本的策略，支持 TaskLead 独立开工，保留停止和版本边界。
- `task-workbench`：两种实施主体共用既有对话、任务状态和看板归列。
- `task-execution-monitor`：按实际执行事实展示策略、理由与实施人数。
- `openspec-delivery`：两条实施路径复用同一套交付与证据要求。
- `harness-benchmark`：增加三组同条件对照、分组验收、逐次证据和 Routing Regret。

## Impact

涉及 `src/harness/`、Server 的执行与监视记录、共享契约、现有运行详情及双语资源、`benchmarks/harness/`、基准脚本、测试与使用维护文档。默认 TaskLead 的委派行为会变化，既有自定义角色包和历史记录须可继续使用。保留 Main / Task 两层、原生工具、OpenSpec 格式和 WorkerPool。无需新增模型服务、用户设置或策略分析请求。真实实验在实施阶段消耗所选 Terra 连接的额度。
