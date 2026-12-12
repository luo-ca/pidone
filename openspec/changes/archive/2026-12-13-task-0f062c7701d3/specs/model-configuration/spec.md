# Spec Delta

## ADDED Requirements

### Requirement: User-level model setup works without a project runtime
用户 SHALL 无需登记、选择、打开或启动任何项目即可从全局设置读取、添加、编辑和测试模型连接，设置默认模型及各角色覆盖。全局入口与项目内入口 SHALL 操作同一用户级配置，遵循相同的凭据保护、版本冲突、测试和生效规则。全局操作 MUST NOT 获取项目私有数据或启动项目 Runtime。

#### Scenario: Configure the first model before registering a project
- **WHEN** 用户在没有项目时填写支持的接口类型、API 地址、非空 API Key、模型 ID，并直接保存为默认模型
- **THEN** 无需先测试，首次保存一次完成添加和设为默认；Main、TaskLead、Worker 均继承该默认模型，之后打开项目时可使用此配置
- **AND** 浏览器不持久化 Key，读取结果不包含已保存 Key 明文

#### Scenario: Test a draft independently
- **WHEN** 用户在全局设置中测试当前连接草稿
- **THEN** 服务端按已有测试规则执行单次测试，不保存、不启动 Agent 或项目；失败反馈脱敏，可修正后手动重测，关闭时取消在途测试

#### Scenario: Manage assignments from either entry
- **WHEN** 用户从任一入口添加或编辑连接、修改默认模型、指定或清除角色覆盖后，从另一入口重新读取
- **THEN** 两处看到一致的最新模型库与分配，编辑留空 Key 时保留已有 Key；项目内原有配置和项目用量仍能正常访问

#### Scenario: Protect a newer configuration
- **WHEN** 首页和项目内同时编辑，一方先提交，另一方以旧版本保存，或提交无效输入
- **THEN** 服务端拒绝过期或无效写入，返回不泄露凭据的错误，较新的有效配置不变；界面不误报成功，可重新读取后再操作
