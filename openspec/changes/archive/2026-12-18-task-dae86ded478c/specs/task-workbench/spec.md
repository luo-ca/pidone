# Spec Delta

## MODIFIED Requirements

### Requirement: Local browser access protects server-owned execution

模型凭据的持久化、模型请求和工具执行 MUST 留在本地 Server。模型配置表单 SHALL 仅在内存中临时承接用户主动输入的 Key 并提交给本地设置、模型列表或测试接口；前端 MUST NOT 读取已保存 Key 明文、将 Key 写入浏览器持久存储、直接调用模型服务或执行工程命令。API SHALL 验证输入、登记的项目身份和项目内目标归属，仅允许配置的本地访问来源；用户级模型记录 SHALL 受同一 Host/Origin 限制，不通过项目目录或客户端文件路径选择其归属。操作失败 SHALL 如实反馈。配置、认证和请求诊断中的服务端凭据 MUST 在产生反馈时得到保护。除任务执行记录 ZIP 外，工作台 MUST NOT 将业务文字、文件名或文件内容与模型 Key 作全文匹配。

#### Scenario: A request targets an invalid scope or origin
- **WHEN** 项目级读取或写入请求缺少有效的项目身份、目标不属于指定项目，或来自不许可的浏览器来源
- **THEN** Server 拒绝访问并返回可理解的错误，不读取其他项目的数据、不修改 Task 或启动工具

#### Scenario: Submit a model key without exposing the saved credential
- **WHEN** 用户在设置表单输入并保存 Key，随后重新打开该模型
- **THEN** Key 仅通过本地接口提交，重新读取只返回已保存状态，表单和请求中的 Key 不被复制到浏览器持久存储、消息、事件和公共日志

#### Scenario: List models without a browser request to the provider
- **WHEN** 用户从任一模型表单获取列表
- **THEN** 浏览器只向受本机访问校验保护的 PiDone 接口提交所需连接信息，Key 不放入 URL；编辑留空时仅引用原连接，不取回其凭据

## ADDED Requirements

### Requirement: A provider list filters in the editable model ID field

首次引导、首页和项目内全局设置的模型添加与编辑表单 SHALL 保留可手填的模型 ID，在框尾提供主动获取列表的纯图标按钮。仅显式获取或重试才查询；打开表单、聚焦、手填和筛选 MUST NOT 触发查询。Popover SHALL 贴近输入框，使用当前模型 ID 文本在本地做不区分大小写的包含匹配，不另设搜索框，不将候选限制施加于手填、测试或保存。

#### Scenario: Validate only list prerequisites and show progress
- **WHEN** 用户点击获取模型列表，当前接口类型、API 地址或可用 Key 不满足查询条件
- **THEN** 就近提示需要修正的字段，不发上游请求；改到另一服务地址且无新 Key 时提示为该地址填写 Key
- **AND** 条件齐全后再次点击，即使模型 ID 为空或可选窗口未填完，也立即展开浮层并提示正在获取，输入框仍可编辑

#### Scenario: Filter current results and choose a complete ID
- **WHEN** 打开列表前或加载中已输入 `MINI`，响应包含 `gpt-5-mini` 和 `gpt-5`
- **THEN** 列表按最新输入只显示 `gpt-5-mini`，清空输入显示全部已获取候选，均不再次请求
- **AND** 点击候选或用上下方向键定位并按 Enter，原框填入完整原始 ID，列表收起并回焦输入框，仍可继续编辑；不自动测试、保存或修改其他设置

#### Scenario: Dismiss without committing a suggestion
- **WHEN** 用户在浮层打开时把原框改为 `mini`，未选中候选即按 Esc 或点表单中浮层以外的区域
- **THEN** 收起浮层，输入仍为 `mini`，不回滚或补全；第一次 Esc 不关闭所属弹窗，后续 Esc 沿用原规则
- **AND** 输入法组合中的 Enter 不选择候选，浮层内的选择键不误提交表单；仅查询不清除原测试结果，ID 改变则与手填一样清除旧结果

#### Scenario: Use the selector across languages and viewport sizes
- **WHEN** 用户在简中或英文的桌面和窄屏表单操作列表
- **THEN** 新增的获取和重试操作使用纯图标，有本地化可访问名称、悬停和键盘焦点提示、可见焦点和可点热区；展开、当前候选和加载或失败状态可感知
- **AND** 空间不足时列表避开裁切，长 ID 可在列表中完整阅读，多条候选可滚动，不撑宽页面或改变原分配下拉

### Requirement: List feedback preserves manual entry and ignores stale results

列表 SHALL 在当前表单内分别呈现筛选无匹配、上游空列表、认证或权限失败、接口不可用、网络失败与超时。用户 SHALL 可修正输入、主动重试或改为手填，不依赖列表成功。关闭浮层、离开模型面板或改变请求所依赖的连接条件后，旧查询 MUST NOT 重开浮层、覆盖草稿或污染下一次结果。

#### Scenario: Recover from empty or unavailable suggestions
- **WHEN** 筛选没有命中、服务返回空列表或请求失败
- **THEN** 无匹配可通过改词或清空恢复，空列表和失败给出相应原因、手填路径及手动重试入口，均保留当前文字
- **AND** 用户可以手填目录中不存在的 ID，继续按原规则单独测试或保存，不把获取结果当成测试结论

#### Scenario: Close or change the connection while loading
- **WHEN** 用户在加载中收起列表、修改接口类型、地址或 Key、切换设置分类、范围或引导面板，或退出当前编辑
- **THEN** 原列表和相关请求失效，迟到成功或失败均不再显示；重新打开只接受当前查询结果
- **AND** 仅切换面板按原规则保留表单草稿、临时 Key 和测试状态，关闭所属弹窗仍丢弃草稿
