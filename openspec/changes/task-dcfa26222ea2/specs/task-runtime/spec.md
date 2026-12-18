# Spec Delta

## ADDED Requirements

### Requirement: Task confirmation binds final team selections to that task

只有用户确认当前有效的新任务提案时，系统 SHALL 将经服务端校验的 TaskLead、Worker 最终模型连接和各自 Skill 选择随任务一并保存。没有调整时也保存实际默认选择；未提交团队字段的原确认方式按当次默认值解析。不得改写评审工件、提案归属、交付策略或已建任务。方案管理、普通对话和目标变更 MUST NOT 授予新建任务或重选已有团队的权限。

#### Scenario: Confirm the exact selection once
- **WHEN** 用户对当前新提案选好团队并确认，或未操作团队直接创建
- **THEN** 两种路径均在调度前保存两个角色的实际选择，包括明确的空清单；不只保存方案名或随公共分配变化的引用
- **AND** 保留当前提案、评审版本、材料、人工验收和防重复校验，重放同一确认不能创建第二个 Task 或改写原选择

#### Scenario: Refuse invalid team input without consuming the proposal
- **WHEN** 确认时有无效连接、越界或失效 Skill、同角色同名冲突、不完整的显式选择，或向拒绝、目标变更请求附带新团队
- **THEN** 服务端明确拒绝并指出原因及适用的角色和资源，不启动执行、不创建部分任务、不改公共分配；有效提案可在更正后手动重试

#### Scenario: Keep team configuration through lifecycle changes
- **WHEN** 同一项目的两个任务以不同团队并行执行，用户调整默认模型、角色覆盖、项目分配、修改或删除来源方案，随后暂停、重启服务并恢复其中一个任务，再确认目标变更
- **THEN** 两任务的实际调用始终分别使用各自的连接与选择，新启动 Worker、Task Chat、验收交流和目标变更控制调用也不改派
- **AND** 既有暂停、恢复、目标版本和审批规则保持不变，不因设置变化主动启动调用；Main 和没有任务选择的历史任务仍由各自原配置决定

## MODIFIED Requirements

### Requirement: Fixed layers and role execution

每个已启动项目的 Runtime MUST 独立具有固定的 Main Layer 和 Task Layer，Main 会话、Task Scope、Actor、执行状态及工程上下文归该项目，不跨项目复用。Main、TaskLead 和 Worker SHALL 使用同一种完整功能的 Agent，保留正常读取、搜索、命令执行、编辑与创建能力；应用 MUST NOT 根据角色、Review 分工、委派模式或 Task 状态裁剪基础工具。各角色 SHALL 加载对应 Harness package，以职责和方法组织协作；同一项目的所有 Worker 共用 Worker 的 Harness 与补充指令，同一任务的所有 Worker 共用该任务适用的 Worker 模型和 Skill 选择，并以任务说明区分实际分工。默认 Main 理解和确认需求后创建 Task；每个 Task Scope 由 TaskLead 负责交付，按策略直接实施或组织 Workers 完成工程工作。协作工具 SHALL 在完整基础能力上追加。

#### Scenario: Create a scope without creating another layer
- **WHEN** 一个新 Task 获准创建
- **THEN** 系统在所属项目的既有 Task Layer 中建立唯一对应的 Scope，创建完整功能的 TaskLead 执行上下文，并按需组织完整功能的 Workers
- **AND** 不为每个 Task 或 Worker 新增 Layer 或独立流程所有者

#### Scenario: Direct task conversations share the responsible lead
- **WHEN** 用户从不同界面入口打开同一个 Task 的对话
- **THEN** 指令均路由到该 Task 的同一个 TaskLead，而不是按聊天入口再创建交付负责人

#### Scenario: Every role performs ordinary project work
- **WHEN** 系统创建 Main、TaskLead 或 Worker 的 Agent
- **THEN** 各角色均具有实际读写文件和运行命令的能力，默认工作分工由各自 Harness 指导
- **AND** Main 不接替 Task 实施，TaskLead 在 Single 自行实施，在 Multi 沿用真实分工与复核职责

