# Spec Delta

## ADDED Requirements

### Requirement: Provider model lists are read on demand from connection drafts

PiDone Server SHALL 根据用户主动提交的连接草稿读取 OpenAI 或 Anthropic 兼容服务的模型列表，保留 API 地址的服务路径前缀，沿用对应连接的服务端传输策略。查询 SHALL 只依赖有效接口类型、HTTP(S) API 地址和可用 Key，不要求模型 ID、窗口、连接测试、已保存默认模型或运行项目。查询 MUST NOT 保存配置、改变分配、调用推理、启动项目或 Agent、计入模型用量或持久化供应商目录。

#### Scenario: Query an OpenAI-compatible service without a model ID
- **WHEN** 用户尚未登记项目，以 OpenAI、以 `/gateway/v1/` 结尾的 API 地址和临时 Key 获取列表
- **THEN** Server 向该地址下的 `/gateway/v1/models` 发起带 Bearer 认证的 GET，返回响应中的模型 ID，不使用内置目录替代
- **AND** 不发送聊天或测试请求，不创建模型连接、会话或任务，配置版本不变

#### Scenario: Query an Anthropic-compatible service under a prefix
- **WHEN** 用户对以 `/gateway` 为服务前缀的 Anthropic 兼容地址请求列表
- **THEN** Server 以 Anthropic Key 与版本头向 `/gateway/v1/models` 发起 GET，已含末段 `/v1` 时不重复拼接
- **AND** 仅返回可用的 ID 字符串，保留原大小写及命名空间，不把供应商的其他字段变成连接设置

#### Scenario: Reject unusable inputs before any provider request
- **WHEN** 接口类型不受支持、地址不满足现有连接地址校验、引用的连接不存在，或没有可用 Key
- **THEN** Server 拒绝查询并指出输入问题，不向上游发请求，不放宽测试和保存原有的必填校验

### Requirement: List requests confine credentials to their intended destination

列表查询 SHALL 优先使用当前明确输入的临时 Key。未输入新 Key 时，仅允许由 Server 按连接 ID 取用该记录的凭据并确认草稿仍指向已保存的服务地址。查询 MUST NOT 通过改址或重定向把已保存的 Key 发送给其他服务。成功结果、失败反馈和日志均 MUST NOT 暴露临时或已保存的 Key、认证头或上游原始响应。此约束不改变原有测试与保存的凭据规则。

#### Scenario: Reuse the correct stored connection or supply a replacement
- **WHEN** 两条连接有同名模型，用户在第二条的原地址留空 Key 获取列表，再明确输入替换 Key 重查
- **THEN** 首次只使用第二条连接的已保存 Key，第二次只使用输入值；两次查询均不替换已保存凭据，不把已保存 Key 返回浏览器

#### Scenario: Reject a changed destination and prevent redirect forwarding
- **WHEN** 草稿指向另一服务地址且未填写新 Key，或上游要求重定向至其他地址
- **THEN** 改址留空时在请求上游前拒绝并提示提供 Key；重定向时不向目标转发认证请求，均允许回到手填

#### Scenario: Withhold reflected credentials
- **WHEN** 上游在错误、额外字段或候选 ID 中回显认证信息
- **THEN** 反馈与日志不泄漏凭据，带凭据的值不可作为候选返回；不把本次凭据用于过滤其他业务内容

### Requirement: Model list outcomes are bounded and independent of testing

列表查询 SHALL 区分成功空列表、认证或授权失败、列表接口不可用、连接失败与超时，按需取消并有界结束。失败后 MUST NOT 自动重试、切换协议、猜测其他服务地址或判定模型无法手填。

#### Scenario: Distinguish empty results from a failed list request
- **WHEN** 服务返回有效空列表、401/403、无此端点或不符合列表格式的响应
- **THEN** 仅有效空列表返回空结果，其他情况分别给出认证或权限问题、列表不可用等安全反馈，不报告测试连接成功或失败

#### Scenario: End pending requests
- **WHEN** 客户端取消、连接断开、所属服务关闭或查询超时
- **THEN** Server 中止或有界释放对应上游请求；仍在等待的客户端能看到超时反馈，未再次主动获取不会重发
