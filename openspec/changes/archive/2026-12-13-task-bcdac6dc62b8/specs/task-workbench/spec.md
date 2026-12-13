## MODIFIED Requirements

### Requirement: Workbench uses the selected compact header

工作台 SHALL 采用 H2 上下分区：项目顶栏显示品牌、当前项目、本地工作台上下文、「消息」铃铛及统一设置入口，不保留独立提醒设置入口；紧贴看板的任务工具栏显示任务标题、真实总数/执行中/已完成统计及任务搜索。顶栏 SHALL 直接打开同一设置弹窗，默认进入「项目设置 → 模型用量」；桌面和窄屏入口均使用纯齿轮图标，提供本地化悬停说明和可访问名称，不常驻设置文字。当前项目 SHALL 通过目录图标、项目名称和展开指示明确展示本 Tab 的项目身份，并作为统一项目控制面板的入口；页面 MUST NOT 再常驻独立的大宣传标题与说明区。任务搜索 SHALL 在同一个搜索框按标题、ID 或任意标签文字做不区分大小写的部分匹配，并可通过 Ctrl/Cmd+K 聚焦；折叠未展示的标签仍 SHALL 参与搜索。窄屏可用明确命名的搜索图标展开同一搜索框，Escape 清空文字、收起搜索并返回入口，保留独立的标签筛选。

#### Scenario: Open the compact Index
- **WHEN** 用户打开有真实任务的 Index
- **THEN** 项目上下文与任务工具按 H2 分区，统计来自实际任务，工具栏后直接进入看板
- **AND** 相邻的消息和设置入口可区分，均可通过键盘操作；模型与通知控制可在同一设置弹窗切换到全局范围后到达

#### Scenario: Find a task from the collection toolbar
- **WHEN** 用户使用 Ctrl/Cmd+K 或任务搜索入口，输入已有任务的标题片段或 ID
- **THEN** 同一个搜索框获得焦点，当前看板只显示匹配任务；清空文字后恢复符合其余筛选条件的任务
- **AND** 该操作不创建任务或发送消息；窄屏搜索与清空/收起操作不撑宽页面

#### Scenario: Open model settings from any conversation
- **WHEN** 用户在 Main 或 Task 会话执行 `/model`，或使用模型配置提示或读取错误中的设置入口
- **THEN** 同一弹窗直达「全局设置 → 模型」，当前会话、草稿、附件和后台执行保持原归属

#### Scenario: Match a tag that is absent from the title and collapsed on the card
- **WHEN** 任务标题和 ID 均不含 `回归验证`，其折叠标签包含该名称，用户搜索 `回归验证`
- **THEN** 该 Task 仍出现在结果中，匹配标签在卡片上可见
- **AND** 搜索 `ux` 可以匹配标签 `UX`，无需专用查询语法

### Requirement: Model settings use the selected refined B1 dialog

首页和项目的设置 SHALL 共享紧凑的居中弹窗外观、标题栏和关闭控件，受可用视口限制；切换范围或分类时标题栏、关闭按钮、导航区域及窗体边界保持稳定。桌面为左侧分类、右侧内容区，模型页的模型库及添加或编辑区域旁统一呈现默认、Main、TaskLead、Worker 四行分配。分类 SHALL 仅显示图标、名称与选中高亮，MUST NOT 显示“编辑中”“未配置”等状态标签。模型页 SHALL 说明共享范围，通知页 SHALL 明确偏好在浏览器和访问地址的范围，回收站 SHALL 明确只属于当前项目。

