# Spec Delta

## MODIFIED Requirements

### Requirement: Chat session picker copies the session ID from each row

Chat 会话列表的 Main 和 Task 每行 SHALL 提供独立的纯图标复制按钮，支持鼠标、触屏和键盘，提供本地化可访问名称和可见键盘焦点。普通会话行（含当前行）的操作 SHALL 默认隐藏且不占位。悬停或键盘聚焦时，Main 在时间位置只显示 `⋯`，激活后才显示竖排四行工具条；Task 仍直接显示横排复制和改名。触屏点时间直接显示该行适用操作。列表同时最多展开一行，MUST NOT 因设备支持触屏或会话处于选中状态而常显。点标题仍直接进入会话。复制 SHALL 仅写入该行完整 `S-…`，不切换会话、不关闭列表，不改变分类、搜索、滚动位置或草稿。列表上方 MUST NOT 显示复制相关提示；成功 SHALL 仅在对应复制按钮短暂显示勾并非视觉播报；失败 SHALL 在列表下方提供本地化提示，并允许用同一按钮重试。

#### Scenario: Reveal only the hovered or keyboard-focused action
- **GIVEN** 桌面普通浏览，当前行和其他行均未悬停或键盘聚焦
- **WHEN** 用户悬停当前或其他会话行，或用键盘聚焦该行及其操作
- **THEN** 仅目标行用纯图标替换时间；Main 只露出 `⋯`，Task 直接露出复制与铅笔，焦点可见，行内移动不收起
- **AND** 未激活工具条时，悬停和键盘焦点都离开后时间恢复，按钮不占标题宽度，选中本身不保持操作可见

#### Scenario: Keep the action directly available on touch
- **WHEN** 在触屏设备点按一条 Main 或 Task 会话的行尾时间
- **THEN** Main 一次点按直接打开该行竖排工具条，不必再点 `⋯`；Task 直接出现行内两项。点时间本身不触发任何图标动作或切换会话
- **AND** 点另一行时间只展开新行；点空白或触屏滚动恢复时间并收起图标；点标题直接进入聊天

#### Scenario: Switch between mouse, touch and keyboard
- **WHEN** 在带触屏的电脑打开列表，并交替使用鼠标、触摸和键盘操作不同行
- **THEN** 初始没有任何行显示操作，后续始终至多一行显示，触摸后的模拟悬停不会留下旧行操作；焦点保持可见，不会误切换或误删

#### Scenario: Copy the exact ID of a Main or Task conversation
- **WHEN** 用户对当前或未选中的 Main 工具条或 Task 行使用复制按钮，且剪贴板写入成功
- **THEN** 剪贴板内容恰为该行完整的会话 ID，不含任务 ID、名称或链接
- **AND** 对应复制按钮短暂显示勾并播报成功，原对话、草稿、分类、搜索和滚动位置不变，列表保持打开

#### Scenario: Retry when clipboard writing fails
- **WHEN** 用户激活复制按钮，但剪贴板不可用或写入被拒绝
- **THEN** 列表下方提示复制失败并可重试，不显示成功勾，也不切换会话或关闭列表
- **AND** 用户可用同一按钮再次尝试复制

#### Scenario: Keep the compact row usable
- **WHEN** 用户在独立 Chat、320px 并排 Chat 或窄屏浏览含长标题的普通列表或搜索结果，悬停、展开或收起 Main 行的操作
- **THEN** 标题可用宽度、行高、侧栏宽度和相邻行位置不变；当前勾和回复标记不挤动入口，标题仍单行省略且全名和时间可查
- **AND** Task 行仍直接横排两个等大图标；列表上方不显示复制提示，无横向溢出，行的打开区域沿用既有行为，隐藏按钮不拦截选择

#### Scenario: Open a vertical toolbar at the Main timestamp
- **WHEN** 用户点击 Main 行尾 `⋯` 或用 Enter、空格激活该入口
- **THEN** 该行旁浮出一列四行，自上而下为复制会话 ID、重命名、自动命名、删除，删除前用细线分隔。每项仅显示一个图标，入口及操作有独立热区、简中与英文可访问名称、悬停及键盘焦点提示和可见焦点，入口表达展开状态
- **AND** 优先沿时间列向下展开，列表首尾、窄栏或视口高度不足时向上或侧边避让，四项均可操作，提示不挡其他按钮；从入口移到浮层不丢失目标行或触发经过行的操作

#### Scenario: Leave the Main toolbar without leaving the list
- **WHEN** 用户以键盘打开工具条，在四项之间按上下键，随后按 Esc
- **THEN** 键盘进入首项并能按垂直顺序移动，Esc 仅收起工具条并回焦原行 `⋯`，不执行操作或关闭列表；Tab 和 Shift+Tab 可继续浏览，不落到已隐藏的按钮
- **AND** 再点同一入口、点空白或滚动列表可收起；开合不切换聊天，不改变查询、分类、已有滚动位置、草稿、引用、待发附件或在途回复，用户主动移焦或滚动不被撤销

