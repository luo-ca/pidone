# Spec Delta

## ADDED Requirements

### Requirement: Current activity follows the lifetime of real operations

每次执行 SHALL 根据可确认的工具起止、模型请求与有效生成进展、重试等待、压缩、提交与生命周期事件独立展示当前动作及最近真实活动时间。动作只公开安全分类和可确认的安全目标，不显示原始参数、私有推理、内部指令、凭据或未知工具原文。长时间无进展只作轻提示，不从静默、网络连接或界面计时推断失败。终态结束进行时，经过时间冻结在真实结束边界。

#### Scenario: Finish concurrent actions in reverse order
- **WHEN** 两个工具同时运行，后启动的先结束，随后重复收到该结束事件
- **THEN** 仍显示未结束的工具；全部结束后不再将其显示为正在执行，迟到通知不能复活已结束的执行

#### Scenario: Distinguish waiting from inactivity
- **WHEN** 模型尚未首个有效进展、正在生成、503 或 SDK 退避、压缩、长工具运行、无已知动作或前端断线
- **THEN** 分别按已知事实标记，不用心跳、查询、刷新或重连时间替代最近事实；仅有提交或结算证据时不虚构仍在运行的步骤

### Requirement: Execution cache hit rates require trustworthy coverage

执行级命中率 SHALL 以该执行生命周期内去重后的 Σ缓存读 / Σ(未缓存输入 + 缓存读 + 缓存写) × 100% 计算，不平均单次百分比、不混入输出或其他执行。仅在输入覆盖完整可靠且分母为正时展示数值。此规则不改变项目用量账本和任务已有覆盖说明。

#### Scenario: Reconcile different requests
- **WHEN** 同一执行两次可确认的输入三元组分别为 (10,90,0) 和 (800,0,100)，第一份被重放
- **THEN** 命中率为 9%，并行同名执行不参与计算

#### Scenario: Zero is not a substitute for absent data
- **WHEN** 全部输入为正且可靠确认无缓存读，或只有适配器缺省的零、覆盖不全、无有效输入
- **THEN** 仅前者显示 0%，其余显示 —，缓存写入的子项不重复计入

### Requirement: Visible teams use a lightweight task projection

仅可见团队 SHALL 按当前 Task 获取只读轻量摘要，通过已有实时通道局部更新，合并高频进展。摘要不反复读取完整监视历史、资料或 Git 交付证据。不得逐成员高频轮询、逐 Token 重绘整页或为此新增遥测系统和模型请求。读取与通知 SHALL 受既有任务、执行、项目和公开范围约束。

#### Scenario: Recover beyond the visible event window
- **WHEN** 刷新、切换 Task 或断线重连，随后旧请求迟到
- **THEN** 仅恢复对应 Task 最新成员、动作和指标，不依赖最近日志全部在场；终态不倒退、用量不重复，读取失败不显示为无记录

## MODIFIED Requirements

### Requirement: Task run details are accessed through a single dialog

TaskDetails SHALL 在任务顶部累计运行时长旁仅提供一个纯文字「运行详情」任务级入口，任务、团队及正文阅读时均可用；打开前除可见团队轻量摘要外不显示或预取用量及资料分区。点击 SHALL 打开既有 Dialog，不替换任务内容或日志。弹窗保持既有布局，顶部入口默认打开「Token 用量」，另提供「执行与交付」和「使用的资料」。Worker 主体 SHALL 在同一弹窗的「执行与交付」定位所选执行，按需读取完整公开分工和该执行明细。沿用既有 Token 统计口径、覆盖与精确值、Agent 上下文、步骤耗时、公开执行记录及交付证据，不改验收判定。固定文案 SHALL 提供简中与英文。

#### Scenario: Switch panels and return focus
- **WHEN** 用户在任务或团队页，包括已打开目标、资料或日志正文时，打开运行详情、通过键盘切页、再关闭或按 Escape
- **THEN** 弹窗宽度在切页和空态间不变，最大 1000 CSS px 且两侧各留至少 16px，在 360px 下无横向溢出
- **AND** 关闭仅退出此窗口，焦点回到实际触发入口；原页签、所选资料或记录、成员列表位置、日志筛选、展开和阅读位置保留

#### Scenario: Distinguish unavailable and absent data
- **WHEN** 分区加载、查询失败、或成功但没有记录
- **THEN** 分别显示对应状态；记忆与 Skills 的读取失败互不影响，不以零或通过代替缺失的执行证据
