# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