#### Scenario: A review assignment is followed by a requested fix
- **WHEN** 承担 Review 的 Worker 随后收到修复所发现问题的明确分工
- **THEN** 同一 Agent 能直接编辑文件并运行验证，无需切换权限模式或重建为另一种 Agent

#### Scenario: A project is not another execution layer
- **WHEN** 同一个 PiDone 服务打开两个已登记项目，并分别执行 Main 和 Task
- **THEN** 两项目各自拥有 Main Layer、Task Layer 与所属 Scope，保留同一种完整 Agent 和 Harness 方法
- **AND** 项目管理只协调实例生命周期，不增加跨项目的 Main、TaskLead 或执行 Scope，也不将任务转交到另一项目的 Layer

### Requirement: Three fixed roles share current resource configuration

每个项目 SHALL 维护 Main、TaskLead、Worker 三套角色配置。默认模型按用户级默认值及角色覆盖解析，全局模型设置未启用时沿用受支持的既有解析；默认 Skills 来自项目为角色选择的自管或外部项。已有任务选择的 TaskLead 和 Worker SHALL 改用该任务保存的模型连接及 Skill 选择，同任务所有 Worker 共用 Worker 选择。主 Harness 和补充 packages 沿用原配置归属，补充 AGENTS.md 按项目和角色加载。旧配置文本 SHALL 保留，旧非空内联 prompt 须明确迁移，MUST NOT 自动改写用户内容。

新建、恢复及空闲后的新调用 SHALL 使用当前适用的资源。进行中、初始化和已排队续接 SHALL 保留已接受的配置，结束或停止后采用适用更新，MUST NOT 虚报热切换。更新 MUST NOT 改变 Task、Scope、会话身份或清空上下文。系统 SHALL 保留完整 SDK 基础能力、项目指令、正常 extensions 和提示模板。Skill 发现范围不构成不可信代码隔离。任务只保存上述选择，MUST NOT 复制密钥、另行安装资源或冻结文件内容。

#### Scenario: A paused task resumes with updated configuration
- **WHEN** 用户保存角色 Skills 或补充 AGENTS.md，再恢复已暂停的 Task
- **THEN** 无独立选择的旧任务使用当前角色配置；有任务选择时仍使用原选择的有效 Skills，两类任务均加载当前适用的角色补充指令并保持 Task、Scope 和会话历史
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
- **THEN** 同一任务的 Workers 使用该任务适用的同一 Worker 模型和所选 Skills，以及项目共用的 Worker Harness 和角色补充指令。委派使用名称、assignment 和 ThinkingLevel 表达工作，TaskLead 选择当次档位，系统按模型能力采用
- **AND** 委派可用 `skillIds` 指定本次显式载入的 Worker Skills。工具 MUST NOT 提供 Worker profile 选择或返回可选预设清单
- **AND** 即使多项分工采用不同档位，每个 Worker 仍保存本次分工和实际 ThinkingLevel

#### Scenario: Resource changes wait for an idle call boundary
- **WHEN** Main 正在回复且有续接，用户修改其 Skills 选择或补充指令
- **THEN** 原调用及续接采用此前已接受的配置，下一次空闲新调用采用更新，不要求新建会话或重启 Server

### Requirement: TaskLead can select Worker Skills for one delegation

TaskLead 的 `read_scope` SHALL 返回该任务 Worker 角色已选且有效的 Skill 清单，每项仅含稳定 ID、原生名称和描述。`delegate_worker` SHALL 接受可选的 `skillIds` 字符串数组，省略或空数组表示本次没有指定。系统 SHALL 在创建 Worker 前，按接受本次调用时该任务的 Worker 资源清单校验所有指定 ID，并确认其主说明可读取。通过校验的 Skill 资源快照 SHALL 供对应的排队分工使用。任何一项无效、不属该清单、已删除或不可读时，工具 SHALL 向 TaskLead 返回标识该项和原因的错误，并拒绝整次委派。

