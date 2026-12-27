# Spec Delta

## ADDED Requirements

### Requirement: Expand and restore materials in the same workbench

任务详情与 Chat「查看提案」中的 OpenSpec Change、原型及其只读源码 SHALL 可从普通阅读一键放大到整个工作台，再还原为当前空间适用的普通布局。大屏顶部 SHALL 只提供同一任务或同一提案实际具有的资料选择；选择新资料不退出大屏，还原仍读当前项。工具栏以单行为主，窄屏优先保留放大、还原或退出，次要操作按需查看。操作 SHALL 使用纯图标、简中及英文可访问名称、悬停与键盘焦点提示、可见焦点和足够热区；资料、章节、文件、方案、页签和比例值仍用可读文字表示。

#### Scenario: Move between a prototype and a change while expanded
- **WHEN** 用户从某任务或某提案的原型放大，切换到该来源的 OpenSpec 并选中一个文件，再还原
- **THEN** 大屏只为当前阅读、必要状态和工具留空间，不受普通抽屉、提案弹窗或并排 Chat 的宽度上限限制；还原后对应文件仍打开，来源选中项随之更新
- **AND** 有多个原型时能辨认并选择实际引用；没有原型或没有 Change 时不提供相应空入口，也不改读其他任务、归档或提案中的同名资料

#### Scenario: Unwind a temporary layer before leaving the reader
- **WHEN** 用户在放大的阅读区内展开菜单或临时文件目录，随后逐次按 Escape
- **THEN** 首次只关闭最上层菜单或临时目录并回焦；无临时层时下一次还原普通阅读并回焦当前放大入口，再按来源原有层次返回，不一次关闭父详情或切换会话
- **AND** 在原型画布内触发退出也不跳层；还原后保留原来源位置、提案团队和人工验收选择，不发起作答、发送、创建或变更请求

### Requirement: Scale reading content independently from screen space

工作台 SHALL 在任务、提案阅读区及 Chat 消息放大视图中，对原型渲染、只读源码、OpenSpec 内容分别提供 75%–150% 的局部缩放和一键恢复 100%。默认 100%，区域放大不替用户改变比例，缩放不改变外层工作台、工具栏或目录的大小。对同一在用原型，放大、还原、改变比例 MUST NOT 重置当前页面和未提交输入。

#### Scenario: Choose a scale without changing the surrounding workspace
- **WHEN** 用户在原型中进入子页面并输入未提交文字，放大、调整到 125% 后还原，再恢复 100%
- **THEN** 页面和输入仍在，渲染区按比例显示，缩放后的控制点仍可准确操作；还原区域不等于恢复 100%
- **AND** 放大源码或 Spec 不影响另两种内容的比例，达到上下限不能继续越界，不自动缩小内容来迁就窄屏

### Requirement: Navigate chapters and resume the current change file

任务工作区、交付归档和提案快照的只读阅读器 SHALL 可按目录切换文件，为有标题的 Markdown 提供当前文件的章节跳转，并可辨认实际来源、版本与只读状态。放大、还原、切换文件或资料再返回时 SHALL 保留同一来源和版本的文件选择及阅读位置，不能因重排跳回开头或串用另一文件的位置。

#### Scenario: Return to a passage in a long specification
- **WHEN** 用户在长规格中通过章节列表跳到一节，再切换文件、切到原型、返回 OpenSpec 并改变阅读区大小
- **THEN** 跳转定位到所选标题，返回曾读文件时仍能续读原段落；目录、正文和外层任务或聊天分别滚动，宽表格和代码只在内容内横滚
- **AND** 无标题、非 Markdown 或不可读文件不显示无效或残留的章节；不可用、版本过期和受限文件保留原有说明、适用的重试和退出路径

## MODIFIED Requirements

### Requirement: Proposal preview starts with the change's task checklist

