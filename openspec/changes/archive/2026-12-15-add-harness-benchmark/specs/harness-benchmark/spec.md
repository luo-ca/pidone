# Harness Benchmark Spec Delta

## Purpose

让维护者在本机以固定题库和真实模型复测 PiDone Harness，核对交付质量、完成所需时间与 Token 消耗，并通过可公开复查的历史结果比较模型、协作方式和 Harness 版本。

## ADDED Requirements

### Requirement: Benchmark runs select a local model connection

`pnpm benchmark models` SHALL 列出本机可选模型的模型 ID、接口及可消除歧义的连接标识。`pnpm benchmark run --model` SHALL 只读使用所选连接，在隔离的项目、运行数据和配置中为所有参测执行者使用同一模型，并记录实际身份、实际思考档位和可选版本标签。命令 MUST NOT 修改日常设置、自动切换模型或公开凭据。

#### Scenario: Run models one at a time
- **WHEN** 维护者先选择 Sol，再用另一条命令选择 DeepSeek 并填写版本标签 `1214`
- **THEN** 各次运行得到独立批次和报告，报告分别记录实际模型 ID、协议和提供的标签
- **AND** 新运行保留此前的结果与日常模型配置

#### Scenario: Resolve duplicate model IDs explicitly
- **WHEN** 同一个模型 ID 匹配两个已保存的连接
- **THEN** 模糊选择在调用模型前给出明确反馈，维护者能用具体连接标识继续

### Requirement: Versioned task suites support both execution modes

基准 SHALL 以稳定的题目 ID 和题库版本固定初始代码、目标、材料和独立验收。默认运行一轮 MVP，每题以同一输入分别跑基准专用 TaskLead 独立完成的单 Agent 模式及 TaskLead 委派 Worker 的多 Agent 模式。两种模式都 SHALL 使用正式交付流程并通过相同的成果验收。扩展题库 SHALL 保留原 MVP 入口和可比较的历史成绩。

#### Scenario: Run the four-task MVP
- **WHEN** 维护者选择一个模型并按默认设置运行
- **THEN** T01 单点对照、T04 纯并行、T05 DAG 依赖和 T06 强制冲突各形成一对任务，共 8 个独立 Task
- **AND** 单 Agent 各题的 Worker 数为 0，多 Agent 各题通过实际委派执行

#### Scenario: Add four tasks without changing the MVP
- **WHEN** 扩展题库加入 T02、T03、T07 和 T08
- **THEN** 可显式运行八题套件并查看原四题的既有成绩
- **AND** 八题套件总分与四题套件总分按不同题库范围展示

### Requirement: Benchmark checks use delivered outputs and actual coordination

每份通过成绩 SHALL 以对应的正式 PiDone 交付和独立成果验收为依据。独立验收 SHALL 针对实际整合版本，使用任务执行者无法改写的验收定义。多 Agent 场景的协作检查 SHALL 基于实际开工、结算和分工声明，单 Agent 场景 SHALL 核对零 Worker 及共同成果要求。

#### Scenario: Complete independent work in parallel
- **WHEN** T04 以多 Agent 模式交付三个写入范围互不冲突的独立成果
- **THEN** 报告核对三个成果、分工独立性与实际执行重叠，并记录并发峰值

#### Scenario: Hand off along a DAG
- **WHEN** T05 以多 Agent 模式运行，B 与 C 各依赖 A，D 依赖 B 与 C
- **THEN** 报告核对每项后继在所有必要前置成功结算后实际开工，记录交接间隔并核实最终成果

#### Scenario: Force an overlapping write declaration
- **WHEN** T06 以多 Agent 模式运行，A 与 B 在同一批次声明拥有同一文件且互相无依赖，C 同批声明独立文件
- **THEN** 报告核对 A 与 B 的实际执行区间互斥、C 与其中一项实际重叠、最终整合版本保留三项改动
- **AND** 合并两个冲突分工或预先串行派工的样本无法通过该场景的协作检查

### Requirement: Scores show time and Token separately

基准 SHALL 记录每题状态、Task 累计运行时长、模型回传的 TaskLead 与全部 Worker Token 及其覆盖情况。时间为主分，Token 单列，两者均按 `(1 - 本次值 / 参照值) × 100%` 计算。给出全套效率分前 SHALL 核对预定样本、共同题目、验收与该指标的有效分母。失败、超时、中断和缺失用量 MUST 保留为可见记录。

#### Scenario: Faster result with higher Token use
- **WHEN** 两个样本均通过验收，耗时从 100 秒降至 80 秒，Token 从 10 万增加到 13 万
- **THEN** 对照显示时间节省率 +20%、Token 节省率 -30%，并展示原始数值

#### Scenario: Preserve unscored samples and valid metrics
- **WHEN** 某题验收失败，或正式交付通过但 Token 覆盖不足
- **THEN** 报告保留通过数和可核对的原始记录，失败样本不进入效率计算
- **AND** 用量缺口只阻止适用的 Token 分数，独立成立的时间比较仍可显示

### Requirement: Comparisons use explicit references and matching conditions

成绩 SHALL 支持三种比较。跨模型按相同 Harness、题库和模式，分别使用同一固定参照模型的对应模式。同模型协作收益使用该模型自己的单 Agent 成绩。同模型 Harness 更新使用同批重测的旧版作为参照。报告 SHALL 显示参照批次、采样次数及实际设置，并对条件不匹配的分组标注不可比较。

#### Scenario: Add a model to a leaderboard
- **WHEN** 已固定参照模型的对应成绩，维护者在同一比较条件下导出另一个模型
- **THEN** 单 Agent 和多 Agent 分别计算该模型对固定参照的结果，并保留其他模型的历史成绩
- **AND** 未完成同样题目的模型仍可查看逐题结果，缺少可比参照时分数保持空缺

#### Scenario: Rerun the old Harness against the current Harness
- **WHEN** 维护者在运行命令指定旧版 Git 引用
- **THEN** 旧版与待测版在同一批次使用相同的模型连接、题库和比较条件运行，报告并列两侧的通过率、耗时、Token 和节省率
- **AND** 报告明确显示实际 Git 引用、角色包及 Runtime 身份

### Requirement: Local reports become GitHub results by explicit export

运行 SHALL 在终端显示进度、当前题运行秒数和结果位置，并在本机保存报告与逐次记录。`pnpm benchmark export --run` SHALL 从选定实测批次生成可提交的 Markdown、JSON、CSV 和成绩索引，保留旧成绩。公开产物 MUST 排除凭据、私有服务地址、机器路径、原始会话、日志和数据库。导出 MUST NOT 调用模型、创建提交或推送。

#### Scenario: Display elapsed seconds during execution
- **WHEN** 当前题正在运行
- **THEN** 终端周期显示该题的累计运行秒数，并在任务结算时显示最终实测值

#### Scenario: Export reviewed results and reproduce the figures
- **WHEN** 维护者查看本地报告并指定一个批次导出
- **THEN** GitHub 成绩入口能链接到该批次及参与比较的参照批次
- **AND** 读者可凭公开的题库、评分规则、版本及逐次记录复算已发布的比分

#### Scenario: Preserve failures and historical exports
- **WHEN** 档案有运行失败的题目或维护者重复导出同一批次
- **THEN** 失败行和可公开的原因分类照常保存，同一批次重复导出不会新增重复成绩或改写原始记录