#### Scenario: Discover Skills independently of TaskLead's own selection
- **WHEN** 本任务为 Worker 启用 A，为 TaskLead 单独启用 B，项目默认另有 C，TaskLead 调用 `read_scope`
- **THEN** Worker 候选包含 A 的 ID、名称和描述，列表中没有 B、C，也没有 Skill 正文

#### Scenario: Delegate with the original arguments
- **WHEN** 已接受的历史委派只有名称、assignment 和 ThinkingLevel，未指定 Skill
- **THEN** 保留原委派和按需读取行为，不回填目标；新请求若仍缺 objective 则拒绝

#### Scenario: Delegate without an explicit Skill selection
- **WHEN** TaskLead 只提交名称、objective、assignment 和 ThinkingLevel，或另传 `skillIds: []`
- **THEN** Runtime 按已有流程接受合法委派，Worker 从该任务的角色索引按需读取 Skill

#### Scenario: Reject the entire selection before starting work
- **WHEN** TaskLead 先查到 A 和 B，随后提交两者的 ID，而 B 已不属于本任务的有效清单、已删除，或其主说明在准备委派时无法读取
- **THEN** TaskLead 收到指明 B 的错误，本次没有创建 Worker 或发起 Worker 模型请求，也没有任何一项的委派传入记录

#### Scenario: Role membership is checked by installation ID
- **WHEN** 所传 ID 只属于 TaskLead、项目默认或另一任务的选择，或旧安装删除后同名 Skill 被重新导入并为 Worker 启用
- **THEN** 不属于该任务 Worker 的 ID 或已删除安装的旧 ID 都会被拒绝，错误返回给 TaskLead

### Requirement: Chat Skill candidates use the effective role selection

Skill 候选 SHALL 仅来自该会话角色的有效 Skill 清单（自管安装和可见外部目录）。Main 使用 Main 项目清单，Task 使用该任务 TaskLead 的选择，无独立选择的旧任务沿用项目分配。候选和提交校验 SHALL 沿用当前活动调用、初始化及续接的资源生效边界，空闲后的新调用按适用选择重新校验。查询候选本身 MUST NOT 启动模型调用。

#### Scenario: Keep the accepted set while a reply is active
- **WHEN** 用户在 Main 仍有进行中调用或续接时保存新的角色 Skill 清单
- **THEN** 活动会话的候选和续接使用同一已接受清单，下一次空闲新调用可看到更新后的清单

#### Scenario: Reject a stale external draft reference
- **WHEN** 草稿中的外部 Skill ID 已失效或被切换为同名的另一项后，用户在空闲时发送该草稿
- **THEN** 拒绝旧引用并明确指出不可用项，保留草稿，不把同名项的正文传给模型

#### Scenario: Keep candidates and accepted references task specific
- **WHEN** 本任务为 TaskLead 增选 A、移除默认 B，而 Worker 或另一任务有 C
- **THEN** 该 Task Chat 可查到并显式传入 A，B、C 不进入候选，手工提交不属本清单的引用也被拒绝；Main 不受影响

### Requirement: Default team inputs carry current facts and evidence references

默认 TaskLead 的任务启动及后台续接、默认 Worker 的分工输入 SHALL 包含执行所需的任务身份、当前目标版本、验收约束、工作区与材料引用、适用的控制和阻塞事实，并以带归属的索引提供既有结果与检查。MUST NOT 在每次输入中自动展开无关历史结果和检查输出。保留明确选定的 Skill 正文、分工内容、必要前置结果和可用的实际 TODO。