Main Chat 的「查看提案」SHALL 在同会话的居中弹窗中打开只读提案快照。待确认与历史提案的普通阅读区 SHALL 填满弹窗内宽，不受来源 Chat 宽度限制。目录 SHALL 按相对路径展示该快照允许读取的完整文件范围，包括 `.openspec.yaml`、嵌套和附加文件；默认选择实际任务追踪文件（默认 schema 为 `tasks.md`）。普通阅读区空间足够时目录与正文并排，空间不足或主动放大时显示当前内容并可按需打开目录。原型入口仅显示已引用版本。目录、正文和原型 MUST 对应本提案版本。旧提案缺少完整快照时仅展示已保存且允许读取的文件，并说明范围。

Markdown SHALL 保留标题、段落、列表、表格、代码、链接和只读待办语义；文本和源码按原文展示，支持的图片只读显示。不支持、过大或读取失败的文件 SHALL 说明限制。长路径和宽内容不得撑宽阅读区；不得执行 Change 文件或解压归档。

提案及 Task Change 的文件选中 SHALL 以柔和灰蓝圆角底色和文字强调区分当前项，不使用硬左侧描边；悬停与焦点仍可辨，保留追踪文件标记。

#### Scenario: Read the exact checklist and navigate current change files
- **WHEN** 用户打开具有完整快照的提案或打开本任务的 Change
- **THEN** 默认读取实际任务追踪文件（不可用时明示），目录可切换规格、元数据、嵌套文件和附加文件；文件类型有对应只读显示或限制提示
- **AND** 不从项目文件浏览器或其他来源查文件，不以另写的改动或验收摘要替代工件正文

#### Scenario: Use the full dialog reading width in split Chat
- **WHEN** 用户在同一宽桌面视口下从独立 Chat 或左侧并排 Chat 打开待确认或历史提案，包括将并排 Chat 调至较窄宽度后再打开
- **THEN** 普通弹窗保持居中及既有尺寸上限，阅读区填满弹窗内宽且在两种 Chat 布局中等宽，文件目录与正文或选中的原型并排
- **AND** 未主动放大时只有弹窗内阅读区空间不足才改用逐层导航，不能因左侧 Chat 较窄而单独切换

#### Scenario: Read the Markdown hierarchy and task states
- **WHEN** 工件包含多层标题、`- [ ]` / `- [x]` 任务项和宽表格或长代码
- **THEN** 标题与正文层次清楚，两种状态不是裸 Markdown 标记，不可勾改且可由辅助技术辨识
- **AND** 长路径在阅读区内折行，宽表格和代码可在阅读区内横向滚动，正文可纵向读完

#### Scenario: Try the referenced prototype without issuing confirmation
- **WHEN** 提案明确引用某版原型，用户在同一弹窗试用其交互
- **THEN** 所选版本可操作，演示操作不产生评审回答、创建请求或工程执行
- **AND** 使用既有原型隔离与取件规则

#### Scenario: Return to the conversation on desktop or narrow screens
- **WHEN** 用户用键盘选取目录条目、打开工件，或在 360px 窄屏退出提案
- **THEN** 目录、预览和适用确认动作可达且不撑宽页面；目录浮层可先关闭并回焦
- **AND** 待确认时可点「返回聊天」，两态均可点关闭或按 Esc；回到发起会话并保留聊天草稿和待发附件，焦点回到对应入口或输入框

#### Scenario: Selection follows the current proposal reading object
- **WHEN** 用户在已读到某个工件位置的提案中打开或切换原型
- **THEN** 只有当前原型行标为选中，原文件选择及滚读位置仍被保留；文件和原型行均具备可辨认的悬停、选中及键盘焦点
- **AND** 在普通阅读中返回或按 Escape 恢复原文件及滚读位置，焦点回到触发原型行或窄屏可见目录入口；主动选择其他文件直接打开该文件

### Requirement: Chat previews can be tried before answering

