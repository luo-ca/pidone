# Spec Delta

## MODIFIED Requirements

### Requirement: Worker Team keeps member information readable

团队页 SHALL 直接显示同一任务的真实 TaskLead、Worker 执行记录及人数，保留历史成员。成员条 SHALL 依次显示 TaskLead、状态为 `running` 的 Worker、其他 Worker（`completed`、`paused`、`failed`），同组内沿用原执行记录顺序。每条执行 SHALL 在限高列表中只占一行，显示像素头像、名称、已记录档位、状态图标和文字、详情箭头，宽度允许且有记录时显示执行时长。行内 MUST NOT 常驻大块卡片底色、目标、活动、模型、资源指标、进度条、缺失字段占位或复制按钮。完整名称、状态和有记录的最近活动 SHALL 可通过悬停或聚焦辨认。成员主体用于查看详情，独立漏斗仅切换日志筛选。成员列表与日志独立纵向滚动；查看成员 MUST NOT 新开页面或扩大详情宽度。

#### Scenario: A long model name is displayed with the worker's level
- **WHEN** 历史执行记录包含长模型标识或长成员名，用户查看团队成员行
- **THEN** 模型标识不占行内空间，名称缩略不挡住状态及真实档位，悬停或聚焦可读完整名称；模型信息仍可从已有执行明细读取
- **AND** `off` 如实显示，没有档位不占位；窄屏先让出时长空间，身份、图文状态和操作仍可辨认和使用

#### Scenario: Select a member by execution identity
- **WHEN** 用户通过独立漏斗或原下拉选择某位成员（包括同名成员）
- **THEN** 选中以执行 ID 为准，仅显示该执行日志，再点漏斗或选全部可取消，不打开详情
- **AND** 选择成员后可从日志工具复制该成员 ID，不在每行常驻复制控件

#### Scenario: Discover the independent filter without shifting the row
- **WHEN** 桌面用户悬停成员行、用键盘移入该行或移到其漏斗按钮
- **THEN** 漏斗从默认收起变为可见，不挤动名称和状态；已筛选行的漏斗以及触屏环境下各行的漏斗始终可见
- **AND** 漏斗与翻页等工具按钮只用图标，有可访问名称、悬停和聚焦提示、可见焦点和独立可操作的热区，漏斗可辨认是否选中

#### Scenario: A large team is inspected alongside the running log
- **WHEN** 成员超出列表可见高度，或用户在日志筛选器选择条外的成员
- **THEN** 可以纵向滚动、翻页并查看总人数；显式选择会定位对应行，已完成或暂停的执行仍可查
- **AND** 成员换组和更新不挤出日志区；不溢出时不显示多余翻页控件，无成员时不影响 Runtime 日志与运行详情访问
- **AND** 对于 42 条执行记录，桌面抽屉及 360px 窄屏都能同时扫读多行并看到日志，成员行不折行，容器无横向溢出

#### Scenario: A member receives a live update while the team is displayed
- **WHEN** 当前团队页收到能确认归属的真实新公开活动或执行状态更新
- **THEN** 只有对应的可见成员行提供轻跳反馈；普通公开活动或不改变排序分组的更新不重排、不移动成员条或日志阅读位置；减少动态模式不播放反馈动画
- **AND** 首次打开、重开及切回团队不重播历史；未知身份或 Runtime 不使成员行跳动

#### Scenario: Inspect active and historical members
- **WHEN** 用户打开含 TaskLead、执行和非活跃 Worker 的团队页，包括执行中 Worker 晚于历史 Worker 创建的情况
- **THEN** 按规定的三组顺序显示全部成员，无论最近一次输出时间如何；尚未结束的模型等待仍按真实 `running` 状态显示，不能因长时间无输出判定为不活跃
- **AND** 各组内部沿用原顺序；没有活跃 Worker 时直接显示负责人和历史成员，不增加空组占位

#### Scenario: Membership or execution status changes during review
- **WHEN** 团队通过现有实时更新接收新成员或 Worker 在执行与非活跃状态间变化
- **THEN** 成员条立即采用最新分组次序，不需要刷新；留在首组的用户看到新的首组排列，正查看历史的用户不被自动拉回首组，阅读锚点及总人数正确
- **AND** 成员选中、可用焦点仍对应同一执行 ID；日志筛选、列表与当前正文阅读上下文不因重排而改变，显式选择条外成员仍可定位
- **AND** 此排序仅作用于成员条，不改变筛选下拉顺序、看板成员、其他执行列表或日志顺序

### Requirement: Compare Worker objectives and health without reading logs

用户从团队成员行进入的单次执行详情 SHALL 按需展示该执行的功能名、公开分工与交付目标、当前活动、最近活动、执行时长、当前上下文占用与窗口、百分比、压力、成功压缩次数及生命周期缓存命中率，不要求用户翻查日志。压力按未舍入比例分为小于 60%、60% 至不足 85%、85% 及以上三档，不单靠颜色表达。未知数值用 —，不得以累计消耗替代上下文。未开工分工及原因与成员分开。看板、头像提示、团队、运行详情、监视器、日志、已有分工关系及报告中可确认的成员引用 SHALL 与该执行同名，不重写历史正文。

#### Scenario: Check pressure before and after compaction
- **WHEN** 同一执行依次观测到 59%、60%、85%，随后成功压缩但尚未回传新快照
- **THEN** 执行详情依次呈现三档，压缩后计数增加且未知占用不保留旧压力；不影响其他同名成员
- **AND** 可靠记录的零次压缩、0% 缓存命中率与未记录数据明确区分；部分上下文字段缺失时不抹去已知的窗口容量

#### Scenario: Read long text and old executions
- **WHEN** 用户在 520px 抽屉、360px 窄屏或并排布局查看团队及执行详情
- **THEN** 简中和英文、浅色和深色均可辨认，完整长文可用键盘查看；历史缺字段、加载中、无记录、读取失败和断线分别表达，不伪造活动或数值
- **AND** 未开工分工及其原因仍单列，不作为成员执行或虚构的详情入口

#### Scenario: Open one execution without filtering
- **WHEN** 用户点击、点按或用 Enter、空格激活 TaskLead 或 Worker 成员行主体，包括已筛选另一条同名执行的情况
- **THEN** 在原「运行详情 → 执行与交付」按执行 ID 定位该次执行，按记录完整可读公开分工及约束、模型、指标明细、公开日志、工具、重试、错误及真实结果，不改变团队日志筛选
- **AND** 关闭或按 Escape 只退出弹窗，焦点返回原行，成员位置、日志筛选和阅读位置保留；随后从任务顶部进入仍默认打开「Token 用量」
