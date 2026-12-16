# Spec Delta

## MODIFIED Requirements

### Requirement: Versioned task suites support both execution modes

基准 SHALL 以稳定的题目 ID 和题库版本固定初始代码、目标、材料和独立验收。未启用自动策略对照时，默认运行一轮 MVP，每题以同一输入分别跑基准专用 TaskLead 独立完成的单 Agent 模式及 TaskLead 委派 Worker 的多 Agent 模式。两种模式都 SHALL 使用正式交付流程并通过相同的成果验收。扩展题库 SHALL 保留原 MVP、完整题库、多模块双组和旧版对照入口以及可比较的历史成绩。生产策略变化不得令既有团队组自行改为单 Agent。

#### Scenario: Run the four-task MVP
- **WHEN** 维护者选择一个模型并按默认设置运行
- **THEN** T01 单点对照、T04 纯并行、T05 DAG 依赖和 T06 强制冲突各形成一对任务，共 8 个独立 Task
- **AND** 单 Agent 各题的 Worker 数为 0，多 Agent 各题通过实际委派执行

#### Scenario: Add four tasks without changing the MVP
- **WHEN** 扩展题库加入 T02、T03、T07 和 T08
- **THEN** 可显式运行八题套件并查看原四题的既有成绩
- **AND** 八题套件总分与四题套件总分按不同题库范围展示

### Requirement: Comparisons use explicit references and matching conditions

成绩 SHALL 保留已有三种比较，并支持同批 Auto 对 Solo、Auto 对 Team。跨模型按相同 Harness、题库和模式，分别使用同一固定参照模型的对应模式。同模型协作收益使用该模型自己的单 Agent 成绩。同模型 Harness 更新使用同批重测的旧版作为参照。自动策略对照须按实际题面、策略包和运行条件区分历史组。报告 SHALL 显示参照批次、采样次数及实际设置，并对条件不匹配的分组标注不可比较。

#### Scenario: Add a model to a leaderboard
- **WHEN** 已固定参照模型的对应成绩，维护者在同一比较条件下导出另一个模型
- **THEN** 单 Agent 和多 Agent 分别计算该模型对固定参照的结果，并保留其他模型的历史成绩
- **AND** 未完成同样题目的模型仍可查看逐题结果，缺少可比参照时分数保持空缺

#### Scenario: Rerun the old Harness against the current Harness
- **WHEN** 维护者在运行命令指定旧版 Git 引用
- **THEN** 旧版与待测版在同一批次使用相同的模型连接、题库和比较条件运行，报告并列两侧的通过率、耗时、Token 和节省率
- **AND** 报告明确显示实际 Git 引用、角色包及 Runtime 身份

#### Scenario: Preserve previous comparisons
- **WHEN** 新的自动策略对照与既有双组或含旧版基线的记录同时存在
- **THEN** 历史结果仍可读取、复算和显式导出，不补造 Auto 行，不把 Auto 计作旧版团队，也不混用不同条件的固定参照

## ADDED Requirements

### Requirement: Multi-module runs can isolate the execution strategy

维护者 SHALL 能显式选择多模块 Auto、Solo、Team 三组实验。三组使用同一候选版本、生产 TaskLead 基础认知和输入方式，仅替换策略选择规则。Solo 强制 Single，Team 强制原有委派流程，Auto 使用生产 Gate。每题均 SHALL 从相同初始提交独立开始，共用一致的题面、计划、验收器、连接、固定 Thinking、上下文设置、Worker 角色与槽位。题面 MUST NOT 暗示分工、期望策略或其他组结果。

#### Scenario: Run the Terra comparison
- **WHEN** 维护者运行 `pnpm benchmark run --model gpt-6.1-terra --suite modules --fixed-thinking medium --repeats 3 --auto`
- **THEN** 只使用所选 Terra 连接，T09、T10、T11、T12 每题每组三轮，各组 12 个正式 Task，共 36 个，默认三槽
- **AND** 同题三轮依次采用 Solo / Team / Auto、Team / Auto / Solo、Auto / Solo / Team，样本间串行，样本内允许原有 Worker 并发
- **AND** 报告可核对提交、Runtime、基础认知与各组实际角色包、题库与验收器身份，以及实际模型、协议、档位和上下文窗口

