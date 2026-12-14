# Spec Delta

## ADDED Requirements

### Requirement: Rename a conversation inline in the session picker

新旧 Main、Task 会话行 SHALL 在复制按钮旁提供独立铅笔按钮，桌面悬停该行或键盘聚焦时显示，触屏常驻。操作 SHALL 有中英文提示、可访问名称及可见焦点。用户 SHALL 能在原行编辑预填的名称，按 Enter 或点勾保存，按 Escape 或点叉取消；输入法组字期间不得误提交。改名 MUST NOT 选择该行、关闭列表、清空查询、丢失聊天草稿和待发附件或干扰回复。顶栏不提供改名入口。

#### Scenario: Rename a historical Task while talking to Main
- **WHEN** Main 正在回复，用户按任务 ID 找到一条历史 Task 会话，点铅笔改名并保存
- **THEN** 列表保持打开，查询、分类、当前 Main 和回复均不变，原行显示新名，仍可直接复制相同的会话 ID
- **AND** 打开该 Task 后顶栏显示新名和原任务短 ID，看板标题不变

#### Scenario: Cancel an edit by keyboard
- **WHEN** 用户从键盘进入编辑并修改文字，随后按 Escape
- **THEN** 只取消本次编辑，不保存、不退出列表，焦点返回该行改名按钮；非编辑时 Escape 仍可关闭列表

#### Scenario: Correct invalid input or handle a failed save
- **WHEN** 名称去除首尾空白后为空、超过 100 字符或保存请求失败
- **THEN** 不将无效或未保存的名称显示为已保存，提示原因并保留编辑内容供修正或取消

#### Scenario: Operate on a long name in narrow Chat
- **WHEN** 使用 320px 宽并排 Chat 或 360px 窄屏查看长会话名并改名
- **THEN** 浏览时名称单行省略、完整名称可查，时间与操作可用；编辑时输入、保存和取消互不遮挡且页面无横向溢出

### Requirement: Reflect committed session names without disrupting edits

手动或自动名称保存后，列表、当前会话顶栏和名称搜索 SHALL 使用已保存名称，刷新后保持一致。仅名称变化 MUST NOT 改变最近活动排序。自动结果到达时 SHALL 保留正在编辑的内容与焦点，即便新名称已不匹配当前查询；编辑结束后按现有查询显示结果。

#### Scenario: A saved name no longer matches the filter
- **WHEN** 用户按旧名搜索当前会话并保存一个不匹配的名称
- **THEN** 保留查询并按新名重新筛选，顶栏使用新名，按新名能重新找到原会话

#### Scenario: An automatic title arrives during editing
- **WHEN** 用户正编辑临时标题，自动标题到达
- **THEN** 编辑行和输入不丢失；取消后采用最新已保存名称，保存则采用手动名称
