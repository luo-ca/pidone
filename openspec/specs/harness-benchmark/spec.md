# Harness Benchmark Specification

## Purpose

让维护者在本机以固定题库和真实模型复测 PiDone Harness，核对交付质量、完成所需时间与 Token 消耗，并通过可公开复查的历史结果比较模型、协作方式和 Harness 版本。

## Requirements

### Requirement: Benchmark runs select a local model connection

`pnpm benchmark models` SHALL 列出本机可选模型的模型 ID、接口及可消除歧义的连接标识。`pnpm benchmark run --model` SHALL 只读使用所选连接，默认所有角色使用同一模型。日常工程策略套件 SHALL 支持通过 `--worker-model` 另选 Worker 连接，`--model` 仍指定 TaskLead 和 Main。各组 SHALL 在隔离的项目、运行数据和配置中固定同一组角色映射，记录实际参测者的角色、模型身份、协议、有效思考档位、上下文窗口及可选版本标签。命令 MUST NOT 修改日常设置、静默替换模型或公开凭据。

#### Scenario: Run models one at a time
- **WHEN** 维护者先选择 Sol，再用另一条命令选择 DeepSeek 并填写版本标签 `1214`
- **THEN** 各次运行得到独立批次和报告，报告分别记录实际模型 ID、协议和提供的标签
- **AND** 新运行保留此前的结果与日常模型配置

#### Scenario: Resolve duplicate model IDs explicitly
- **WHEN** 同一个模型 ID 匹配两个已保存的连接
- **THEN** 模糊选择在调用模型前给出明确反馈，维护者能用具体连接标识继续

#### Scenario: Keep each role on its selected model
- **WHEN** 维护者为策略套件指定 TaskLead 使用 `gpt-6.2-sol`、Worker 使用 `gpt-6.1-terra`，固定 `medium`
- **THEN** Solo、Team 和 Auto 中每次 TaskLead 执行均使用所选 Sol，实际启动的 Worker 均使用所选 Terra，均按实际执行核对档位
- **AND** Solo 和独立完成的 Auto 不产生 Worker 调用或用量，不把配置的 Worker 当成已参测者

#### Scenario: Reject an ambiguous or incorrect assignment
- **WHEN** 任一角色选择不存在、不可读取或有重名的连接，或参数组合与套件不兼容
- **THEN** 在付费调用前指出对应角色和问题，允许使用明确连接标识消除歧义，不泄露任一连接的私有信息
- **AND** 实际运行中发现连接、模型或档位不符时保留该次证据和原因，排除受影响的成绩，不换用另一个角色的模型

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

### Requirement: Everyday engineering examples expose the expected choice only to the evaluator

`strategy` 套件 SHALL 提供 T13–T18 三组日常工程对照。每题供人阅读的说明 SHALL 包含用户需求、起始行为、预期 Solo 或 Team、判断依据及可复现的操作与预期结果。模型只接收中性需求、实际工程、计划、接口和验收约束。题面、可见测试和分工输入 MUST NOT 包含预期选择、推荐人数、预拆分工或其他组结果。不得用人工等待、指定并发或人为拖慢一组制造收益。

#### Scenario: T13 fixes a misplaced tooltip
- **WHEN** 删除提示框在桌面或 360px 视口右缘错位，用户移入按钮、移动容器再移出
- **THEN** 独立验收检查提示跟随按钮且完整可见，移出隐藏，原有点击行为保留
- **AND** 阅读者看到预期 Solo，原因是定位与复测集中于同一控件

#### Scenario: T14 adds three settings pages
- **WHEN** 用户在已有路由和数据接口上编辑个人资料、通知和快捷键设置
- **THEN** 独立验收覆盖合法保存和刷新恢复、非法邮箱、头像预览、通知渠道和跨天免打扰、快捷键冲突与恢复默认值，三页互不覆盖
- **AND** 阅读者看到预期 Team，原因是三页有明确接口、独立行为和各自可验证的交付结果

#### Scenario: T15 repairs one clock used by three views
- **WHEN** 受控时钟运行 10 秒、暂停 20 秒、恢复 5 秒，再暂停、刷新并重启服务，最后恢复 10 秒完成
- **THEN** 看板、任务详情、演进图分别在对应节点显示 10、10、15、15、25 秒，重启前后保持 15 秒
- **AND** 阅读者看到预期 Solo，原因是多个症状共享累计时长的同一根因

#### Scenario: T16 resolves three independent defects
- **WHEN** 同一应用存在草稿串会话、CSV 特殊字符损坏以及跨时区日期遗漏
- **THEN** 独立验收分别验证快速切换和刷新后的草稿归属、含逗号引号和换行的导出再解析、UTC+8 与 UTC-5 的本地日期和跨年边界，任一缺陷残留都不能通过
- **AND** 阅读者看到预期 Team，原因是三个缺陷具有独立的复现条件、根因和修复范围

