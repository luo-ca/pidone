# Spec Delta

## MODIFIED Requirements

### Requirement: Local browser access protects server-owned execution

模型凭据的持久化、模型请求和工具执行 MUST 留在本地 Server。模型配置表单 SHALL 仅在内存中临时承接用户主动输入的 Key 并提交给本地设置或测试接口；前端 MUST NOT 读取已保存 Key 明文、将 Key 写入浏览器持久存储、直接调用模型服务或执行工程命令。API SHALL 验证输入、登记的项目身份和项目内目标归属，仅允许配置的本地访问来源；用户级模型记录 SHALL 受同一 Host/Origin 限制，不通过项目目录或客户端文件路径选择其归属。操作失败 SHALL 如实反馈。配置、认证和请求诊断中的服务端凭据 MUST 在产生反馈时得到保护。除任务执行记录 ZIP 外，工作台 MUST NOT 将业务文字、文件名或文件内容与模型 Key 作全文匹配。

#### Scenario: A request targets an invalid scope or origin
- **WHEN** 项目级读取或写入请求缺少有效的项目身份、目标不属于指定项目，或来自不许可的浏览器来源
- **THEN** Server 拒绝访问并返回可理解的错误，不读取其他项目的数据、不修改 Task 或启动工具

#### Scenario: Submit a model key without exposing the saved credential
- **WHEN** 用户在设置表单输入并保存 Key，随后重新打开该模型
- **THEN** Key 仅通过本地接口提交，重新读取只返回已保存状态，表单和请求中的 Key 不被复制到浏览器持久存储、消息、事件和公共日志

### Requirement: Execution log entries identify their actual agent

「团队」中的每条日志 SHALL 常显实际执行者的像素头像和名称、发生时间、可读的公开摘要，并随公开输出更新，不等调用结束。已确认执行者的头像与成员条和首页使用同一执行身份；Runtime 使用系统图标，未知身份使用中性占位。分类、完整公开命令、长输出、模型和执行 ID SHALL 在同一详情的阅读区按需显示。新输出不会自行打开或切换所读记录。日志行的悬停反馈 SHALL 不遮挡其他记录、不改变行尺寸或阅读选择；阅读器 SHALL 区分事件标题与原始命令。

#### Scenario: Multiple agents perform different actions
- **WHEN** TaskLead 委派工作，命名为 Frontend Developer 的 Worker 读取文件，另一个 Worker 执行测试
- **THEN** 各条日志分别显示实际执行者的头像、名称、时间和相应动作的公开摘要；打开正文后可辨认消息类型

#### Scenario: Runtime performs a system action
- **WHEN** Runtime 自身建立工作区或记录 Task 状态变化
- **THEN** 该日志显示 `Runtime` 及系统图标，不伪装成某个 Worker

#### Scenario: Existing history cannot identify its actor
- **WHEN** 一条历史执行日志缺少可确认的 Agent 身份
- **THEN** 界面显示中性占位和未知执行者说明，不关联猜测的成员头像或名称

#### Scenario: Execution details remain collapsed while output arrives
- **WHEN** 用户进入团队页，运行中的调用持续产生公开输出
- **THEN** 日志列表保持摘要，头像、名称、时间、动作和最新公开摘要仍可见并更新，不自动铺满长输出

#### Scenario: The user expands a log entry
- **WHEN** 用户主动打开某条日志的执行详情
- **THEN** 可读取该条可用的完整公开命令、输出、模型及执行 ID；更新其他日志不改变当前条目，私有推理和服务端认证字段仍不可见

#### Scenario: Hover or focus on an execution log row
- **WHEN** 用户指针悬停在长或短日志行，或用键盘聚焦该行
- **THEN** 行仍可辨认、可激活并保留可访问名称，聚焦时显示清晰焦点；悬停以柔和的圆角底色提示操作，选中行保持更明确的底色和左侧标记
- **AND** 不出现重复长文本浮层，不改变行尺寸、位置或阅读选择；启用减少动态效果时无需等待悬停过渡