### Requirement: Rename a conversation inline in the session picker

新旧 Main 会话 SHALL 在竖排工具条第二项提供独立铅笔按钮，Task 仍在行内复制旁提供该按钮。操作 SHALL 有中英文提示、可访问名称及可见焦点。编辑时收起工具条，头像保持原位，预填完整标题的输入框原位接替标题、时间与操作区域，保存与取消并入输入末端；正常切换不移动相邻行。Enter／✓ 保存，Escape／× 取消；组字期间不得误提交。改名 MUST NOT 选择行、关闭列表、清空查询、丢失草稿和待发附件或干扰回复。顶栏不提供改名入口。

#### Scenario: Rename a historical Task while talking to Main
- **WHEN** Main 正在回复，用户按任务 ID 找到一条历史 Task 会话，点铅笔改名并保存
- **THEN** 列表保持打开，查询、分类、当前 Main 和回复均不变，原行显示新名，仍可直接复制相同的会话 ID
- **AND** 打开该 Task 后顶栏显示新名和原任务短 ID，看板标题不变

#### Scenario: Cancel an edit by keyboard
- **WHEN** 用户从键盘进入编辑并修改文字，随后按 Escape
- **THEN** 只取消本次编辑，不保存、不退出列表，焦点返回 Main 的 `⋯` 或 Task 的铅笔；该行已不在筛选结果时回到搜索。无内部操作层时 Escape 仍可按原规则关闭列表

#### Scenario: Correct invalid input or handle a failed save
- **WHEN** 名称去除首尾空白后为空、超过 100 字符或保存请求失败
- **THEN** 不将无效或未保存的名称显示为已保存，提示原因并保留编辑内容供修正或取消

#### Scenario: Operate on a long name in narrow Chat
- **WHEN** 使用 320px 宽并排 Chat 或 360px 窄屏查看长会话名并进入或退出正常编辑
- **THEN** 浏览时名称单行省略、完整名称可查，时间与操作可用；编辑时输入、保存和取消互不遮挡，头像位置及相邻行几何不变，页面无横向溢出

### Requirement: Preview an on-demand Main session name before saving

当前项目中首条普通用户消息有可用正文的 Main 会话行 SHALL 在竖排工具条第三项提供「自动命名」纯图标；没有可用正文时说明不可用，Task 不提供该操作。一次操作请求一个候选，在对应行的操作处反馈生成中并防止重复请求。有效候选 SHALL 收起该行工具条并填入同一行内编辑框供修改；只在用户确认后保存。取消或生成失败 MUST NOT 改名；失败 SHALL 就地提示并可手动重试。迟到结果 MUST NOT 抢占其他行、已有编辑或已离开的列表。

#### Scenario: Try a new name for a manually named Main conversation
- **WHEN** 用户在历史 Main 的工具条点「自动命名」，收到候选，编辑后点 ✓ 或按 Enter
- **THEN** 确认前原名保持已保存，确认后列表、顶栏和搜索使用最终输入，刷新仍保留，当前会话、查询和排序不变
- **AND** 用 × 或 Escape 取消候选则保留已保存名称并回到原行 `⋯`（已不在结果时回到搜索）

#### Scenario: Preserve context when generation is unavailable or arrives late
- **WHEN** 生成失败，或结果在用户进入另一行的编辑、切换列表上下文或关闭列表之后返回
- **THEN** 不改任何已保存名称、不替换现有输入、不切换会话或抢焦点；仍在原行上下文的生成失败显示反馈并允许再次操作

### Requirement: Confirm permanent Main conversation deletion inline

普通会话列表 SHALL 仅在 Main 竖排工具条末项提供垃圾桶纯图标。激活后收起工具条，原行确认 SHALL 可识别目标及无法恢复的后果，仅 ✓ 提交一次，× 或 Escape 取消。控件 SHALL 有中英文名称、悬停和键盘提示、可见焦点及独立热区。保护或删除失败时 SHALL 说明原因，不误报成功。不提供会话回收站或撤销。

本次确认删除成功后，若列表仍打开且用户未主动移焦，列表 SHALL 按删除前的展示顺序，优先聚焦当前结果中下一条仍可见的会话标题，没有下一条时聚焦上一条；结果为空则聚焦列表本身。保留查询和列表浏览位置。恢复焦点 MUST NOT 激活标题、触发删除、自动聚焦搜索框或覆盖用户后续选择的焦点。