连接详情 SHALL 集中在模型库，分配区不重复地址和模型编辑入口。显式覆盖角色 SHALL 显示“单独指定”，恢复继承后移除此标记。添加和编辑 SHALL 只提供接口类型、API 地址、API Key、模型 ID 及测试、保存、适用的取消操作，不显示高级选项或能力开关。编辑期间保存模型 SHALL 是唯一主操作。切换分类或范围 SHALL 保留未保存模型表单、临时 Key 和测试状态；关闭设置丢弃未保存模型草稿。通知页 SHALL 仅呈现通知相关内容，用户通过「模型」分类返回原表单。除首页首次模型引导成功后沿用现有结束行为外，保存模型成功后 SHALL 返回模型库并留在设置，允许继续配置通知，并由用户自行发送后续消息。非编辑状态 SHALL 可用关闭按钮结束设置，角色选择提交后以服务端确认结果为准。

窄屏模型内容 SHALL 为可滚动单列，长名称和地址不侵入相邻区域或撑宽页面。表单标签、测试反馈及 Escape 关闭 SHALL 可访问；关闭控件仅显示图标并提供本地化说明及可访问名称，关闭后焦点返回可用入口。原型的方案切换工具、示例数据及模拟测试 MUST NOT 成为正式界面内容。

#### Scenario: Configure one default model first
- **WHEN** 用户首次打开设置并保存默认模型
- **THEN** 只需填写一份四字段模型信息，三个角色自动继承，无需逐角色操作
- **AND** 保存前没有与保存竞争的完成主按钮
- **AND** 项目工作台内保存后仍在设置中，用户可继续配置通知或主动关闭

#### Scenario: Identify and remove a Worker override
- **WHEN** 用户为 Worker 单独选择模型，随后恢复使用默认模型
- **THEN** Worker 行先显示所选模型及单独指定标记，恢复后显示使用默认模型并移除标记
- **AND** Main 和 TaskLead 的设置不因该操作改变

#### Scenario: Keep add and edit actions distinct
- **WHEN** 用户打开添加或编辑表单，进行测试后选择取消或保存
- **THEN** 测试不自动保存，取消不保存草稿，保存成功后模型库才更新，未保存值不能显示为已保存配置

#### Scenario: Use long connection details on narrow and desktop screens
- **WHEN** 用户在 1280×720 桌面或 360×720 窄屏使用包含长名称、长地址的设置
- **THEN** 模型库、四行分配、测试和保存均可访问，内容在所属区域换行或截断，页面不横向溢出

#### Scenario: Keep a model draft while checking notifications
- **WHEN** 用户已输入未保存的模型信息，切换通知、操作提醒，再通过「模型」分类返回
- **THEN** 通知页没有模型草稿状态或返回表单按钮，原四字段、临时 Key 和模型测试状态在返回后保留
- **AND** 未保存草稿未进入模型库，分类导航只有图标、当前范围的分类名称及选中高亮

#### Scenario: Visit the recycle bin without losing a model draft
- **WHEN** 用户编辑模型时切换到项目设置的回收站，查看任务后返回全局模型
- **THEN** 原模型表单、临时 Key 和测试状态保留，回收站不要求先配置或保存模型

### Requirement: Project Skills and Agent settings have independent ownership

全局设置 SHALL 提供 Skills，项目设置 SHALL 提供 Agent，不因模型未配置而阻止查看或维护资源。Skills 页 SHALL 管理同一系统用户共享的 PiDone 全局目录库并说明范围；Agent 页 SHALL 保留用户确认的 C 布局，平行呈现 Main、TaskLead、Worker，分别配置所选 Skills 与“角色指令”，AGENTS.md 作为辅助文件名。仅 TaskLead 栏 SHALL 在「角色指令」下方提供项目级「思考强度」。所有 Worker SHALL 共用 Worker 一列。正式界面 MUST NOT 包含 Package 管理、Worker 预设、方案切换、演示数据或原型调试控件。

#### Scenario: Manage a Skill without selecting a role
- **WHEN** 用户直接进入全局设置的 Skills 分类
- **THEN** 可以新建、导入及管理全局 Skill 目录，无需先选择项目或 Agent，操作不自动分配角色

#### Scenario: Inspect the three role configurations
- **WHEN** 用户进入当前项目的 Agent 分类
- **THEN** 能看到三套独立的 Skills 选择与角色指令入口，Worker 选择适用于同项目所有 Worker，项目通用指令可就近查看
- **AND** TaskLead 栏从上到下依次为 Skills、角色指令、思考强度

