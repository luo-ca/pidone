# Spec Delta

## MODIFIED Requirements

### Requirement: Task monitoring opens only from the final task detail entry

TaskDetails SHALL 仅在共用任务详情顶部累计运行时长旁提供一个「运行详情」入口，任务页、团队页和各自阅读态均可用，不在日志栏重复或另设主页签。初次进入、重开详情或切换任务时 SHALL 默认关闭，明确触发后才加载和显示当前任务的现有 Dialog。入口外 MUST NOT 常驻用量或资料摘要；查看 MUST NOT 创建会话或触发工程执行。

#### Scenario: Open the unchanged board and existing task detail
- **WHEN** 用户从看板或演进打开详情，在任务与团队页之间切换或阅读正文
- **THEN** 主页不新增用量展示，顶部唯一入口无需滚到日志末尾或返回列表；未点入口前不显示或预取其数据
- **AND** 时长为「尚未开始」或「未记录」时同样可用，保留时长本身的含义和显示

#### Scenario: Inspect another task or reopen the detail
- **WHEN** 用户关闭监视器和详情，随后打开同一或另一个 Task
- **THEN** 监视器保持关闭，明确触发后只查询并展示当前 Task，不遗留另一任务的数据或窗口阅读状态

### Requirement: Task attachments are the primary entry for adopted prototypes

工作台 SHALL 在引用原型的新 Task 提案详情或目标变更确认卡中展示选定方案、版本及试用入口。确认后以任务页「资料」为主入口，保留标题、版本、目录路径、更新时间及适用的预览和导出。打开后默认在同一任务阅读区试用效果，可切换只读源码；刷新和导出作为次操作，沿用既有规则。讨论 Card SHALL 保留同一目录的轻量预览及前往已关联 Task 的入口。没有原型时 MUST NOT 增加原型占位区、必填项或跳过操作。

提案详情和 Task 资料中的原型行 SHALL 作为一个原生按钮，标题、版本、图标均属于同一点击区域，支持键盘激活、完整名称及可辨的 hover、selected、focus；同一阅读区只标记当前原型。提案详情保留末端预览图标，Task 原型行与 OpenSpec Change 行使用相同的资料入口布局。

#### Scenario: Confirm a different alternative from the default
- **WHEN** 用户比较 A/B 后指定 B，Main 提出含 B 的新 Task 或目标变更
- **THEN** 用户能在相应详情或确认卡打开 B 并一次确认执行；随后从 Task 的资料区或原 Card 的 B 入口可操作同一份文件，从 Card 可打开该 Task
- **AND** 只讨论或拒绝目标时仍可使用原 Card，且没有指向虚构 Task 的入口

#### Scenario: Ordinary task has no prototype controls
- **WHEN** 用户打开未引用原型的提案详情、目标变更确认卡或 Task 详情
- **THEN** 工件及普通附件按对应入口显示，没有空原型区、附加问题或执行前置动作
- **AND** 同一会话已展开时，视口外的历史原型卡只显示名称；进入可视区或主动预览才请求其资源

#### Scenario: Open or switch the prototype from anywhere on its row
- **WHEN** 用户在提案原型列表或任务资料中点击原型名称、版本或图标，或用键盘激活该行
- **THEN** 同一阅读区打开该引用的渲染效果，长名称在行内保持可读；宽屏可直接切换另一原型，窄屏可返回来源再选择
- **AND** 不另开窗口、触发任务管理或改变已确认材料；退出恢复来源滚动及焦点

### Requirement: Task detail actions belong to the selected task

Task 详情 SHALL 在标题右侧提供进入现有 TaskLead Chat 的入口；仅在有已确认原型时在任务页提供其名称、版本以及原有预览和导出。两页签及运行详情入口使用纯文字；详情操作采用纯文字或纯图标，不在同一按钮混搭（原型与 OpenSpec Change 资料整行入口、原型阅读工具栏的模式切换除外），保留中英双语、可访问名称、图标悬停和焦点提示、可见焦点及足够热区。原运行详情 Dialog 的控件和内容不变。

任务目标 SHALL 在摘要下方提供「查看全文」文字入口。任务资料 SHALL 以左侧类型图标、对齐的名称和右侧统一箭头构成整行按钮。团队日志 SHALL 保留整行阅读入口，将箭头置于时间旁，并在阅读区头部紧凑排列返回、标题与前后导航，保留当前筛选上下文。

#### Scenario: Inspect or act on the selected task
- **WHEN** 用户检查 Task、预览其附件、进入对话、打开运行详情或关闭详情
- **THEN** 入口始终使用当前 Task，不复制会话消息；没有原型时不显示空原型区
- **AND** 保留已删除任务限制、任务管理行为以及关闭回到发起控件的行为

#### Scenario: Open and return from either material
- **WHEN** 用户点击原型或 Change 行的图标、文字、行内空白或箭头，或聚焦后按 Enter 或空格
- **THEN** 对应资料在同一任务内打开，两类行的悬停、聚焦、选中反馈一致，只有当前资料标为选中；宽屏来源与阅读区并排，可直接切换
- **AND** 窄屏只显示当前阅读层；返回或 Escape 逐层退出，目录打开时先返回正文，退出阅读时恢复资料滚动位置及触发行焦点

#### Scenario: Read the full goal and a filtered record
- **WHEN** 用户从摘要下方查看全文并返回，或在团队筛选成员后打开某条日志并切换相邻记录
- **THEN** 目标全文沿用原阅读区并可回到文字入口，原标题旁不再有重复的眼睛按钮；日志导航限于当前筛选，返回保留筛选和阅读位置
- **AND** 中英文桌面与 360px、390px 窄屏下，长标题不遮挡入口，操作不重叠或撑宽页面
