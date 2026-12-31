# agent-memory Specification

## Purpose
Provide a durable, user-maintained memory library shared by agents in the same role, with explicit user control over proposed changes and read-time evidence in Task details.

## Requirements

### Requirement: People maintain all memory groups directly
记忆库 SHALL 以 Main、TaskLead、Worker 表示使用角色；人可直接维护所有组。条目 SHALL 包含标题、正文和 Fact、Preference、Decision、Procedure 中一种类型；角色和 Project / Global 作用域 SHALL 仅在创建时确定。

#### Scenario: Edit directly in the A v5 layout
- **WHEN** 用户点击条目
- **THEN** 直接打开编辑区但不写入；现行布局为 B v3，桌面左侧查找、右侧编辑，窄屏通过标题左侧的返回图标切换；正文使用现有 CodeMirror，返回不重置搜索、筛选、选中项或草稿，保存不重置搜索和筛选

#### Scenario: Protect drafts and destructive operations
- **WHEN** 用户执行会丢弃修改的动作或删除条目
- **THEN** 明确确认放弃或删除，取消时不丢失草稿或条目；提交已有条目的迁组或作用域更改被拒绝

#### Scenario: Keep fixed commands and truthful state
- **WHEN** 桌面或窄屏滚动、切换列表和编辑，或保存失败
- **THEN** 新建、保存、删除以带本地化名称与悬停、焦点提示的图标固定在标题行右侧，不重复、不折行；不可用动作保留并置灰，失败保留草稿并提示而不显示已保存

### Requirement: Search durable project and global memory
记忆 SHALL 在刷新和重启后保留。Project 使用当前项目数据边界而非 worktree；同一系统用户的各项目 SHALL 按角色共享 Global。搜索 SHALL 匹配标题和正文，支持作用域与类型筛选，并提供短词字面匹配。

#### Scenario: Locate short terms after restart
- **WHEN** 在重启后分别搜索标题或正文中的「预览」「原型」或 ZIP
- **THEN** 返回对应角色且符合筛选的结果，不跨项目返回 Project 条目

### Requirement: Agent reads are scoped to trusted roles
工具 SHALL 使用 Runtime 提供的角色和项目。搜索只返回定位条目所需的元数据，正文按 ID 读取。Main 默认只查本组，维护时可显式定向其他组；TaskLead 及共享 Worker 组只读本组，无 Memory 写工具。原生工具不变，此边界不是操作系统沙箱。

#### Scenario: Reject out-of-group reads
- **WHEN** TaskLead 或 Worker 尝试搜索其他角色或按 ID 读取别组条目
- **THEN** 请求被拒，不返回正文

### Requirement: Work requests receive current role memory automatically

每次为 Main、TaskLead 或 Worker 组装工作模型请求时，系统 SHALL 以当前项目和执行角色为准，自动附上该角色可用的 Project 与 Global 记忆。预算内的 Preference 提供完整正文，Fact、Decision、Procedure 仅提供索引。每项提供 ID、标题、类型、作用域及版本。自动资料仅作参考，不取得系统指令权限，不要求用户提醒或模型先调用工具。

#### Scenario: First request for a design
- **WHEN** 用户已保存一条 Main 项目偏好和一条 Main 全局决策，随后在新 Main 会话中直接要求制作原型
- **THEN** 在任何工具调用前，首个工作请求已经携带完整偏好和决策索引，未携带决策正文
- **AND** Main 可直接按索引 ID 读取决策，仍可按标题或正文搜索

#### Scenario: Separate project and role boundaries
- **WHEN** 两个项目的 Main、TaskLead 及多名 Worker 并行工作，各组有不同条目
- **THEN** 每个请求仅自动获得所属项目本组条目和同一用户的本组 Global 条目，Worker 共享本组，切换工作树不改变项目归属
- **AND** Main 维护其他组的权限不扩大自动加载范围，TaskLead 和 Worker 无法取得 Main 的记忆索引或正文

#### Scenario: Refresh without accumulating history
- **WHEN** 在已打开的会话中保存、确认修改或删除记忆，随后发生工具续接、排队输入、会话重建、暂停恢复、目标更新或压缩后的工作调用
- **THEN** 下一次组装的自动资料仅含当时已提交的版本，每项最多出现一次，不含删除项、草稿和待确认提案
- **AND** 自动资料不追加为持久会话消息，不改写已发送请求、用户原话、历史工具结果或已有快照

#### Scenario: Empty or unavailable memory
- **WHEN** 当前角色没有条目，或组装时记忆库读取失败
- **THEN** 工作请求可继续，空库不引入占位记忆，失败时不复用旧正文，已采集的状态可区分空库与加载失败
- **AND** 单独的连接测试、摘要、压缩和预热不触发新的自动检索或加载记录

### Requirement: Automatic memory respects a deterministic budget

系统 SHALL 对自动资料限制估算输入量。首版总上限为 4,000 个估算 token，其中完整偏好最多 3,000，索引最多 1,000，包含相应格式开销。各部分按 Project 优先、同作用域最近更新优先、同时间按 ID 升序选择。完整偏好放不下时 SHALL 转入索引候选，不得截断正文冒充完整偏好。无法容纳的索引项 SHALL 有遗漏提示，仍可按需检索。

#### Scenario: A long preference competes with small entries
- **WHEN** 首条偏好超过全文预算，后续偏好可完整放入，索引空间足够
- **THEN** 首条仅提供可读取的索引，后续偏好提供完整正文且不重复列入索引

#### Scenario: More entries than fit in the index
- **WHEN** 两个作用域合计条目超过单次搜索返回上限，且索引预算不足
- **THEN** 同一数据下选择及顺序稳定，仍优先考虑符合条件的偏好，明确存在未列条目并保留搜索与按 ID 读取能力
- **AND** 估算预算不写成模型实际回传用量