默认 TaskLead 的 task_start SHALL 同时提供本任务 Worker 角色可用的 Skill 候选索引，与同一选择下的 read_scope 概览一致。候选仅含 ID、原生名称和描述。不可取得与确认为空 MUST 可区分。首次输入不授予使用资格，实际委派仍须重新校验目标、计划和资源。

对可确认变化范围的默认 TaskLead 后台续接，系统 SHALL 附带当前目标版本内新结算且原本可读的公开分工结果短摘要，标明分工、执行归属与截断情况。摘要只用于定位，不能授予开工或交付资格。

#### Scenario: Start and resume a task with evidence
- **WHEN** 默认 TaskLead 开始一个有真实计划的任务，随后在 Worker 写入复核、分工结算或中断恢复后续接
- **THEN** 首次任务输入保留实际计划与 TODO，续接可识别当前目标、已变分工、待复核写入和相关版本的证据状态
- **AND** 来源不确定时明确提示需要重新核对，不把未知版本或已过期的结果显示为当前通过

#### Scenario: Keep a Worker assignment self-contained
- **WHEN** Worker 依赖一项合法结果，另有独立分工产生了很长的输出
- **THEN** 输入提供本次分工、实际依赖结果、写入范围、交回约定及指定的材料，其他结果只给出可定位的索引
- **AND** 不复制其他成员私有对话、不删除显式委派的 Skill 正文、不改变模型和工具能力

#### Scenario: Start with the actual checklist and scoped Worker candidates
- **WHEN** 本任务的 Worker 仅启用有效的 A，另有仅 TaskLead 启用的 B，当前任务已有可读计划
- **THEN** 默认 TaskLead 在首次模型请求中收到实际 TODO、工件引用和仅含 A 的 Worker 候选索引，候选不携带主说明、支持文件或用户凭据
- **AND** Worker 和自定义 TaskLead 既有输入、无参数 read_scope 及按 ID 查证的原有可见边界不变

#### Scenario: No selection and failed discovery are distinguishable
- **WHEN** 本任务确实没有启用 Worker Skill，或列出候选时发生读取错误
- **THEN** 前者得到可用的空索引，后者得到明确的不可用事实或现有资源错误，不能沿用其他项目、其他角色或上一次成功读取的清单

#### Scenario: A previously listed Skill or plan becomes invalid
- **WHEN** 启动后取消了已选 Skill 的全局加载，或任务计划变得不可读取，TaskLead 仍依据首轮资料派工并要求传入该 Skill 或使用该计划
- **THEN** 受理时拒绝不再合法的整次请求，指出需要重新核对的对象，未登记分工、启动 Worker 或保留资源占用

#### Scenario: A continued task only needs changed evidence
- **WHEN** 普通后台续接已有变化的分工索引，未重新开始 Task
- **THEN** 沿用现有增量资料和按需查询能力，无需每次附上完整候选或历史输出，状态或选择变化时可取当前概览

#### Scenario: Include only newly settled visible outcomes
- **WHEN** 上次已接收输入后 A 和 B 在当前目标版本结算，C 仍在执行，D 的结果此前已交回
- **THEN** 续接包含 A、B 各自可见的短摘要、真实状态、分工 ID 和对应执行 ID，若有缺口则明确标注。C 的在途状态和写入复核仍按原事实提供，不把 C 计作完成，不重复附带 D 的全文
- **AND** 没有新结算时不添加空模板或唤醒模型，未被接收的续接不能提前消耗变化

#### Scenario: Keep the evidence window and original ownership
- **WHEN** 结果超过摘要范围、不可读、与当前版本不符，或新版本重用了先前的分工 ID
- **THEN** 只在现有可见范围内提供带归属的线索，指明截断或不可用。详情仍按当前 Task 和真实执行身份获取，不从过期事件、其他版本或其他会话补造
- **AND** 不泄露原始对话、私有推理、Skill 正文或凭据。不能确认变化范围时沿用原索引和按需读取，Worker、显式自定义包和既有详情调用契约保持不变