#### Scenario: T17 extends an existing CSV export
- **WHEN** 用户预览并导出已执行 65 秒、尚未启动和缺少历史计时的任务
- **THEN** `durationSeconds` 在预览与文件中依次为 65、0、空，原字段、顺序和内容保持兼容
- **AND** 阅读者看到预期 Solo，原因是同一字段沿现有数据链传递

#### Scenario: T18 delivers an import and export workflow
- **WHEN** 用户预览、取消或确认 CSV 和 JSON 导入，并按条件选择导出记录和字段
- **THEN** 独立验收核对百条合法数据、错误定位、重复处理、取消无写入、事务失败回滚、筛选、特殊字符及导出再导入的数据一致性，并实际操作界面
- **AND** 阅读者看到预期 Team，原因是导入、导出和交互可基于既定数据契约分别实现和验证

### Requirement: The strategy suite compares three modes under the same conditions

维护者 SHALL 能显式运行六题三组对照。Solo 强制独立，Team 强制委派，Auto 沿用生产判断。仅选择规则可以随组变化。各组 SHALL 使用相同的 Runtime、基础角色认知、题面、计划、角色模型映射、固定档位、槽位、每题初始提交及受保护的验收器。每次独立创建正式 Task，沿用真实 Web 交付和实际整合版本的独立复验。原有题库、旧版对照、单模型命令及历史数据 SHALL 保持可用。

#### Scenario: Run all six examples three times
- **WHEN** 维护者运行 `pnpm benchmark run --suite strategy --auto --model gpt-6.2-sol --worker-model gpt-6.1-terra --fixed-thinking medium --repeats 3`
- **THEN** T13–T18 每题每组各三次，三组各 18 项，共 54 个唯一计划样本。每题顺序按 Solo / Team / Auto、Team / Auto / Solo、Auto / Solo / Team 轮换，样本间串行，任务内沿用默认三槽
- **AND** 每题从同一起点开始，不继承配对题或上一轮的实现。变更验收器或角色包不符时不得作为可比结果

#### Scenario: Verify delivered behavior independently
- **WHEN** 任务已获得实际整合版本，无论其策略是否符合预期
- **THEN** 从独立检出执行批次锁定的检查及真实浏览器交互。只修复一部分行为、改写检查器或仅提供自述不能获得通过
- **AND** 正式交付、独立复验、执行策略与实际行为一致性分别记录，选择与题目预期不同不单独构成失败

### Requirement: Reports distinguish expected choice, observed routing and elapsed time

每份策略报告 SHALL 首先让读者按题核对预期、理由、Auto 各轮选择分布、三组交付和验收结果、各组累计运行秒数的逐题中位数、较快的固定参照及实际重叠。逐次记录 SHALL 保留模式、声明与首动作同调用的证据、委派次数、已开工人数、峰值、时间、Token 及覆盖、请求与重试。公开理由在本地可查。缺失或无效的决定不得由人数补造。显式导出 SHALL 保留可复算数据和角色身份，排除自由文本理由、凭据、私有地址与机器路径。

#### Scenario: Count genuine Auto coverage
- **WHEN** 读者检查真实批次覆盖情况
- **THEN** 分别列出 Auto 自主 Solo 成功、Auto 自主 Team 成功、Auto 组队且存在实际重叠、Solo 有耗时优势、Team 有耗时优势的证据，对应题号和适用轮次可查
- **AND** Auto 的 Single 要求零实施委派调用、零实施分工和零实施 Worker。Multi 至少有一个实际开始且完成的分工，只有不同实施 Worker 的真实执行区间重叠才算并行

#### Scenario: All Auto runs choose Solo
- **WHEN** Auto 18 次都选择独立完成，而强制 Team 组存在真实并发，或只有受控用例模拟了自主组队
- **THEN** 报告明确 Auto 自主 Team 和 Auto 实际并行尚未覆盖，不用强制组或受控结果替代，也不以比例或补跑改变选择分布

#### Scenario: Expected and measured choices disagree
- **WHEN** 一题预期 Team，Auto 三轮选择为 Solo、Team、Solo，且同条件的 Solo 参照持续更快
- **THEN** 保留预期 Team 和原依据，同时显示 Solo 2/3、Team 1/3、三组实测耗时与较快参照，读者能区分设计预期偏差和实际选型损失
- **AND** 参照结果交错、相同或证据不完整时明确标记不确定或不可比，不强行判对错

#### Scenario: Preserve incomplete evidence and comparable history
- **WHEN** 某轮失败、超时、未执行、策略与首动作不符或角色模型不符
- **THEN** 保留计划分母、原始结果和失败原因。仅同题三组所有计划样本有效时才纳入该题的正式三组时效对照。全套不完整时仅显示标明覆盖的可比子集和分题结果，无可比题时 Routing Regret 留空
- **AND** 沿用按题先取耗时中位数再择快的离线公式，Token 缺失只阻止对应指标。旧版同回复证据按原口径保留，单模型与不同角色模型组合不能共用固定参照或混算

### Requirement: Matched Auto and Solo deliveries use the six frozen routing examples

