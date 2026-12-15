# Spec Delta

## ADDED Requirements

### Requirement: Manage which discovered global Skills are loaded

「全局设置 → Skills → 管理全局加载」 SHALL 可打开与首次引导共用的全局候选选择界面，不要求项目或模型。界面 SHALL 显示已加载状态，支持重扫、按名称或路径搜索、按来源筛选、展开路径、逐项及当前筛选结果批量勾选；切换筛选不丢弃草稿。保存前 SHALL 清楚提示取消加载会影响所有引用它的项目、不会删除源文件或移除原角色分配。保存之后 SHALL 按服务端现状更新并反馈，取消或 Escape 不写，返回 Skills；失败保留待核对的选择，不误报成功或自动重发。该界面 MUST NOT 显示项目私有选择、设置全局角色默认值或提供外部文件写操作。

#### Scenario: Adjust the same selection from Settings
- **WHEN** 用户在首页或项目内打开管理全局加载，在筛选后取消某项并选另一项
- **THEN** 原加载选择在保存前不变；保存后全局库按实际成功结果更新，其他项目只失去对取消加载项的新使用能力，旧分配仍可查看、解除或恢复
- **AND** 从另一入口或重启后重新打开可看到同样的已加载状态；未加载候选仍可搜索和重新勾选

### Requirement: Browse sources and assign roles directly from Skills

Skills 页 SHALL 按 `skills-first-run-v1` 的 A 版在同一列表展示 PiDone 自管和已加载全局外部条目，支持搜索、按来源和作用域筛选及手动刷新。来源为 PiDone、Claude、Codex、Shared (.agents)、Universal；标出全局或项目，可查看实际目录。首页 SHALL 仅提供全局库和全局加载管理，不显示项目分配。在项目打开时 SHALL 同时显示本项目发现项及该项目保留的不可用分配、明确当前项目，并提供 Main、TaskLead、Worker 三列直接勾选，窄屏改为每条下方的具名选项。列表和详情 MUST NOT 将外部内容作为可编辑或可删除资源。

#### Scenario: Review a discovered item without a project
- **WHEN** 在没有项目或模型配置时加载了一条同时来自 Claude 和 Shared 的外部 Skill，之后在首页进入 Skills、筛选 Claude 并查看它
- **THEN** 该条目只出现一次，两种来源和全局范围可辨，可按需查看主说明及支持文件，未出现角色选择或外部写操作
- **AND** 切到 Shared 筛选也能找到该条目，浏览不改变任何项目配置

#### Scenario: Compare assignments and inspect a source
- **WHEN** 用户在项目内直接勾选某行的 Worker，再点击名称核对目录、说明和文件
- **THEN** 勾选不打开预览，查看不改变分配；返回列表保留筛选、位置及合理焦点，Agent 页读取相同已保存结果
- **AND** 360px 下角色名与选项一一对应，键盘可达，页面不横溢

#### Scenario: Confirm a change even if filtering hides the previous source
- **WHEN** 在 Skills 或 Agent 入口为已选同名项的角色勾选另一份，即使原项被筛选隐藏
- **THEN** 明确列出项目、角色、新旧来源及路径，确认后才切换；取消或 Escape 不改选择，失败或冲突明确反馈，不展示虚假成功

#### Scenario: Refresh while a source is missing
- **WHEN** 刷新后已分配的外部目录不可用，或用户已取消全局加载该项
- **THEN** 项目内标明不可用，不显示旧内容冒充当前文件，可取消旧引用但不可新增分配，其他条目仍能查看和配置
- **AND** 源目录恢复且符合当前加载选择后可刷新确认，仍存在的分配恢复有效

## MODIFIED Requirements

### Requirement: Model settings use the selected refined B1 dialog

