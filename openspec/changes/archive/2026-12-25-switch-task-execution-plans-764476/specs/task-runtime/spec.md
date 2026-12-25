# Spec Delta

## MODIFIED Requirements

### Requirement: Task confirmation binds final team selections to that task

只有用户确认当前有效的新任务提案时，系统 SHALL 随任务创建一并保存经服务端校验的 TaskLead、Worker 初始模型连接和各自 Skill 选择。没有调整时也保存实际默认选择；未提交团队字段的原确认方式按当次默认值解析。创建不得改写评审工件、提案归属、交付策略或已建任务。已建任务仅可由用户另行对指定任务明确应用新选择。方案管理、普通对话和目标变更 MUST NOT 授予新建任务或重选已有团队的权限。

#### Scenario: Confirm the exact selection once
- **WHEN** 用户对当前新提案选好团队并确认，或未操作团队直接创建
- **THEN** 两种路径均在调度前保存两个角色的实际选择，包括明确的空清单；不只保存方案名或随公共分配变化的引用
- **AND** 保留当前提案、评审版本、材料、人工验收和防重复校验，重放同一确认不能创建第二个 Task 或改写原选择

#### Scenario: Refuse invalid team input without consuming the proposal
- **WHEN** 确认时有无效连接、越界或失效 Skill、同角色同名冲突、不完整的显式选择，或向拒绝、目标变更请求附带新团队
- **THEN** 服务端明确拒绝并指出原因及适用的角色和资源，不启动执行、不创建部分任务、不改公共分配；有效提案可在更正后手动重试

#### Scenario: Keep team configuration through lifecycle changes
- **WHEN** 同一项目的两个任务以不同团队并行执行，用户调整默认模型、角色覆盖、项目分配、修改或删除来源方案，随后暂停、重启服务并恢复其中一个任务，再确认目标变更
- **THEN** 两任务的实际调用始终分别使用各自最后明确保存的连接与选择，新启动 Worker、Task Chat、验收交流和目标变更控制调用也不因这些操作改派
- **AND** 既有暂停、恢复、目标版本和审批规则保持不变，不因设置变化主动启动调用；Main 和没有任务选择的历史任务仍由各自原配置决定

### Requirement: Three fixed roles share current resource configuration

每个项目 SHALL 配置 Main、TaskLead、Worker。默认模型取用户级默认和角色覆盖；未启用全局模型设置时沿用受支持的既有解析。默认 Skills 取项目角色选择的自管及外部项。TaskLead 和 Worker SHALL 优先用任务保存的模型及 Skill 选择，同任务 Worker 共用分工受理时适用的 Worker 配置；MUST NOT 复制密钥、另装资源或冻结文件内容。Harness 与补充 packages 归属不变，补充 AGENTS.md 按项目和角色加载。旧配置文本 SHALL 保留，旧非空内联 prompt 须明确迁移，不得自动改写。

新建、恢复和空闲后的新调用 SHALL 使用适用资源；进行中、初始化、已受理的排队分工及已排队续接保留已接受配置，结束或停止后才采用更新，不得虚报热切换。更新 MUST NOT 更改 Task、Scope、会话身份或清空上下文。保留 SDK 基础能力、项目指令、正常 extensions 和提示模板。Skill 发现范围不构成不可信代码隔离。

#### Scenario: A paused task resumes with updated configuration
- **WHEN** 用户保存角色 Skills 或补充 AGENTS.md，再恢复已暂停的 Task
- **THEN** 无独立选择的旧任务使用当前角色配置；有任务选择时仍使用最后明确保存的选择中的有效 Skills，两类任务均加载当前适用的角色补充指令并保持 Task、Scope 和会话历史
- **AND** 当前调用尚未结束或中止时，不虚报配置已切换生效

#### Scenario: Preserve extensions while limiting Skill discovery
- **WHEN** 正常用户 extension 与提示模板可用，而某角色只选择一个全局 Skill
- **THEN** 该角色保留基础工具、扩展注册及提示模板，其可用 Skill 清单仅包含该角色有效选择的全局资源
- **AND** 限定 Skills 不降低普通读写、搜索与命令能力
- **AND** Skill 清单以对应任务选择或适用的项目分配为准。旧 skillPaths、用户与项目扫描及包来源 MUST NOT 混入未选资源

#### Scenario: Role instructions preserve the normal agent foundation
- **WHEN** 系统创建或恢复任一角色的 Agent
- **THEN** 基础系统提示、工具说明、项目指令、对应 Harness 和该角色补充文件按规则组合
- **AND** 应用不追加另一份默认角色认知