#### Scenario: Cancel without switching
- **WHEN** 对一条未选中的 Main 点垃圾桶，再按 × 或 Esc
- **THEN** 原行恢复，焦点回到其 `⋯` 而不重开工具条，原行已不在结果时才回到搜索；不请求删除，不切换聊天、不清空查询或退出列表

#### Scenario: Delete the selected Main
- **WHEN** 用户确认删除当前会话且服务端成功
- **THEN** 列表和搜索不再出现该行，按删除前未筛选的 Main 排序选下一条，没有下一条时选上一条；顶栏、正文、输入及刷新恢复指向同一幸存会话
- **AND** 仅移除被删会话的草稿、引用、待发附件和本地聊天状态，不转交给其他会话
- **AND** 即使接续的 Main 不匹配查询，列表焦点仍按当前结果恢复，不改变接续选择

#### Scenario: Delete another Main or encounter a restriction
- **WHEN** 正在其他 Main 或 Task 聊天时从搜索结果删除一条 Main，或目标已受保护而被拒绝
- **THEN** 保持当前聊天、草稿、附件、回复、布局及查询；成功只移除目标，拒绝则保留会话并说明具体原因，Task 行没有删除入口

#### Scenario: Continue from the next visible title
- **WHEN** 用户在普通列表或筛选结果中确认删除一条 Main，删除成功且下方还有会话，用户未移焦
- **THEN** 焦点在下一条仍可见的标题，不在其删除按钮或搜索框；直接打字不改变查询，按 Tab 进入该行 Main 的 `⋯` 或 Task 的复制按钮且键盘焦点可见

#### Scenario: Continue from the preceding title at the end
- **WHEN** 用户成功删除结果中最后一条 Main，其后没有会话且前面还有会话，用户未移焦
- **THEN** 焦点在上一条仍可见的标题，回焦本身不切换对话、不跳到列表开头；Tab 进入该行 Main 的 `⋯` 或 Task 的复制按钮

#### Scenario: Leave an empty search result navigable
- **WHEN** 用户成功删除唯一匹配的会话并且未移焦
- **THEN** 查询原样保留，焦点在空结果列表，直接打字不改变查询；按 Tab 到达空结果中的「清空搜索」

#### Scenario: Respect focus moved during deletion
- **WHEN** 用户确认删除后，在结果返回前主动把焦点移至其他控件或关闭列表
- **THEN** 删除完成时不抢回焦点、不重新打开列表；迟到的同一次删除反馈也不再移动焦点

### Requirement: 长会话列表重开时直接提供可操作的当前行

普通 Chat 通过顶栏会话名和箭头重新打开已有数据的会话列表时，列表 SHALL 直接显示当前分类和已定位、可操作的当前行。重开和首次展开一行操作 MUST NOT 等待所有会话的隐藏操作准备完毕，也不得以先显示空栏、延后定位或要求再次触发来代替响应改善。行尾操作按需出现或收起不得改变操作归属、有效反馈和焦点去向。

#### Scenario: 在长列表中回到较旧会话
- **GIVEN** 项目有 124 个 Main 和 100 个 Task 会话，当前会话有 15 条消息，在其所属分类中排在首屏之外
- **WHEN** 用户收起列表并点击顶栏会话入口重新展开
- **THEN** 列表首次显示时当前行已在视野内，选中标记、当前语言的时间和完整名称提示可用，用户可直接选择会话或操作该行
- **AND** 仅开合不切换收件人，不丢失草稿、引用或待发附件，不打断原有阅读与流式回复

#### Scenario: 重新打开后首次使用行尾操作
- **WHEN** 用户首次悬停、键盘聚焦普通会话行或在触屏上点行尾时间
- **THEN** 首次悬停或键盘聚焦即仅显示对应 Main 的 `⋯` 或 Task 的两个图标；Main 激活入口或触屏点时间一次即展开工具条，Task 点时间直接显示两项，未操作行不为操作预留空间；点时间不执行图标动作，不切换会话
- **AND** 键盘正反向移动时焦点可见、各适用操作可达；同一列表内收起再展开该行，复制反馈在原有效期内、命名生成状态在请求期间仍只属于原行，不能对该行重复发起在途命名

#### Scenario: 取消操作后继续从原按钮浏览
- **WHEN** 用户取消行内改名、自动命名候选编辑或删除确认，列表仍可交互且用户未主动移焦
- **THEN** 原会话仍在结果中时，Main 的 `⋯` 或 Task 的铅笔重新可见并获得焦点，不自动重开工具条；只有原会话离开结果才回到搜索框
- **AND** 不提交取消的操作，不改查询、当前会话或列表浏览位置；用户已转移焦点或关闭列表时，不再抢焦或重开列表