首页和项目的设置 SHALL 共享紧凑的居中弹窗外观、标题栏和关闭控件，受可用视口限制；切换范围或分类时标题栏、关闭按钮、导航区域及窗体边界保持稳定。桌面为左侧分类、右侧内容区，模型页的模型库及添加或编辑区域旁统一呈现默认、Main、TaskLead、Worker 四行分配。分类 SHALL 仅显示图标、名称与选中高亮，MUST NOT 显示“编辑中”“未配置”等状态标签。模型页 SHALL 说明共享范围，通知页 SHALL 明确偏好在浏览器和访问地址的范围，回收站 SHALL 明确只属于当前项目。

连接详情 SHALL 集中在模型库，分配区不重复地址和模型编辑入口。显式覆盖角色 SHALL 显示“单独指定”，恢复继承后移除此标记。添加和编辑 SHALL 提供接口类型、API 地址、API Key、模型 ID、可选的上下文窗口及测试、保存、适用的取消操作，不增加其他高级选项或模型能力开关。编辑期间保存模型 SHALL 是唯一主操作。切换分类、范围或首次引导面板 SHALL 保留未保存模型表单、临时 Key 和测试状态；关闭所属弹窗丢弃未保存模型草稿。通知页 SHALL 仅呈现通知相关内容，用户通过「模型」分类返回原表单。普通保存模型成功后 SHALL 返回模型库并留在设置，允许继续配置通知，由用户自行发送后续消息；首页手动进入设置保存首个默认模型保持既有关闭行为，首次引导内保存则返回 Skills 并保留待选项。非编辑状态 SHALL 可用关闭按钮结束设置，角色选择提交后以服务端确认结果为准。

窄屏模型内容 SHALL 为可滚动单列，长名称和地址不侵入相邻区域或撑宽页面。表单标签、测试反馈及 Escape 关闭 SHALL 可访问；关闭控件仅显示图标并提供本地化说明及可访问名称，关闭后焦点返回可用入口。原型的方案切换工具、示例数据及模拟测试 MUST NOT 成为正式界面内容。

#### Scenario: Configure one default model first
- **WHEN** 用户首次打开设置或引导的模型面板并保存默认模型
- **THEN** 只需填写原四项模型信息，上下文窗口预选自动，三个角色自动继承，无需逐角色操作
- **AND** 保存前没有与保存竞争的完成主按钮
- **AND** 项目设置内保存后仍在设置中；首次引导内保存后仍可完成 Skills 选择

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
- **THEN** 通知页没有模型草稿状态或返回表单按钮，原四字段、窗口草稿、临时 Key 和模型测试状态在返回后保留
- **AND** 未保存草稿未进入模型库，分类导航只有图标、当前范围的分类名称及选中高亮

#### Scenario: Visit the recycle bin without losing a model draft
- **WHEN** 用户编辑模型时切换到项目设置的回收站，查看任务后返回全局模型
- **THEN** 原模型表单、临时 Key 和测试状态保留，回收站不要求先配置或保存模型

#### Scenario: Edit a connection window without changing its assignment
- **WHEN** 选择已有模型连接，修改其窗口并保存
- **THEN** 返回模型库，该行显示已保存的有效窗口和来源，默认和角色分配保持不变
- **AND** 取消对另一连接的窗口修改后，模型库仍显示原值

### Requirement: Project Skills and Agent settings have independent ownership

全局设置 SHALL 提供 Skills，项目设置 SHALL 提供 Agent，不因模型未配置而阻止查看或维护资源。Skills 页 SHALL 管理同一系统用户共享的 PiDone 自管目录库并展示已加载的只读外部资源、提供同一用户级加载管理；从项目打开时还展示本项目发现的外部资源，角色操作只读写当前项目的分配。Agent 页 SHALL 保留用户确认的 C 布局，平行呈现 Main、TaskLead、Worker，分别配置所选 Skills 与“角色指令”，AGENTS.md 作为辅助文件名。仅 TaskLead 栏 SHALL 在「角色指令」下方提供项目级「思考强度」。所有 Worker SHALL 共用 Worker 一列。正式界面 MUST NOT 包含 Package 管理、Worker 预设、方案切换、演示数据或原型调试控件。

