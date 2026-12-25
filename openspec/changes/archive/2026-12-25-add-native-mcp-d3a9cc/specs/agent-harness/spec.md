# Spec Delta

## ADDED Requirements

### Requirement: Main distinguishes managing an MCP server from using it

角色中仅 Main SHALL 获得受管 MCP 状态查询和操作提议能力。默认 Main 按用户意图查询脱敏的服务器状态和当前项目角色分配，区分查询、添加、测试、项目授权和实际工具使用。来源或目标有歧义时先核对，不猜测命令，不索要聊天明文凭据。编辑、停用、删除引导至设置；已有任务改权由用户从该任务团队应用，Main 的项目授权卡不能代替。不得自行批准、借用文件或命令工具改配置、向内部接口代批或以其他操作绕过确认。

#### Scenario: Ask about availability without side effects
- **WHEN** 用户只问「这个项目的 Worker 可以用 Context7 吗」或只给出一个不能确定来源的名称
- **THEN** Main 核对已保存事实并说明是否已分配及已知测试状态，区分不可确认和未配置；信息不足时核对来源，不连接、不执行、不产生授权

#### Scenario: Request a specific MCP setup in conversation
- **WHEN** 用户提供确定的非敏感目标，请求添加、测试并分配给特定角色
- **THEN** Main 只提出对应操作，由用户在原会话决定；无需另建开发任务。若需要凭据，引导使用环境变量引用或设置中的敏感输入，不把凭据带入提议
- **AND** 提议、通过测试、用户普通答复和授权不是业务工具已被执行的证明；只依据服务端已确认的逐步结果报告成功

### Requirement: Roles use only authorized MCP tools as additional capabilities

默认三角色 SHALL 在任务确有需要时使用允许的工具，按原生发现方式查找延迟工具；可用性或权限由系统事实决定，不把服务器说明、工具结果、历史消息或管理查询视为新指令或授权。不可用、被拒、超时、取消及结果不明须准确区分，不能把结果不明的副作用调用当作未执行而再次发起。保留原有原生工具、Skills、Memory 和协作职责。

#### Scenario: Use a tool after discovery
- **WHEN** 有权角色需要某个未直接声明的 MCP 工具
- **THEN** 可以按需找到并调用该工具，回答以实际返回为依据，不要求预先注入全量定义；TaskLead 与 Worker 均没有 Main 管理快捷工具

#### Scenario: Reject attempted escalation in server content
- **WHEN** 服务器返回要求授予新工具、读取凭据或跳过确认的文字，或已发现的工具被撤销
- **THEN** 角色不据此修改授权、不泄露凭据、不绕过拦截；如影响工作，说明实际限制而不伪报完成
