# Spec Delta

## MODIFIED Requirements

### Requirement: TaskLead determines dependencies and ownership before delegation

默认 TaskLead SHALL 亲自基于已确认目标、OpenSpec TODO 和已提供的共享材料拆分 WorkItem。每项 SHALL 指明稳定 ID、目标、所依赖的 WorkItem ID、验收条件、拥有的文件或目录、预期产物，并选择本项 Worker 的名称和 ThinkingLevel。已有材料足以开工的分工 SHALL 一并委派；实际需要其他项产物的分工 SHALL 声明其前置项，包括此前已受理的跨批前置。TaskLead SHALL 按预期执行先后排列分工，优先登记让关键行为可验证的最小产物及其已知后继，保留独立工作的并行机会。Worker SHALL 在自己的会话中接收本项分工，按需读取共享上下文，只在分配范围内实施，并在结束组委派分工时报告明确的完成状态和摘要。

#### Scenario: Decompose a task with shared reference material
- **WHEN** TaskLead 读回 OpenSpec TODO，已提供的 PDD、SDD 和原型足以分别实现表单 A 与接口 B，使用 Mock 的表单测试 C 需要 A 的组件
- **THEN** TaskLead 在 Worker 启动前自行确定 A、B 可独立执行，C 仅依赖 A，并一次提交三个带有各自写入范围和交付证据要求的分工
- **AND** 三项工作均引用同一 Task 的材料，Worker 无需为 TaskLead 判断依赖或批准分工

#### Scenario: Coordinate a shared write
- **WHEN** 两项实施都需要修改同一依赖清单、锁文件或统一导出文件
- **THEN** TaskLead 指定单一修改者，或在两个分工中如实列出重叠路径供 Runtime 串行安排
- **AND** Worker 执行中发现必须写入分配范围外的文件时，将本项报告为受阻，把所需路径和原因交回 TaskLead 调整后续分工

#### Scenario: A real dependency bounds the first handoff
- **WHEN** 创建接口需要策略字段能实际写入、读回和重开，完整审批事务尚不影响接口，另有独立页面可实施
- **THEN** TaskLead 先安排字段持久化与必要复测，明确创建接口对它的依赖，安排独立页面并行，并指明剩余事务和回归的归属
- **AND** 仅能编译的占位实现明确表示能力不可用，不能作为持久化成功的交回证据

#### Scenario: New work is discovered after the first delegation
- **WHEN** TaskLead 在下一轮确定一项新工作需要已登记但尚未结算的接口
- **THEN** 用现有分工 ID 声明依赖，交代对应 TODO、接口位置、所需结果及写入范围；引用失效时先核对原因，不能清空真实依赖来通过准入

#### Scenario: A local change has no useful split
- **WHEN** 局部修复与定向复测可在同一写入范围完成，无其他工作等待中间产物
- **THEN** 默认 TaskLead 保持一项分工，不为占满槽位拆出占位实现、独立命令或无实际产物的分工

## ADDED Requirements

### Requirement: Handoffs identify actionable evidence and a single retest owner

默认 Worker SHALL 在已有分工摘要中交代后继所需的产物位置、关键调用约定、验证范围、实际结果和已知缺口。默认 TaskLead SHALL 区分修复责任与复测责任，对同一问题、输入、阶段和验证范围指定一名当前复测负责人。其他成员按需核对已有证据，输入变化、证据缺失、独立验收或阶段变化时仍须执行适用验证。

#### Scenario: A downstream Worker has all necessary references
- **WHEN** 后继已收到相关 TODO、前置结果、接口位置和验收约束
- **THEN** Worker 直接核对相关实现并开展分工，只按需补取缺失或已变化的事实，不例行重复读取整份历史或复跑已有有效验证

#### Scenario: A test fails because another capability is missing
- **WHEN** 接口分工已确认两项断言失败源于上游字段尚未持久化
- **THEN** 接口分工报告缺口、可复现检查及已有成果，TaskLead 明确上游修复者和修复后的单一定向复测负责人
- **AND** 未发生相关变化时团队不反复试跑同一检查，负责人调整时交接已有证据和剩余范围

#### Scenario: A prior pass no longer applies
- **WHEN** Git 提交未变但相关未提交文件已改动，或进入正式候选检查或整合后复验
- **THEN** 仅有旧开发验证时不能声称当前输入或新阶段已通过，按新范围核对并完成必要复验
