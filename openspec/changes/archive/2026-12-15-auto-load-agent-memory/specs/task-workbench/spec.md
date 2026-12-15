# Spec Delta

## ADDED Requirements

### Requirement: Main Chat exposes the current session's memory records

Main Chat SHALL 在会话顶栏提供独立的纯图标「会话记忆」入口，按需打开当前项目、当前 Main 会话的只读记录。视图 SHALL 区分自动加载、主动读取及索引可见，展示当时的标题、类型、范围、版本和时间，仅对送达的正文提供折叠快照。固定文案、提示及可访问名称提供简中与英文，条目原文保持不变。

#### Scenario: Inspect a session without affecting the conversation
- **WHEN** 用户在独立或并排 Main Chat 中用键盘或指针打开记录，再按 Escape 或关闭
- **THEN** 仅在打开后读取所属会话的资料，关闭回到入口，保留草稿、收件人、消息和阅读位置，不产生消息、提案、任务或模型请求
- **AND** 320px 并排列和 360px 窗口下会话身份和控制项互不遮挡，新建 Main 仍紧邻会话列表，图标有可见焦点和悬停、聚焦提示

#### Scenario: Switch targets during a query
- **WHEN** 用户从 Main A 切换至其他项目、Main B 或 Task Chat，A 的查询随后才返回
- **THEN** 新目标不显示 A 的记录或错误，Task Chat 不出现 Main 会话记忆入口

### Requirement: Memory records communicate coverage and disclosure

工作台 SHALL 在记忆库说明本角色的偏好正文和各类标题会在预算内自动发送给所配置的模型，以及 Project 与 Global 的适用范围。Main 和 Task 记录 SHALL 区分查询中、查询失败、历史未采集、采集后无条目、加载失败和有记录，明确预算遗漏及来源的含义，不推断模型是否采纳。

#### Scenario: Know what the model may receive
- **WHEN** 用户在桌面或窄屏查看、创建或编辑记忆
- **THEN** 可查阅自动发送的内容及适用角色、作用域说明，无需提交修改，不改变原有搜索、筛选和草稿保护

#### Scenario: Distinguish missing evidence from a failed request
- **WHEN** 界面读取旧记录、只含索引的记录、加载失败记录或本次查询失败
- **THEN** 分别保留已有历史并标明缺失范围、显示索引可见、标明自动加载失败，或提供查询重试，均不伪造成功的正文记录
- **AND** 切换语言保留当前对象和阅读位置，新增固定文案随语言切换

## MODIFIED Requirements

### Requirement: Task detail actions belong to the selected task

Task 详情 SHALL 在标题右侧提供进入现有 TaskLead Chat 的入口；仅在有已确认原型时在任务页提供其名称、版本以及原有预览和导出。两页签及运行详情入口使用纯文字；详情操作采用纯文字或纯图标，不在同一按钮混搭（原型资料整行入口及原型阅读工具栏的模式切换除外），保留中英双语、可访问名称、图标悬停和焦点提示、可见焦点及足够热区。运行详情 Dialog 仅在「使用的资料」中扩展记忆来源、索引和采集状态，沿用原入口、页签、用量、执行与交付及 Skills 内容。

#### Scenario: Inspect or act on the selected task
- **WHEN** 用户检查 Task、预览其附件、进入对话、打开运行详情或关闭详情
- **THEN** 入口始终使用当前 Task，不复制会话消息；没有原型时不显示空原型区
- **AND** 保留已删除任务限制、任务管理行为以及关闭回到发起控件的行为

#### Scenario: Inspect task memory independently of Skills
- **WHEN** 用户通过团队页唯一的运行详情入口打开「使用的资料」
- **THEN** 本 Task 的自动加载正文和主动读取快照标出来源，索引单列且无法展开为当时正文，已有快照仍可阅读
- **AND** 记忆与 Skills 分别处理加载和失败，可单独重试，不在打开运行详情前预取，不因刷新重置展开或日志阅读位置
