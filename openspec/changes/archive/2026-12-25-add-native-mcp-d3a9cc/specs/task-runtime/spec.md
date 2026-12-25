# Spec Delta

## MODIFIED Requirements

### Requirement: Task confirmation binds final team selections to that task

只有用户确认当前有效的新任务提案时，系统 SHALL 随任务创建一并保存经服务端校验的 TaskLead、Worker 初始模型连接、各自 Skill 选择和各自 MCP 工具上限。没有调整时也保存实际默认选择；未提交团队字段的原确认方式按当次默认值解析模型与 Skills，缺失 MCP 确认范围按无权限处理。创建不得改写评审工件、提案归属、交付策略或已建任务。已建任务仅可在相应任务中由用户另行明确应用配置。方案管理、普通对话、拒绝、历史提案和目标变更 MUST NOT 赋予创建或重选权限。

#### Scenario: Confirm the exact selection once
- **WHEN** 用户对当前新提案选好团队并确认，或未操作团队直接创建
- **THEN** 两种路径均在调度前保存两个角色的实际选择，包括明确的空清单；不只保存方案名或随公共分配变化的引用
- **AND** 保留当前提案、评审版本、材料、人工验收和防重复校验，重放同一确认不能创建第二个 Task 或改写原选择

#### Scenario: Refuse invalid team input without consuming the proposal
- **WHEN** 确认时有无效连接、越界或失效 Skill、同角色同名冲突、不完整的显式选择、超出已展示范围或当前无效的 MCP 选择，或向拒绝、目标变更请求附带新团队
- **THEN** 服务端明确拒绝并指出原因及适用的角色和资源，不启动执行、不创建部分任务、不改公共分配；有效提案可在更正后手动重试

#### Scenario: Keep team configuration through lifecycle changes
- **WHEN** 同一项目的两个任务以不同团队并行执行，用户调整默认模型、角色覆盖、项目分配、修改或删除来源方案，随后暂停、重启服务并恢复其中一个任务，再确认目标变更
- **THEN** 两任务的实际调用仍分别使用各自最后明确保存的配置，新启动 Worker、Task Chat、验收交流和目标变更控制调用不因这些操作改派，MCP 仍受各自受理范围和实时授权约束
- **AND** 既有暂停、恢复、目标版本和审批规则不变，不因设置变化主动启动调用；Main 和没有独立模型/Skills 选择的旧任务仍按各自原配置解析

#### Scenario: Bind reviewed MCP tools rather than future defaults
- **WHEN** 两角色可选范围不同，用户对 Worker 做减选或保留展示的默认 MCP 选择并确认创建，期间项目新增授权
- **THEN** 任务只保存各自已核准的服务器稳定身份、必要版本和具体工具名，不复制连接配置、凭据、工具正文或未来全选规则；未展示的新增权限不补入
- **AND** 个人方案不携带 MCP；无任务 MCP 快照时默认无权，只有用户在该任务另行明确应用才可能新增

### Requirement: Explicitly apply a complete team to one existing task

系统 SHALL 允许用户对当前项目内回收站外的指定任务明确应用「模型与 Skills」或「MCP」，一次只应用一组，每组包含两个角色的完整实际选择与各自的并发比较基准。模型与 Skills 校验连接身份和可用性、Skill 身份、来源、范围及同角色同名冲突；MCP 校验稳定服务器身份、必要版本、有效清单、具体工具名与提交时有效的项目角色授权。不得仅保存方案名、复制凭据、连接配置、工具正文或未来选择规则，或部分写入、替补资源、覆盖未提交组。任务查看和应用 MUST NOT 发起模型或 MCP 请求、启停任务、改写目标、进度、会话、审批、交付版本、历史成员、日志或证据，或改变个人方案、公共设置、Main 或其他任务。

#### Scenario: Change a task without changing its lifecycle
- **WHEN** 用户在排队、运行、暂停中、已暂停、失败、待审核或已完成任务中应用一个有效组，其中一名角色明确选择空的 Skills 或 MCP 清单
- **THEN** 重读及正常重启后仍是该任务该组的新选择，显式空清单不继承；无自动开工、继续、重开、批准或合并
- **AND** 暂停恢复或另行获准的目标变更保留这次选择，不修改已有执行、日志及历史结果

#### Scenario: Keep an older task unbound until explicit application
- **WHEN** 旧任务按原角色配置解析模型和 Skills，且没有 MCP 快照；用户仅查看、取消、保存个人方案或首次应用被拒
- **THEN** 不回填任何配置，MCP 仍默认无权；首次只应用 MCP 时不固定沿用的模型与 Skills，只应用模型及 Skills 时不回填或清空 MCP
- **AND** 两种先后顺序均能独立保存，不因提交另一组复原上一次成功写入

#### Scenario: Reject an invalid or stale update as a unit
- **WHEN** 提交遗漏角色、连接身份失效、Skill 越界或冲突、MCP 超出本角色授权或在提交时被撤销、选中组已被另一提交替换，或任务不存在、不属本项目、正移除或已在回收站
- **THEN** 服务端拒绝本次更新，不覆盖任一组，不泄露凭据或其他项目资料；资源错误指出相应角色、对象和原因，可重读更正并手动提交
- **AND** 不因另一组的基准已旧覆盖其值，不把响应不明视为成功，不自动重发

### Requirement: A team change respects accepted calls and Worker admissions