Main Chat SHALL 保留既有说明图和新窗口入口。HTML 原型卡 SHALL 保留可操作画布；顶部仅提供标题、多方案时的文字切换和纯图标放大按钮。同排放不下时只让方案切换另起一行，控件不覆盖画布。放大后 SHALL 使用整个工作台，扩展工具仅在大屏提供。目录与历史单文件原型继续可用；加载、不可用和渲染失败 SHALL 有就近反馈及既有可用的刷新恢复。下方的关联问题 SHALL 复用已有内嵌提问交互，允许单选附文字或纯文字、显式确认后提交。回答后同一预览只出现一次，修订在原位置显示。

#### Scenario: Move from a real user request to trying a prototype
- **WHEN** 用户发送需求，Main 发布带两个方案的原型并发出关联问题
- **THEN** 用户可在独立或并排 Chat 中直接操作原型，例如打开日志、返回列表和切换 A/B
- **AND** 切换或试用不会预选问题答案、发送消息或代替下方的确认发送

#### Scenario: Select something other than the visible variant
- **WHEN** 用户正在试 B，在问题卡中却选 A，并补充“默认展示日志”后确认发送
- **THEN** Chat 显示一次用户提交的 A 与补充意见，原问题收为已回答，Main 的文字反馈可读
- **AND** 若 Main 修订，原卡显示采用 A 的新内容；若只需确认选择，也不会在回复下复制一份原型

#### Scenario: Enlarge an interactive preview without leaving Chat
- **WHEN** 用户放大正在试用的 HTML 原型
- **THEN** 同会话打开具有标题和键盘操作的全工作台 Dialog，不受旧 1040 × 720 上限限制，延续当前方案、页面及输入；放大、新窗口、关闭等图标有可访问名称和悬停及焦点提示
- **AND** Dialog 中切换的方案保留到 Chat；Esc 先收起临时工具再关闭并回焦到触发器，保留原消息位置和原有消息及问题草稿
- **AND** 从 Dialog 打开的真实新窗口保留该预览版本、当前方案及原型声明的有效视图标识，不交接未提交输入或聊天草稿

#### Scenario: Inspect the active directory variant only when expanded
- **WHEN** 用户放大目录原型，在多个方案间切换并查看源码、切换文件、刷新或从「更多」导出 ZIP
- **THEN** 每项操作只针对当前获准目录；大屏工具栏使用带中英文可访问名称、悬停和键盘提示的纯图标，完整路径、可用更新时间和导出收在「更多」。关闭后回到原卡的可操作预览，卡头不增加源码和导出控件
- **AND** 历史单文件原型仍能试用、放大、缩放并在新窗口打开，不显示不存在的目录、文件选择或 ZIP 能力；说明图沿用原行为

### Requirement: Task details reflow to available space

看板和演进 SHALL 使用同一 Task 详情。「任务 / 团队 / 验收」页签在通常详情布局中常驻，支持指针、方向键、Home 和 End。三个页签默认宽度 SHALL 为 520 CSS px，不超过视口，使用 A v2 的共用紧凑头部。打开目标全文、Change、原型或日志正文后，普通阅读抽屉可扩至 1120 CSS px，不超过视口；空间足够时来源与阅读区并排，空间不足时显示当前内容且能返回来源，文件目录按需打开。主动放大 Change 或原型阅读区时可临时覆盖普通详情。布局按实际可用空间适配，不按设备或缩放标签判断、不靠缩小字号。

#### Scenario: Switch ordinary tabs without moving the header
- **WHEN** 同一任务、内容和可用空间不变，用户在未展开阅读或对话的三个页签之间切换
- **THEN** 抽屉宽度、标题与右侧操作、页签位置及正文区域起点保持一致，验收不再单独加宽或隐藏阶段、暂停原因等任务信息
- **AND** 标题下第一行是完整可选的 Task ID、复制入口及标签，第二行是状态、阶段、累计时长和运行详情；不展示独立 Change Name 行，不为缺失项留空栏，不以多余分隔线隔开各行
- **AND** 长标题、长 ID、多标签或窄屏允许自然换行，不截断标识或遮挡操作；暂停原因、回收站状态及操作反馈按实际情况保留