#### Scenario: A long public command opens in the shared reader
- **WHEN** 用户打开含长公开命令的记录，或用上一条／下一条切换到该记录
- **THEN** 事件标题简短并本地化，不用完整命令作标题；原始命令在阅读器仅出现于独立等宽命令区，输出与说明、消息正文按区块区分
- **AND** 身份、时间、状态及适用的模型和执行 ID 仍可读取；长文本在桌面及窄屏不横向撑宽，可用原始内容及现有异常长提示不因排版改变而丢失

### Requirement: Live execution logs preserve public content boundaries

实时日志 MUST 使用所属 Task 中实际执行产生的公开内容，保留正确归属；MUST NOT 展示私有推理、原始私有会话历史或来自模型配置和认证请求的凭据字段，也不把任务其他成员的私有上下文复制为日志。已获准展示的工具输出、工程命令及结果、Worker 共享结果和执行正文 MUST NOT 因包含与模型 Key 相同的文字而被遮盖或丢弃。同一条正文的流式片段 SHALL 合并为一条记录，不再按片段逐行展示。正文 SHALL 按其在本轮的位置呈现：其后仍有工具调用的正文归为该工具步骤的「说明」，本轮收尾的正文为「公开消息」。单条异常长正文 SHALL 明确标记并默认折叠。历史记录 SHALL 继续可读，名称来源不足时 MUST 明确保留未知归属，不编造 Agent Name。

#### Scenario: An agent emits text and private reasoning
- **WHEN** 同一执行过程同时包含公开文字和私有推理事件
- **THEN** 只有公开文字及允许展示的执行事件进入 Task 日志

#### Scenario: One body of text streams in many fragments
- **WHEN** 同一条正文先后到达多个流式片段，或用户重新打开该 Task
- **THEN** 这些片段显示为一条记录，内容随输出增长就地更新，记录的时间与执行者不随片段数增加
- **AND** 团队页与任务页的日志看到同一份合并结果，筛选与回看行为保持不变

#### Scenario: Text precedes a tool call in the same turn
- **WHEN** 一次正文之后本轮还有工具调用
- **THEN** 该正文作为那个工具步骤的「说明」显示，默认两行并可展开全文，不标为「公开消息」
- **AND** 该步骤的命令或结果仍按原样显示，说明不替代动作本身

#### Scenario: Text closes the turn
- **WHEN** 一次正文之后本轮没有工具调用
- **THEN** 该正文标为「公开消息」，与该执行者的其它公开消息同层级
- **AND** 用户在流式过程中先看到中性的正文记录，判定到达后就地落定，不产生第二条重复记录

#### Scenario: A single body of text is abnormally long
- **WHEN** 同一条正文超过约定长度，或上游以长度截断结束
- **THEN** 该记录标为「模型输出异常长」并默认折叠，可展开查看原文与字符数
- **AND** 正常长度的长报告不被标记，私有推理仍不因长度而进入日志

#### Scenario: Read existing history after the update
- **WHEN** 用户打开更新前已有的 Task 记录
- **THEN** 原记录仍可展示，可从实际执行关联得到的名称正常显示；缺少依据的归属不被猜测为某个 Agent
- **AND** 缺少分类事实的旧正文按现有方式显示，不推断成「说明」

#### Scenario: Ordinary work results can contain the same text as a saved model key
- **WHEN** 一个已保存模型使用短 Key，Worker 在摘要、修改路径和检查输出中使用了含有相同字符的普通单词
- **THEN** 允许公开的结果在共享记录、团队日志、执行详情和事件重放中保留对应文字及执行身份
- **AND** Git 诊断中的认证信息仍受保护，命令及输出继续遵守各自的可见范围和长度限制

### Requirement: Typed messages and notifications preserve conversation context

聊天 SHALL 为 `completion` 和 `attention` 分别显示可读的“已完成”“需关注”标签，不仅以颜色区分。系统通知 SHALL 包含所属项目名称、Main 会话名称、消息类型和公开正文摘要。消息到达时 MUST 保留用户当前会话；用户点击通知时 SHALL 尝试使工作台回到前台，并在该消息所属项目的 Tab 按「Opening a message leads to its exact source in Main Chat」定位原消息，保留各会话未发送草稿。通知内容 MUST 使用该消息的公开内容边界，不额外带入私有推理、模型配置或认证字段。

