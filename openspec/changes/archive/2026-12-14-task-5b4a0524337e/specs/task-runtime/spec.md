# Spec Delta

## ADDED Requirements

### Requirement: Persist manual session names independently of tasks and replies

系统 SHALL 只为当前项目内可访问的指定 Main 或 Task 会话保存名称。手动名称去除首尾空白后 SHALL 为 1 至 100 个字符。保存只改变会话命名信息，MUST NOT 改动最近活动时间、会话身份、任务标题、任务关联、消息归属或执行状态。手动保存 SHALL 持久优先于首条消息临时标题和模型概括，包括保存与当前名称相同的文字。

#### Scenario: Save before the first message
- **WHEN** 用户给空白 Main 改名、重启后发送首条消息并获得回复
- **THEN** 保留手动名称，不用消息截取替换，也不发起自动命名

#### Scenario: A late result races with a manual save
- **WHEN** 自动命名请求发出后用户成功手动保存，随后模型返回
- **THEN** 迟到结果不覆盖已保存的手动名称，重新读取仍为手动名称

#### Scenario: Reopen a renamed Task session
- **WHEN** 用户将历史 Task 会话改名为首尾带空格的有效名称并从原任务重新进入
- **THEN** 显示去除首尾空白的名称，任务标题与任务 ID、会话 ID、历史消息和最近活动时间均未因改名而变化

#### Scenario: Reject invalid writes
- **WHEN** 提交纯空白、超长名称或指定不属于当前项目的会话
- **THEN** 服务端拒绝写入，不创建新会话且不改变任何已保存名称

### Requirement: Name Main once from the first completed exchange

未手动命名的 Main SHALL 先沿用首条用户消息或附件名的临时标题，仅在首轮正常结束且有可概括内容时，使用该轮实际 Main 模型在后台请求一次简短、与对话语言一致的主题名。命名 SHALL 只使用本轮公开对话文本，不额外传递附件内容、Skill 正文、工具日志或私有推理。命名 MUST NOT 阻塞后续聊天、插入聊天消息或启动工具。首轮停止、失败、内容不足或命名失败 SHALL 保留已有名称，不在后续轮次重试，不补扫历史，不自动概括 Task 会话。

#### Scenario: Summarize a request prefixed with Skill references
- **WHEN** Main 首条消息以多个 Skill 引用开头，正文用中文讨论会话改名与自动命名，首轮正常完成
- **THEN** 临时名称由概括会话命名主题的简短中文标题替代，而非照抄 Skill 前缀；随后话题变化不会再次触发命名

#### Scenario: Isolate the naming request from the ongoing conversation
- **WHEN** 首轮含附件、工具调用和中途补充，用户在命名结果返回前开始下一轮
- **THEN** 只发一次独立命名请求，使用首轮的模型连接和公开对话文本，不包含额外材料或下一轮内容，用户能正常继续聊天

#### Scenario: Preserve the current name on incomplete or failed generation
- **WHEN** 首轮被停止、失败、缺少可概括文本，或独立命名请求失败或返回无效标题
- **THEN** 不因命名改变已有名称或回复结果，后续消息、刷新与重启不补发命名请求

#### Scenario: Do not process historical conversations or Task conversations
- **WHEN** 打开或继续已有对话历史的 Main，或在 Task 会话发起对话
- **THEN** 不触发自动命名，允许继续手动编辑名称
