# Spec Delta

## MODIFIED Requirements

### Requirement: Main authors initial changes after scope review

默认 Main SHALL 对新实施需求开展 Explore，根据项目现状整理本轮变更、边界与必要的任务拆分，仅澄清会影响结果的决策。在当前范围获明确确认后，Main SHALL 为每个候选 Task 按项目 schema 亲自编写或修订实际 OpenSpec 规划工件，核对规格与可验证 TODO，再发布对应提案。Main SHALL 在会话所属的候选规划区内完成这些工作。角色职责 SHALL 由 Harness package 维护。

默认 Main SHALL 把整合前能取得证据的实施、定向测试和准备工作列为非空 TODO。只有整合后才能验证的行为 MUST 保留在已确认验收条件及相应交付说明中，不能要求在允许整合前勾选这些行为。

#### Scenario: Start discovery from a project change request
- **WHEN** 用户在 Main Chat 提出修改项目的需求或明确要求探索该需求
- **THEN** Main 调查项目、按需澄清并给出范围供用户审阅
- **AND** 范围清楚的小需求可直接总结，普通事实查询及现有服务操作按各自契约处理

#### Scenario: Author the proposal before creating a task
- **WHEN** 用户通过范围卡授权拟提案
- **THEN** Main 编写当前 schema 所需的工件和有内容的可验证 TODO，并发布该 change 的提案
- **AND** 仅采用与该提案相关且已选定的原型版本，工程实施由确认后的 Task 团队负责

#### Scenario: Keep or reconsider a reviewed scope
- **WHEN** 用户在第二轮修改提案中已确认范围内的细节
- **THEN** Main 修订并发布新的提案版本，供用户重新审阅
- **AND** 需求超出已确认范围时，Main 重新提交范围供用户审阅，再为新范围拟提案

#### Scenario: A reviewed goal includes a live check after integration
- **WHEN** 用户要求修复按钮，并在整合后的服务上点击按钮确认结果
- **THEN** 可追踪 TODO 包含实现和整合前可做的定向验证，提案验收条件仍包含整合后在真实服务上的操作及预期结果
- **AND** 需要独立编写验收脚本时，可把脚本的编写和自测列为 TODO，脚本就绪不能证明整合后验收通过

### Requirement: TaskLead verifies the plan before delegating implementation

默认 TaskLead SHALL 接收 Main 交接的已确认目标、验收条件、材料和已评审的 OpenSpec 计划。首次实施委派前，TaskLead MUST 在 Task Worktree 读回真实工件与可追踪 TODO，核对其覆盖已确认目标且有验证方式，据此组织 Workers 实现、测试和修复。计划粒度随实际工作调整，已确认范围内的正常委派自动继续。已有 Task 的计划补齐、续接修订和经确认的目标更新由 TaskLead 处理。

默认 TaskLead SHALL 利用当前输入中的真实清单、工件引用、分工状态与 Worker Skill 候选，合并互不依赖的必要读取。完成计划核对且事实充分时直接派工。仅在信息缺失、存在歧义、可能失效或需要复核时补查。

#### Scenario: Plan a multi-part change
- **WHEN** 用户从有效提案创建一个涉及多个可独立验收行为的 Task
- **THEN** TaskLead 读取由 Main 写好的计划及 TODO，并按实际清单委派实施
- **AND** Worker 的分工有可追溯的计划依据，Worker 发现范围或计划缺口时将事实交回 TaskLead

#### Scenario: Continue from an existing plan
- **WHEN** 同一 Task 续接时已有计划和部分验证结果
- **THEN** TaskLead 读取计划并按当前目标与证据复核，亲自修订有差异的部分，沿用仍然适用的任务项和成果

#### Scenario: Revise a confirmed goal
- **WHEN** Main 将用户已确认的目标变更交给同一 TaskLead
- **THEN** TaskLead 亲自更新受影响的规划工件并提交校验，Worker 依照生效的新计划继续实施

#### Scenario: Current start facts already cover discovery
- **WHEN** 启动输入已有当前目标、实际 TODO 和可用 Worker Skill 索引，工件路径明确
- **THEN** TaskLead 在工作区核对实际工件、覆盖范围与验证方式后安排就绪工作，无需仅为相同清单或候选再取概览
- **AND** 工件与摘要矛盾时先核对最新内容，不凭摘要越过计划校验

#### Scenario: An existing plan mixes two verification stages
- **WHEN** 旧计划把整合前实施和整合后才能完成的验收写成一个待勾选项
- **THEN** TaskLead 在当前 change 内按原目标拆清可在整合前验证的工作与待办的交付验收，保留原行为、通过标准、阶段及可追溯的已验证成果
- **AND** 不提前勾选未来结果、不生成空清单、不改写历史成功。若调整会改变已确认范围或验收条件，按原目标更新流程交给 Main

### Requirement: Default TaskLead selects Worker assignments from outstanding acceptance criteria