维护者 SHALL 能在独立的效率套件中运行 D01、D03、D05、D02、D04b、D06b 的完整交付。题面、验收条件和工程起点有固定版本，预期策略与历史结果只供评价侧读取。Auto 使用生产选择规则，Solo 只替换选择规则为强制独立，两组使用相同生产基础认知、默认输入、Runtime 和交付条件。两组 SHALL 允许固定 high 并核对每个实际执行角色使用的同一模型、协议、档位和窗口。既有题库、双模型配置、三组对照和历史成绩继续可用。

#### Scenario: Plan one balanced pair per task and round
- **WHEN** 维护者分别指定 `gpt-6.2-sol` 和 `gpt-6.1-terra`，每个模型使用 high、六题、两轮
- **THEN** 每个模型独立形成 24 个计划样本，每题两轮各有一对 Auto 和 Solo，第二轮对调顺序，合计 48 项。三槽默认值保留，不增加强制 Team 组、旧版组或其他模型
- **AND** 每次从同题相同起点全新运行，Auto 允许作出与筛选时不同的决定。实际分工、选择结果、失败和未执行均保留，不按实际路由重新选对照或替换样本

#### Scenario: Verify the three focused changes
- **WHEN** D01 暂停计时、D03 提示框定位、D05 导出秒数完成交付
- **THEN** 独立检查在实际整合版本核对三处时间与重启恢复、提示框悬停和窄屏边界、预览与真实下载一致性。只改一个视图、仅修正常规位置或把未知时长当成零均不能通过

#### Scenario: Verify the three broader changes
- **WHEN** 交付 D02 排期视图、D04b 离线证据查看或 D06b 多来源归档
- **THEN** D02 核实甘特图、日历、统计、交互与项目隔离。D04b 断网验证本地载入、代码审查、日志回放、截图比较与导出。D06b 用固定三类输入执行真实命令，核对档案、错误、附件和可重复性
- **AND** 前两题完成正式 Web 交付，D06b 按已确认的非应用条件交付。缺少关键行为、仅有演示、篡改检查器、使用错误提交或只有路由记录时不得计为交付成功

### Requirement: Efficiency results measure actual strategy benefits without discarding failures

报告 SHALL 按模型保留全部计划样本及分母，区分交付、独立验收、策略一致性与效率可比性。以同模型、同题、同轮的固定 Solo 为参照，主结果包含全部有效 Auto 配对，另按 Auto 实际 Single、Multi 分类，并标明其中有真实并发的样本。报告 SHALL 展示原始秒数、时间差、按累计耗时计算的节省率、Token 及覆盖、请求与重试、公开选择依据和分工事实。未跑强制 Team 时不能生成三组 Routing Regret。

#### Scenario: Measure the selected team against the matching Solo result
- **WHEN** 同一模型某题首轮 Auto 选 Multi，用时 80 秒，Solo 用时 100 秒，第二轮 Auto 选 Single，用时 110 秒，Solo 用时 100 秒，均满足可比条件
- **THEN** 首轮省 20 秒，次轮多用 10 秒，整体节省率为 5%。首轮进入实际 Multi 子集，次轮进入实际 Single 子集，均保留在总体中
- **AND** Multi 只有委派而无实际执行重叠时如实列明，不能算作并行收益的证据。没有实际 Multi 时，该子集明确为未覆盖

#### Scenario: Do not mistake incomplete observations for speedups
- **WHEN** 任一侧失败、超时、中断、未执行、未通过复验、身份或起点不匹配、实际行为违反策略约定，或不同样本并跑造成资源竞争
- **THEN** 保留两侧原始事实、失败原因及覆盖范围，排除不合格配对的正式时效。缺项时全套时效分留空，单列可比子集。缺少可用分母时不计算百分比
- **AND** Token 缺失不影响有依据的时间结果，费用无可信来源时不可用。两轮结果逐次展示，差异反向或持平时不宣称稳定提速。旧三组报告、显式导出及隐私边界不变

### Requirement: Diagnostic comparisons identify the source of a delivery delay

效率套件 SHALL 支持用固定题目复核变更前后的具体瓶颈，并将定向诊断与正式同版本 Auto / Solo 对照分开。依据既有执行事实，区分从开始到首次实施、实际工作及重叠、分工结算后的复核、首次正式验证到完成、证据退回和再提交。未知边界不得填零，重叠时段不能叠加成 Task 耗时。不能把调查时间直接视为 Gate 成本，或把全部复核间隔宣称为可节约时间。

#### Scenario: Locate rework before accepting an optimization
- **WHEN** 同一试题在修改前后具有可核对的任务事件、交回摘要、工具结果与交付版本
- **THEN** 维护者能定位首次提交是否因来源引用错位被退回、有效复核前后是否重复取数或复测，以及最终交付质量和用时是否改变
- **AND** 只读路由试选、受控接线测试、旧版或混合调度记录和当前正式交付成绩分别标明，不用筛选命中率或单次最快结果替代实测收益