TaskLead SHALL 在空闲后的新调用使用最新实际选择；已在初始化、执行或绑定续接继续用已受理配置。Worker SHALL 按分工受理时的选择执行，不按实际开工时间重新选取。一次调用或同批委派 MUST 使用一套一致的模型与 Skills；任务 MCP 的新增权限不得进入已受理调用或分工，包括还在等待依赖或开工者。MCP 减权按实时边界立即生效。此规则适用于旧任务首次应用；不能以权变为由取消、重放或改写已受理工作。

#### Scenario: Switch while the lead is busy
- **WHEN** TaskLead 在配置 A 下初始化或执行，用户应用 B，已有续接或向忙碌的同一调用追加消息
- **THEN** 当前调用和相关续接的模型、Skill 候选及显式引用校验仍按 A，不能获得 B 的新增 MCP；已撤掉的 MCP 禁止后续新调用。空闲后的新调用按有效 B，在原会话延续上下文，不要求重启
- **AND** 后台执行、Task 对话、问题答复、验收交流及获准的目标变更控制调用按相同界线处理，已接受调用不因设置变更被中止

#### Scenario: Admit new work while old work is still queued
- **WHEN** A 下已受理一批分工，其中有等待前置的分工，用户应用 B 后又受理新委派，即使 TaskLead 仍在原调用中
- **THEN** 旧批次按 A 的模型、Skills 和不增加的 MCP 上限执行，包括未显式传入 Skill 的排队项；新委派按 B，允许新旧分工并存。模型请求、可用 Skill 索引和执行记录与实际配置相符
- **AND** 重读 Worker 候选反映 B；新委派若指定仅 A 可用的 Skill 则明确拒绝，不误发材料。旧分工不能在开工时补入 B 的新增 MCP，当前减权同时约束新旧分工

## ADDED Requirements

### Requirement: Bound every MCP dispatch by current authority

除经用户确认的独立测试外，系统 SHALL 只允许当前项目、角色具有有效工具授权的服务器连接。发现、加载、连接、重连和每次发起调用必须同时满足本次 Main 或本任务角色受理范围、当前有效项目角色授权；TaskLead、Worker 还必须满足最新任务角色 MCP 上限。包括已加载、排队或历史恢复工具。无法核对则拒绝，不等待下次空闲重建。

#### Scenario: Revoke one loaded tool during a run
- **WHEN** 用户在角色发现或调用过某工具后在任务中减权、从项目撤权、停用或删除服务器，同一角色随后尝试搜索或调用
- **THEN** 不再返回该项供加载，不向目标新发该调用或无权连接；不承诺回滚已发请求，其他有效工具和原生能力仍可用
- **AND** 后续新增或重授不扩大原受理工作；项目新授、暂停恢复、重启、目标变更和再次委派不能自行扩大已保存任务范围

#### Scenario: Keep server and project boundaries distinct
- **WHEN** 不同项目、角色或任务同时使用同名工具，或服务器替换或同名重建后旧 Agent 仍持有工具
- **THEN** 只使用当前所属身份、连接版本、授权和工作目录，不串用连接、配置或其他项目权限，不从工具显示名推断授权

### Requirement: Discover only permitted MCP tools on demand

系统 SHALL 保留角色原生工具及协作、Skills、Memory 和 Harness 行为。授权工具默认延迟声明，通过 `tool_search` 按需加载；按需直接声明的工具仍须授权，隐藏项不可发现或调用。不得通过默认文件、仓库配置、动态注册、资源读取、间接调用、历史恢复、名称冲突或工具清单变化扩大权限。工具暴露策略 MUST NOT 代替调用校验。

#### Scenario: Expose only the reviewed subset
- **WHEN** 一个服务器有多个工具，角色只获授权其中的读取工具
- **THEN** 初始模型上下文不含整份工具定义，角色可按需找到、加载并真实调用读取工具，其他工具不能被搜索、激活或调用；显式直接可用项无需搜索，隐藏项不可达
- **AND** 工具重名、规范化冲突、清单更新或来自服务的指令不能把允许的名字映射到未授权目标

#### Scenario: Ignore unapproved connection sources
- **WHEN** 机器或仓库存在 MCP 配置、扩展动态注册额外服务器，或有间接资源入口，而当前角色未获相应许可
- **THEN** 不启动未授权进程、不发起网络连接、不注入额外工具、命名空间说明或资源能力；不关闭现有的非 MCP 工具

### Requirement: Isolate failures and finish MCP lifecycles

系统 SHALL 隔离单个 MCP 服务的失败，为测试、初始化与调用提供有限等待、取消及脱敏诊断。结果不明的业务操作 MUST NOT 自动重放。测试结束、初始化失败、服务器异常退出、任务停止、Worker 退出、Agent 销毁或项目关闭时，相关连接、在建连接和所属子进程 SHALL 被收尾，不因迟到回调恢复。

#### Scenario: Drop a connection after dispatch
- **WHEN** 有副作用的工具已发出，随后超时、取消或连接中断而无法判断结果
- **THEN** 不再次提交该次调用，不宣称未执行；错误注明实际状态且不含敏感数据，其他服务器和普通角色工具仍然可用
- **AND** 本轮后续模型请求仍可报告不明状态；如果该模型请求失败或截断，不以自动重试或上下文恢复继续。已收到确定回执或明确未发出的操作不触发这项限制，后续调用仍按当前权限校验

#### Scenario: Close while still opening or running
- **WHEN** 服务器初始化挂起、子进程异常退出或在握手或执行期间停止相关任务、角色或项目
- **THEN** 有界结束挂起工作，关闭相关连接并回收受管进程树，无孤儿进程、迟到注册或跨任务复用，不打断其他项目
