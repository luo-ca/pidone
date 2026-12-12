# Spec Delta

## MODIFIED Requirements

### Requirement: Stored credentials remain server-owned

已保存的模型凭据 SHALL 只保存在本地服务端的用户配置中，受到本机文件访问权限约束。服务端 MUST NOT 把来自模型配置或认证请求的 Key 和认证头明文带入配置响应、消息、公开事件或日志。浏览器 SHALL 只临时保存用户正在输入的 Key，不写入浏览器持久存储。编辑已保存模型时 SHALL 以已保存状态代替明文，不填写新 Key 表示保留原 Key。配置、测试及正式模型调用的失败反馈 SHALL 保护该操作使用的凭据，包括上游错误中回显的值。模型 Key MUST NOT 用于过滤本地业务正文。任务执行记录 ZIP 的导出副本按导出规则单独处理。

#### Scenario: Edit without reading back the stored key
- **WHEN** 用户打开已保存模型并只修改模型 ID 或地址，未填写新 Key
- **THEN** 浏览器只得到 Key 已保存的状态，保存及测试在服务端使用该记录原有 Key

#### Scenario: Replace a key and receive an error
- **WHEN** 用户提交新 Key 测试或保存，服务端或上游返回失败
- **THEN** 反馈及公共日志不包含新旧 Key，失败保存不破坏原有凭据

#### Scenario: An active request fails after a key change
- **WHEN** 一次正在运行的模型调用及其已排队续接仍使用旧连接，另一项目已成功替换 Key，原调用收到带认证信息的错误
- **THEN** 错误分类和可公开的原因可见，反馈、事件与公共日志不回显请求凭据，下一次空闲调用采用新配置

#### Scenario: Reject a stale save without affecting other work
- **WHEN** 两个项目同时编辑模型配置，其中一次提交携带短 Key 并因版本冲突失败
- **THEN** 已提交配置继续生效，失败的输入不影响两个项目的正文、预览或后续任务执行记录导出

### Requirement: Connection tests use the current draft without saving it

用户 SHALL 能独立测试添加或编辑表单中的当前接口、地址、Key 和模型 ID。测试 SHALL 由本地服务端发起一次最小模型请求；只有实际获得有效模型响应才报告成功。测试 MUST NOT 保存草稿、改变默认或角色分配、创建 Agent/会话/Task，或执行工程工具。测试输入 MUST NOT 改变同一服务内并发或后续业务的内容处理规则。输入无效时 SHALL 在发起上游请求前拒绝。认证失败、模型不可用、连接失败及超时 SHALL 给出真实且脱敏的反馈；测试期限为 30 秒，关闭或取消测试时释放相应请求。失败后的再次测试 SHALL 由用户明确触发，不自动重试或切换接口。测试成功 SHALL 只表示该次输入能完成最小请求，不表示所有多模态、Thinking 或工具行为已经验证。

#### Scenario: Test an unsaved new model
- **WHEN** 用户填写有效新模型信息并点击测试连接，上游成功响应
- **THEN** 界面得到该草稿的真实测试成功结果，已保存模型库和分配完全不变

#### Scenario: Test with an existing stored key
- **WHEN** 用户编辑已有记录、未填写新 Key，使用当前草稿执行测试
- **THEN** 服务端从对应已保存记录取得 Key，并向草稿指定的受支持接口和地址请求，不把 Key 返回浏览器

#### Scenario: Fail or time out without automatic replay
- **WHEN** 上游拒绝认证、无法使用所选模型、连接失败或在测试期限内没有完成
- **THEN** 界面得到相应失败反馈，配置不改变，不自动再发送模型请求

#### Scenario: Distinguish connection failure from responses and deadline
- **WHEN** OpenCode Go 测试在期限内明确未能建立连接
- **THEN** 现有反馈以当前界面语言提示建连失败，而不是测试期限用尽
- **AND** 测试期限用尽仍报告超时；已收到的 HTTP 错误及响应流中的错误不因含有超时字样而被归类为建连失败

#### Scenario: Stop a test when leaving the form
- **WHEN** 用户关闭或取消正在测试的表单
- **THEN** 对应请求被取消或有界结束，结果不再作用到后来打开的表单

#### Scenario: A temporary key has no effect outside the test
- **WHEN** 项目 A 使用单字符草稿 Key 测试连接，测试正在进行或已成功、失败、取消、超时
- **THEN** 项目 A 和同服务的项目 B 都能正常显示包含该字符的 Chat 正文并发布有效原型
- **AND** 仅用于测试的值不会成为任务执行记录导出的匹配依据
