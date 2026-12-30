# Spec Delta

## MODIFIED Requirements

### Requirement: Project Skills and Agent settings have independent ownership

全局设置 SHALL 提供 Skills，项目设置 SHALL 提供 Agent，不因模型未配置而阻止查看或维护资源。Skills 页 SHALL 管理同一系统用户共享的 PiDone 自管目录库并展示已加载的只读外部资源、提供同一用户级加载管理；从项目打开时还展示本项目发现的外部资源，角色操作只读写当前项目的分配。

Agent 页 SHALL 保留角色头像，桌面以 Main、TaskLead、Worker 三列共用左侧行标题，按 Skills、MCP、角色指令、思考强度对齐内容和操作；窄屏按角色纵排并在每组标明字段。AGENTS.md 作为辅助文件名。仅 TaskLead 栏 SHALL 在「角色指令」下方提供项目级「思考强度」选择。所有 Worker SHALL 共用 Worker 一列作为项目默认分配。设置界面 MUST NOT 包含 Package 管理、Worker 预设、方案切换、演示数据或原型调试控件。

#### Scenario: Manage a Skill without selecting a role
- **WHEN** 用户直接进入全局设置的 Skills 分类
- **THEN** 可以新建、导入及管理自管全局 Skill 目录，无需先选择项目或 Agent，操作不自动分配角色

#### Scenario: Inspect the three role configurations
- **WHEN** 用户进入当前项目的 Agent 分类
- **THEN** 能看到三套独立的 Skills 选择、MCP 授权与角色指令入口，Worker 选择是该项目的默认值，不覆盖已确认任务的独立选择；项目通用指令可就近只读查看
- **AND** TaskLead 栏从上到下依次为 Skills、MCP、角色指令、思考强度；同一行的 Main 只说明在 Main 对话中设置，Worker 只说明按次委派时指定

#### Scenario: Compare roles without scrolling in the standard desktop case
- **WHEN** 用户以简体中文或英文打开原 960 × 640 桌面设置弹窗的 Agent 页，三角色依次已选 8、4、2 项常规名称的 Skills，均未分配 MCP，数据加载完成、档位可用且无额外警告
- **THEN** 不用滚动就能看全三列标题、四行设置、TaskLead 当前档位及本项目共用且仅从空闲开始的新调用生效的说明，并看到 Worker 共用本项目默认配置的说明
- **AND** Skills 分别显示总数和 3、3、2 个完整条目，不在底部露出半行；MCP 未分配提示与选择入口同排，整行不预留服务器列表的高度

#### Scenario: Expand and collapse independently
- **WHEN** 某角色的已选 Skills 超过三项，用户以指针或键盘操作显示剩余数量的展开文字，再收起
- **THEN** 仅该角色从前三项展开到全部再收回，其他角色的展开状态和全部实际分配保持不变，桌面后续各行仍跨列对齐
- **AND** 无选择时有明确空态和选择入口，三项及以下不显示多余的展开操作

#### Scenario: Read long names and uneven MCP assignments
- **WHEN** 有长 Skill 名称，或一个角色已分配多个 MCP 服务器、其他角色为空或分配较少
- **THEN** 可查看完整名称；有分配的角色显示服务器数量、名称及各可用服务器的已授权工具数与清单总数，不可用、读取中和读取失败不冒充未分配
- **AND** 空角色只给一行提示；较长内容可纵向滚动，桌面保持各行对齐，360px 和 390px 窄屏各角色字段与操作均可达，正文不横向溢出

#### Scenario: Open a role action and return to its owner
- **WHEN** 用户在 Agent 页悬停或用键盘聚焦选择 Skills、选择 MCP、编辑角色指令的纯图标按钮，或使用项目指令文字入口
- **THEN** 图标有对应语言、可区分角色和动作的名称及提示，键盘焦点可见；激活进入对应的原有窗口，查看项目指令不编辑角色指令
- **AND** 关闭子窗口回到仍可用的原入口；若原条目因解除分配而消失，回到同角色相应选择入口，不抢走用户另行移开的焦点

