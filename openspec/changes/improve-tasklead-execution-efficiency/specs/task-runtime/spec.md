# Spec Delta

## MODIFIED Requirements

### Requirement: Default team inputs carry current facts and evidence references

默认 TaskLead 的任务启动及后台续接、默认 Worker 的分工输入 SHALL 包含执行所需的任务身份、当前目标版本、验收约束、工作区与材料引用、适用的控制和阻塞事实，并以带归属的索引提供既有结果与检查。MUST NOT 在每次输入中自动展开无关历史结果和检查输出。保留明确选定的 Skill 正文、分工内容、必要前置结果和可用的实际 TODO。

默认 TaskLead 的 task_start SHALL 同时提供当前项目 Worker 角色可用的 Skill 候选索引，与同一选择下的 read_scope 概览一致。候选仅含 ID、原生名称和描述。不可取得与确认为空 MUST 可区分。首次输入不授予使用资格，实际委派仍须重新校验目标、计划和资源。

#### Scenario: Start and resume a task with evidence
- **WHEN** 默认 TaskLead 开始一个有真实计划的任务，随后在 Worker 写入复核、分工结算或中断恢复后续接
- **THEN** 首次任务输入保留实际计划与 TODO，续接可识别当前目标、已变分工、待复核写入和相关版本的证据状态
- **AND** 来源不确定时明确提示需要重新核对，不把未知版本或已过期的结果显示为当前通过

#### Scenario: Keep a Worker assignment self-contained
- **WHEN** Worker 依赖一项合法结果，另有独立分工产生了很长的输出
- **THEN** 输入提供本次分工、实际依赖结果、写入范围、交回约定及指定的材料，其他结果只给出可定位的索引
- **AND** 不复制其他成员私有对话、不删除显式委派的 Skill 正文、不改变模型和工具能力

#### Scenario: Start with the actual checklist and scoped Worker candidates
- **WHEN** 项目的 Worker 仅启用有效的 A，另有仅 TaskLead 启用的 B，当前任务已有可读计划
- **THEN** 默认 TaskLead 在首次模型请求中收到实际 TODO、工件引用和仅含 A 的 Worker 候选索引，候选不携带主说明、支持文件或用户凭据
- **AND** Worker 和自定义 TaskLead 既有输入、无参数 read_scope 及按 ID 查证的原有可见边界不变

#### Scenario: No selection and failed discovery are distinguishable
- **WHEN** 项目确实没有启用 Worker Skill，或列出候选时发生读取错误
- **THEN** 前者得到可用的空索引，后者得到明确的不可用事实或现有资源错误，不能沿用其他项目、其他角色或上一次成功读取的清单

#### Scenario: A previously listed Skill or plan becomes invalid
- **WHEN** 启动后撤销了已选 Skill，或任务计划变得不可读取，TaskLead 仍依据首轮资料派工
- **THEN** 受理时拒绝不再合法的整次请求，指出需要重新核对的对象，未登记分工、启动 Worker 或保留资源占用

#### Scenario: A continued task only needs changed evidence
- **WHEN** 普通后台续接已有变化的分工索引，未重新开始 Task
- **THEN** 沿用现有增量资料和按需查询能力，无需每次附上完整候选或历史输出，状态或选择变化时可取当前概览

## ADDED Requirements

### Requirement: Delegation feedback distinguishes mutually exclusive input forms

`delegate_worker` SHALL 清楚区分单项委派与仅含 `workItems` 的批量委派。若两种形式混用，系统 MUST 在受理前拒绝完整请求，指出冲突字段及允许的形式，不擅自舍弃参数或创建部分分工。保留合法请求的回执、依赖检查及原有授权边界。

#### Scenario: Correct a mixed request once
- **WHEN** TaskLead 同时提交顶层 `name`、`thinkingLevel` 和 `workItems`
- **THEN** 返回可辨识的参数错误与冲突字段名，指出批量时各项字段应放在对应数组元素中，不回显分工正文、Skill 内容或其他会话数据
- **AND** 本次不登记 ID、不占用槽位。随后仅提交合法的 `workItems` 时可按原 ID 受理一次

#### Scenario: Keep valid callers and reject invalid contents
- **WHEN** 调用者使用旧单项格式或只给出结构化批次
- **THEN** 合法请求仍返回原受理信息。缺少目标说明、档位、批次验收条件或引用非法依赖时仍按对应错误拒绝，不转换成另一种委派或清空依赖
