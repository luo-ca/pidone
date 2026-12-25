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

### Requirement: Review a compact execution team before creating a task

只有当前有效的新任务提案详情 SHALL 在「查看提案」的原紧凑执行方案区域提供团队调整。新提案从自己的默认配置开始，不沿用上一提案。收起时显示方案、两角色实际模型及各自能力摘要。展开后为已有任务所共用的「同表对照 · 按能力配置执行团队」v1。各角色只可在本次展示的项目 MCP 范围内减选、恢复或清空；人工验收与只读工件不变，原「创建并执行」一次确认最终两角色选择。

#### Scenario: Configure only one role and recover the draft
- **WHEN** 用户预选方案，搜索「浏览器」后只为 Worker 调整测试 Skill 与截图工具，或切换同名模型连接
- **THEN** 两角色列与连接可辨，TaskLead 不变，摘要及时反映实际选择；搜索、逐层返回和重开不丢草稿；方案切换及撤销只影响模型与 Skills
- **AND** MCP 未授权项不可新增，空清单可确认；提交时冲突在有效提案内可见、可核对及修正，不预先执行或消费提案

#### Scenario: Keep the original proposal readable
- **WHEN** 用户在独立或并排 Chat 从目录、正文或原型进入团队编辑再返回
- **THEN** 回到原阅读内容、位置和焦点；返回聊天不创建任务，重开同一有效提案可继续草稿，另一提案独立从默认开始
- **AND** 历史、已替换提案及目标变更不提供团队改权或方案操作

#### Scenario: Use a compact desktop or narrow view
- **WHEN** 用户在简中或英文、桌面或窄屏用键盘或指针选方案、编辑团队或管理个人方案
- **THEN** 保留紧凑阅读区和创建操作；旁路操作不提交任务，调整不增加审批步骤

### Requirement: Inspect and adjust a task team from the members heading

共用任务详情「团队」页 SHALL 在回收站外任务的「成员」标题旁保留纯滑杆图标。用同一个紧凑浮层查看实际配置、调整团队、浏览和管理方案；按「同表对照」v1 共用提案团队编辑界面。MUST NOT 常驻额外摘要、叠加管理弹窗、改变提案操作或带入原型模拟栏、样例和调试功能。

#### Scenario: Inspect the saved team without changing it
- **WHEN** 用户从看板或任务演进打开团队页，点成员栏入口（包括没有成员记录的任务）
- **THEN** 首先展示本任务的实际后续配置，不按方案同名推断；无绑定时分别如实展示沿用的模型和 Skills 与默认无权的 MCP；历史成员和日志不替换为新配置
- **AND** 回收站详情没有编辑入口，打开或读取不启动任务、模型或服务器

#### Scenario: Adjust one role and return without losing the selection
- **WHEN** 用户直接编辑或预选方案，在两角色列中调整模型与 Skills、增减或清空 MCP，暂时返回方案界面再打开
- **THEN** 草稿保留，能区分未应用调整；可撤销模型与 Skills 的方案切换，MCP 草稿和已保存值不变。旧任务也可在项目当前授权内首次单独配置 MCP
- **AND** 不把当前没有授权或已失效的项视为可新增权限；关闭只丢弃未应用变化，不回滚已写入的组

#### Scenario: Navigate the compact surface without moving the reader
- **WHEN** 用户在简中或英文的桌面、390px 或 360px 用指针、触屏或键盘查看、搜索、编辑和返回
- **THEN** 紧凑浮层可局部滚动、文字可辨、主操作可达、无横向溢出；返回或 Escape 逐层处理并恢复相应焦点和筛选/滚动
- **AND** 不误关任务详情、不重置成员翻页、日志筛选、展开与阅读位置

### Requirement: Distinguish saving a personal preset from applying a task selection

