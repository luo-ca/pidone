# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