#### Scenario: Open a task or change available space
- **WHEN** 用户新打开或切换 Task，或通过浏览器放大、调整窗口、并排 Chat 改变空间
- **THEN** 从待审核卡或审核提醒进入对应验收页，其他普通新开或切换默认进入任务页；仅尺寸变化不切换 Task、当前页签或所读内容，标题及退出入口仍可操作

#### Scenario: Return to the execution log tab
- **WHEN** 用户从团队切到任务再返回，或反向切换后回任务页
- **THEN** 不重新打开详情；保留任务阅读选择和位置、团队成员条位置、筛选、单条阅读选择及阅读位置；首次进入团队仍一键显示最近日志
- **AND** 仅当前页签的展开状态影响宽度；返回已展开的阅读页仍按阅读布局显示

#### Scenario: Return one step from a reader
- **WHEN** 用户通过返回或 Escape 退出任务中的目标、Change、原型或日志正文
- **THEN** 返回来源时恢复默认宽度，保留原页签、相关文件选择及阅读位置，恢复触发入口焦点；临时目录打开时先返回正文，大屏先还原普通阅读
- **AND** 不关闭整个任务或切换对话

### Requirement: Task detail actions belong to the selected task

三个页签 SHALL 在标题右侧提供本任务的 TaskLead 对话入口；任务和团队跳转原会话，验收在详情内开关原对话。仅在有已确认原型时在任务页提供其名称、版本以及原有预览和导出。三个页签使用纯文字，头部操作、资料阅读工具操作及任务级运行详情入口使用纯图标；详情操作采用纯文字或纯图标，不在同一按钮混搭（Worker 成员主体、原型与 OpenSpec Change 资料整行入口除外），保留中英双语、可访问名称、图标悬停和焦点提示、可见焦点及足够热区。原运行详情 Dialog 保留任务级控件与内容，包括「使用的资料」中的记忆来源、索引、采集状态与 Skills，允许 Worker 主体作为独立的执行阅读入口，漏斗按钮与主体分开。

任务目标 SHALL 在摘要下方提供「查看全文」文字入口。任务资料 SHALL 以左侧类型图标、对齐的名称和右侧统一箭头构成整行按钮。团队日志 SHALL 保留整行阅读入口，将箭头置于时间旁，并在阅读区头部紧凑排列返回、标题与前后导航，保留当前筛选上下文。

对话、移入回收站、关闭 SHALL 按下述场景与整个标题垂直居中。

#### Scenario: Align the title actions across shared detail views
- **WHEN** 用户从看板或任务演进打开任务详情，在简中或英文的桌面与 360px、390px 窄屏下查看短标题或多行标题
- **THEN** 可用操作依次为对话、移入回收站、关闭，使用等距、等大、同热区的纯图标，常态同色且透明无框；三者中心在同一水平线上并与标题块纵向中心对齐；长标题只在左列换行，按钮不换行、不挤压，页面不横溢
- **AND** 悬停或键盘聚焦时有相应提示，键盘焦点可见，仅移入回收站操作在这两种状态下用警示色区分，移出并失焦后恢复常态
- **AND** 验收页也保留顶部对话入口；已删除任务不显示移入回收站入口，对话入口如显示则禁用；管理操作在途时仍防止重复提交

#### Scenario: Inspect or act on the selected task
- **WHEN** 用户检查 Task、预览其附件、进入对话、打开运行详情或关闭详情
- **THEN** 入口始终使用当前 Task，不复制会话消息；没有原型时不显示空原型区
- **AND** 保留已删除任务限制、任务管理行为以及关闭回到发起控件的行为

