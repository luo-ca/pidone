# Spec Delta

## ADDED Requirements

### Requirement: A task references the actual model connection rather than a role setting

任务和命名方案 SHALL 按实际连接身份引用两个角色的模型，不按模型显示名匹配，不保存认证信息。服务端 SHALL 在确认及后续需要新连接时检查相应身份和可用配置；找不到、身份不符或无法解析时明确指出角色及问题，MUST NOT 自动换用同名连接、当前默认值或其他模型。正在运行的调用及其已接受续接仍保留原配置。

#### Scenario: Resolve the second of two connections with the same model ID
- **WHEN** 两条连接使用同一模型 ID，用户在交接时为 Worker 指定第二条，随后将公共 Worker 覆盖改成第一条
- **THEN** 该任务后续 Worker 的真实请求仍发往第二条连接，执行记录与实际使用的连接一致
- **AND** 只更新第二条的密钥时，新空闲调用由服务端使用新密钥，任务、方案和公开反馈均不携带密钥

#### Scenario: The chosen connection can no longer supply the selected model
- **WHEN** 已选连接失效，或原连接身份已指向不同模型，另有可用默认值
- **THEN** 交接前要求重新核对并可重选；已创建任务中需要该连接的新调用报告配置错误，不向其他模型发请求、不改写原选择

## MODIFIED Requirements

### Requirement: Roles inherit the global default unless explicitly overridden

启用全局配置后，Main、TaskLead 和 Worker SHALL 默认使用同一个默认模型；角色覆盖 SHALL 只影响被指定的角色，并允许使用不同接口和连接。已有任务选择的 TaskLead 和 Worker SHALL 使用本任务相应角色选定的模型连接。同一任务所有 Worker SHALL 使用 Worker 角色的有效模型、Harness、Skills 与补充指令，分工不另行选择预设或模型。改变默认模型 SHALL 影响继承它的角色，显式覆盖和任务选择保持原选择。清除角色覆盖 SHALL 恢复默认继承，不重置已有任务选择。第一个模型 SHALL 在同一次保存中成为默认模型，不要求额外设置三个角色。

#### Scenario: Save the first model without assigning each role
- **WHEN** 用户首次保存一个模型
- **THEN** 默认模型和继承关系同时建立，三个角色均能使用它

#### Scenario: Override Worker on another interface
- **WHEN** 默认模型采用 Anthropic，而 Worker 显式指定一个 OpenAI 连接
- **THEN** Main 和 TaskLead 继续继承默认模型，新任务默认及无独立选择任务中新启动的 Worker 使用指定的 OpenAI 连接
- **AND** Worker 的 Harness 和补充资源按该角色适用配置加载

#### Scenario: Change the default and then restore inheritance
- **WHEN** Worker 已有覆盖，用户更换默认模型，随后将 Worker 改回使用默认模型
- **THEN** 更换默认时 Worker 保持覆盖，清除覆盖后 Worker 的默认分配跟随当前默认模型，已绑定的任务不变

### Requirement: Existing supported configuration remains usable before global setup

尚未保存 PiDone 全局默认模型时，系统 SHALL 保留既有角色及 Pi 配置中受支持接口的解析，并如实区分既有配置和全局配置来源，不要求已经可用的用户重新配置才能继续使用。原配置文件 MUST NOT 被自动改写。全局配置一旦启用 SHALL 成为三个角色的默认模型来源；无效全局配置 MUST NOT 静默回退到旧配置或任意其他模型。缺少明确模型配置时 MUST NOT 仅因存在模型目录而任意选择一个模型。

#### Scenario: Continue using an existing supported model
- **WHEN** 尚无全局默认模型，但既有配置能解析出明确的、使用受支持接口且具有本地可用认证配置的模型
- **THEN** 原有调用及新提案默认创建继续可用，界面如实标明既有配置来源，不显示虚假的未配置阻断
- **AND** 新任务保留明确解析到的模型身份，不能把项目私有配置当作用户级可复用连接转移到其他项目

#### Scenario: Make global selection authoritative
- **WHEN** 用户保存全局默认模型，而项目数据目录仍含旧角色或 Worker profile 模型字段
- **THEN** 新任务默认选择、Main 和未绑定任务的后续新调用按全局默认和角色覆盖选择模型，旧文件保持原文，不借此改派已有独立选择的任务

#### Scenario: Report unusable configuration instead of guessing
- **WHEN** 全局配置不可读取或引用无效，或既有模型使用不支持的接口
- **THEN** 系统提供具体配置错误及设置入口，不换用目录中其他模型继续执行

### Requirement: New idle calls use current configuration without switching running calls

新建 Agent 及已有 Main、TaskLead、Worker 从空闲状态开始的新调用 SHALL 使用当时最新的适用模型配置，无需重启 Server 或新建 UI 会话。有任务选择时仅从该角色的已选连接取得当前有效配置，其余沿用当前默认及角色覆盖规则。进行中调用及其已排队续接 SHALL 使用原模型完成或被用户停止。模型变更 MUST NOT 改变 Task、Scope、会话身份或丢弃已有上下文，也不批量改写历史事件及已结束 Worker 记录中的模型信息。界面和执行事件 SHALL 如实区分配置已保存与当前调用实际采用的模型；图片校验 SHALL 使用实际将接收该消息的模型。

#### Scenario: Update while Main is responding
- **WHEN** Main A 正在回复且已有续接，用户修改默认模型，同时空闲 Main B 开始新调用
- **THEN** A 及其已排队续接继续使用原模型，B 使用新模型
- **AND** A 完成或停止后，下一次从空闲开始的调用使用届时配置

#### Scenario: Reuse an idle TaskLead after another project updates settings
- **WHEN** 项目 A 的 TaskLead 已空闲，项目 B 修改公共角色模型分配，随后用户继续 A 中同一 Task 对话
- **THEN** 无独立选择的旧任务使用更新后的模型，有独立选择的任务继续使用原连接，原 Task、Scope、会话与历史保持不变

#### Scenario: Create a Worker after updating its role
- **WHEN** Worker 角色模型已更新，TaskLead 后续委派新 Worker
- **THEN** 有任务选择时新 Worker 使用该任务的 Worker 连接，否则使用更新后的模型；均使用当次选择的实际 Thinking 档位，先前 Worker 的记录不被回填
