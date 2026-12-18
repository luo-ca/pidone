# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Name Main once from the first completed exchange`
- TO: `### Requirement: Name Main once from the first user request on successful response headers`

## MODIFIED Requirements

### Requirement: Name Main once from the first user request on successful response headers

未手动命名的新 Main 会话 SHALL 在保存首条普通用户消息时跳过开头已确认的 Skill 引用、合并空白，取正文前 28 个字符作临时名，不改原消息。没有正文则用可用附件名或保留原名。仍未手动命名且有可概括正文时，系统 SHALL 在该输入对应的 Main 模型请求首次收到 HTTP 2xx 响应头时，用当次实际模型连接独立请求一次简短、与首问语言一致的主题名，不等助手正文或首轮结束。命名 SHALL 只使用限长的首条公开正文，不传附件内容、Skill 正文、工具记录或私有推理；MUST NOT 阻塞聊天、插入消息、调用工具、重试命名或补扫历史。首轮停止或失败 SHALL 取消未完成的命名、丢弃迟到结果，不回滚已保存的名称。命名失败保留已有名称。Task 会话不自动命名。

#### Scenario: Summarize a request prefixed with Skill references
- **WHEN** 首问以多个已确认 Skill 引用开头，随后是包含换行和多余空白的中文会话改名需求
- **THEN** 先展示整理后的正文截取，原消息及引用保持完整，自动标题概括中文需求而非照抄前缀
- **AND** 普通正文中的美元符号和未被确认为引用的文字不会被当成已确认前缀删除

#### Scenario: Show the title before the first assistant output
- **WHEN** 首问对应的 Main 请求已经返回成功响应头，上游暂不发送正文，独立命名请求先返回有效结果
- **THEN** 首轮仍在进行时即可读到新名称；Main 无需等待命名，仍可正常接收后续响应
- **AND** 随后调用工具或以提问卡收尾且无最终助手正文，不撤销或再次触发命名

#### Scenario: Isolate the naming request from the ongoing conversation
- **WHEN** 首问含附件和 Skill，期间用户补充输入、改变模型配置，首轮正常结束后用户在命名返回前继续下一轮
- **THEN** 只向首问实际使用的连接发起一次独立命名，仅包含限定的首问正文，不含展开材料、补充、助手回答或下一轮内容；正常收尾不取消该请求
- **AND** 真实回传的可归属用量按原模型连接计入 Main，不重复计量；手动保存的名称不被迟到结果覆盖

#### Scenario: Wait through an unavailable upstream
- **WHEN** 对应的主请求先收到 HTTP 503，按原策略恢复后首次收到 2xx 响应头，之后又有工具续接或主请求重试
- **THEN** 等待恢复期间未发命名请求，首次 2xx 才发一次，此后不再发；若始终未成功或触发前已手动命名，则不发

#### Scenario: Preserve the current name on incomplete or failed generation
- **WHEN** 首条消息去除已确认前缀及空白后没有正文，或独立命名请求失败、超时或返回无效标题
- **THEN** 无正文不发起概括，临时名优先使用可用附件名，否则保留原名；命名失败不改变已有名称或回复结果
- **AND** 后续消息、刷新与重启不补发命名请求

#### Scenario: Stop or fail during the first run
- **WHEN** 首轮停止或最终失败时，命名尚未发出、仍在进行或已提交结果
- **THEN** 未发出的不再发；进行中的请求被取消，迟到结果不写入；已提交的名称保持不变，不因后续恢复或再次发言重命名

#### Scenario: Do not process historical conversations or Task conversations
- **WHEN** 打开或继续已有对话历史的 Main、收到系统续接，或在 Task 会话发起对话
- **THEN** 不触发自动命名，允许继续手动编辑名称