#### Scenario: Open and return from either material
- **WHEN** 用户点击未选中原型或 Change 行的图标、文字、行内空白或箭头，或聚焦后按 Enter 或空格
- **THEN** 对应资料在同一任务内打开，两类行的悬停、聚焦、选中反馈一致，只有当前资料标为选中；宽屏来源与阅读区并排，可直接切换
- **AND** 来源可见时不再显示阅读区的返回左箭头，再次激活任务中当前资料行只收起阅读区并回焦该行
- **AND** 窄屏只显示当前阅读层并提供可见的返回入口；返回或 Escape 逐层退出，临时目录打开时先返回正文，退出阅读时恢复资料滚动位置及触发行焦点

#### Scenario: Read the full goal and a filtered record
- **WHEN** 用户从摘要下方查看全文并返回，或在团队筛选成员后打开某条日志并切换相邻记录
- **THEN** 目标全文沿用原阅读区并可回到文字入口，原标题旁不再有重复的眼睛按钮；日志导航限于当前筛选，返回保留筛选和阅读位置
- **AND** 中英文桌面与 360px、390px 窄屏下，长标题不遮挡入口，操作不重叠或撑宽页面

#### Scenario: Inspect task memory independently of Skills
- **WHEN** 用户通过团队页唯一的任务级运行详情入口打开「使用的资料」
- **THEN** 本 Task 的自动加载正文和主动读取快照标出来源，索引单列且无法展开为当时正文，已有快照仍可阅读
- **AND** 记忆与 Skills 分别处理加载和失败，可单独重试，不在打开运行详情前预取，不因刷新重置展开或日志阅读位置

### Requirement: Referenced prototype readers fill the available reading area

待确认与历史提案详情、Task Details 的原型阅读区 SHALL 采用「并排查阅，按需放大」：普通宽屏保留来源左栏，来源可见时不重复显示返回左箭头、原型标题或版本行，窄屏逐层阅读。渲染效果和只读源码使用纯图标切换，刷新为次操作，「更多」提供完整引用路径、可用更新时间和 ZIP 导出，名称及版本可查。正常画布及源码 SHALL 填满扣除必要头部、状态及操作区后的剩余空间，不限制在固定 220px；内容独立滚动，除用户主动调节显示比例外不缩放，不修改原型。保留既有预览校验、失败反馈与确认边界。

#### Scenario: Try a prototype in the available desktop reading area
- **WHEN** 用户在空间充足的待确认提案、历史提案或任务详情中打开可用原型
- **THEN** 普通阅读时文件或资料左栏仍可用，右侧实际交互画布占据剩余空间，标题不重复，版本、可用更新时间和完整路径可查，预览/源码模式与刷新、导出均可辨认和操作
- **AND** 历史提案始终保留顶部只读状态且无操作底栏；当前提案在普通阅读及还原后继续显示创建说明入口、返回聊天和唯一创建主操作；原型内试用不会提交确认

#### Scenario: Reflow and inspect actual source without losing the reader
- **WHEN** 用户调整窗口或并排 Chat 的可用宽度，或在窄屏使用渲染/只读源码切换、选择源文件
- **THEN** 布局仍按实际空间逐层或并排阅读，画布随阅读区尺寸改变，源码可以独立横纵滚动，长标题/路径及工具栏不撑宽页面、不遮挡核心操作
- **AND** 尺寸变化不切换引用；放大与还原保持模式和所选源文件，退出遵循临时目录、大屏、原型阅读区、父详情逐层返回与焦点恢复规则

#### Scenario: Preserve visible feedback and the referenced version
- **WHEN** 原型加载中、文件不可用、提案版本不匹配、渲染失败或导出失败
- **THEN** 就近显示对应既有反馈及适用的手动刷新/恢复入口，不能读或导出的引用仍不可操作；不把错误状态显示为可用原型
- **AND** 真实只读源码、ZIP 导出、刷新所引用目录及隔离规则保持不变；没有原型时不挂载额外画布或发起原型读取
