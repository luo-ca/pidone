# Spec Delta

## MODIFIED Requirements

### Requirement: Applying a preset resolves each role against the destination project

系统 SHALL 在新提案和已创建任务选用方案时，分别为 TaskLead 和 Worker 组合选择。「仅模型」只替换模型并使用目标项目该角色的全部 Skill 分配。「模型与 Skills」替换该角色的全部共享 Skill 选择，同时保留目标项目为其分配的专属 Skills。未保存 Skill 清单与明确保存空清单 MUST 区分。若组合后有冲突或失效，须展示实际问题让用户在创建或应用前处理。

#### Scenario: Apply both modes to the same project
- **WHEN** 目标项目的 Worker 已选共享 A 和本项目 B，TaskLead 已选共享 C，来源项目另有专属 D
- **THEN** 仅模型方案产生 Worker 的 A、B 和 TaskLead 的 C；完整方案若分别保存 Worker 的共享 E 与 TaskLead 的空清单，则得到 Worker 的 E、B 和 TaskLead 的空清单
- **AND** 两种方式都不带入 D，完整方案不是对 A、C 的追加；再次选用时按目标项目的分配重新组合

#### Scenario: Save a portable subset without resetting this handoff
- **WHEN** 用户临时取消本项目 B、增选本项目 F 并替换一个共享 Skill，然后另存完整或仅模型方案
- **THEN** 本次最终选择不变，新方案不包含 B、F；仅模型方案也不包含共享 Skill 选择，原方案未被修改

#### Scenario: Replace an existing task selection rather than inherit its adjustments
- **WHEN** 已创建任务的 Worker 单独选择了 F，而目标项目给 Worker 分配了共享 A 和专属 B，用户分别预览仅模型方案和共享清单为空的完整方案
- **THEN** 前者预览 A、B，后者只预览 B；均不从该任务或上一次预览自动带入 F，不提供额外的保留旧 Skills 模式
- **AND** 用户可再按角色增减可用的共享或本项目 Skills，最终以明确应用时所见的有效选择为准

### Requirement: A chosen team is independent of subsequent library edits

方案 SHALL 是本次选择的起点而非持续绑定。更改或删除命名方案 MUST NOT 重写已经选入提案的团队、已创建任务的配置或其待应用选择；调整提案或应用到任务也不得自动保存到方案库。

#### Scenario: Change the source before confirming
- **WHEN** 用户选用方案并微调 Worker，随后更改或删除来源方案，再回到该提案
- **THEN** 仍能确认当前所见的有效选择，不要求来源方案仍存在，也不把库中的新版内容混入本次任务

#### Scenario: Change the source while editing an existing task
- **WHEN** 用户在已创建任务中选用方案并调整一名角色，再保存来源方案的新版或确认删除来源
- **THEN** 库内修改对跨项目后续读取生效；原任务已保存配置和待应用的两角色选择均不变，仍可应用其中有效的待选配置
- **AND** 要采用库里的新版，须重新选用并明确应用；另存为个人方案后取消任务切换，不撤销另存，也不把项目专属项写进方案库