### Requirement: Resource deletion is contextual and explicit

全局 Skill、支持文件和子目录 SHALL 在对象旁的操作菜单提供删除，主说明不提供单独删除。菜单 SHALL 对齐行尾触发项并随滚动定位，底部空间不足时可以向上展开，不受文件树或设置弹窗裁切。确认框 SHALL 说明具体对象、永久删除的全局范围，以及目标内已有的未保存修改；整项删除 SHALL 说明导入来源保留、各项目引用失效。从项目工作台进入全局库时，确认整项删除还 SHALL 列出当前项目中选择该 Skill 的角色（如有），并明确仅代表该项目；首页不获取角色数据或暗示没有引用。用户取消或 Escape SHALL 保持原数据，确认后以服务端最终事实更新，失败及结果未知不得当作完整成功或自动重发。

删除当前文件后 SHALL 回到仍存在的主说明，删除当前 Skill 后 SHALL 选中相邻项；删空后 SHALL 保留新建与导入入口。删除整项导致 Agent 原有预览失效时 SHALL 返回可用选择或概览，不显示另一项的内容冒充原目标。操作结束或取消后 SHALL 恢复合理键盘焦点。

#### Scenario: Review affected roles before deleting a shared Skill
- **WHEN** 当前项目 TaskLead 和 Worker 都选择了同一 Skill，用户在该项目工作台内的全局库触发删除整项
- **THEN** 确认框明确列出当前项目的这两个角色；取消不改变数据，成功后从库和所有项目的角色选择中移除该项

#### Scenario: Confirm global impact from the dashboard
- **WHEN** 用户在首页的全局库触发删除整项
- **THEN** 确认框说明各项目引用将失效，不显示项目角色列表或把未知引用描述成没有引用

#### Scenario: Remove the final Skill and continue managing the library
- **WHEN** 最后一个全局 Skill 被成功删除
- **THEN** 页面呈现真实空态，新建与导入仍可操作，Agent 选择页也能处理空库

#### Scenario: Open a menu near the bottom
- **WHEN** 用户在桌面或 360px 视口打开底部空间不足的行尾菜单
- **THEN** 菜单对齐其触发项，在可用空间展开且未被裁切。

### Requirement: Gear settings use responsive category navigation
项目弹窗 SHALL 以文字标明并支持切换「项目设置」与「全局设置」。项目范围只包含模型用量、Agent、回收站、任务执行记录；全局范围在两个入口中均为模型、Skills、通知、语言、服务日志。切换范围或分类不离开弹窗；长内容可滚动。导航与正文 SHALL 共用弹窗白底，以留白分隔，不用整块灰底或贯穿竖线；只有当前分类常驻浅灰蓝高亮，范围选中态及各控件悬停和键盘焦点可辨。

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

### Requirement: Resource settings distinguish scope from migration warnings

Skills 与 Agent 设置 SHALL 使用相同的页头排版，标题居左、数量或项目指令入口居右，范围说明另起一行与标题对齐，分隔线位于整块页头下方。项目迁移警告 SHALL 在当前项目 Agent 页与日常说明分开呈现，保留原对象、路径和警告含义；全局 Skills 库不显示项目迁移警告。

#### Scenario: Read the resource scope in either language
- **WHEN** 用户在桌面或 360px 窄屏查看任一页（中文或英文）
- **THEN** 页头说明自然换行，无截断或横向溢出，数量清晰可见且项目指令入口可用
- **AND** Skills 说明同一系统账号的 PiDone 项目共享库、文件新增和编辑影响使用该 Skill 的项目、新建或导入不自动分配；Agent 说明 Skills 选择与角色指令仅在当前项目生效且按角色配置

#### Scenario: Read a migration warning with a long path
- **WHEN** 旧项目产生迁移警告
- **THEN** 当前项目的 Agent 页单独显示完整警告，长路径可以换行，角色内容和原有操作仍可达；全局页及其他项目不显示该项目的警告