#### Scenario: Manage a Skill without selecting a role
- **WHEN** 用户直接进入全局设置的 Skills 分类
- **THEN** 可以新建、导入及管理自管全局 Skill 目录，无需先选择项目或 Agent，操作不自动分配角色

#### Scenario: Inspect the three role configurations
- **WHEN** 用户进入当前项目的 Agent 分类
- **THEN** 能看到三套独立的 Skills 选择与角色指令入口，Worker 选择适用于同项目所有 Worker，项目通用指令可就近查看
- **AND** TaskLead 栏从上到下依次为 Skills、角色指令、思考强度

### Requirement: The Skill explorer keeps file actions in their owning directory

Skills 页 SHALL 从列表进入目录和当前文件内容，将根 SKILL.md 标为主说明、目录在各语言下显示真实名称。初次打开不展开目录、不自动打开文件。自管 Skill 和子目录行 SHALL 支持点击与键盘展开、收起；展开指示与子项可见性一致。用户可分别展开各级目录并主动打开所需文件。折叠 MUST NOT 切换文件或丢弃草稿；独立的新增和删除入口不得触发展开状态变化。自管新增文件入口 SHALL 位于对应 Skill 或子目录旁，在该位置就地输入名称；子目录入口 SHALL 自动确定目标目录。新建和导入整个 Skill SHALL 位于全局库层级，导入 SHALL 直接打开系统文件夹选择器。编辑和新增文件前 SHALL 清楚说明改动会影响共享安装的项目。内容区 SHALL 聚焦文件查看、自管编辑和保存，不在右上角提供脱离目录的新增文件动作。

#### Scenario: Add a reference from its folder
- **WHEN** 用户在参考资料目录旁点击新增并输入 notes.md
- **THEN** 文件在该目录下创建，输入在目录内完成，随后可以继续编辑同一新文件

#### Scenario: Import through folder selection
- **WHEN** 用户从全局库点击导入目录并在系统选择器中选定一个有效 Skill 文件夹
- **THEN** 完整目录进入全局库并可展开，不要求手填服务器路径，也不要求逐文件导入；页面就地确认成功，新条目保持收起，不弹出窗口、不自动分配角色，并保留原展开状态、当前文件及编辑草稿

#### Scenario: Import fails
- **WHEN** 导入被拒绝
- **THEN** Skills 页就地显示原因，不提示成功或新增条目

#### Scenario: Switch file drafts without mixing them
- **WHEN** 用户修改两个文件，在文件和设置分类之间切换
- **THEN** 草稿属于各自原文件，修改状态可辨认，保存只更新对应文件；失败保留输入并提供真实反馈

#### Scenario: Collapse a directory while editing
- **WHEN** 用户编辑子目录中的文件，再用指针或键盘收起并重新打开该目录
- **THEN** 子项按展开状态隐藏、恢复，原文件和未保存内容不变。

### Requirement: Agent Skill selection reuses the project library

角色 Skills 选择 SHALL 提供当前项目可见的自管和外部 Skill 的选择与按需只读查看，来源和范围可辨，与 Skills 页共用同一份角色分配，引用整个 Skill 目录，不在 Agent 页创建、导入、编辑或删除资源。选择窗口 SHALL 默认只显示选择列表，用户主动触发后在原窗口显示主说明与支持文件，不叠加预览窗口。宽屏列表与阅读区并排，窄屏在原窗口内切换；返回 SHALL 保留搜索、滚动位置和暂存勾选，并恢复触发入口焦点。窄屏阅读时 Esc SHALL 先返回列表，关闭选择窗口仍恢复原入口焦点。取消选择 SHALL 只解除该角色引用。角色指令 SHALL 可单独编辑、保存或清空，保存后仍属于该角色。普通资源维护 MUST NOT 创建 Task、触发模型调用或自动发送用户草稿。

#### Scenario: Unselect for Worker while retaining the resource
- **WHEN** 用户取消 Worker 对某个共享 Skill 的选择
- **THEN** 项目目录及其他角色的选择保留，后续 Worker 可用清单更新，系统不删除支持文件或发起任务

