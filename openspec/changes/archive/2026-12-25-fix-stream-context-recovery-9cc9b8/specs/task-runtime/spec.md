# Spec Delta

## MODIFIED Requirements

### Requirement: Stream failures recover within the original execution

系统 SHALL 在异常尝试已结束且无未确认工具副作用时，按原会话的有限模型错误恢复策略串行处理流停滞和可重试断连。Main、TaskLead 和 Worker 的普通生成与自动摘要 SHALL 将已确认的终止事件前断流（含经 Chat Completions 代理传回的同类错误）按这一策略处理，只重试失败的请求。明确重复生成、重试耗尽或不能确认安全恢复时 MUST 如实报告失败，不得把局部文本当作成功、无限追加尝试、切换连接或自动降低思考档位。仅确认的 HTTP 503 继续适用既有持续重试规则。

#### Scenario: A stream stalls after a completed edit
- **WHEN** 上一轮已完成一次编辑，下一次响应在生成参数时停滞，有限重试成功
- **THEN** 原会话继续使用已完成编辑的结果，用户输入及已完成编辑均只出现一次，只有成功响应中的完整新调用可执行
- **AND** 原尝试与恢复尝试能分别核对，不新增一次任务或分工

#### Scenario: No safe continuation exists
- **WHEN** 重复输出达到判据、恢复次数用尽或旧尝试尚不能确认已停止
- **THEN** 系统不再启动重叠生成，沿用受影响执行的失败和清理流程，停止确认前保留写入占用
- **AND** Worker 失败不解锁依赖，TaskLead 失败不产生交付成功记录

#### Scenario: User cancellation takes precedence over recovery
- **WHEN** 停滞检测或重试等待与撤销、暂停、删除、目标失效或服务关闭相遇
- **THEN** 用户及生命周期取消优先，停止该执行的计时和恢复，旧响应不得再派发工具或发布成功结果
- **AND** 重新启动服务不会重放旧尝试

#### Scenario: A proxy reports an interrupted Responses stream
- **WHEN** 直接响应或代理错误明确报告在 `response.completed` 前断连，流已结束且可安全重试，下一次响应成功
- **THEN** 原角色、执行、会话、模型和 Thinking 不变，无需用户继续；残缺工具参数不执行，不重放写入或分工结算
- **AND** 只有原尝试及其一次成功重试，不另启任务或为同一失败叠加重试

#### Scenario: Only the turn prefix is interrupted
- **WHEN** 自动压缩历史段已成功，轮次前缀段断流，随后重试成功
- **THEN** 历史段仅请求一次，前缀段请求两次；两段合成一个完整检查点，无需重启 Agent

#### Scenario: An unrelated error mentions transport failure
- **WHEN** 仅有孤立 EOF、普通错误正文提及断流，或有明确认证失败、额度拒绝或真实超窗依据
- **THEN** 不因新的断流判据而重试、覆盖真实错误或进入持续等待；其他已适用的错误策略不被替换

### Requirement: Generation respects both the compaction threshold and request budget

Main、TaskLead 和 Worker 在每次普通生成前 SHALL 按本次生效的窗口核对上下文占用和最终待发请求实际可用的输出空间，覆盖首次请求、工具续接、恢复和重新打开的会话。启用自动压缩时，估算占用达到窗口乘触发比例向上取整的 token 数，或请求预算已不足以继续时，SHALL 在发送前尝试安全压缩，同一有效策略下已明确超限的相同摘要材料不重复请求。比例触发本身不等于空间耗尽。低占用估算 MUST NOT 覆盖实际请求空间耗尽的判断。系统 MUST NOT 发送因上下文挤占而只能分配最低占位预算的普通生成请求。

#### Scenario: Reach the threshold on a tool continuation
- **WHEN** 有效窗口为 256000，触发比例为 80%，一次工具结果使占用从 204799 达到 204800 tokens
- **THEN** 预算足够时前一次请求不因比例触发，下一次生成前触发压缩，完成后用更新的上下文重新核算预算
- **AND** 选择 90% 时同一窗口的比例触发位置变为 230400 tokens