### Requirement: Settings display a bounded service log tail
「全局设置 → 服务日志」SHALL 仅在进入或手动刷新时读取有上限的尾部，必要时跨轮转文件，用单个可滚动、可选择的纯文本区域按原顺序保留换行与缩进。界面 SHALL 用中英文固定文案区分尾部查看与完整导出，并明确其为整个 PiDone 进程的服务诊断而非当前项目的 Task 执行日志。

#### Scenario: Inspect recent output
- **WHEN** 用户打开日志或手动刷新
- **THEN** 视图定位底部，用户可向上翻阅已加载内容；离开该分类后不发起查询，不轮询或订阅

### Requirement: Select tasks for local export in settings
工作台 SHALL 在「项目设置 → 任务执行记录」说明可导出当前项目的 Task 执行记录，用于分析和优化 Harness。页面 SHALL 默认选中当前项目正常看板的全部任务。单个搜索框 SHALL 按与看板一致的规则，对标题、Task ID 或任意标签进行不区分大小写的部分匹配。页面 SHALL 显示匹配数和实际选中数，支持仅选当前结果、逐项勾选和恢复全选。同次弹窗内切换范围或分类 SHALL 保留搜索与勾选；加载、空态和错误 SHALL 在本页反馈。主操作 SHALL 显示为「导出 ZIP」（英文 `Export ZIP`）。

#### Scenario: Search across task fields in one input
- **WHEN** 用户在搜索框输入只出现在某项标题、Task ID 或标签中的关键词片段
- **THEN** 列表显示对应的任务并更新匹配数，原有勾选状态保留
- **AND** 清空时恢复项目任务列表，已选数量继续反映实际选择

#### Scenario: Refine a selection across searches
- **WHEN** 进入导出页时有 12 个可导出任务，用关键词搜出 3 个匹配项
- **THEN** 页面显示匹配 3 个、已选 12 个。仅选当前结果并取消其中一个后，已选数变为 2 个
- **AND** 更换搜索词保留这两个选择，用户可以继续补选；零选中时下载不可用

#### Scenario: Align the export panel with workbench controls
- **WHEN** 用户在桌面或 360px 窄屏打开任务执行记录分类
- **THEN** 搜索框沿用看板搜索的图标、清空和焦点样式，左右与任务列表对齐
- **AND** 勾选框固定成列，标题与标签左对齐，状态右对齐，底部已选数与导出按钮可达

#### Scenario: Download only the selected project tasks
- **WHEN** 用户下载当前勾选的任务
- **THEN** 一个 ZIP 包含与选择集合一致的 Task ID 根目录，运行中任务可直接导出
- **AND** 若选择中有已移入回收站或无法在当前项目找到的 ID，系统明确反馈失败，避免静默少导

### Requirement: Export each task as a standalone public record
每个目录 SHALL 包含 UTF-8 的 `task.json`（TaskView）、`messages.json`（Message 数组）及 `monitor.json`（TaskMonitorView）。任务详情 SHALL 按 seq 升序包含读取时已保存的全部公开事件，保留现有执行 ID、actorId、分工、结果、检查与历史空值。系统 SHALL 按本地访问限制和任务归属只读导出。仅「项目设置 → 任务执行记录」ZIP（Eval 导出）SHALL 以导出开始时已保存的所有模型 Key 对副本做内容脱敏。系统 MUST 排除私有 SDK 会话与配置凭据字段，保护导出的记录、材料、条目名称和缺项说明。该操作 MUST NOT 改写原始记录或影响其他请求。

#### Scenario: Inspect two workers in a long task
- **WHEN** 导出拥有两名 Worker 和 800 条已保存公开事件的 Task
- **THEN** 独立目录内可找到两次执行的分工与结果、全部 800 条事件以及已有检查，带 actorId 的动作按执行 ID 对应，交错事件保持 seq 顺序
- **AND** 未记录的执行者、用量和已经截断的输出保持原有证据边界