#### Scenario: Edit Main supplementary instructions
- **WHEN** 用户保存 Main 的角色指令
- **THEN** 后台保存其 AGENTS.md，TaskLead 与 Worker 的内容不变；保存失败时原文和编辑输入保留

#### Scenario: Inspect a Skill without changing selection
- **WHEN** 用户在桌面或 360px 窄屏打开技能文件，再返回列表
- **THEN** 只读内容在同一窗口显示，返回保持搜索、位置与勾选并回焦；读取失败时仍可返回，查看不改变角色分配

### Requirement: Resource deletion is contextual and explicit

仅 PiDone 自管 Skill、其支持文件和子目录 SHALL 在对象旁的操作菜单提供删除，主说明不提供单独删除。菜单 SHALL 对齐行尾触发项并随滚动定位，底部空间不足时可以向上展开，不受文件树或设置弹窗裁切。确认框 SHALL 说明具体对象、永久删除的全局范围，以及目标内已有的未保存修改；整项删除 SHALL 说明导入来源保留、各项目引用失效。从项目工作台进入全局库时，确认整项删除还 SHALL 列出当前项目中选择该 Skill 的角色（如有），并明确仅代表该项目；首页不获取角色数据或暗示没有引用。用户取消或 Escape SHALL 保持原数据，确认后以服务端最终事实更新，失败及结果未知不得当作完整成功或自动重发。

删除当前文件后 SHALL 回到仍存在的主说明，删除当前 Skill 后 SHALL 选中相邻项；删空后 SHALL 保留新建与导入入口。删除整项导致 Agent 原有预览失效时 SHALL 返回可用选择或概览，不显示另一项的内容冒充原目标。操作结束或取消后 SHALL 恢复合理键盘焦点。

#### Scenario: Review affected roles before deleting a shared Skill
- **WHEN** 当前项目 TaskLead 和 Worker 都选择了同一 Skill，用户在该项目工作台内的全局库触发删除整项
- **THEN** 确认框明确列出当前项目的这两个角色；取消不改变数据，成功后从库和所有项目的角色选择中移除该项

#### Scenario: Confirm global impact from the dashboard
- **WHEN** 用户在首页的全局库触发删除整项
- **THEN** 确认框说明各项目引用将失效，不显示项目角色列表或把未知引用描述成没有引用

#### Scenario: Remove the final Skill and continue managing the library
- **WHEN** 最后一个全局 Skill 被成功删除且无其他可见资源
- **THEN** 页面呈现真实空态，新建与导入仍可操作，Agent 选择页也能处理空库

#### Scenario: Open a menu near the bottom
- **WHEN** 用户在桌面或 360px 视口打开底部空间不足的行尾菜单
- **THEN** 菜单对齐其触发项，在可用空间展开且未被裁切。

### Requirement: Resource settings distinguish scope from migration warnings

Skills 与 Agent 设置 SHALL 使用相同的页头排版，标题居左，Skills 数量随标题且刷新居右，Agent 的项目指令入口居右，范围说明另起一行与标题对齐，分隔线位于整块页头下方。项目迁移警告 SHALL 在当前项目 Agent 页与日常说明分开呈现，保留原对象、路径和警告含义；全局 Skills 库不显示项目迁移警告。

#### Scenario: Read the resource scope in either language
- **WHEN** 用户在桌面或 360px 窄屏查看任一页（中文或英文）
- **THEN** 页头说明自然换行，无截断或横向溢出，数量清晰可见且项目指令入口可用
- **AND** Skills 说明外部只读及所在入口的共享或项目选择范围，自管操作就近说明新增和编辑影响使用该 Skill 的项目、新建或导入不自动分配；Agent 说明 Skills 选择与角色指令仅在当前项目生效且按角色配置

#### Scenario: Read a migration warning with a long path
- **WHEN** 旧项目产生迁移警告
- **THEN** 当前项目的 Agent 页单独显示完整警告，长路径可以换行，角色内容和原有操作仍可达；全局页及其他项目不显示该项目的警告
