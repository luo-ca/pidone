# Spec Delta

## MODIFIED Requirements

### Requirement: The Skill explorer keeps file actions in their owning directory

Skills 页初次打开 SHALL 只显示清单。激活 Skill 名称 SHALL 在同一设置窗口的文件视图打开该 Skill，并在可用时默认阅读根 `SKILL.md`（主说明）。文件视图 SHALL 展示所选 Skill 的目录，子目录显示真实名称、可点击或用键盘展开／收起；折叠和独立增删入口 MUST NOT 意外切换文件、改变展开状态或丢弃草稿。自管新增文件 SHALL 从所属 Skill 根目录或子目录就地输入名称；内容区 SHALL 只承担文件查看、适用的编辑和保存。导入 SHALL 直接使用系统文件夹选择器。新增和编辑前 SHALL 显示共享影响。

#### Scenario: Open a file and return without losing list context
- **WHEN** 用户在桌面或窄屏筛选并滚动 Skills 列表，激活某项名称，再查看支持文件
- **THEN** 在原设置窗口内先读主说明，之后只显示该项选中的文件；不打开第二个阅读弹窗，不改变角色分配
- **AND** 返回按钮或 Esc 先回清单，恢复搜索、来源和范围筛选、列表位置及入口焦点；入口消失时焦点落到可用的列表控件。下拉、菜单或确认框打开时优先退出该层

#### Scenario: Recover from a file read failure
- **WHEN** 打开的目录或文件无法读取，或 Skill 已不可用
- **THEN** 显示真实状态，不将旧文件当成可用内容；读取失败可重试，始终可返回原列表

#### Scenario: Add a reference from its folder
- **WHEN** 用户在参考资料目录旁点击新增并输入 notes.md
- **THEN** 文件在该目录下创建，输入在目录内完成，随后可以继续编辑同一新文件

#### Scenario: Import through folder selection
- **WHEN** 用户从统一清单的工具栏点击导入目录并在系统选择器中选定一个有效 Skill 文件夹
- **THEN** 完整目录进入全局库，不要求手填服务器路径，也不要求逐文件导入；页面就地确认成功，不自动打开该项或分配角色，已有筛选、目录状态和草稿保留；等待导入期间若已打开另一文件，完成反馈不切换当前文件

#### Scenario: Import fails
- **WHEN** 导入被拒绝
- **THEN** Skills 页就地显示原因，不提示成功或新增条目

#### Scenario: Switch file drafts without mixing them
- **WHEN** 用户修改两个文件，在文件、列表和设置分类之间切换
- **THEN** 草稿属于各自原文件，修改状态可辨认，保存只更新对应文件；失败保留输入并提供真实反馈

#### Scenario: Collapse a directory while editing
- **WHEN** 用户编辑子目录中的文件，再用指针或键盘收起并重新打开该目录
- **THEN** 子项按展开状态隐藏、恢复，原文件和未保存内容不变

### Requirement: Resource settings distinguish scope from migration warnings

Skills 与 Agent 的页头 SHALL 保留左对齐标题及另起一行的范围说明。Skills 数量靠近标题；刷新、管理全局加载、导入目录、新建 SHALL 集中在清单工具栏。Skills 工具栏和文件视图的操作 SHALL 使用纯图标按钮，具有双语可访问名称、悬停及键盘焦点提示、可见焦点与足够热区。Agent 的项目指令入口仍居右；项目迁移警告 SHALL 在当前项目 Agent 页单独显示，保留原对象、路径和警告含义；Skills 页不显示项目迁移警告。

#### Scenario: Read the resource scope in either language
- **WHEN** 用户在桌面或 360px 窄屏查看任一页（中文或英文）
- **THEN** 页头说明自然换行，无截断或横向溢出，Skills 数量清晰可见且 Agent 的项目指令入口可用
- **AND** Skills 明确当前项目勾选与全局共享维护的不同影响，说明外部只读；自管操作就近说明新增和编辑影响使用该 Skill 的项目、新建或导入不自动分配；Agent 说明 Skills 选择与角色指令仅在当前项目生效且按角色配置

#### Scenario: Identify a toolbar action with a keyboard
- **WHEN** 用户用键盘聚焦 Skills 清单的全局加载、导入或新建图标，或聚焦文件视图的返回、编辑、保存等图标
- **THEN** 焦点和提示可辨，操作有对应语言的可访问名称，不在图标旁并排显示按钮文字

#### Scenario: Read a migration warning with a long path
- **WHEN** 旧项目产生迁移警告
- **THEN** 当前项目的 Agent 页单独显示完整警告，长路径可以换行，角色内容和原有操作仍可达；全局页及其他项目不显示该项目的警告

### Requirement: Browse sources and assign roles directly from Skills

Skills 页 SHALL 以单一清单展示 PiDone 自管及已加载的全局外部项，默认占满内容区，不保留空白预览区。清单 SHALL 支持搜索、来源筛选、适用时的范围筛选和手动刷新；标出 PiDone、Claude、Codex、Shared (.agents)、Universal 等实际来源和全局／项目范围，完整路径按需可查。首页仅显示全局库与全局维护；项目入口 SHALL 另外展示本项目发现项和保留的不可用分配，指明当前项目，提供 Main、TaskLead、Worker 直接勾选，窄屏用每条下方的具名选项。外部内容只读。

#### Scenario: Review a discovered item without a project
- **WHEN** 在没有项目或模型配置时加载了一条同时来自 Claude 和 Shared 的外部 Skill，之后在首页进入 Skills、筛选 Claude 并查看它
- **THEN** 该条目只出现一次，两种来源和全局范围可辨，可按需查看主说明及支持文件，未出现项目数据、角色选择或外部写操作
- **AND** 切到 Shared 筛选也能找到该条目，浏览不改变任何项目配置

#### Scenario: Compare assignments and inspect a source
- **WHEN** 用户在项目内直接勾选某行的 Worker，再点击名称核对目录、说明和文件
- **THEN** 勾选不打开文件视图，查看与编辑不改变分配；返回列表保留筛选、位置及合理焦点，Agent 页读取相同已保存结果
- **AND** 360px 和 390px 下角色名与选项一一对应，键盘可达，页面不横溢

#### Scenario: Confirm a change even if filtering hides the previous source
- **WHEN** 在 Skills 或 Agent 入口为已选同名项的角色勾选另一份，即使原项被筛选隐藏
- **THEN** 明确列出项目、角色、新旧来源及路径，确认后才切换；取消或 Escape 不改选择，失败或冲突明确反馈，不展示虚假成功

#### Scenario: Refresh while a source is missing
- **WHEN** 刷新后已分配的外部目录不可用，或用户已取消全局加载该项
- **THEN** 项目内标明不可用，不显示旧内容冒充当前文件，可取消旧引用但不可新增分配，其他条目仍能查看和配置
- **AND** 源目录恢复且符合当前加载选择后可刷新确认，仍存在的分配恢复有效
