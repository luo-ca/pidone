# TODO 1.2 控件着色面与提示盘点

静态基线为 `77b22ea`，下述 CSS 和 TSX 均可用 `git show 77b22ea:<路径>` 核对；相对路径均从仓库根目录起。当前工作树有并发迁移，不能把这里的基线现状当作当前实现或验收结果。浏览器基线见 `evidence/` 与基线工作项；候选的时序、可访问性和几何仍需实测。**候选**表示需要按新契约核对／迁移，不代表已修复；已有一致实现应复用而不是重复覆盖。

## 共用入口与区域

| 区域／真实入口 | 实际着色面及基线差异 | 候选与保留边界 |
|---|---|---|
| 共用控件 | `src/web/components/ui.tsx` 的 `Button`、`DialogCloseButton`；`src/web/styles.css` 的 `.btn`、`.select-control`、`.dialog-close`；主题在 `src/web/theme.css`。各区还有自写按钮和伪元素，不能只改 `.btn`。 | 共用 7px 令牌及悬停参数从公共入口复用；焦点、按下、禁用及危险状态要独立核查。原生 select 的浏览器菜单不当作自绘菜单。 |
| 项目首页／切换／目录 | `project-manager.tsx` 的首页操作按钮、`.project-switcher`、目录按钮与菜单；`project-manager.css` 的 `.project-switcher:hover`、`.project-directory-entries > button:hover`、`.project-context-menu [data-highlighted]` 为着色面；切换器已有 `--aw-radius-md`，目录与首页操作仍需逐项核对。 | 候选：目录行、菜单项、首页图标及切换器时序。表格容器、当前项目标签、状态点和确认对话框轮廓不作为普通按钮统一；保留停止／移除确认及项目路径。 |
| 首次引导 | `first-run-setup.tsx` 的模型与 Skills 页签、完成和跳过操作，复用 `ui.tsx` 控件及 `model-settings.css` 的设置样式。 | 候选：实际按钮和页签与全局设置同类核对；引导步骤／完成结果是流程内容，不把整页面板当悬停面，也不改焦点返回。 |
| 左导航／品牌 | `workspace-header.tsx`，`workspace.css` `.workspace-rail-entry button` 已为 7px，悬停背景在按钮；`.project-header .brand-home::before` 是实际高亮面且为 5px。 | 候选：导航移入移出与提示、品牌伪元素圆角及过渡；`[aria-current=page]::before` 为选中指示条，不是控件背景。 |
| 独立／并排 Chat 和会话 | `chat.tsx`、`session-row-interaction.tsx`；`styles.css` 的 `.session-row-open`、`.session-row-action`、`.session-row[data-expanded]`／`.selected` 及 `workspace.css` 的 `.docked-chat .session-trigger:hover`。基线实测触发器 6px、行操作 5px；操作显隐与行交互由专门状态管理。 | 候选：触发器、行的实际背景、操作按钮及按需显隐分别迁移；保留单行展开、标题进入、触屏点时间展开和长按详情，勿使隐藏按钮拦截或改变标题可用宽度。头像不是普通控件面。 |
| 消息／提案 | `message-center.tsx` 与 `workspace.css` `.message-entry` 为 5px，悬停／聚焦背景分别与未读态联动；`proposal-review.tsx`／`proposal-review.css` `.proposal-prototype-button:hover`、`.proposal-policy-info`；`user-question.tsx` 与 `scope-review.tsx` 有原卡选择和审批。 | 候选：消息行、原卡工具与可交互选项表面；未读指示条不是按钮背景。保留原卡决定、提案材料、授权与错误，不把业务结果变成悬停提示。Markdown 内容和表格不视为产品控件。 |
| 看板／演进 | `workspace-header.tsx` 搜索和筛选、`main.tsx` 看板卡；`workspace.css` `.workbench .task-card:hover` 主要改变边框，卡片已用 `--aw-radius-md`；`evolution.tsx` 与 `styles.css` `.evolution-task:hover`、`[data-active=true]` 分别有背景和状态。 | 核对真实可点击卡面及搜索工具，已有 7px 不重复改；保留卡片状态、标签、进度、演进取景及画布结构，卡片边框反馈不强行改成背景。 |
| 任务详情／资料 | `main.tsx` 的 `TaskDetails`，`styles.css` `.task-material-row button:hover`、`.task-material-button:hover`、`.task-monitor-trigger`；`workspace.css` `.drawer-heading` 中 `.task-header-chat`、`.sheet-close` 与危险 `.task-delete-trigger`。 | 候选：工具图标和资料行的真实着色面及提示；删除使用危险色，保留确认、资料阅读层与关闭回焦，不改抽屉容器和内容文本。 |
| 团队／日志 | `task-team.tsx`／`task-team.css`：`.task-team-arrows button`、`.task-team-icon` 和 `.task-team-reader-back` 基线 6px；成员高亮在 `.task-team-member-row`；日志视觉背景是 `.task-team-log-open::before`，基线 9px、180ms `cubic-bezier(.22,1,.36,1)`，不是按钮本身。 | 候选：工具、行及日志伪元素各自核对，按需漏斗仍保留焦点及触屏可达；选中状态、成员阅读、筛选和日志滚动语义不能合并。头像、状态和当前日志细线是结构例外。 |
| 验收 | `delivery-review.tsx`／`delivery-review.css` 的 `.dr-icon`、`.dr-image-button`、`.dr-file-title`；`.dr-tooltip` 有独立显隐，版本、反馈与运行区域各有语义。 | 核对图标真实热区、背景及提示；保留版本绑定、批准／退改文字与历史阅读，`.dr-record`、比较区和录制内容是容器／媒体，不作按钮覆盖。 |
| 项目文件 | `project-files.tsx`／`project-files.css` `.project-files-row:hover` 在行本身着色，基线 5px；`.project-files-back` 有自绘返回提示。 | 候选：目录／搜索结果行及返回工具；搜索框、代码预览及第三方编辑器内容不是普通操作行。保留路径、读取状态和窄屏返回。 |
| 记忆库 | `memory.tsx`／`memory.css` `.memory-results button` 基线 5px，悬停背景在按钮；`.memory-tool-slot` 包含按钮及 `.memory-tip`。 | 候选：结果行和工具提示；保留草稿／删除保护、角色范围与阅读内容；代码编辑区边框不是控件悬停面。 |
| 全局／项目设置 | `model-settings.tsx`／`model-settings.css`：`.settings-nav > button`、`.settings-scope-control button` 基线 5px，`.model-icon-action` 使用 `--aw-radius-md`，`.model-list-options [role=option]` 使用主题圆角；`agent-resources.css` `.ar-thinking-menu [data-radix-collection-item]` 为 5px、`.ar-context-menu [role=menuitem]` 为 3px。 | 候选：设置分类、范围切换、下拉及资源菜单的实际高亮面；选中、危险菜单项和禁用必须清晰。设置对话框、开关轨道及滑块、草稿点和状态标签有结构依据，不统一成普通按钮。 |
| 回收站 | `trash-settings.tsx` 与 `model-settings.css` `.trash-title:hover > span` 是文字颜色和下划线反馈；`IdentityCopy` 及恢复／永久删除操作使用共享控件。 | 核对各操作按钮而非将整条记录当成着色按钮；标题文字链接保留语义，永久删除确认、复制结果与恢复状态均保留。 |

