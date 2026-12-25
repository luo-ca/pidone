# Spec Delta

## MODIFIED Requirements

### Requirement: Task confirmation binds final team selections to that task

只有用户确认当前有效的新任务提案时，系统 SHALL 将经服务端校验的 TaskLead、Worker 最终模型连接、各自 Skill 选择和各自 MCP 工具上限随任务一并保存。没有调整时也保存实际默认选择；未提交团队字段的原确认方式按当次默认值解析模型和 Skills，缺失 MCP 确认范围按无权限处理。不得改写评审工件、提案归属、交付策略或已建任务。方案管理、普通对话和目标变更 MUST NOT 授予新建任务或重选已有团队的权限。

#### Scenario: Confirm the exact selection once
- **WHEN** 用户对当前新提案选好团队并确认，或未操作团队直接创建
- **THEN** 两种路径均在调度前保存两个角色的实际选择，包括明确的空清单；不只保存方案名或随公共分配变化的引用
- **AND** 保留当前提案、评审版本、材料、人工验收和防重复校验，重放同一确认不能创建第二个 Task 或改写原选择

#### Scenario: Refuse invalid team input without consuming the proposal
- **WHEN** 确认时有无效连接、越界或失效 Skill、同角色同名冲突、不完整的显式选择、越权或失效的 MCP 选择，或向拒绝、目标变更请求附带新团队
- **THEN** 服务端明确拒绝并指出原因及适用的角色和资源，不启动执行、不创建部分任务、不改公共分配；有效提案可在更正后手动重试

#### Scenario: Keep team configuration through lifecycle changes
- **WHEN** 同一项目的两个任务以不同团队并行执行，用户调整默认模型、角色覆盖、项目分配、修改或删除来源方案，随后暂停、重启服务并恢复其中一个任务，再确认目标变更
- **THEN** 两任务的实际调用始终分别使用各自的连接与选择，新启动 Worker、Task Chat、验收交流和目标变更控制调用也不改派，MCP 实际权限还受当前授权约束
- **AND** 既有暂停、恢复、目标版本和审批规则保持不变，不因设置变化主动启动调用；Main 和没有任务选择的历史任务仍由各自原配置决定模型与 Skills

#### Scenario: Bind reviewed MCP tools rather than future defaults
- **WHEN** 两个角色的可选范围不同，用户对 Worker 做减选或保留展示的默认 MCP 选择并确认创建
- **THEN** 任务只保存各自已核准的服务器稳定身份、必要版本和具体工具名，不复制连接配置、凭据、工具正文或未来全选规则；未确认的新增项不补入
- **AND** 同一任务的全部 Worker 受同一上限约束，个人方案不携带 MCP；历史任务没有快照时，即使项目后来授权也没有 MCP 权限

## ADDED Requirements

### Requirement: Bound every MCP dispatch by current authority

除经用户确认的独立测试外，系统 SHALL 只允许当前项目、角色具有有效工具授权的服务器连接。Main 以本次受理范围为上限，TaskLead、Worker 以各自任务确认范围为上限；发现、加载、连接、重连和每次发起调用均受该上限与当前有效授权的交集约束。包括已经加载、排队、由历史恢复的工具。无法核对则拒绝，不能等到下一次空闲重建才阻止调用。

#### Scenario: Revoke one loaded tool during a run
- **WHEN** 用户在角色发现或调用过某工具后取消其授权、停用或删除服务器，随后同一角色尝试搜索或再次调用
- **THEN** 不再返回该项供加载，不向服务端发出新的该工具调用或无权连接；对已发出的请求不承诺回滚，其他有效工具和原生能力仍可使用
- **AND** 后续新增的授权不扩展本次受理范围或已有任务；恢复、重启、变更目标和再委派不突破原快照

#### Scenario: Keep server and project boundaries distinct
- **WHEN** 不同项目、角色或任务同时使用同名工具，或服务器替换后旧 Agent 仍持有同名工具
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
