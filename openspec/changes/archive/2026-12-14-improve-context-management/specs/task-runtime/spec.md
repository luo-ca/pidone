# Spec Delta

## ADDED Requirements

### Requirement: Generation respects both the compaction threshold and request budget

Main、TaskLead 和 Worker 在每次普通生成前 SHALL 按本次生效的窗口核对上下文占用和待发请求实际可用的输出空间，覆盖首次请求、工具续接、恢复和重新打开的会话。启用自动压缩时，估算占用达到窗口乘触发比例向上取整的 token 数，或请求预算已不足以继续时，SHALL 在发送前尝试安全压缩。低占用估算 MUST NOT 覆盖实际请求空间耗尽的判断。系统 MUST NOT 发送因上下文挤占而只能分配最低占位预算的普通生成请求。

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

### Requirement: Context recovery preserves work and has a bounded outcome

自动压缩 SHALL 在原会话和执行内整理较早上下文，保留近期上下文、聊天历史、已接受输入及已完成操作的结果。压缩成功后 SHALL 重新检查实际请求预算，安全时继续未完成的工作。截断恢复只允许在可确认前次尝试已结束且无未确认工具副作用时有限串行续接。系统 MUST NOT 重发同一用户输入、重复执行已完成的工具、执行被截断的工具参数、切换模型或无限恢复。已有 HTTP 503 等待和执行取消规则保持有效。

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

### Requirement: Only the current invocation determines its outcome

系统 SHALL 根据本次实际启动的调用所产生的助手结果、恢复结果、明确取消和执行错误，在本轮内部续接结束后判定终态。只有本轮实际中断才可结算为停止。未恢复的输出截断、模型错误或阻止继续的压缩失败 SHALL 如实结算为失败。之前调用的消息或状态 MUST NOT 决定本轮结果或成为本轮返回正文。中间尝试失败后成功完成的回复 SHALL 以最终成功结算。已有 Worker 报告受理、执行清理和 Task 交付条件保持有效。

#### Scenario: A removed attempt exposes an older assistant reply
- **WHEN** 旧回复曾被中断或正常完成，新一轮发生截断，恢复过程从模型上下文移除了本轮截断消息，随后恢复失败
- **THEN** 新一轮在两种历史下均为失败，不显示旧回复的停止或完成，不返回旧正文，即使本轮没有生成任何可见文本

#### Scenario: Recovery succeeds after an intermediate length stop
- **WHEN** 本轮先被截断，恢复后在原调用内正常完成
- **THEN** 中间截断不提前结束回复，最终仅结算一次完成，回复仍关联实际取入的用户消息

#### Scenario: Preserve an explicit cancellation across a race
- **WHEN** 用户在本轮恢复期间发起停止，随后收到压缩失败或完成回调，再发起一条新的普通请求
- **THEN** 被停止的回复仍为已停止，新请求独立结算，若正常完成则显示完成

#### Scenario: A completed response needs no continuation
- **WHEN** 助手已经正常完成回复，随后仅为了后续调用进行的预防性压缩失败
- **THEN** 保留已完成的回复与压缩诊断，下一次生成前重新核对预算，不将本次完成误报为停止
