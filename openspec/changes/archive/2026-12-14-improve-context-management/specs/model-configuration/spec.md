# Spec Delta

## MODIFIED Requirements

### Requirement: Model connections use the supported interfaces and fixed capabilities

模型连接 SHALL 由接口类型、API 地址、API Key 和模型 ID 定义，允许添加及编辑多个连接。每个连接 SHALL 允许另行指定上下文窗口或恢复自动选择，首次保存无需填写窗口。接口类型 SHALL 仅为 Anthropic 或 OpenAI，支持兼容这些接口的第三方 HTTP(S) 地址；模型 ID SHALL 可直接填写。新建连接 SHALL 提供非空 Key，编辑未填写新 Key 时保留原值。应用管理的模型 SHALL 按用户约定声明支持现有图片等多模态输入及 Thinking，不提供高级能力开关。相同模型 ID 指向不同连接时 SHALL 能被分别选用。调用失败 SHALL 如实反馈，MUST NOT 静默换用其他模型或宣称已验证未实际测试的能力。

#### Scenario: Add a third-party connection
- **WHEN** 用户为第三方兼容服务填写受支持的接口类型、有效 API 地址、凭据和模型 ID
- **THEN** 系统能保存并选用该连接，不要求模型先出现在远端目录或用户配置能力开关

#### Scenario: Keep connections with the same model ID distinct
- **WHEN** 两个已保存连接使用相同模型 ID，但服务地址不同
- **THEN** 选择其中一个时，调用使用该连接对应的信息，不覆盖另一个连接

#### Scenario: Reject unsupported configuration
- **WHEN** 请求使用其他接口类型、无效 API 地址、空模型 ID 或新建连接未提供 Key
- **THEN** 服务端拒绝保存或测试，并说明具体输入问题

#### Scenario: Test a window setting without certifying its capacity
- **WHEN** 用户编辑已保存的连接，指定 1M 上下文窗口并测试连接
- **THEN** 测试仍只验证此草稿的一次最小请求，不改变已保存的窗口、凭据或分配，不宣称已验证 1M 容量

## ADDED Requirements

### Requirement: Context defaults are shared across projects

同一台机器、同一用户的所有 PiDone 项目 SHALL 共享默认上下文窗口、自动压缩开关和压缩触发比例。缺少这些字段时 SHALL 使用 256,000 tokens、开启、80%。窗口按十进制计量，自定义值为正安全整数 tokens，比例为 1 至 99 的整数百分比。关闭自动压缩 SHALL 保留已保存比例。上述设置遵循已有全局配置的原子保存、过期修改拒绝和凭据保护约定，MUST NOT 因调整上下文而切换默认模型或角色分配。

#### Scenario: Upgrade a saved library without reconfiguration
- **WHEN** 升级前已保存多个连接及角色覆盖，记录中没有上下文设置
- **THEN** 用户可直接沿用全部连接及分配，连接均采用自动窗口，全局初值为 256K、开启、80%，无需重新输入 Key

#### Scenario: Share settings and keep the last percentage
- **WHEN** 在首页保存默认窗口 512K、触发比例 85%，在项目 A 关闭自动压缩，重启后在项目 B 重新开启
- **THEN** 两个项目及首页均能读取 512K 和恢复的 85%，且角色分配保持原样

#### Scenario: Reject invalid or stale settings
- **WHEN** 提交零、负数、非整数或超出安全整数范围的窗口，提交 0%、100% 或非整数比例，或另一标签页已先保存新版本
- **THEN** 服务端拒绝该次无效或过期的修改，给出可公开的原因，保留最后成功提交的配置和凭据

### Requirement: Each connection resolves its effective context window

系统 SHALL 按连接单独指定值、自动识别的有效模型窗口、全局默认窗口的顺序确定有效容量，并返回有效值及其来源。相同模型 ID 的不同连接 MUST 独立设置。恢复自动 SHALL 清除该连接的显式值。调整窗口 MUST NOT 改变模型单次最大输出、Thinking 或图片能力，也不得推断上游一定接受该容量。

#### Scenario: Resolve known and unknown windows
- **WHEN** 全局默认窗口为 256K，三个自动连接的已识别窗口分别为 128K、1M 和未知
- **THEN** 有效窗口依次为 128K、1M、256K，前两项标记自动识别，第三项标记全局默认
- **AND** 将全局默认改为 512K 后，只有第三项的有效窗口随之改变

#### Scenario: Override and reset one connection
- **WHEN** 两个同名、未识别窗口的连接共享 256K 默认值，为其中一个指定 350000 tokens
- **THEN** 该连接的有效窗口为 350000，来源为单独指定，另一连接仍为 256K
- **AND** 将该连接恢复自动后，重新按识别结果和当前全局默认值解析

### Requirement: Context settings apply at the idle call boundary

Main、TaskLead 与 Worker SHALL 在从空闲开始的新调用中采用当时有效的窗口和共享压缩策略。进行中调用及其已排队续接 SHALL 保持已接受的设置。配置更新 MUST NOT 丢弃既有上下文、要求另建会话或重启服务、改写历史执行与用量，或改写既有 Pi 配置文件。

#### Scenario: Change only the context policy
- **WHEN** Main 正在执行且有排队补充，另一项目只修改压缩比例，同时有空闲的 TaskLead 和即将创建的 Worker
- **THEN** Main 及排队补充沿用原比例，TaskLead 的下一次新调用、新 Worker 和 Main 下次空闲后发起的调用采用新比例，即使模型连接完全未变

#### Scenario: Lower the window of an existing chat
- **WHEN** 已有会话空闲期间，用户把该连接从 1M 调至 128K 后继续发送
- **THEN** 同一会话使用 128K 重新检查预算，历史保持可读，已结束执行的窗口快照不变
