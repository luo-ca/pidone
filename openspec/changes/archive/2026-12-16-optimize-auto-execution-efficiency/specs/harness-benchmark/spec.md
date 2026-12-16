# Spec Delta

## ADDED Requirements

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