#### Scenario: Recover from mismatched estimates
- **WHEN** 会话恢复后窗口为 128000，压缩检查估算占用 72382，而待发请求估算占用 126027，扣除安全预留后仅能给出 1 token 的最低预算
- **THEN** 即使未达到比例阈值，也先尝试自动压缩，不发送该最低预算请求
- **AND** 若重新核算后仍没有生成空间，本轮明确失败，不继续循环压缩或提交无效请求

#### Scenario: Disable automatic compaction
- **WHEN** 用户关闭自动压缩，下一次调用的占用已经超过原触发比例
- **THEN** 有可用预算时继续生成，不触发自动摘要，预算耗尽时在本轮反馈上下文空间不足
- **AND** 发生真实截断后也不绕过关闭设置自动压缩，未恢复的截断不得标为成功

#### Scenario: The final request has room despite crossing the threshold
- **WHEN** 256000 窗口、80% 比例下，压缩检查估算 135821，而最终请求估算 213521，扣除安全预留仍有可用空间，自动摘要达到输出上限
- **THEN** 按下述安全条件继续尚未完成的请求，不把摘要超限当作普通生成已用尽窗口；下一次工具返回或补充输入后重新计算，不沿用这次余量

### Requirement: Context recovery preserves work and has a bounded outcome

自动压缩 SHALL 在原会话和执行内整理较早上下文，保留近期上下文、聊天历史、已接受输入及已完成操作的结果。压缩成功后 SHALL 重新检查实际请求预算，安全时继续未完成的工作。截断恢复只允许在可确认前次尝试已结束且无未确认工具副作用时有限串行续接。仅当本地比例检查拦下尚未发出的普通请求，自动摘要明确超限或命中同材料同策略的超限事实，原输入完整可定位、预算可用、执行和授权仍有效、结果和副作用明确且原会话允许续接时，系统 SHALL 在原步骤额外续接一次；已自然继续时不追加。系统 MUST NOT 重发同一用户输入、重复执行已完成的工具、执行被截断的工具参数、切换模型或无限恢复。已有 HTTP 503 等待和执行取消规则保持有效。

#### Scenario: Continue once after a truncated edit
- **WHEN** 一项写入已完成，后续另一条编辑请求因输出被截断而缺少完整参数，随后压缩成功并恢复了预算
- **THEN** 原写入仅执行一次，截断的编辑没有执行，续接可使用原结果并仅执行新生成的完整调用，用户输入只保留一次
- **AND** 历史消息仍可读取，成功压缩和可归属用量按原统计口径各记录一次

#### Scenario: Compaction cannot release space
- **WHEN** 普通生成已无可用预算，压缩失败、没有可压缩内容或压缩后仍不足
- **THEN** 本轮明确失败，保留可公开的原因和已完成的工作，不把部分摘要当作成功压缩，不依赖用户反复发送“继续”来结束当前调用

#### Scenario: Stop during recovery
- **WHEN** 压缩或等待恢复期间用户停止当前回复、暂停所属执行中的 Task，或执行被撤销、删除、失效或服务关闭
- **THEN** 在原有取消范围内中止等待与请求，不再派发后续生成和工具，不接受迟到的成功结果
- **AND** 停止 Main 不影响后台 Task，已接受未取入的普通补充继续遵循原有暂缓投递规则

#### Scenario: The session will continue naturally
- **WHEN** 预检查或工具间自动摘要超限，原会话已安排下一次普通生成且最终预算安全
- **THEN** 允许该次生成，不重复发起摘要或追加普通生成；新输入和各次工具结果按原归属各处理一次

#### Scenario: The local threshold alone blocked the request
- **WHEN** 用户消息、结构化回答或任务启动事实已经进入原会话，因本地比例拦截未发往上游，摘要超限且符合安全续接要求，原会话未自然继续
- **THEN** 同一步骤最多额外续接一次，实际生成前再核对预算与执行有效性，原输入只接收一次，未重发 `task_start`、答案或用户授权
- **AND** 成功按本轮结果结算，不进入不必要的需处理；若该机会已用尽，则不得为这一拦截再次申请续接