#### Scenario: Prevent a biased comparison
- **WHEN** 组间存在非策略认知差异、不同题面或不同构建，或有效的模型、思考档位、起点不符
- **THEN** 不将不匹配的样本计入可比成绩，明确指出原因。可在预检发现的批次配置错误在模型调用前报告

### Requirement: Strategy evidence is independent of delivered quality

三组 SHALL 先按相同正式流程和受保护的独立验收器核对实际整合版本，分别记录交付结果、独立复验及策略一致性。报告 SHALL 区分实验组、实际策略与公开理由、实际委派、实施 Worker 数及并发峰值。缺失或矛盾的策略证据不得伪装为有效路由结果，策略一致性失败不得遮盖可核实的成果质量。

#### Scenario: Accept an autonomous direct implementation
- **WHEN** Auto 声明 Single，或 Solo 按约定执行 Single，交付与独立复验均通过
- **THEN** 有有效策略依据，且零实施委派调用、零实施分工和零实施 Worker 时可计为通过，无需创建分工来满足团队检查

#### Scenario: Distinguish delegation from overlap
- **WHEN** Team 或选择 Multi 的 Auto 已通过成果验收
- **THEN** 须有 Multi 记录及至少一个真实开工并完成分工的 Worker，只有受理回执不算完成
- **AND** 若两个 Worker 顺序执行，报告两名 Worker 和峰值一，不宣称实际并行，也不因此否定成果

#### Scenario: Report inconsistent routing
- **WHEN** Auto 缺少有效决定、Single 曾尝试实施委派、Multi 没有完成分工的 Worker，或强制组未按指定策略执行
- **THEN** 报告保存已取得的交付和独立验收结果，单列策略不符的原因，该样本不进入效率或路由损失计算，不得由人数反推决定

### Requirement: Routing regret compares complete matched tasks offline

三组报告 SHALL 先展示各组交付成功数、独立复验和整体验收通过数及计划分母，再列 Task 累计运行时长、Token 覆盖、可核实实际费用、模型请求与重试、Auto 策略分布及实际并发。每题取各组全部计划重复的耗时中位数，离线 Routing Regret 为 `sum(Auto) / sum(min(Solo, Team)) - 1`，先在每题选择较快参照再求和。只有三组全部计划重复通过、耗时有效且参照分母为正的题目可比。MUST NOT 将该指标用于线上路由或预设提速门槛。

#### Scenario: Compare against the faster reference on each task
- **WHEN** 两道可比题的 Solo 中位秒数为 60、180，Team 为 100、150，Auto 为 62、158
- **THEN** 按 220 / 210 − 1 报告约 4.76%，允许实测负值，列明覆盖题目。另按既有配对规则展示 Team 对 Solo、Auto 对 Solo 和 Auto 对 Team 的耗时与 Token 节省率

#### Scenario: Do not hide failed or missing observations
- **WHEN** 某题某轮失败、超时、中断、未执行或缺少有效计时
- **THEN** 保留计划行、结果和原因，全套 Regret 留空，若展示其余完整可比题的结果须标明子集及覆盖数。没有可比题时不产生分数
- **AND** 部分 Token 仅显示已记录小计，不影响独立成立的时间比较。无可信归属的实际计费显示不可用，不把价格占位零值或 Token 总量当作账单

#### Scenario: Reproduce a published routing result
- **WHEN** 维护者明确导出三组实测批次
- **THEN** 公开 Markdown、JSON、CSV 及索引保留分组、逐次结果、复算所需数值及缺口，沿用已有公开范围。原始对话、未经审查的自由文本、私有地址、机器路径与凭据不得进入公开产物