## 提示与业务反馈分类

| 类型 | 可核对入口 | 处置边界 |
|---|---|---|
| 普通自绘操作提示 | `workspace.css` `.workspace-rail-tip`、`.brand-home-tip` 和任务头 `[data-tooltip]::after`；`project-manager.css` `[data-tooltip]::after` 与 `project-manager.tsx` 的 `project-switcher-tip`；`styles.css` `.tool-hint`；`memory.css` `.memory-tip`；`project-files.css` `.project-files-back-tip`；`delivery-review.css` `.dr-tooltip`；`model-settings.css` 的 `[data-tooltip]::after`；`agent-resources.css` `.ar-skill-icon::after`；`team-member.tsx` 的 `useTeamRosterHint` 配合 `task-team.tsx` 的 `data-team-hint`。 | 多条独立显隐／计时路径是迁移候选：指针同一目标 450ms 后渐显、换目标重计时，键盘焦点即时；关闭／激活取消旧提示。基线多处 `:hover` 直接显示，不代表符合新时序。保留各处定位、避让和名称，避免重复提示。 |
| Chat 专属提示与触控详情 | `chat.tsx` 的 `.tool-hint`、`SessionRowAction` 的 `data-tip`；`session-row-interaction.tsx` 的 `hoverTimer`、触屏长按 `touchTip`；`styles.css` 的头像 `[title]:hover` 与头部提示互斥规则。 | 复用操作提示意图但保留平台快捷键信息和头像身份互斥；长按详情不是普通鼠标提示计时，不能误删触控路径。 |
| 浏览器原生 title | `project-manager.tsx` 项目路径／切换器 `title`，`chat.tsx` 会话名、时间、附件和部分操作 `title`，`task-team.tsx` 返回及上一条／下一条 `title`，`ui.tsx` 默认关闭按钮 `title`。 | 由浏览器决定时序，不承诺 450ms。核对同一操作是否与自绘提示重复；截断内容和身份信息有独立用途，不能一律移除。 |
| 业务反馈，不是悬停提示 | `identity-copy.tsx` 的复制结果，`toast.tsx` 的结果通知，`chat.tsx` 的 `.session-row-feedback`／错误，`delivery-review.tsx` 的版本决定和反馈，`user-question.tsx`／`proposal-review.tsx` 的原卡状态。 | 保持结果、失败、草稿、审批和必要播报原语义，不套 450ms 延迟或将其作为悬停文案清除。 |

基线测量与本表是两种不同证据：前者记录代表入口的实际浏览器样式和位置，后者只定位源码；未实测区域和新代码必须在隔离夹具中复测，特别是实际伪元素、进出中间帧、快速划过、触控与减少动态效果。


## 控件样式处置（当前候选，非全区验收）