#### Scenario: Different Worker assignments use one shared configuration
- **WHEN** TaskLead 委派 Worker 负责编写、测试、审查或其他分工
- **THEN** 同一任务的 Workers 使用各自分工受理时该任务统一的 Worker 模型和所选 Skills，以及项目共用的 Worker Harness 和角色补充指令。委派使用名称、assignment 和 ThinkingLevel 表达工作，TaskLead 选择当次档位，系统按模型能力采用
- **AND** 委派可用 `skillIds` 指定本次显式载入的 Worker Skills。工具 MUST NOT 提供 Worker profile 选择或返回可选预设清单
- **AND** 即使多项分工采用不同档位，每个 Worker 仍保存本次分工和实际 ThinkingLevel

#### Scenario: Resource changes wait for an idle call boundary
- **WHEN** Main 正在回复且有续接，用户修改其 Skills 选择或补充指令
- **THEN** 原调用及续接采用此前已接受的配置，下一次空闲新调用采用更新，不要求新建会话或重启 Server

## ADDED Requirements

### Requirement: Explicitly apply a complete team to one existing task

系统 SHALL 允许用户对当前项目内回收站外的指定任务显式应用两个角色的完整实际选择。服务端 SHALL 校验任务归属和可写性、连接身份和可用性、Skill 身份、来源、范围及同角色同名冲突，一次保存两个角色的连接引用和 Skill ID 清单。不得仅保存方案名、复制凭据或正文、部分写入或以其他资源替补。读取和应用 MUST NOT 发起模型请求、启停任务、改变目标、进度、会话、授权、交付版本或证据，也不得改变个人方案、公共设置、Main 或其他任务。

#### Scenario: Change a task without changing its lifecycle
- **WHEN** 用户在排队、运行、暂停中、已暂停、失败、待审核或已完成任务中应用有效团队，其中一名角色明确不选任何 Skill
- **THEN** 重读及正常重启后仍是该任务的新选择，空清单不继承，原来允许的后续调用才会使用它；无自动继续、重开、批准或合并
- **AND** 暂停恢复或另行获准的目标变更保留这次选择，不修改原交接、已有执行及历史结果

#### Scenario: Keep an older task unbound until explicit application
- **WHEN** 旧任务没有独立选择，用户仅查看、取消、保存个人方案或首次应用被拒
- **THEN** 不为它补写选择，仍按原角色配置解析；首次成功应用后才与其他已绑定任务遵循相同规则

#### Scenario: Reject an invalid or stale update as a unit
- **WHEN** 提交遗漏角色、连接身份失效、Skill 越界或冲突、原任务选择已被另一提交替换，或目标不存在、不属本项目、正移除或已在回收站
- **THEN** 服务端拒绝本次更新，不覆盖已有选择，不泄露凭据或其他项目资料；资源错误指出相应角色、对象及原因，可更正后重新提交

### Requirement: A team change respects accepted calls and Worker admissions

更新只影响后续工作。TaskLead SHALL 在空闲后的新调用使用最新选择；已在初始化、执行中或与其绑定的续接继续用已接受配置。Worker SHALL 按分工受理时的任务选择执行，不按实际开工时间重新选取。切换与准备重叠时一次调用或同批委派 MUST 使用一套一致的模型与 Skills，不得新旧拼接、取消、重放或改写已受理工作。此规则也适用于旧任务首次应用。

#### Scenario: Switch while the lead is busy
- **WHEN** TaskLead 在配置 A 下初始化或执行，用户应用 B，已有续接或向忙碌的同一调用追加消息
- **THEN** 当前调用和这些续接的模型、Skill 候选及显式引用校验仍按 A；空闲后的新调用按 B，在原会话延续上下文，不要求重启
- **AND** 后台执行、Task 对话、问题答复、验收交流及获准的目标变更控制调用各自按上述界线处理；已接受的调用不因更新被中止

#### Scenario: Admit new work while old work is still queued
- **WHEN** A 下已受理一批分工，其中有等待前置完成的分工，用户应用 B 后又受理新的委派，即使 TaskLead 仍在原调用中
- **THEN** 旧批次按 A 执行，包括未显式传入 Skill 的排队项；新委派按 B 执行。模型请求、可用 Skill 索引和执行记录与各自实际配置相符
- **AND** 重新读取的 Worker 候选反映 B。新委派若指定仅 A 可用的 Skill 则明确拒绝该次委派，不误发材料、不影响旧批次
