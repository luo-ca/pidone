# Spec Delta

## MODIFIED Requirements

### Requirement: A chosen team is independent of subsequent library edits

方案 SHALL 是本次模型与 Skills 选择的起点而非持续绑定。更改或删除命名方案 MUST NOT 重写已经选入提案的团队、已创建任务的配置或其待应用选择；调整提案或应用到任务也不得自动保存到方案库。个人方案只保存现有的模型或模型与共享 Skills，不携带 MCP 权限或项目专属 Skills；应用方案沿用目标项目的 Skills 组合与显式空清单语义。选择、撤销切换、恢复默认、编辑、删除或另存方案不得改写已保存或草稿中的 MCP，也不得提交任务配置。

#### Scenario: Change the source before confirming
- **WHEN** 用户选用方案并微调 Worker，随后更改或删除来源方案，再回到该提案
- **THEN** 仍能确认当前所见的有效选择，不要求来源方案仍存在，不把新版内容混入本次任务，MCP 草稿不变

#### Scenario: Change the source while editing an existing task
- **WHEN** 用户在已创建任务中选用方案并调整一名角色，再保存来源方案的新版或确认删除来源
- **THEN** 库内修改对跨项目后续读取生效；原任务配置和待应用的两角色选择均不变，仍可应用其中有效的待选组
- **AND** 要采用新版须重新选用并明确应用「模型与 Skills」；另存后取消任务切换不撤销另存，也不把项目专属项或 MCP 写进方案库
