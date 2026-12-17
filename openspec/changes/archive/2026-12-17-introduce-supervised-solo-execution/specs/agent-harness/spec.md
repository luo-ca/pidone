# Spec Delta

## MODIFIED Requirements

### Requirement: The default TaskLead chooses the smallest effective execution team

默认 TaskLead SHALL 在核对已确认目标、真实计划与 TODO、相关代码和验收条件后，在新目标首次实施时采用已有 Multi 委派并简短说明分工依据。优先使用能完成任务的最少 Worker。一人能独立完成时优先一人。强依赖、连续排障或大量共享上下文的工作优先由同一 Worker 连续处理。存在可独立推进和验收的工作时可组织并行。尊重已确认的分工、独立复核或上下文隔离要求。决策 SHALL 与首个动作合为一次工具调用，不引入额外判断请求或分析角色。人数由 TaskLead 判断，MUST NOT 按模型、Provider 或价格分配，也不得仅凭 TODO 数、文件数、文档长度、描述复杂度或可用槽位拆分。不要求占满并发额度或预测耗时、提速率及 Token。

#### Scenario: Trace a shared root cause
- **WHEN** 多个文件和 TODO 都依赖同一根因调查，或必须顺序确定存储、接口与调用方行为，用户没有特殊分工要求
- **THEN** TaskLead 在 Multi 下委派一名 Worker 连续调查、实现、修复和定向复测，自己负责决策、核实成果和正式验收

#### Scenario: Independent work has no clear benefit
- **WHEN** 次要步骤可以单独验证，但仍依赖同一调查结论，且没有额外分工要求
- **THEN** TaskLead 保持一个分工，不为形成并发拆出小步骤或既定命令

#### Scenario: Independent modules remove a material wait
- **WHEN** 至少两块有实质工作量的产物目标和接口清晰、写入可分离、无需等待彼此的关键决定且可分别验证，并行能明显缩短交付前的等待
- **THEN** TaskLead 指出可同时推进的产物和分工边界，沿用既有依赖、归属与复核规则，用满足交付所需的最少 Worker 推进

#### Scenario: The user requests independent review
- **WHEN** 用户明确要求由另一模型独立复核一处局部修复
- **THEN** TaskLead 按已确认的独立复核要求组织分工，说明复核目的并保留真实责任归属，不声称已有并行提速

#### Scenario: Explain the decision with the first action
- **WHEN** 默认 TaskLead 已掌握足够事实准备发出首批委派
- **THEN** 在已有模型回复的一次工具调用中给出策略、公开理由和相应动作，无需向用户追加确认或专门调用模型作判断

#### Scenario: Keep the decision on an existing goal
- **WHEN** 已选 Single 的目标暂停后继续、故障后获准恢复或按同一目标退改
- **THEN** TaskLead 沿用该版本既有决定，保留已发生的工作，不改选或补造分工。新目标生效后才按当前默认指导安排实施

### Requirement: Default TaskLead selects Worker assignments from outstanding acceptance criteria

选择 Multi 后，默认 TaskLead SHALL 从当前目标、实际 TODO 和已核实的证据中优先选择会影响后续交付的缺口。对已判断值得拆分且可并行的就绪分工，TaskLead SHALL 组织同批执行，在每项说明中引用对应 TODO 的编号或原文、具体缺口和完成证据。局部修改在同一写入范围内可完成时，默认 TaskLead SHALL 优先由同一 Worker 负责实现、必要修复和定向复测。拆出串行分工时须指出真实依赖、写入冲突或独立验收需要。

对于有直接后继的分工，默认 TaskLead SHALL 在既有验收条件和预期产物中写清后继开工所需的产物及可核对的验证。TaskLead SHALL 为其余必需验证指明负责人和适用时点。若某项较广的验证确为后继开工的前提，委派 SHALL 说明该依赖。

默认 TaskLead SHALL 根据独立验收边界、写入归属和实际依赖确定分工粒度，在正常续接时按新信息调整后续人数。连续小步骤能由同一 Worker 在授权范围内完成且分开没有独立价值时，优先合并并保留各项验收依据。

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
- **WHEN** Multi 中一个模块的悬停提示定位及相关的定向浏览器断言可以由一个 Worker 在同一授权范围完成，项目无独立复核要求
- **THEN** 默认 TaskLead 组织一个包含实现、定向回归和必要修复的分工，保持计划读回、最终复核、正式整合与验收
- **AND** 单纯运行既定构建命令无需另起一名串行 Worker

#### Scenario: Distinct work really needs coordination
- **WHEN** 旧版截图尚未取得就会因修改界面而失效，文档可独立编写，最终验收依赖修正版
- **THEN** TaskLead 说明基线与实现的先后要求，安排独立文档与基线并行，最终验收在修正版就绪后执行

#### Scenario: Several small steps complete one behavior
- **WHEN** Multi 中某个模块的契约、存储和调用方改动连续依赖，均可归同一人，拆开不能解锁其他工作，也无独立复核要求
- **THEN** TaskLead 优先用一个分工覆盖相关 TODO、写入范围及各段定向检查，避免逐文件串行交接

#### Scenario: An early contract unblocks independent work
- **WHEN** 最小契约验证完成即可让多个独立模块并行推进，另有不依赖契约的就绪工作
- **THEN** TaskLead 优先安排可验证的契约并登记后继的真实依赖，同批放行独立工作，保留路径冲突与独立复核约束

#### Scenario: Adjust the team as the investigation develops
- **WHEN** 一名 Worker 完成根因调查，结果证明两处修复接口稳定、没有写入冲突且可分别验证
- **THEN** TaskLead 可在同一目标和原委派策略内追加独立分工，传递已有事实并保留真实依赖
- **AND** 两项交回后若只余一处耦合问题，后续由一名 Worker 负责。已有结果足够时直接复核，无须为维持人数再派工

