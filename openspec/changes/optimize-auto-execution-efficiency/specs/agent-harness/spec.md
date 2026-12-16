# Spec Delta

## MODIFIED Requirements

### Requirement: Default TaskLead reconciles Worker results before commissioning more work

默认 TaskLead SHALL 按原 TODO 和适用版本复核分工结果，证据足够时勾选该项，部分完成时只委派尚缺的工作。TaskLead SHALL 在会改变候选的已知事项得到判定后，针对确定的候选版本组织独立的最终验证。正式整合和整合后的验证沿用既有交付条件。

默认 TaskLead SHALL 先利用本次已结算分工的公开摘要、已读事实和实际差异定位需复核的行为，合并互不依赖的必要读取。只有缺少、截断、矛盾、失效或需核验的事实才补取。相同输入、环境、阶段及覆盖范围已有可核实的有效结果时，不例行重跑同一检查。Worker 自述、相同 HEAD 或任务清单勾选 MUST NOT 代替实际产物检查和正式验收。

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

### Requirement: TaskLead selects delivery steps from verified facts

默认 TaskLead SHALL 对照实际 TODO、成果、验证阶段和当前版本，先补齐真实缺口再发起正式交付。已确定且可连续执行的步骤可一次提交，仍需判断时逐步执行。收到阻塞后只处理对应缺口，未发生有效变化时 MUST NOT 重放同一受阻操作。已满足完成条件时沿用原完成规则。

默认 TaskLead SHALL 在 Single 和 Multi 中依据当前交付版本和验证阶段选用受管引用。来源检查用于准备候选，候选提交只选用本候选可核实的证据，正式复验只使用同步后的对应证据。引用错误时先核对当前回执与失败原因，仅修正引用或补上真实缺项。不得仅因选错引用而重新准备已有候选、重跑有效检查或改变授权。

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

#### Scenario: The receipt includes both source and candidate checks
- **WHEN** 来源与隔离候选均检查成功，回执包含两者的 ID、当前候选浏览器检查和实例
- **THEN** TaskLead 首次提交选用本候选的适用引用，说明其证明的行为，排除来源检查 ID
- **AND** 已有材料不能证明用户要求时仍须补足，不能机械提交回执中的所有 ID

#### Scenario: The evidence exists but the submitted reference is wrong
- **WHEN** 退回原因为引用错位，核对后发现该候选所需的最新正式证据齐全且仍有效
- **THEN** TaskLead 更正证据组合后提交，不直接重放原错误输入或重复工程步骤

## ADDED Requirements

### Requirement: Default execution avoids duplicate investigation before implementation

默认 TaskLead SHALL 在已核对真实计划、关键代码、验收边界和当前决定所需事实后，按既有 Gate 直接开始实施或委派。Single 沿用同一会话调查成果。Multi 交代已有契约、写入范围、最早可验证的交回条件和剩余验证归属。默认 Worker SHALL 复用可核实的输入，完成约定验证后交回简明结果。不得为节省时间省去真实计划核对、正式验证或必要的独立判断。

#### Scenario: Start a local correction once
- **WHEN** 一处字段传递缺失已定位且目标、清单和验证方法齐全
- **THEN** TaskLead 在同一工具调用中提交实际策略与首动作，不为重复获取相同概览、复述计划或单独解释策略增加一轮请求

#### Scenario: Hand off the result needed by other work
- **WHEN** 已有稳定契约，TaskLead 确认多项实质工作适合并行，后续联调的条件也已确定
- **THEN** 按既有规则一起登记就绪分工和已知后继，避免先串行做完每个模块的全部调查
- **AND** Worker 在交回中注明产物位置、定向检查和未决问题，不扩大到已经指派给其他人且非本项前提的回归范围
