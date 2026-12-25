# Spec Delta

## MODIFIED Requirements

### Requirement: Cached task details open promptly with large logs

用户激活任务卡后，详情 SHALL 直接显示缓存的真实任务内容、任务头及可操作关闭入口，不等待后台查询。首次进入团队前，打开详情 MUST NOT 预先布局未查看的团队日志列表。显式进入团队页 SHALL 一次看到最新匹配日志，不以折叠、占位或隐藏最新内容达标。使用同机生产构建、1440×1000、正常 CPU、预取 500 条含长输出的公开日志；连续五次从进入团队到最新日志、任务头和关闭入口共同可见的绘制机会，中位数 SHALL 不超过 100ms，不计无缓存时的网络等待。

#### Scenario: Open a cached task with a large log
- **WHEN** 看板已取得约定夹具的 500 条公开日志，用户连续五轮从打开详情进入团队页
- **THEN** 每轮初始展示真实目标和进度；测得团队页最新记录与任务头、关闭入口共同可见的中位数不超过 100ms

#### Scenario: A background refresh is slower than the cached view
- **WHEN** 用户打开已有缓存的任务，后台刷新尚未返回
- **THEN** 详情和团队页直接展示同一任务的缓存真实内容，真实刷新按原路径更新，不切换任务或清空已知日志

#### Scenario: The requested task has no cached data
- **WHEN** 用户打开尚未取得数据的任务
- **THEN** 保留原加载和错误反馈，取得数据后显示所选任务；不用其他任务填充，也不将网络等待计入暖缓存指标

#### Scenario: First team visit and return within one detail
- **WHEN** 打开已缓存的普通任务，首次切到团队前该任务又收到一条可见的公开日志
- **THEN** 初始任务页显示所选任务的标题、目标、进度及可用关闭入口，不提前布局团队日志；首次进入团队即可看到更新后的最新日志
- **AND** 在团队筛选成员并上翻阅读后切到任务页再返回，同一详情保持筛选和阅读位置，实时更新仍按既有跟随与回看规则处理

### Requirement: Tag surfaces preserve readable names and stable colors

卡片 SHALL 默认显示最多两个标签及表示其余数量的 `+N`，用户可展开其余标签并收起；没有标签时 SHALL 不显示空标签行。因标签命中的任务 SHALL 至少让一个匹配标签在结果卡片上可见，即使此前位于折叠部分。同一任务的既有详情 SHALL 展示完整标签列表；候选目标和目标变更摘要 SHALL 就近展示所提议的标签，旧摘要缺少标签仍可读取。标签 SHALL 按完整名称自动获得稳定配色，大小写等规范化变体使用相同颜色，刷新和正常重启后颜色保持；识别 SHALL 依靠可读名称而不只依靠颜色。长名称在紧凑卡片中可截断，但完整名称 SHALL 通过悬停说明、可访问名称及详情保留，360px 窄屏下不得撑宽页面。看板卡片标签行的非控件区域，包括按钮间隙和行尾空白，SHALL 与卡片普通区域一样单击打开同一任务；标签、展开／收起及复制按钮 MUST NOT 同时打开详情。

#### Scenario: Inspect several tags without opening the task
- **WHEN** 卡片有五个标签，用户点击 `+3`
- **THEN** 可以在该卡片内查看其余标签并收起，点击展开不会打开任务详情
- **AND** 点击卡片的普通区域仍打开原有任务详情，其完整标签与卡片来自同一任务记录

#### Scenario: Reopen a tag with a long name
- **WHEN** 长标签在卡片中截断，用户读取其完整提示或打开详情，并在刷新后再次查看
- **THEN** 完整名称仍可读，同名配色稳定，卡片和窄屏页面没有横向溢出

#### Scenario: Review proposed tags before execution
- **WHEN** Main 发布带标签的新目标或目标变更摘要，用户尚未确认执行
- **THEN** 摘要显示对应标签供用户核对，展示本身不创建 Task 或修改已有 Task 的标签

#### Scenario: Read an untagged task or legacy proposal
- **WHEN** Task 没有标签，或历史目标摘要未保存标签
- **THEN** 原内容继续可读，没有多余空行、虚构标签或阻断操作

#### Scenario: Open from space between or after tag controls
- **WHEN** 用户在桌面或窄屏看板单击标签按钮之间的空隙或标签行右侧留白
- **THEN** 一次操作打开与激活该卡标题相同的任务和默认页签，已完成卡进入任务页，待审核卡进入对应版本的验收页，不触发筛选、折叠或复制
- **AND** 键盘仍可激活原任务入口；关闭详情后，原入口仍可用时焦点回到该入口

#### Scenario: Independent card controls remain independent
- **WHEN** 用户点击或用键盘激活标签、展开／收起或复制 ID 按钮
- **THEN** 只执行所选控件对应的筛选、展开／收起或复制操作，不打开任务或验收页