#### Scenario: Preserve a live investigation
- **WHEN** 一名 Worker 正在授权范围内处理连续排障，TaskLead 在已有复核时机得知当前假设未成立，但仍有可验证的下一步
- **THEN** 优先让原分工继续。只有出现能独立解决的具体缺口时才安排协助，不另派人员重复同一调查或争用相同路径

### Requirement: Handoffs identify actionable evidence and a single retest owner

默认 Worker SHALL 在现有交回摘要中交代已完成工作、影响后续的关键决策、修改范围、验证结果与证据、未解决问题和必要的后续执行上下文。摘要优先说明结论或阻塞、产物位置与可核查的依据，按需保留关键调用约定和已排除的原因。结构化结果仍只提交 `status` 与 `summary`，普通单项沿用文本摘要。不要求固定栏目或重复填充无关内容。默认 TaskLead SHALL 区分修复责任与复测责任，对同一问题、输入、阶段和验证范围指定一名当前复测负责人。其他成员按需核对已有证据，输入变化、证据缺失、独立验收或阶段变化时仍须执行适用验证。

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

#### Scenario: A concise handoff supports the next decision
- **WHEN** Worker 已修复导出字段，并验证预览与下载，后续仍需跨模块复验
- **THEN** 摘要指出完成的行为、保留原字段顺序等关键决策、实际涉及的路径、被测版本和范围、命令与结果或可定位证据，以及剩余复验的入口和条件
- **AND** 没有修改或没有运行验证时如实注明原因，不编造证据，不复制整段日志或私有推理

#### Scenario: Hand back a missing prerequisite before exceeding the assignment
- **WHEN** Worker 需要修改未获分配的路径、缺少关键决定，或本项验证失败且无法自行解决
- **THEN** Worker 在越界前主动交回，按实际情况报告受阻或失败，说明阻塞原因、已完成部分、已试方法、改动位置和可继续的条件
- **AND** 结构化分工按既有规则单独提交，提交被拒且证据仍有效时仅修正报告。普通文本分工也须清楚说明实际缺口

### Requirement: Default TaskLead reconciles Worker results before commissioning more work

默认 TaskLead SHALL 在已有续接时机区分实际结算状态与执行会话状态，按原 TODO 和适用版本复核成功、受阻或失败的分工结果，证据足够时勾选该项，部分完成时只委派尚缺的工作。TaskLead SHALL 在会改变候选的已知事项得到判定后，针对确定的候选版本组织独立的最终验证。正式整合和整合后的验证沿用既有交付条件。

默认 TaskLead SHALL 先利用本次已结算分工的公开摘要、关键决策、已有事实和实际差异定位需复核的行为，合并互不依赖的必要读取。只有缺少、截断、矛盾、失效或需核验的事实才补取。相同输入、环境、阶段及覆盖范围已有可核实的有效结果时，不例行重跑同一检查。Worker 自述、相同 HEAD 或任务清单勾选 MUST NOT 代替实际产物检查和正式验收。

#### Scenario: A partial result narrows the next assignment
- **WHEN** Worker 已给出某条 TODO 的部分有效证据，另有一个行为尚未覆盖
- **THEN** TaskLead 保持该项未勾选，沿用已核实部分，仅为剩余行为安排工作
- **AND** 补回的证据与原有证据共同满足该 TODO 时，TaskLead 在权威清单上勾选它

#### Scenario: Choose final checks for the actual candidate
- **WHEN** 审查确认需要改代码，或确认当前候选已满足本次审查条件
- **THEN** 需要改代码时，TaskLead 先组织修复与定向复测，再对修复后的候选安排最终验证
- **AND** 可以沿用当前候选时，TaskLead 复用该目标和版本上仍适用的成功证据，并行安排缺失且可独立执行的检查

#### Scenario: Review a finished batch without another discovery round
- **WHEN** 多项已结算的公开摘要给出了可定位产物和检查范围，TaskLead 能用已有事实与真实差异核对原 TODO
- **THEN** TaskLead 只补查未确认的内容，不为读回相同摘要逐项请求详情，不重复已有效覆盖的同阶段定向复测
- **AND** 已知缺口全部闭合、无在途工作且验收操作明确时，推进对应正式验证，不为汇总另设模型回合

#### Scenario: A late change or incomplete handoff invalidates a shortcut
- **WHEN** 交回摘要不完整、上游尚未结算、文件已改动或本次须验证跨模块交互
- **THEN** TaskLead 核实缺口并安排仍需的复测或联调。写入线索不释放后继，缺少有效结果时不得勾选 TODO 或进入交付

#### Scenario: Resolve a blocker without repeating prior work
- **WHEN** TaskLead 复核阻塞报告，已有改动可保留，缺少的前置条件可以在确认范围内解决
- **THEN** TaskLead 按实际状态选择继续仍可执行的工作、安排独立协助、解除阻塞后恢复剩余工作或重新委派。无需为普通工程步骤请求用户介入
- **AND** 需要替换时先确认原分工停写并结算，再以新 ID 交接已有改动、决策、已排除的原因、证据和剩余复测责任。已结束的分工不会在原会话自动复活，失败项不能作为成功前置

#### Scenario: Check a reported success against the actual artifact
- **WHEN** Worker 报告任务成功但证据只覆盖预览，确认目标还要求实际下载
- **THEN** TaskLead 复用仍有效的预览检查，独立核实下载，发现遗漏时只安排缺口修复和必要复测
- **AND** 同一提交上的未提交修改、新失败或阶段变化均须重新判断证据适用性。定向检查不取代正式验收或合入后独立复验