工作台 SHALL 明示个人方案与任务调整的作用范围。已有任务提交前显示选中组的逐角色变化和生效时点；若两组均变化，明确选择本次仅提交「模型与 Skills」或「MCP」，✓ 只应用本组。无实际变化不可提交。提交期间防重复和交叉写入，反馈对应实际提交对象；失败或结果不明不误报成功、不自动重发。个人方案操作 MUST NOT 触发任务更新，不携带或改写已保存与草稿中的 MCP。

#### Scenario: Edit or remove the source and choose what to apply
- **WHEN** 用户在空库新建或管理方案、确认删除，或从调整页将模型或模型与共享 Skills 另存为方案
- **THEN** 核对两个角色的连接、保存模式及排除的本项目项；另存只更新方案库，可成为草稿来源，但不提交任务或重置 MCP。不把已变动或删除的来源误标为当前团队
- **AND** 选择、撤销切换或恢复默认只改变模型与 Skills；取消任务预览不回滚已保存的个人方案

#### Scenario: Apply to the task while it is running
- **GIVEN** 正在运行的任务有实际配置；只改来源方案或没有实际选择变化时不能应用。若有两组实际修改，用户可核对任一组
- **WHEN** 用户核对差异后选本次范围，再点 ✓
- **THEN** 明示 TaskLead 空闲后新调用与 Worker 新受理分工使用新选择，MCP 移除立即阻止新调用；只应用选中组并显示准确结果，另一组保持未提交草稿，可按任一顺序独立保存
- **AND** 未提交改动全清或最后一组成功后可以关闭回焦，重开读取各组实际保存值；不要求暂停或重启，不宣称历史成员换用新设置

#### Scenario: Correct an invalid selection or failed write
- **WHEN** 发生不可用选择、同名冲突、读取或个人方案写入失败、旧版本或提交时项目撤权
- **THEN** 按组明确说明受影响角色、资源和原因，保留仍适用草稿及另一组状态，不把读取失败当空库。能重读、移除失效项或更正后手动提交，也能取消
- **AND** 对无效或不完整的选中组禁用应用，不悄悄丢弃失效项；草稿和反馈不串到另一任务或提案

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

### Requirement: Compare capabilities for both task roles in one team editor

新提案与已有任务 SHALL 共用「同表对照 · 按能力配置执行团队」v1。两角色并排各自选模型，Skills、MCP 分组共用搜索和「只看已选」。Skills 显示来源、本项目项和现有冲突；MCP 按服务器展开，对两角色分别支持单项、在未筛选时的批量操作，并区分部分、可用数、未授权与失效。已选的失效项可移除，不会重新加入当前权限。角色能力只按需可用，编辑或选择不发送正文、不计实际使用。

#### Scenario: Search both groups without selecting hidden tools
- **WHEN** 用户在简中或英文按 Skill、服务器或工具名称/说明搜索，或只看已选，展开结果并操作 Worker 列
- **THEN** 同时找到匹配的 Skill 和 MCP 工具；筛选时显示匹配项且批量操作不能波及隐藏项。Worker 选择不改变 TaskLead，清除筛选不重置选择
- **AND** 无匹配可清除筛选，项目没有 MCP 授权时如实提示；无 MCP 也可创建或提交有效的模型与 Skills 更新

### Requirement: Keep MCP actions usable across languages and widths

新增界面 SHALL 使用既有设置、Skills、Chat 和任务团队交互语义；简体中文、英文均支持键盘和指针。新增操作按钮只用图标，不并排附文字，并提供准确的本地化可访问名称、悬停及键盘焦点提示、可见焦点和足够热区。标题、选择标签、风险与结果说明保持可读。既有审批主操作保持不变。

#### Scenario: Return from narrow details without losing context
- **WHEN** 在桌面、390px 或 360px 窄屏使用键盘查看长名称、调整授权、处理卡片或核对团队
- **THEN** 全局与 Agent 设置使用 B v1 的分栏和窄屏逐级返回；团队矩阵保留角色与勾选对应关系，名称可换行、清单可局部滚动。返回或 Escape 先退出当前层，恢复适用的搜索、筛选、滚动、草稿与焦点，不误提交、不挤出页面，主操作可达