默认 TaskLead SHALL 从当前目标、实际 TODO 和已核实的证据中优先选择会影响后续交付的缺口。对可并行的就绪分工，TaskLead SHALL 组织同批执行，在每项说明中引用对应 TODO 的编号或原文、具体缺口和完成证据。局部修改在同一写入范围内可完成时，默认 TaskLead SHALL 优先由同一 Worker 负责实现、必要修复和定向复测。拆出串行分工时须指出真实依赖、写入冲突或独立验收需要。

对于有直接后继的分工，默认 TaskLead SHALL 在既有验收条件和预期产物中写清后继开工所需的产物及可核对的验证。TaskLead SHALL 为其余必需验证指明负责人和适用时点。若某项较广的验证确为后继开工的前提，委派 SHALL 说明该依赖。

默认 TaskLead SHALL 根据可独立验收的行为、写入归属和实际并行机会决定分工粒度。连续小步骤能由同一 Worker 在授权范围内完成且分开没有独立价值时，优先合并并保留各项验收依据。

#### Scenario: Review a candidate while collecting independent baseline evidence
- **WHEN** 已知一次生产控件审查会决定当前候选是否需要修改，另有固定基线的核对可独立执行，两项的写入范围互不冲突且具备并发容量
- **THEN** TaskLead 将审查和基线核对并行委派，两项分别给出可核对的产物
- **AND** 将依赖审查结论的最终全量验收留到候选确定后安排

#### Scenario: Keep a repair and its targeted verification together
- **WHEN** 某条 TODO 只缺一个可复现行为，定位、修复和定向复测都在同一分工的授权及写入范围内
- **THEN** TaskLead 为该 Worker 一并交代预期行为、适用的修复范围和复测证据
- **AND** 若已知修复必须修改另一分工拥有的文件，TaskLead 协调写入归属后再安排修改

#### Scenario: Bound the upstream assignment by its downstream needs
- **WHEN** 浏览器验收分工需要一处功能修复及其定向复测结果才能开工，任务交付还需要更广的最终回归
- **THEN** 上游委派列明具体修复产物和定向通过条件。整项最终回归由已明确的验证负责人对确定的候选版本执行

#### Scenario: A local fix needs only one engineering handoff
- **WHEN** 悬停提示定位及相关的定向浏览器断言可以由一个 Worker 在同一授权范围完成，项目无独立复核要求
- **THEN** 默认 TaskLead 组织一个包含实现、定向回归和必要修复的分工，保持计划读回、最终复核、正式整合与验收
- **AND** 单纯运行既定构建命令无需另起一名串行 Worker

#### Scenario: Distinct work really needs coordination
- **WHEN** 旧版截图尚未取得就会因修改界面而失效，文档可独立编写，最终验收依赖修正版
- **THEN** TaskLead 说明基线与实现的先后要求，安排独立文档与基线并行，最终验收在修正版就绪后执行

#### Scenario: Several small steps complete one behavior
- **WHEN** 简单的契约、存储和调用方改动连续依赖，均可归同一人，拆开不能解锁其他工作，也无独立复核要求
- **THEN** TaskLead 优先用一个分工覆盖相关 TODO、写入范围及各段定向检查，避免逐文件串行交接

#### Scenario: An early contract unblocks independent work
- **WHEN** 最小契约验证完成即可让多个独立模块并行推进，另有不依赖契约的就绪工作
- **THEN** TaskLead 优先安排可验证的契约并登记后继的真实依赖，同批放行独立工作，保留路径冲突与独立复核约束

## ADDED Requirements

### Requirement: TaskLead selects delivery steps from verified facts

默认 TaskLead SHALL 对照实际 TODO、成果、验证阶段和当前版本，先补齐真实缺口再发起正式交付。已确定且可连续执行的步骤可一次提交，仍需判断时逐步执行。收到阻塞后只处理对应缺口，未发生有效变化时 MUST NOT 重放同一受阻操作。已满足完成条件时沿用原完成规则。

#### Scenario: A candidate is ready for a known browser interaction
- **WHEN** Worker 均已停写，实施结果已经核对，测试命令、运行方式、浏览器操作与断言均已确定
- **THEN** TaskLead 按原规则向用户说明整合与复测安排，提交确定的步骤，依照实际结果复核交付
- **AND** 正式检查前核对清单，不把受管理预览作为取得整合资格的手段

#### Scenario: A check no longer covers the candidate
- **WHEN** 正式检查后追踪文件或代码发生变化，工具指出当前候选缺少有效检查
- **THEN** TaskLead 先确认实际修改与清单，取得当前候选的有效检查后再尝试整合，不把旧提交的通过结果移到新提交

#### Scenario: The lead must inspect the page before selecting steps
- **WHEN** 选择可用控件或断言需要先观察实际页面
- **THEN** TaskLead 取得整合后可用的预览并核对页面，再提交真实行为检查，不能为减少请求编造选择器、降低验收范围或跳过断言
