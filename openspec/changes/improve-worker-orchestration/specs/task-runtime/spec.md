# Spec Delta

## MODIFIED Requirements

### Requirement: One delegation can run multiple ready Workers in the same Task

TaskLead SHALL 能通过现有委派入口一次提交一组 WorkItem，收到受理回执，并通过 read_scope 得到逐项结果。Runtime MUST 在现有计划和目标版本校验通过后执行，仅调度所有前置项均已成功且写入范围可用的项。同一 Task 的所有委派共享生效的槽位上限，当前发布默认 3 槽。系统 SHALL 支持 8 槽且同时占用不得超过 8。初始化和未确认停写的收尾占槽，等待依赖或资源的分工不占槽。任一项清理、结算并释放资源后 SHALL 立即调度可执行项。每个开工项使用独立会话、同一 Task 工作区及本项的 ThinkingLevel。

#### Scenario: Three independent Workers overlap
- **WHEN** 一次委派提交三个无依赖、路径互不冲突的 WorkItem，三个 Worker 均持续执行
- **THEN** 三个独立会话在首个 Worker 完成前均已开始执行，各自收到正确分工

#### Scenario: A dependent starts while an unrelated Worker is still running
- **WHEN** C 仅依赖 A，A、B 已同时运行且三个分工路径互不冲突
- **THEN** A 成功前 C 尚未启动；A 成功并释放槽位后，仍在运行的 B 不延迟 C 开工

#### Scenario: Refill a pool of three
- **WHEN** 生效上限为 3，同一 Task 有五个独立且路径互不冲突的分工，前三个都在运行
- **THEN** 后两项等待；任一项完成即可补入一个新 Worker，全程最多 3 个占位，各项只运行一次

#### Scenario: Eight slots are shared across delegations
- **WHEN** 生效上限为 8，同一 Task 多批共登记 12 项持续执行且相互独立、路径明确互不冲突的工作
- **THEN** 前八项在首项结束前均可开工，其他项等待，已占槽的初始化和撤销清理计入上限
- **AND** 每次释放后补入可执行项，全程最多八个占位，各项只运行一次，其他 Task 独立推进

## ADDED Requirements

### Requirement: Dependencies may reference previously accepted structured work

结构化 WorkItem 的 `dependencies` SHALL 允许引用本批次或同一 Task、同一目标版本先前已受理的结构化 WorkItem。Runtime MUST 按分工 ID 核对，保留已受理分工的原依赖。仅已成功结算的前置满足依赖，后继开工时 SHALL 获得所属直接前置的执行身份和已保存结果。普通单项文本委派沿用原契约。

#### Scenario: Add a downstream item while another batch is running
- **WHEN** A 已在先前批次运行，新批次登记 B 和 C，C 依赖 A 与 B
- **THEN** 委派通过原有校验后即可返回受理回执，C 在 A 与 B 均完成结算前不占槽，二者均成功且资源可用后仅开工一次
- **AND** A 发生符合条件的写入时，已有复核机制能识别仍在等它的 C

#### Scenario: Use an exact prior result outside the recent overview
- **WHEN** 当前目标的 A 已成功结算，其他分工使其结果移出最近结果概览，后续委派仍明确依赖 A
- **THEN** 后继获取对应 A 的结果和执行 ID，无需重跑 A，普通概览与按需查询的可见范围保持原样
- **AND** 先前批次在本次准入期间刚好结算时，同样按实际结算处理，不丢失唤醒

#### Scenario: Reject an invalid reference before accepting the batch
- **WHEN** 引用仅在其他 Task 或旧目标存在的 ID、未受理 ID、普通单项文本委派，或新批次包含自依赖、环或重复 ID
- **THEN** 整批拒绝，指出无效 ID 和原因，不披露其他 Task 的内容，不占用本批新 ID 或启动其中任何分工

#### Scenario: A prior failure cannot silently become a success
- **WHEN** 跨批前置已失败、受阻、已撤销，或中断后无法确认结算
- **THEN** 依赖它的分工及其传递后继受阻，原因可按 ID 核对，独立项继续；重新委派的新 ID 不自动替换旧依赖

### Requirement: Ready work retains its original place across settlement

每次补位 SHALL 在所有已受理、前置均成功结算且写入范围可用的分工中，按批次成功受理先后、批内原始提交顺序选择。新解锁项与原等待项同轮参与选择。等待依赖不重排原顺序，不能抢占已在执行的分工。执行完成后的槽位 MUST 在实际清理和终态结算处理后才能重新分配。

#### Scenario: An earlier dependent gets the next free slot
- **WHEN** 槽位已满，先登记的 S 仅等待运行中的 A，后登记的 E 已在等槽，两者写入均无冲突，A 成功且只释放一个槽位
- **THEN** S 获得这个槽位，E 等待下一次可用机会，无需 TaskLead 再次调用模型

#### Scenario: A blocked path does not idle an available slot
- **WHEN** 当前最早的依赖已满足项与另一在途分工路径重叠，后续一项无冲突且有空槽
- **THEN** 后续项可开工，前项的原排位保留；路径复检发现别名时也不得并行写入不确定的范围

#### Scenario: Cleanup or settlement defeats an apparent success
- **WHEN** A 的完成报告已受理，清理期间发生撤销或提交最终结果时事务回滚
- **THEN** A 不发布成功，后继不启动，独立工作可在确认释放后补位，正式检查仍受全部尚未结束的委派约束