#### Scenario: Separate tasks created in the same Main session
- **WHEN** A 与 B 共用发起 Main 会话，用户只导出 A
- **THEN** A 的消息数组收录 A 自己的会话、明确关联 A 的提案、确认和交付等消息，排除仅与 B 相关及无法判定归属的 Main 对话
- **AND** 单独取出 A 目录即可读取 A 的证据，私有 SDK 会话与本次受保护的模型凭据不得进入导出

#### Scenario: Protect saved model credentials on the first export
- **WHEN** 服务启动后首次导出，历史记录、材料正文或文件名含有当前已保存的模型 Key
- **THEN** ZIP 中的 JSON、材料正文和条目名均不包含该 Key
- **AND** 导出以只读方式获取已保存配置，配置无法读取时明确报告失败

#### Scenario: Each export uses its own current configuration
- **WHEN** 一次导出开始后有连接更换 Key，随后发起另一次导出
- **THEN** 首次导出始终按开始时的已保存配置处理，下一次按新配置处理，测试草稿、保存失败值和已被全部连接替换的旧值不会额外参与下一次匹配
- **AND** 本地 Chat、事件、文件和独立原型下载不受任一导出影响，服务日志下载沿用独立流程

#### Scenario: Keep records and referenced materials usable
- **WHEN** 任务的消息、检查、监视数据、预览、附件名或引用材料包含当前已保存的模型 Key
- **THEN** 可替换的记录文字在 ZIP 中显示为 `[REDACTED]`，转换后的附件名称与其记录相符，受保护的原始材料不写入 ZIP
- **AND** 无法安全提供的材料在 `missing-files.txt` 中留下经过保护的引用和原因，其他可用材料仍按归属导出。无法安全生成必要的 ZIP 条目时明确报告失败

#### Scenario: Export before global model setup
- **WHEN** 用户从未保存全局模型配置，直接导出已有的任务执行记录
- **THEN** 允许导出公开记录，仍排除私有字段，导出不创建模型配置

## REMOVED Requirements

### Requirement: Settings consolidate diagnostics under two accessible tabs
**Reason**: 两项诊断的作用范围不同，原「诊断」分类及其两个页签由各自范围的独立分类替代。

**Migration**: 使用「全局设置 → 服务日志」或「项目设置 → 任务执行记录」；下载数据、格式和文件命名契约不变，见下述替代需求。

## ADDED Requirements

### Requirement: Service logs and task records have independent settings entries
服务日志与任务执行记录 SHALL 分别在全局设置和项目设置独立提供，不再有「诊断」中间分类。两页 SHALL 可用指针和键盘到达，分别保留下载和状态反馈，桌面及 360px 窄屏可阅读和滚动并访问主操作。下载响应与浏览器 SHALL 使用一致的建议文件名，在原有名称前缀之后、扩展名之前以连字符追加 UTC 时间，格式为 `YYYYMMDDTHHmmssZ`，精确到秒。

#### Scenario: Switch scopes between task records and service logs
- **WHEN** 用户在任务执行记录搜索并调整勾选，随后通过键盘或指针切换到全局服务日志，再返回项目任务执行记录
- **THEN** 任务搜索与勾选保持；日志仅在进入其分类或手动刷新时读取
- **AND** 日志下载仍为独立完整 `.log`，不受任务选择影响；关闭设置沿用既有焦点恢复

#### Scenario: Distinguish diagnostic downloads by export time
- **WHEN** 服务端在 `2026-08-09 14:23:05 UTC` 开始导出任务执行记录或服务日志
- **THEN** 下载响应的建议文件名分别为 `pidone-tasks-20260809T142305Z.zip` 或 `pidone-20260809T142305Z.log`，浏览器使用对应名称
- **AND** 不同秒发起的同类导出会得到不同的建议文件名；同秒同类导出不附加编号，重名由浏览器处理