### Requirement: Memory evidence identifies its source and recipient

系统 SHALL 在项目内按实际接收方区分「自动加载」的完整偏好、「索引可见」的元数据和「主动读取」的成功工具结果。前两类以携带该资料并已发出的工作请求为据，后一类以会话成功接收正文为据。Main 记录归所属会话，Task 记录归所属任务和实际执行者。证据 SHALL 保存当时的条目版本、来源和时间，仅正文来源保留当时正文。证据不表示采纳。

#### Scenario: Distinguish preparation from transmission
- **WHEN** 已选取记忆但请求在发送前取消，或最终请求已移除资料
- **THEN** 不产生相应的自动加载或索引可见记录，仅查库或搜索成功也不计为主动读取

#### Scenario: Repeated requests and explicit reads
- **WHEN** 同一执行连续发送相同资料、发生传输重试，之后主动读取某索引条目两次
- **THEN** 相同自动资料可合并显示，重试不重复计数，索引记录没有正文，两次独立成功读取各有快照，重复通知不重记
- **AND** 另一 Worker 的记录独立归属，即使共用同一个任务会话也不合并

#### Scenario: Read only the requested history
- **WHEN** 用户重启后读取某 Main 会话或 Task 的资料记录，或指定其他项目、错误类型或不存在的对象
- **THEN** 合法查询只返回该项目目标对象保存的证据，不依据当前库回填历史，非法目标被拒绝
- **AND** 仅专用资料查询可提供对应的正文快照，新增记录不把正文写进公开活动、通知、用量诊断或任务导出

### Requirement: Main proposals require a bound explicit decision
Main 记忆提案 SHALL 在原会话以与范围评审卡一致的分区确认卡展示操作、目标角色、作用域、类型、条目及实际变更；底部 SHALL 显示有效期与逐卡决定操作。仅当前 Main 会话中该提案的显式确认 SHALL 触发服务端写入，无需模型再下指令；确认绑定提案目标与原版本。

#### Scenario: Confirm, decline, expire or race
- **WHEN** 用户确认有效提案，或拒绝、提交已过期或已处理提案、从其他会话提交，或原条目已被修改
- **THEN** 仅有效确认写入一次，其余情况不写入，也不覆盖较新的编辑

#### Scenario: Read proposal commands
- **WHEN** 简体中文或英文界面在独立聊天、并排窄栏或窄屏显示待处理提案
- **THEN** 底部左侧显示本地化的有效期，右侧依次提供「拒绝」及对应的「确认新增」「确认修改」或「确认删除」，英文对应 Reject 及 Add memory、Confirm change 或 Delete memory；空间不足允许分行，按钮均为完整可见的纯文字，不造成横向溢出
- **AND** 拒绝为次操作，新增、修改的确认使用深灰实底，删除的确认使用危险色；悬停和键盘焦点沿用工作台反馈

#### Scenario: Identify the target and inspect one entry
- **WHEN** 用户查看待确认卡片
- **THEN** 顶部以记忆图标和本地化操作名标明新增、修改或删除，显示待确认状态、实际角色、当前项目或跨项目全局范围，及适用的共同类型
- **AND** 新增仅展示拟写入的标题和正文，删除仅展示待删除的标题和正文，均不重复标题、不显示前后对照标签
- **AND** 界面固定文案跟随语言，标题和正文保留原文，长串可折行、正文保留原换行且全文可达；空正文有明确的本地化提示

#### Scenario: Compare an update
- **WHEN** 主聊天列足够宽或收窄，用户核对修改记忆请求
- **THEN** 修改前和修改后两份内容同时可读，宽栏旧左新右，窄栏旧上新下，各自有清楚的版本标签
- **AND** 标题与类型各自按是否变化处理；不变的值只显示一次，变化的值分别与对应的原文和新内容一起展示

#### Scenario: Decide independently and keep keyboard context
- **WHEN** 用户在有多条记忆请求的会话中提交决定
- **THEN** 只有该卡显示等待并阻止重复提交，失败或结果不明在所属卡片提示，不误报成功或自动重发决定；其他待确认卡片仍可独立处理
- **AND** 已处理的卡片从待确认列表移除。若焦点仍在被移除的卡片内，优先回到同会话相邻可用卡片的确认按钮，否则回到聊天输入框；用户已移焦或切到其他会话时不抢焦点

### Requirement: Task details show immutable read snapshots

Task 运行详情的「使用的资料」页签 SHALL 提供默认折叠的只读「已用记忆」，展示该 Task 的 TaskLead 或 Worker 已发送的自动加载正文与每次成功主动读取的正文快照。仅索引可见的记录单列，不计入正文。排除 Main、搜索、读取失败及是否采纳，不为旧任务回填。已有主动读取快照保留原文与原归属。

#### Scenario: Inspect recorded reads
- **WHEN** 用户打开资料页签且存在读取记录
- **THEN** 按时间倒序显示标题、来源、读取者或角色、范围、类型和时间，展开显示当时正文

#### Scenario: Source changes after a read
- **WHEN** 原条目在读取后被编辑或删除
- **THEN** Task 快照保持原文，原条目仍存在时可打开当前库条目

#### Scenario: Read the source command
- **WHEN** 中英文桌面或窄屏显示可用来源
- **THEN** 打开当前条目为完整可见的文字按钮，不造成横向溢出

#### Scenario: Only metadata reached the task
- **WHEN** Main 曾取得偏好正文，TaskLead 只收到本组决策索引，Worker 未取得任何记忆正文
- **THEN** Task 可见该索引的元数据，已用记忆没有正文记录，也不展示 Main 的资料
