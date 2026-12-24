# Spec Delta

## MODIFIED Requirements

### Requirement: Gear settings use responsive category navigation
项目弹窗 SHALL 以文字标明并支持切换「项目设置」与「全局设置」。项目范围只包含模型用量、Agent、回收站、任务执行记录；全局范围在两个入口中均为模型、Skills、MCP、通知、语言、服务日志、关于。切换范围或分类不离开弹窗；长内容可滚动。导航与正文 SHALL 共用弹窗白底，以留白分隔，不用整块灰底或贯穿竖线；只有当前分类常驻浅灰蓝高亮，范围选中态及各控件悬停和键盘焦点可辨。

#### Scenario: Desktop settings
- **WHEN** 用户在桌面以中文或英文打开或切换设置分类
- **THEN** 左侧导航图标等宽且不被挤压，完整标签单行显示，模型列表与分配区双栏对齐，模型配置作用范围可见

#### Scenario: Narrow settings
- **WHEN** 用户在 360px 窄屏打开设置并浏览分类
- **THEN** 分类维持单行横向滚动，键盘聚焦屏外分类时自动使其可见，模型列表与分配区上下排列，弹窗不超出视口且关闭与内容控件可达
- **AND** 范围切换可用键盘操作，方向键与 Home/End 可访问当前范围全部分类

#### Scenario: Switch categories while editing
- **WHEN** 用户带着未保存的表单或聊天草稿切换范围或分类，或在语言页更改语言
- **THEN** 切换不提交且未保存内容不丢失；关闭设置后焦点返回原入口或仍可用的齿轮

#### Scenario: Read the same global settings from each entry
- **WHEN** 用户从首页或项目成功保存共享配置，之后从另一入口打开相同分类并读取
- **THEN** 入口读取同一份已保存值，不创建或覆盖项目副本；浏览器偏好仍按浏览器和访问地址，服务日志仍按 PiDone 进程

#### Scenario: Reach About from either settings entry
- **WHEN** 用户从首页齿轮进入全局设置，或从项目齿轮进入后切到全局设置
- **THEN** 「关于 / About」是「服务日志 / Service logs」之后的最后一个全局分类，可用指针或键盘选中；360px 下正文不产生横向溢出
- **AND** 不新增其他入口；首页仍默认打开「模型」，项目齿轮仍默认打开「项目设置 → 模型用量」

## ADDED Requirements

### Requirement: Inspect and manage MCP servers in the settings dialog

「全局设置 → MCP」SHALL 采用 B · 同窗分栏选工具 v1，提供搜索、状态筛选、添加、JSON 导入，左侧服务器列表、右侧当前目标的传输、脱敏配置摘要、上次测试和工具详情及编辑、启停、测试、删除入口。必须区分共享库与项目授权、上次测试与在线状态。原型演示切换条、模拟动作、样例数据不得进入产品。

#### Scenario: Start with no servers and recover invalid input
- **WHEN** 用户首次打开空库、导入无效 JSON、提交重名或并发修改的记录，或筛选无匹配
- **THEN** 空库有添加或导入入口；错误说明原因与修正方法，保留可修正的输入；无匹配可清除条件。加载失败可重读，不伪装成空库

#### Scenario: Inspect an actual server and its last test
- **WHEN** 用户搜索服务器或工具，切换服务器，随后选择测试
- **THEN** 保留列表上下文，先显示脱敏命令、参数和实际目录或目标地址，明确确认后才连接；在途有反馈、可取消且防重复，区分未测、通过、无工具、失败及停用
- **AND** 失败提供原因与手动修正或重试入口；停用、删除或更换连接目标前说明影响，取消不写入

### Requirement: Select MCP tools independently in Agent settings

「项目设置 → Agent」SHALL 保留 Main、TaskLead、Worker 各自现有控件，并在每个角色下提供 MCP 摘要和同窗分栏选择器。服务器复选框用于全选当前清单或取消，名称只切换详情；右侧展示工具名与说明，可逐项勾选。空、部分、全选和不可用状态须可辨，保存以前只改草稿。

#### Scenario: Edit one role across searches
- **WHEN** 用户只为 Worker 选择一个服务器、取消其中的写入工具，再搜索、切换服务器并返回
- **THEN** 选择和数量保持，父级显示部分选中；保存后重开仅 Worker 变更，取消不保存，未测试或停用项说明原因且不能新增授权
- **AND** 清单失效时提示重核，不能静默以当前全选覆盖原选择；不可用引用可移除

### Requirement: Confirm Main MCP actions in their original conversation

Main Chat SHALL 在对应用户请求位置展示可核对的操作卡，标明服务器、脱敏目标、保存与测试动作、影响范围、项目、适用角色及所选具体工具。全局操作与项目授权不可混淆。允许确认或取消每个待决定步骤，展示真实阶段和结果，不能由纯聊天回复代替。Task Chat 不提供管理入口。

#### Scenario: Complete a first-time request without leaving Main
- **WHEN** 用户要求添加、测试并只为当前项目 Main 和 Worker 启用某服务器
- **THEN** 在原卡确认保存与测试后，用户能在原卡查看真实清单、分别核对和调整两个角色的工具，再明确提交；不预先授予未知工具，不更改 TaskLead
- **AND** 已有有效清单时可直接核对分配；已保存结果可从设置重读，操作不改变当前会话或输入草稿

#### Scenario: Keep a partial outcome visible
- **WHEN** 已保存但测试失败、测试后取消授权、确认请求中断或卡片过期
- **THEN** 卡上区分成功、未执行、失败或待核实的步骤，说明如何重新核对，不自动再次执行；历史结果只读，不呈现为已授权

### Requirement: Narrow task MCP tools during proposal review

当前有效新提案的执行团队区域 SHALL 在保留模型、Skills 和人工验收选择的前提下，分别展示 TaskLead、Worker 可确认的 MCP 服务器和具体工具，允许在项目角色上限内只做减选及恢复。历史提案和目标变更不得提供改权入口。查看、调整、应用或另存个人执行方案 MUST NOT 携带或改写 MCP 选择。

#### Scenario: Remove one tool for one task
- **WHEN** 用户在新提案中展开服务器，仅取消 Worker 的写入权限，再切换执行方案或收起重开
- **THEN** 可见最终两角色的各自选择，未分配项不可勾选；不影响 TaskLead、项目分配和个人方案。创建前授权变化引起的冲突可在提案中核对后修正
- **AND** 允许不选任何 MCP 工具；不因有服务器库而要求必须配置 MCP 才能创建任务

### Requirement: Keep MCP actions usable across languages and widths

新增界面 SHALL 使用既有设置、Skills、Chat 和提案交互语义；简体中文、英文均支持键盘和指针。新增操作按钮只用图标，不并排附文字，并提供准确的本地化可访问名称、悬停及键盘焦点提示、可见焦点和足够热区。标题、选择标签、风险与结果说明保持可读。既有审批主操作保持不变。

#### Scenario: Return from narrow details without losing context
- **WHEN** 在桌面或 360px 窄屏使用键盘查看长名称、开关详情、调整授权、处理卡片或核对团队
- **THEN** 宽屏分栏，空间不足时详情逐级进入和返回；返回或 Escape 先退出当前层，恢复搜索、筛选、滚动、草稿和相应焦点，不误提交、不挤出页面，主操作可达
