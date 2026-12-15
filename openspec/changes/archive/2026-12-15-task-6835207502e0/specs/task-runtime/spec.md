# Spec Delta

## MODIFIED Requirements

### Requirement: Three fixed roles share current resource configuration

系统 SHALL 为每个项目维护 Main、TaskLead、Worker 三套角色配置，同一项目的所有 Worker 使用该项目同一 Worker 配置。模型 SHALL 按既有用户级默认模型及角色覆盖解析，尚未启用全局模型设置时保留受支持的既有解析。主 Harness 和补充 packages 的配置归属 SHALL 保留；在当前项目所选的自管或外部 Skills 及补充 AGENTS.md SHALL 按对应角色加载，未选中的 Skills 不通过旧 skillPaths、用户／项目扫描或包来源混入。旧配置文本 SHALL 保留，旧非空内联 prompt 仍须明确迁移，不自动改写用户内容。

新建、恢复及空闲后新调用 SHALL 使用当前适用的角色资源；进行中调用、初始化和已排队续接 SHALL 保留其已接受的配置，结束或停止后再采用更新，MUST NOT 虚报热切换。更新 MUST NOT 改变 Task、Scope、会话身份或清空上下文。系统 SHALL 保留完整 SDK 基础能力、项目指令、正常 extensions 和提示模板；不提供不可信代码隔离或每 Task 的安装／配置快照。

Worker 的 ThinkingLevel SHALL 继续由 TaskLead 按当次委派选择并按模型能力采用。委派 SHALL 使用名称、assignment 和 ThinkingLevel 表达工作，并允许 TaskLead 用可选的 `skillIds` 指定这次分工要显式载入的 Worker Skills，MUST NOT 提供 Worker profile 选择或返回可选预设清单。

#### Scenario: A paused task resumes with updated configuration
- **WHEN** 用户保存角色 Skills 或补充 AGENTS.md，再恢复已暂停的 Task
- **THEN** 后续调用使用当前角色配置并保持 Task、Scope 和会话历史
- **AND** 当前调用尚未结束或中止时，不虚报配置已切换生效

#### Scenario: Preserve extensions while limiting Skill discovery
- **WHEN** 正常用户 extension 与提示模板可用，而某角色只选择一个全局 Skill
- **THEN** 该角色保留基础工具、扩展注册及提示模板，其可用 Skill 清单仅包含当前项目角色已选的全局资源
- **AND** 限定 Skills 不降低普通读写、搜索与命令能力

#### Scenario: Role instructions preserve the normal agent foundation
- **WHEN** 系统创建或恢复任一角色的 Agent
- **THEN** 基础系统提示、工具说明、项目指令、对应 Harness 和该角色补充文件按规则组合
- **AND** 应用不追加另一份默认角色认知

#### Scenario: Different Worker assignments use one shared configuration
- **WHEN** TaskLead 安排编写、测试或审查 Workers，并为各分工选择不同 ThinkingLevel
- **THEN** Workers 使用同一 Worker 模型、Harness、所选 Skills 与角色补充指令，各自保留本次分工和实际 ThinkingLevel

#### Scenario: Resource changes wait for an idle call boundary
- **WHEN** Main 正在回复且有续接，用户修改其 Skills 选择或补充指令
- **THEN** 原调用及续接采用此前已接受的配置，下一次空闲新调用采用更新，不要求新建会话或重启 Server

### Requirement: Chat Skill candidates use the effective role selection

Skill 候选 SHALL 仅来自该会话当前项目角色有效的 Skill 清单（自管安装和可见外部目录）。Main 使用 Main 清单，Task 使用 TaskLead 清单。候选和提交校验 SHALL 沿用当前活动调用、初始化及续接的资源生效边界，空闲后的新调用采用当前设置。查询候选本身 MUST NOT 启动模型调用。

#### Scenario: Keep the accepted set while a reply is active
- **WHEN** 用户在 Main 仍有进行中调用或续接时保存新的角色 Skill 清单
- **THEN** 活动会话的候选和续接使用同一已接受清单，下一次空闲新调用可看到更新后的清单

#### Scenario: Reject a stale external draft reference
- **WHEN** 草稿中的外部 Skill ID 已失效或被切换为同名的另一项后，用户在空闲时发送该草稿
- **THEN** 拒绝旧引用并明确指出不可用项，保留草稿，不把同名项的正文传给模型

## ADDED Requirements

### Requirement: Revalidate selected external Skills at invocation boundaries

在新建、恢复和空闲后接受新调用时，系统 SHALL 逐项检查所选外部 Skill 的当前全局加载状态（若适用）、归属、有效性和版本，使用当前有效内容，不依赖手动刷新或重启。取消全局加载或已失效的项 SHALL 从新接受调用的有效清单中排除而不影响其他有效项，不撤销用户分配，不回退到同名资源；已受理调用和续接仍遵循原配置生效边界。显式请求 MUST 按接收角色、稳定 ID 和既有校验规则处理，不允许自动忽略已指定但不可用的材料。

#### Scenario: Update and remove external resources outside PiDone
- **WHEN** 所选 A 的说明及参考资料已更新，所选 B 的目录已失效，随后任一角色从空闲发起普通调用
- **THEN** A 的新索引及按需读取内容生效，B 不加载，其他选项照常使用，不因 B 导致整次普通调用失败

#### Scenario: Recompute effective choices after a global unload
- **WHEN** 角色调用仍在进行，用户取消加载该调用已接受的全局外部 Skill，原文件仍有效
- **THEN** 当前调用及已受理续接不热切换；下次空闲新调用不索引该项且显式旧引用被拒绝，原角色分配保留
- **AND** 重新加载同一有效身份后，仍有分配的角色可在下一次空闲新调用使用它

#### Scenario: Pass only valid Worker materials by identity
- **WHEN** TaskLead 从 Worker 候选中指定已选外部 Skill 进行委派
- **THEN** 合法 ID 对应的原目录和主说明进入首个分工请求，支持文件仍按需读取
- **AND** 如果指定 ID 在接受委派前失效，按已有规则拒绝本次委派并指出该项，不创建 Worker 或误记使用证据