- 共用 Button、左导航、品牌伪元素、Chat 触发器与会话行、消息行、任务资料与头部工具、演进任务、团队成员与日志、文件行、记忆结果、设置分类、项目切换及目录、提案材料接入主题圆角或背景进出规则；团队日志实际伪元素采用 7px 与透明度进出。设置及资源菜单项修正圆角；项目菜单原已是 7px。
- 团队漏斗只在细指针渐显，焦点与粗指针保留即时可达；会话动作仅在 `data-action-modality="mouse"` 渐显，非展开行不占用标题宽度，也不拦截命中。
- 保留看板卡的边框反馈、消息未读条、团队日志选中细线、头像／状态点／标签、面板及 select 原生菜单；不改业务选择和结构。首次引导复用设置及公共按钮，回收站复用公共按钮与原文字链接。
- 项目菜单、资源思考模式及危险菜单增加主题进出时长、键盘焦点即时和减少动态规则；资源思考触发器、阅读缩放选项和设置触发器修正为主题圆角。项目切换器与目录已由 workspace 共用规则覆盖；模型列表选项的 active 由键盘与指针共用，不盲目给它加过渡。阅读缩放面板保留选中态。
- 验收 `.dr-icon` 使用共享 Button（包括背景过渡），`.dr-tooltip` 接入共享意图；图片按钮是媒体轮廓，标题是文字链接，版本与决定保留必要文字。项目菜单及资源设置的思考模式／危险 Radix 菜单均实测指针高亮会同时匹配 `:focus-visible`；只在实际受影响的弹层区分输入。键盘即时、65ms 指针色处于起止之间、移入／移出为 180／140ms，Escape、危险色、确认及回焦保持原行为。资源菜单测试与 360px Skills 键盘菜单回归 2/2 通过。
- 定向浏览器覆盖项目目录行实际背景中间帧、7px、移入 180ms／移出 140ms、键盘焦点即时及减少动态。根目录原生禁用「上一级」在悬停和按下时底面不变。
- Chat 候选项、活动折叠按钮及 PiDone 的预览选项/图标/刷新按钮仍有 5／6px 底面，已接入主题 7px 和背景过渡；保留提醒色、键盘选项、阅读布局、原型媒体轮廓及 iframe 内容。Chromium 在候选菜单键盘滚动、英文 390px 预览保留草稿和新窗口两项用例中复验。
- 同场景预跑发现真实设置关闭按钮仍为 5px，且提示首个有效帧全显；改用主题 7px 和 180／140ms，并修正共享伪元素显隐规则的优先级。Node 24.20.0 隔离 Chromium 复验：65ms 背景透明度 0.69，450ms 门槛后提示中间透明度 0.609、渐显 160ms；键盘与减少动态时 0s。

## 提示遮挡复测

停留截图发现并排导航提示虽然透明度为 1，却在 Chat 面板后；390px 设置的关闭提示覆盖了相邻分类。仅将工作台导航层置于 Chat 之上、全局页头和弹层之下；窄屏关闭提示移至分类下方，保留裁剪和滚动。隔离 Chromium 复验提示实际绘制在 Chat 上方且不拦截命中；390×500 的提示完整可见，不与分类相交。中英对照采样与对应回归通过，见正式交付中的停留截图和原始帧。

## 跨输入提示收口复测

技能图标保留 data-tip 与原禁用选择器并接入共享意图；普通 DOM／伪元素提示仅指针显示态渐显，隐藏即时。定位和团队提示复用共享 160ms 关键帧。Node 24.20.0，独立快照 Chromium：品牌四场景、并排 Chat 控件、双语 Chat 头像互斥及缩放布局 8/8 通过；跨输入、Escape、减少动态及普通提示 3/3 通过。旧品牌几何误将提示节点计入内容，旧 Chat 假定悬停目标不替换键盘提示；对应断言按新契约更新，业务与焦点断言保留。随后在资源设置复验 360px 键盘菜单和两类 Radix 菜单时序；另用 Chromium 定向运行双语消息已读提示（桌面／窄屏）、只读会话记忆、窄屏文件返回、回收站复制／恢复／删除确认和草稿，共 9/9 通过。其他浏览器未覆盖。

## 候选前检查记录

Node 24.20.0、pnpm 10.29.2、Chromium 158.0.8127.18，使用隔离回环数据。`pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts tests/hover-intent.test.ts tests/task-elapsed-presentation.test.ts`（18/18）、`pnpm build`、`openspec validate unify-control-hover-8225c1 --type change --strict --no-interactive` 与 `git diff --check` 通过。运行 `pnpm test:e2e` 的柔和悬停、会话、品牌、项目切换与布局 34/34；区域行为空间 26/27，唯一失败是既有团队测试假定非悬停状态仍为 180ms，改为实际进入／退出状态分开断言，原有几何、选择、键盘、读回及复制覆盖保留，定向复验 1/1；回复活动既有回归 2/2。构建出现原有 zod 注释清理和大 chunk 警告，未改变依赖或打包策略。隔离候选和合入版分别构建，并以其受管检查记录、运行实例和按版本生成的原始截图／逐帧结果为准。