#### Scenario: A message arrives in another Main conversation
- **WHEN** 用户正在会话 B，发起任务的会话 A 收到 `completion` 消息
- **THEN** 通知展示所属项目、会话 A 的名称、完成类型和结果摘要，当前会话仍为 B；点击通知后定位并聚焦会话 A 的原交付消息，交付成果仍可打开，两个会话各自的草稿保留

#### Scenario: The user reads typed messages without system notification permission
- **WHEN** 用户未授权系统通知并打开包含完成及需关注消息的会话
- **THEN** 完整正文与对应文字标签可读，消息仍属于原 Main 会话

#### Scenario: Project ownership is preserved across tabs
- **WHEN** A、B 项目分别打开在不同 Tab，A 收到符合提醒条件的 Main 消息
- **THEN** 提醒来自 A 的连接并明确展示 A 项目；点击通知尝试定位 A 的对应会话和原消息，不改变 B Tab 的项目、会话或草稿
- **AND** B 的事件、历史重放和游标不会触发或抑制 A 的提醒

### Requirement: Chat displays actual per-reply execution activity

Main 与 TaskLead Chat SHALL 在回复署名之后、正文之前用一行展示本轮已确认的实际 Thinking 档位及最新公开执行动态，不重复显示处理占位。动态 MUST 按会话和回复归属，由实际公开事件推进；没有事件 MUST NOT 轮播，未知档位或进度 MUST NOT 猜测。服务端 MUST NOT 向 Chat 发送私有推理、服务端认证字段或未经批准的原始参数和输出。

#### Scenario: An event arrives during a reply
- **WHEN** 当前回复收到新的公开执行动态
- **THEN** 该回复的单行动动态向上切换到新内容，其他回复不受影响，流式正文继续显示
- **AND** 无新动态时内容保持不变，减少动态效果偏好下不使用滚动过渡

#### Scenario: Read the activity log and revisit it after the reply
- **WHEN** 用户用键盘或指针激活状态行
- **THEN** 同一回复内展开或收起可滚动的本轮日志，键盘焦点可见，上翻时新日志不强拉到底
- **AND** 回复结束自动收成一行且可重新展开，停止或失败如实标识且无进行中动画

#### Scenario: Use either existing Chat layout
- **WHEN** 用户在桌面或窄屏使用独立或并排 Chat
- **THEN** 状态行及原有输入、正文、历史和停止或暂停操作仍可用，既有无动态数据的历史保持可读

#### Scenario: Task Chat reports the adopted level independently of settings changes
- **WHEN** 一轮 TaskLead 回复采用的档位与之后保存的偏好不同，或模型能力使该轮采用了不同于已保存偏好的档位
- **THEN** 该回复中只读的 `Thinking` 信息显示该轮采用的档位，包括 `off`，不随当前设置重写，不把未记录的旧回复猜测成默认档位
- **AND** 后续从空闲开始的回复各自显示其实际采用的档位

### Requirement: Export each task as a standalone public record
每个目录 SHALL 包含 UTF-8 的 `task.json`（TaskView）、`messages.json`（Message 数组）及 `monitor.json`（TaskMonitorView）。任务详情 SHALL 按 seq 升序包含读取时已保存的全部公开事件，保留现有执行 ID、actorId、分工、结果、检查与历史空值。系统 SHALL 按本地访问限制和任务归属只读导出。仅「设置 → 诊断 → 任务执行记录」ZIP（Eval 导出）SHALL 以导出开始时已保存的所有模型 Key 对副本做内容脱敏。系统 MUST 排除私有 SDK 会话与配置凭据字段，保护导出的记录、材料、条目名称和缺项说明。该操作 MUST NOT 改写原始记录或影响其他请求。

#### Scenario: Inspect two workers in a long task
- **WHEN** 导出拥有两名 Worker 和 800 条已保存公开事件的 Task
- **THEN** 独立目录内可找到两次执行的分工与结果、全部 800 条事件以及已有检查，带 actorId 的动作按执行 ID 对应，交错事件保持 seq 顺序
- **AND** 未记录的执行者、用量和已经截断的输出保持原有证据边界

