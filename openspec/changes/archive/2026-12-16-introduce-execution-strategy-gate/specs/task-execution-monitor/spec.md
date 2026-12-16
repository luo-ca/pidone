# Spec Delta

## ADDED Requirements

### Requirement: Task run details show the declared strategy and actual implementation team

系统 SHALL 通过现有任务监视查询和实时刷新，在「运行详情」的「执行与交付」展示当前目标版本的 `executionStrategy` 及 `strategyReason`。仅展示可公开的简短业务依据，保留 Agent 原文，固定文案使用中英文资源。Multi 的人数 SHALL 按本版已实际开工的实施 Worker 执行身份去重累计，不包含排队、初始化未开工、临时验收检查或其他版本。策略、实施人数和并发峰值各依自身记录，MUST NOT 相互推断。

#### Scenario: See why a lead is implementing alone
- **WHEN** TaskLead 选择 Single，用户正在查看执行与交付
- **THEN** 同一窗口刷新并显示 SINGLE 和本次公开理由，即使尚无 Token 用量或 Worker，也不要求打开成员明细
- **AND** 在窄屏或切换语言时理由可换行，原页签、键盘操作与关闭后的焦点返回保持不变

#### Scenario: Count only real starts
- **WHEN** Multi 已登记三个分工，先后有两个不同的实施 Worker 实际开工，其中一个已结束，第三个仍在等待
- **THEN** 用户看到 MULTI、两名已参与的 Worker 和本次理由，即使两人执行时间没有重叠也不将人数描述为并发峰值
- **AND** 决策已记录但尚无实际开工时，仍可见策略，不预报计划人数

#### Scenario: Reopen a task without a decision
- **WHEN** 历史任务缺少策略证据，或新目标尚未决定策略，用户刷新、重连或重新打开详情
- **THEN** 当前版本不显示臆测的策略或理由，不沿用旧版本决定，原有执行记录与交付证据仍可查看
- **AND** 查询失败沿用既有错误反馈，私有推理、内部提示、原始工具参数及凭据不进入公开依据
