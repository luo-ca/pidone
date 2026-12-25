# mcp-servers Specification

## Purpose
让同一系统用户在 PiDone 中集中维护可信 MCP 服务器，先核对实际连接目标和工具，再按项目与角色授权。设置和 Main 共用同一配置，服务器可用性、测试结果和调用权限彼此独立。

## Requirements

### Requirement: Manage one user-owned MCP library without execution

系统 SHALL 支持通过全局设置创建、编辑、启停、删除、导入和读取同一用户的 MCP 服务器，按稳定身份和版本校验更新。刷新和正常重启后保留。浏览、查询、保存、启用、导入本身 MUST NOT 启动命令、连接 MCP、测试或新增角色授权；不把配置写入仓库或默认 Pi 配置。工作台请求 SHALL 保留本机 Host、Origin、输入及对象归属校验。

#### Scenario: Import a mixed library and read it from another entry
- **WHEN** 用户导入 `mcpServers` 对象，包含以 `command`、`args`、`env`、`cwd` 描述的 STDIO 和以 `url`、`headers` 描述的 Streamable HTTP，随后刷新并从另一个项目重读
- **THEN** 两入口显示同一批服务器、传输与启停状态，没有子进程或网络请求，其他项目看不到本项目角色分配
- **AND** 传输可由命令或地址推断；显式 `stdio`、`http`、`streamable-http` 必须与内容一致，`enabled: false` 保持停用

#### Scenario: Reject invalid, conflicting or unsafe configuration
- **WHEN** 提交无效 JSON、两种目标混用、字段类型错误、不支持的传输或执行式取值、重名（含命名空间规范化冲突），或基于已被改删的版本提交
- **THEN** 明确指出需修正的项目，不回显敏感输入、不覆盖已保存数据或静默部分导入，不自动重发
- **AND** 不接受通过导入指定角色权限、提供方认证、脚本求值或覆盖受管发现策略

### Requirement: Confirm a bounded MCP connection test

系统 SHALL 只在用户明确确认已展示的服务器身份、版本与脱敏目标后发起独立测试。STDIO 显示可执行文件、参数、实际工作目录，HTTP 显示地址；提示测试可能执行本机程序或访问网络。测试仅建立会话、握手和列出工具，不调用业务工具或常驻。成功记录该配置的实际工具名和安全说明，测试结果 MUST NOT 代表持续在线或已授权。

#### Scenario: Test either transport and close
- **WHEN** 用户确认测试有效配置，服务返回多个工具或无工具
- **THEN** 返回上次测试结果、工具数与可核对的清单；零项时明确无工具可选，不以通配符代替
- **AND** 测试连接关闭、子进程回收，不复用任何 Agent 会话，不更改角色选择

#### Scenario: Fail or interrupt without publishing a stale result
- **WHEN** 配置停用或已变化、环境引用缺失、目录无效，或测试中超时、取消、连接异常、目标被删除或替换
- **THEN** 无效目标不启动；已启动的测试被收尾，提供脱敏原因或取消状态，不将失败或迟到的响应当作新版本的有效工具清单，不自动授予权限

### Requirement: Isolate credentials and execution context

MCP 凭据 SHALL 由服务端保管，仅在受确认的测试或有效角色连接时向相应目标使用。`env` 和 `headers` 支持 `${VAR}` 及包含引用的文本，缺失或空引用值明确失败。STDIO SHALL 分离可执行文件与参数，不以 Shell 求值配置；子进程仅获得必要启动环境和明确配置。已保存明文和引用解析值 MUST NOT 暴露在读回响应、浏览器持久存储、模型管理上下文、操作卡、任务快照、仓库、公开诊断或导出中。

#### Scenario: Use a literal value or environment reference
- **WHEN** 设置保存敏感字段或 `Bearer ${MCP_TOKEN}`，测试并用角色调用，服务回显凭据到诊断、进度或结果中
- **THEN** 仅目标收到预期值，引用持久化为引用，其他宿主凭据不因环境继承被转交；公开内容及导出副本不出现已知凭据
- **AND** 编辑可保留或显式替换已存敏感字段，不读取旧明文，不因改变目标或重定向把已存凭据静默转交其他目标

#### Scenario: Use the actual working directory
- **WHEN** STDIO 使用空缺或相对 `cwd`，从首页、项目内测试或不同角色启动
- **THEN** 首页以明确展示的非项目测试目录为基准；项目内测试及 Main 以该项目工作目录为基准，执行团队以该角色的实际任务工作目录为基准；不从其他项目或标签页推断
- **AND** 指定绝对目录时核对实际目录；目录不可用则失败，不改用服务启动目录

### Requirement: Grant only named tools to project roles

每个项目 SHALL 能独立为 Main、TaskLead、Worker 保存指定服务器身份、连接版本和经测试的具体工具名，初始为空。全选只针对当时列明的清单。授权时服务端 MUST 核对当前项目、角色、启用状态、配置及清单版本和所选项；不可凭服务器名称、外部数据、过期选择或工具别名授权。停用、删除和实质更换目标的影响须在提交前说明。

#### Scenario: Give two roles different subsets
- **WHEN** 项目甲的 Main 只选读取，Worker 全选当前读取和写入，TaskLead 未选；随后服务器发布一个新工具
- **THEN** 新工具不自动授权，Main 不能写入，TaskLead 和项目乙均无权限；设置与 Main 所查本项目结果一致
- **AND** 取消、越界提交或基于旧清单的保存不改变已生效选择，用户可重新核对后提交

#### Scenario: Revoke authority without relying on a name
- **WHEN** 撤销某项、停用服务器、删除再同名创建，或改变实际命令、参数、工作目录配置或 HTTP 目标
- **THEN** 被撤销或停用的范围不再可调用；目标实质变化或同名重建后必须重新测试、授权，旧引用不转移到新目标
- **AND** 不改写其他角色或其他项目的无关选择；停用与删除影响所有引用该服务器的项目

### Requirement: Bind Main MCP actions to a user decision

Main 的 MCP 管理快捷操作 SHALL 与设置使用同一配置与校验。只读查询仅提供脱敏状态与本项目分配，不暴露未授权工具定义。添加、测试、授权必须由原 Main 会话内对应的有效用户决定触发，分别核对请求、对象、版本、动作和适用项目、角色、具体清单。提议不是执行许可。每一步决定仅消费一次，不创建设计或开发 Task。项目角色授权不改写任何任务的 MCP 上限，不能代替已有任务的独立用户应用。

#### Scenario: Discover before granting
- **WHEN** 用户在原卡确认添加并测试，且请求给本项目 Main 和 Worker 授权
- **THEN** 保存、测试各有独立结果；成功后在原卡向用户展示真实工具并等待具体角色与清单确认；拒绝授权不回滚已明确保存的配置
- **AND** 保存失败不测试，测试失败不授权；仅确认保存时不进行测试。已有当前有效清单时可直接核对并确认授权，不再启动测试

#### Scenario: Reject stale or duplicate decisions
- **WHEN** 取消、过期、重复或并发确认，跨项目、跨会话提交，或确认内容与卡片目标、清单版本或原请求不符
- **THEN** 不执行未获确认的步骤，不重复保存、连接或授权，保留已提交结果；断线或重启后结果不明时只核实状态，不重放或冒称成功