#### Scenario: Separate tasks created in the same Main session
- **WHEN** A 与 B 共用发起 Main 会话，用户只导出 A
- **THEN** A 的消息数组收录 A 自己的会话、明确关联 A 的提案、确认和交付等消息，排除仅与 B 相关及无法判定归属的 Main 对话
- **AND** 单独取出 A 目录即可读取 A 的证据，私有 SDK 会话与本次受保护的模型凭据不得进入导出

#### Scenario: Protect saved model credentials on the first export
- **WHEN** 服务启动后首次导出，历史记录、材料正文或文件名含有当前已保存的模型 Key
- **THEN** ZIP 中的 JSON、材料正文和条目名均不包含该 Key
- **AND** 导出以只读方式获取已保存配置，配置无法读取时明确报告失败

#### Scenario: Each export uses its own current configuration
- **WHEN** 一次导出开始后有连接更换 Key，随后发起另一次导出
- **THEN** 首次导出始终按开始时的已保存配置处理，下一次按新配置处理，测试草稿、保存失败值和已被全部连接替换的旧值不会额外参与下一次匹配
- **AND** 本地 Chat、事件、文件和独立原型下载不受任一导出影响，服务日志下载沿用独立的诊断流程

#### Scenario: Keep records and referenced materials usable
- **WHEN** 任务的消息、检查、监视数据、预览、附件名或引用材料包含当前已保存的模型 Key
- **THEN** 可替换的记录文字在 ZIP 中显示为 `[REDACTED]`，转换后的附件名称与其记录相符，受保护的原始材料不写入 ZIP
- **AND** 无法安全提供的材料在 `missing-files.txt` 中留下经过保护的引用和原因，其他可用材料仍按归属导出。无法安全生成必要的 ZIP 条目时明确报告失败

#### Scenario: Export before global model setup
- **WHEN** 用户从未保存全局模型配置，直接导出已有的任务执行记录
- **THEN** 允许导出公开记录，仍排除私有字段，导出不创建模型配置

### Requirement: Main Chat presents replies at their actual input position

Main Chat SHALL 在发送得到接受后立即按接受顺序独立展示每条用户消息。每段公开助手文本 SHALL 位于其实际取入的最后一条用户消息之后、下一条普通用户消息之前。流式增量、完成事件和历史读取 SHALL 就地更新同一段回复；关联相同输入的多个文本段按生成顺序展示。刷新或切回时 SHALL 保留已保存消息的展示次序、真实时间、附件和归属。公开正文 MUST NOT 因模型 Key 匹配而被修改，已持久化的历史内容按保存值读取。

#### Scenario: Keep the preceding reply in place while additions arrive

- **WHEN** Main 正在回答 A，用户连续发出 B、C，当前模型调用尚未取入它们
- **THEN** B、C 各显示一次，A 的回复继续在 A 与 B 之间更新
- **AND** Main 一起取入 B、C 后，综合回复出现在 C 下方；其完成时原气泡就地显示最终正文与对应动态

#### Scenario: Reopen the same history

- **WHEN** 用户在上述回复完成后刷新页面，或打开另一会话再返回
- **THEN** 原会话仍依次显示 A、针对 A 的回复、B、C、综合回复，每条仅出现一次；另一会话没有这些消息

#### Scenario: Reconnect while a reply contains a registered credential

- **WHEN** 已保存模型的短 Key 恰好和 Main 普通回复中的一段文字相同，该段文字跨多个增量到达，用户在生成期间重新连接，随后查看已保存的回复
- **THEN** 实时输出、重连快照与历史正文按实际生成进度保留原文，`Main`、`Task`、`Chat` 等文字完整可读，分片不会丢失或重复

#### Scenario: Execution completion and replay use the public reply text

- **WHEN** 浏览器收到执行完成事件或重新连接后读取旧版执行事件，原结果含有与当前 Key 相同的文字或已有的 `[REDACTED]` 标记
- **THEN** 新执行结果与对应公开正文一致，历史记录保留已保存的文字和标记、执行身份与事件顺序，不猜测被遮盖的内容

#### Scenario: A later correction arrives after generation started

- **WHEN** Main 开始结合 A、B 生成后，用户发送 C「刚才说的头像先别加」
- **THEN** 已开始的回复留在 B 与 C 之间，读到 C 后产生的回复显示在 C 之后，用户可以分辨哪一段已纳入更正
