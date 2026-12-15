# Spec Delta

## ADDED Requirements

### Requirement: Creation fixes a Task's delivery policy

系统 SHALL 在成功确认有效新提案时逐 Task 保存用户选择的交付策略。证据必需，批准方式默认自动，可选合并前人工验收。创建不构成人工合并许可。目标更新、恢复、标签维护和 Agent 工具 MUST NOT 改写该策略。

#### Scenario: Independent creation choices
- **WHEN** 同一 Main 先默认创建 A，再选择人工创建 B，或旧客户端省略选择
- **THEN** A 和省略选择的新任务自动交付，B 仅允许人工批准，所有任务均需证据；再次读取、重启及 B 变更目标后选择不漂移
- **AND** 失败重试沿用提案版本及既有创建去重；重复确认不得以第二次选择覆盖已创建 Task

#### Scenario: Reject untrusted overrides
- **WHEN** 提交未知策略、免证据参数，或试图通过目标确认以外的接口、工具参数及正文更改既定策略
- **THEN** 非法结构明确失败，正文不产生策略效果，未获授权的交付不能推进

### Requirement: Review waits durably without autonomous work

系统 MUST 在人工模式成功提交已验证候选时进入正常的 `pending_review`，保留 Task、原 TaskLead 会话和上下文、工作区、候选及证据。等待不触发模型、自主续跑、Worker 占槽或持有整合锁，不计入 Task 累计执行时长。自动模式 SHALL 用同样的提交条件直接按策略授权，不生成待审事项。

#### Scenario: Multiple tasks can wait
- **WHEN** A、B 已送审，同项目 C 继续实施、整合，或 A、B 的原回合结束并收到旧执行事件
- **THEN** A、B 不自动收尾、暂停、复工或周期调用模型，C 可独立完成；查看、切换和标记已读不产生执行
- **AND** A、B 不显示活跃 Worker，等待期间时长冻结；恢复实际执行后接续累计

#### Scenario: Reopen after stopping the service
- **WHEN** 项目 Runtime 停止或服务重启后用户再次打开项目
- **THEN** 空闲待审项仍可回查和继续验收，不按中断执行改为失败或暂停，不自动重启进程；失去的运行入口不显示在线
- **AND** 中断的按需调用如实结算，旧回调不再接受；再次操作前核实版本，不能确认时阻止批准

### Requirement: Review actions belong to the original lead and version

待审期间 SHALL 通过原任务会话响应用户询问、分析、运行和补证，保持正常 Agent 基础能力。受理的单次请求可使用必要的临时检查分工，结束即释放资源，不能变成常规开发循环。只有成果未改变时才可追加本版证据。明确退改 SHALL 记录反馈并撤销原版资格，在原 Task 复工；范围变化仍须由 Main 确认。

#### Scenario: Inspect or add evidence without development
- **WHEN** 用户从验收页或 Task 会话请求运行本版、核对一个行为、组织并行检查或追加截图
- **THEN** 原 TaskLead 获得当前版本及请求，按需调用工具或检查分工，返回实际结果或具体失败；会话消息与用量按实际执行记录一次
- **AND** 同一成果留在待审，新增材料按版本追加，不覆盖原记录，不触发自动批准、整合或普通实施委派

#### Scenario: Change a submitted result
- **WHEN** 用户提交非空修改意见，或在原会话明确要求调整已确认目标内的实现
- **THEN** 反馈及原版证据留存，旧版先失效，同任务和上下文恢复实施并复验；再次提交生成更高交付版本，等待新的明确批准
- **AND** 询问原因不当作退改；改变验收目标时转交 Main，未确认不按新范围动工

#### Scenario: Control operations own late results
- **WHEN** 检查、退改或批准期间发生停止生成、任务暂停、目标更新、删除、恢复或项目停止
- **THEN** 旧活动按所属范围停止并释放占用，过期结果不能追加、重排任务或触发写入；仅停止按需对话不恢复开发
- **AND** 暂停和回收期间不可决定，继续或恢复不代替批准；确认目标变化后旧授权不可用，彻底删除遵循原管理记录边界

### Requirement: Human approval is an explicit version-bound workbench decision

人工批准 MUST 仅来自独立的工作台用户操作，且只可作用于所属项目、任务、当前目标修订、交付修订和已核实的候选身份。系统 SHALL 在决定前核实记录仍可操作；同一待审记录的批准、失效和退改互斥。审批与普通 Agent 工具、聊天、通用答案、创建确认、恢复和完成操作分离。保留本机请求来源、输入和项目归属校验，不以原生命令权限隔离为前提。

#### Scenario: Reject a substitute for approval
- **WHEN** 任一角色调用交付或恢复工具、发送“同意合并”、处理通用确认答案、使用过期页面或缺少有效工作台决定凭据的请求
- **THEN** 均不能授予人工许可；跨项目、跨任务、过期或不可操作的决定明确拒绝，不触发应用

#### Scenario: Only one decision wins
- **WHEN** 两个页面重复批准或批准和退改竞争同一有效版本，或响应丢失后再次提交
- **THEN** 至多一个决定生效，重复批准可得知已受理事实但不再次调度；冲突方获知当前状态，不能把动作自动改投到新版
- **AND** 批准成功只表示进入正式交付，未通过最终验证时不显示完成

#### Scenario: Verification is in flight
- **WHEN** 仍有审核检查、分工、未交接的用户输入、待处理问题、停止或变更控制工作，或当前有效性尚不可核实
- **THEN** 决定不得越过该工作；重新读取确认状态后再由用户操作，不排队自动批准

### Requirement: Each review owns one durable Main attention item

进入待审时系统 SHALL 一致地保存任务状态、交付记录、发起 Main 的结构化 `attention` 消息及对应事件，不依赖 Main 调用或当前选择。每版仅一项，待处理由该记录决定，不复用问题或提案的等待位置。

#### Scenario: A busy Main receives two independent submissions
- **WHEN** Main 有在途回复、待回答问题或有效提案，两个所属任务先后提交审核
- **THEN** 原会话可读取两条独立审核卡，其他会话无串入，原有提问或提案仍可处理；刷新、补证和事件重放不重复提醒
- **AND** 已读不改变审核；一项批准、退改或失效时只移除对应待办，历史仍指向该次提交

#### Scenario: Historical data has no approval record
- **WHEN** 升级前任务无交付策略、交付版本或阶段信息
- **THEN** 已完成任务的结果、会话和可核实材料继续可读，不回填虚假批准、截图或测试；未完成任务缺省沿用自动意图，续接核对真实状态，不将旧记录作为新候选的授权