### Requirement: Gear settings use responsive category navigation
项目弹窗 SHALL 以文字标明并支持切换「项目设置」与「全局设置」。项目范围只包含模型用量、Agent、回收站、导出任务；全局范围在两个入口中均为模型、Skills、MCP、通知、语言、服务日志、关于。切换范围或分类不离开弹窗；长内容可滚动。导航与正文 SHALL 共用弹窗白底，以留白分隔，不用整块灰底或贯穿竖线；只有当前分类常驻浅灰蓝高亮，范围选中态及各控件悬停和键盘焦点可辨。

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

#### Scenario: Read the selected export category
- **WHEN** 用户用键盘或指针在简中或英文的桌面、360px 或 390px 窄屏选择项目设置最后一项
- **THEN** 入口保留原图标和顺序，名称为「导出任务 / Export tasks」，完整文字单行位于选中底色内，不截断或盖住相邻内容

### Requirement: Select tasks for local export in settings
工作台 SHALL 从「项目设置 → 导出任务 / Export tasks」进入「任务执行记录 / Task execution records」页面，说明可导出当前项目的 Task 执行记录，用于分析和优化 Harness。选择分类 MUST NOT 直接下载。页面 SHALL 默认选中当前项目正常看板的全部任务。单个搜索框 SHALL 按与看板一致的规则，对标题、Task ID 或任意标签进行不区分大小写的部分匹配。页面 SHALL 显示匹配数和实际选中数，支持仅选当前结果、逐项勾选和恢复全选。同次弹窗内切换范围或分类 SHALL 保留搜索与勾选；加载、空态和错误 SHALL 在本页反馈。主操作 SHALL 显示为「导出 ZIP」（英文 `Export ZIP`）。

#### Scenario: Distinguish navigation from downloading
- **WHEN** 用户切换到「导出任务 / Export tasks」
- **THEN** 只打开原页面，原有标题位置仍为「任务执行记录 / Task execution records」，不发起导出请求；实际下载仍由「导出 ZIP / Export ZIP」触发

#### Scenario: Search across task fields in one input
- **WHEN** 用户在搜索框输入只出现在某项标题、Task ID 或标签中的关键词片段
- **THEN** 列表显示对应的任务并更新匹配数，原有勾选状态保留
- **AND** 清空时恢复项目任务列表，已选数量继续反映实际选择

#### Scenario: Refine a selection across searches
- **WHEN** 进入导出页时有 12 个可导出任务，用关键词搜出 3 个匹配项
- **THEN** 页面显示匹配 3 个、已选 12 个。仅选当前结果并取消其中一个后，已选数变为 2 个
- **AND** 更换搜索词保留这两个选择，用户可以继续补选；零选中时下载不可用

#### Scenario: Align the export panel with workbench controls
- **WHEN** 用户在桌面或 360px 窄屏打开「导出任务」分类
- **THEN** 搜索框沿用看板搜索的图标、清空和焦点样式，左右与任务列表对齐
- **AND** 勾选框固定成列，标题与标签左对齐，状态右对齐，底部已选数与导出按钮可达

#### Scenario: Download only the selected project tasks
- **WHEN** 用户下载当前勾选的任务
- **THEN** 一个 ZIP 包含与选择集合一致的 Task ID 根目录，运行中任务可直接导出
- **AND** 若选择中有已移入回收站或无法在当前项目找到的 ID，系统明确反馈失败，避免静默少导

### Requirement: Export each task as a standalone public record
每个目录 SHALL 包含 UTF-8 的 `task.json`（TaskView）、`messages.json`（Message 数组）及 `monitor.json`（TaskMonitorView）。任务详情 SHALL 按 seq 升序包含读取时已保存的全部公开事件，保留现有执行 ID、actorId、分工、结果、检查与历史空值。系统 SHALL 按本地访问限制和任务归属只读导出。仅「项目设置 → 导出任务」的任务执行记录 ZIP（Eval 导出）SHALL 以导出开始时已保存的所有模型 Key 对副本做内容脱敏。系统 MUST 排除私有 SDK 会话与配置凭据字段，保护导出的记录、材料、条目名称和缺项说明。该操作 MUST NOT 改写原始记录或影响其他请求。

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