#### Scenario: Recovery is unsafe or no longer needed
- **WHEN** 已发往上游的请求真实超窗、发生认证或额度拒绝、恢复耗尽、摘要失败原因不明、输入不全、结果或工具副作用未确认，或原会话不允许继续
- **THEN** 不走比例拦截的额外续接路径，无法完成时保留真实失败及原有清理、后台 Lead 停止新开工和在途 Worker 安全收尾规则
- **AND** 已受理的分工报告不重开，已完成回复不因事后预防性压缩失败再生成，失败 Task 不自动复活

## ADDED Requirements

### Requirement: Automatic summaries preserve actionable context compactly

系统 SHALL 对可确认的内置自动摘要要求精简历史及轮次前缀，保留有效目标、约束、决定与授权边界、已完成操作及结果、阻塞、待办、关键文件和核验入口，合并重复过程、过时方案和可查日志，不推断后续内容。保持近期保留量、生成设置、文件追踪、用量归属及完整写入要求，不改变普通对话、手动压缩或自定义摘要契约。

#### Scenario: A long conversation crosses several compactions
- **WHEN** 多轮会话包含已被替代的方案、重复日志、未决问题和只能执行一次的写入，先后生成初始、增量和分段摘要
- **THEN** 摘要聚焦仍有效的事实，原会话能根据结果与入口继续待办，不把旧方案当作授权或再做已完成的写入
- **AND** 任何一段截断或校验失败均不写入部分检查点，不增加成功压缩次数

#### Scenario: A non-automatic request resembles a summary
- **WHEN** 普通输入含相同提示文字，或用户手动压缩、扩展提供自定义摘要
- **THEN** 不注入自动精简要求，不使用自动摘要超限记录阻止这些请求

### Requirement: A capped summary segment is not resubmitted unchanged

在同一活跃会话，系统 SHALL 按实际待摘要段的材料和有效生成策略识别已明确达到输出上限的自动摘要，避免原样再发；材料或有效策略实质变化后重新评估。去重 MUST NOT 跨会话共享、持久化或将过去的失败作为新调用终态，断流和未知错误不证明超限。

#### Scenario: A retained tail changes repeatedly
- **WHEN** 预检查的历史摘要达到上限，最终请求检查、多轮新输入、连续工具返回或轮次前缀变化后，历史段及其生成策略仍相同
- **THEN** 同一历史段仅有首次超限请求，后续不重复发送；相同文字的两条用户输入仍各有独立身份，普通生成按各自实际预算与结果结算

#### Scenario: The affected segment changes
- **WHEN** 前缀段达到上限，随后前缀材料实质变化，或历史段超限后旧摘要、参与摘要的历史或有效生成策略发生变化
- **THEN** 对已变化的段可重新尝试压缩，另一活跃会话的同样材料不受影响，成功时只记录真实完整结果

### Requirement: Default Main receives focused lead requests

仅默认 Main 的 `lead_request` 自动投递 SHALL 保留发起任务身份、目标版本、状态、原始问题、控制及阻塞事实，不自动附带批量 Worker 结果和检查输出。公开详情仍能按原权限按需读取。系统 MUST NOT 改变待答问题保护、消息归属、其他通知、自定义 Harness 输入、提问或授权规则。

#### Scenario: The lead sends a request with extensive evidence
- **WHEN** TaskLead 转告事项或正式等待决定，任务已有大量结果和检查输出
- **THEN** 默认 Main 在发起会话收到原问题及必要事实而不带这两批明细，仍可用 `get_task` 核对公开记录；通知不构成用户授权
- **AND** 自定义 Main 仍收到原契约内容，其他事件和显式恢复的启动输入不变

#### Scenario: The originating Main has a pending question
- **WHEN** 原会话仍有待答问题时收到转交
- **THEN** 沿用既有记录规则，不唤醒 Main、不覆盖问题或改投其他会话
