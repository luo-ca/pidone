# 交叉复核记录

按 [改前清单](inventory.md) 的 ID 对照 [实施前裁决](decisions.md)。下列文件名省略 `src/web/components/` 和 `tests/browser/`；“保留”指核对原职责而非重写。分工定向复测基于 `8ef6486` 加当时的工作树，各自为隔离副本，不等同整合结果或合入后正式复验。

## 已复核的改动

| 清单 | 实施结果与例外 | 复核入口 |
|---|---|---|
| C01–04 | 看板、详情、回收站、按成员筛选的团队日志用 `IdentityCopy`；会话行与其共用 `useIdentityCopy`、按钮和局部状态，但反馈保留在列表。生产中仅 `identity-copy.tsx` 写剪贴板；原值、在途和最后一次回执分别核对，行折叠不会重新播报，其他对象不冒领。仅成功勾约 2 秒，拒绝和缺失留在原处。浏览器已接受的写入本身无法撤销。 | `task-identifiers`、`trash`、`task-team`、`chat-session-copy`：实读 Chromium 原值；延迟、乱序和异常用受控写入，另查键盘、触控、真实并排、滚动和点击不穿透。 |
| F01–02、W10 | `model-configuration` 以确认的列表、默认和角色选择反馈普通写入；项目内首存仍能看见结果，首页关闭、引导返回、仅变更 Key 等不可见结果才给一次短确认。连接测试与保存独立，保存出错或冲突不会删除同一输入的测试结果，重测不清写入错误。读取或分配冲突在原处重读、等待及回焦；删除阻塞、编辑取消、放弃草稿和只写不读密钥的边界不变。 | `model-settings`、`global-model-settings`、`model-list`、`first-run-skills`、`interaction-toast`：独立 409、503、慢回执、改输入使旧测试失效、仅测不写、未测可保存及 390px 焦点、双语名和提示。 |
| F03 | `TaskLeadThinking` 移除成功镜像、文案和样式；读取或保存失败、项目共用、新调用边界、受限／不可用仍在。Main 回复中的限制与 Task 活动采用档位不变。 | `tasklead-thinking`：中英文 1280/360px 请求挂起到确认控件矩形、聚焦、连按、后端值及失败、受限和不可用。 |
| F04–05 | 自管文件预览、清单及已选角色表达结果，不重复确认。筛选外新增、全局加载数、关闭后不可见的角色指令或具体工具授权另有反馈。`InstructionEditor` 按最后确认版本和新输入判断，旧成功不覆盖新草稿或后续失败；首次引导 Skills 迟到时保留模型面板及焦点，仅报实际新增数，正常流程仍显示原完成页。 | `agent-resources`、`first-run-skills`、`skills-unified-list`、`external-skills`、`mcp-role-team`：真实版本冲突、受控慢写及拒绝、返回焦点和原数据读回，保留权限和项目指令只读边界。 |
| F06、W12 | `mcp-settings` 在原列表更新启停与确认值，去掉占位成功行；导入看实际返回数，无法从筛选结果确认的新对象例外。`mcp-split` 保留搜索和窄屏返回，`mcp-role-settings` 保留确切权限、生效说明、变更核对和冲突重读。测试取消与失败不等于授权。 | `mcp-settings`、`mcp-role-team`：首次读取失败恢复、启用前后几何、过滤、授权、测试取消、真实导入数；仅本机受控服务。 |
| F07、R03、W05 | 详情和回收站共用 `useTaskTrashAction`、`beginTaskRequest`，请求按任务互斥；经核对的回执才发一次具名短提示，移入可从项目设置恢复。可逆移入不新增确认，永久操作核对目标及保留内容。首读失败不报空／零，重试与刷新不冒充写入，未知结果可核对，行消失时接续邻项，不抢后来焦点。 | `trash`：17 项定向浏览器回归。首次失败／空／缓存重读、慢恢复、永久确认及取消、丢弃真实删除回执后查 404、未重发和未报成功。 |
| F08–09、W08 | 唯一普通提示入口 `useToast`；视觉层与单一活动播报点分离，默认约 3.2 秒，同一结果身份去重，独立结果替换旧计时。`task-execution-team` 去除本地 6 秒浮层，关闭后只报已提交组；未提交组、方案撤销、个人库与冲突仍在原处。 | `interaction-toast`、`task-execution-team`、`mcp-role-team`：连发、弹层进退、输入与确认区、读回、草稿及回焦。播报验证为 DOM 语义和变更次数，不等同人工听测。 |
| F10、W11 | `agent-resources` 按已提交范围更新树、文件、角色引用及草稿；可关闭的 `.ar-cleanup-warning` 与重读错误独立，整项删空、缺详情、超时和后续保存仍可见。创建与编辑防重，慢写后保留新输入，取消不写。 | `agent-resources`：整项、目录和文件在隔离服务器实际删除，拦截已成功回执中清理字段模拟失败；无回执只重读，不重提。没有制造真实磁盘清理故障。 |
| R01–02、W09 | 失效会话在 Chat 内，验收目标在项目区报告指定版本。核对当前项目、任务及真实版本，不代选新版。`message-center` 仍在源消息或铃铛处报告问题，标读不代表处理；`delivery-review` 仍按版本绑定阅读、决定、退改及已受理状态，不能用通用成功替代。 | `split-persistence`、`message-center`、`delivery-review`：慢目标被后选项盖过、会话兜底与草稿、同一真实任务已有两版时请求 v999、返回指定版和合并后验证失败。交付用例操作的是隔离服务内的合成任务，非本变更的批准。 |
| R04、W01、U02 | 首页和弹窗 `project-manager` 共用已有列表与操作。首次失败不冒充空库，后台失败保留行与筛选；新增组字保护，启停防重，取消或移除后接续可用入口。保留路径身份、另开页、当前附件保护与具名影响确认。 | `project-home-flow`、`project-switcher`、`multi-project`：实际隔离项目启停、移除和目录浏览，受控轮询失败、迟到读取、重试、菜单与回焦。弹窗 `project-switcher-tip` 与首页 CSS 提示按宿主区分；`branding`、`split-persistence` 核对独立首页和布局入口。 |
| R05 | `workspace-header` 保留统计、Worker 和查询层次，搜索框独占清词；独立标签移除、清除全部和窄屏收起作用不同。组字不误清，清词回到输入或展开键。保留演进取景、已完成归档和历史不可用时的真实任务。 | `workbench` compact header、task tags；`completed-board`、`active-workers`、`evolution` 的历史失败、后台刷新和详情复用。 |
| R06 | 保留 `project-files` 按路径／已提交查询分桶、过期中止和搜索候选可用性判定。原文件只读，忽略标志不是权限变更，窄屏返回具体来源。 | `project-navigation` 的 delayed selection、stale responses、缓存失败禁止打开、窄屏结果和返回。 |
| R07、W13、U05 | `memory` 以请求归属和中止保护后选条目、角色与新草稿；同屏只留一份自动发送与范围说明。编辑器仍区分脏值、确认值和未确认结果。写入拒绝与通信不明分开，后者保留原稿，核对按钮只重读列表，读失败仍禁止重提。保留原生具名删除与放弃确认，`memory-records` 的历史只读快照不是当前条目。 | `memory` 和 `branding`：隔离服务器真实增改删，对回执模拟丢失、无效正文、503；核对 GET、写入次数、迟到选择、焦点、窄屏、原始快照及离页保护。 |
| R08、R10 | 保留 `logs-settings` 的手动刷新滚尾（规格明确要求）、下载诊断、`about-settings` 的真实版本及外链。`export-settings` 仅在工作台已有快照时可见；匹配与已选数职责不同，提交使用当时的选择，失败就地可读。 | `logs-settings`、`settings-scope-journey`、`task-export`。未新增下载成功提醒或无快照的假设入口。 |
| R09 | `model-usage` 首次失败独立，刷新不卸载数据、展开项和触发按钮；图标反映等待，失败可再读，保留计量边界。 | `model-usage`：慢刷新、重复触发、错误恢复、长标识和双语宽窄。 |
| U01 | `chat` 顶栏将原换行的键盘说明和并排特例替换为同一份浮动提示。保留完整名称、平台快捷键、响应状态和头像的真实身份；指针命中头像时隐藏顶栏浮签，移开后键盘焦点仍在。相邻工具不再同时出提示。 | `chat-new-main`、`chat-sessions-v3`、`interaction-layout`，在独立、320px 实际并排、360px、原生缩放检查提示显隐、热区和消息锚点。浏览器原生提示不在 DOM 内，验证命中头像及其 `title`，同时检查页内浮签隐藏。 |
| W02 | `chat` 停止按会话、暂停按任务防重，接受不冒充完成。暂停仅在仍属于原操作时返回来源 Main，保留手动切换、输入和附件。 | `chat-new-main`、`workbench`、`z-chat`：受控拒绝后用本机测试服务真实重试，核对停止单位、输入、阅读锚点与并排返回。 |
| W03–04 | 保留列表内的改名、人工确认自动建议、新建与当前会话选择，输入法不触发提交，原行永久删除仍需确认，等快照后接续相邻项，不抢后来焦点。 | `chat-new-main`、`chat-session-rename`、`chat-session-suggestion`、`chat-session-delete`、`chat-session-actions-v5`。 |
| W06–07 | 原卡保留问题、提案与目标确认、资料阅读及结果；Main 的 Skill 和 MCP 卡仍分开保存、测试、授权及续接。回执不明只重读，部分成功不是全部完成。 | `z-chat` 的 question、proposal、goal；`main-skill-actions`、`main-mcp-actions` 的 partial commit、拒绝、lost responses。 |
| W14 | `notification-settings` 的开关、声音、权限与存储情况仍分别可见。切换语言不清草稿，偏好无法保存有降级说明；不修改系统消息及声音投递。 | `workbench` 的 notification、sound、preference；`language-settings`、`settings-language`。 |
| U04 | 继续用现有 `Button`、原生 `Select`、`useNativeSelectEscape`、Radix、`Sheet`；保留层内关闭与跨分类草稿。设置关闭按钮不再重复提示。重扫沿用 `SkillIcon`，目录浏览沿用图标按钮；明确加载、添加并打开、已核对等决定保留文字。 | `settings-layout`、`language-settings`、`agent-resources`、`model-list`、`mcp-settings`；`first-run-skills`、`multi-project` 实测双语 360/390、34/36px 热区、键鼠提示、等待读取及前中后矩形。 |
| W15、U03 | 详情和团队按任务防重打开原 TaskLead 会话，慢回执不替换后来选择或页签，失败就在当前详情重试；验收内嵌会话仍单独切换。保留共享抽屉、资料阅读的逐层返回、团队日志筛选与主体阅读的不同入口。 | `trash`、`task-detail-context`、`task-team`、`task-detail-reflow`、`task-details-reader`，检查重复 POST、真实会话、跨视图复用及返回源焦点。 |
| W16 | `memory-proposals` 按会话和提案展示等待与错误，不再影响另一张卡；决定成功后仅在原卡仍持焦时接续。保留前后内容、作用范围、有效期与明确决定文字。 | `memory` 的延迟拒绝、多卡、防重、切换与移除回焦，双语历史快照回归。 |

## 清理及边界

- 检索 `src/web` 的 `TaskNotice`、`task-notice`、`ar-thinking-saved`、`chat-focus-hint`、`copyStatus`、原提示的 6 秒计时和已废弃键，核对 `main.tsx`、`state.ts` 及各调用点：已去掉全局原句匹配、专属浮层与旧状态。任务与团队只从确认操作发出结果，快照和事件更新不重复发；3.2 秒计时只在 `toast.tsx`。`task-elapsed.ts` 的订阅通知、`runtime.messages.ts` 的运行状态翻译不是短提示，无需移除。
- 复制 2 秒只控制勾的生命周期，不是第二套全局通知。真实标题、身份、诊断、版本、读写范围、受理状态及是否仍有草稿各有信息价值；不以去字为由删除。未改变授权、执行或通知投递，未引入新依赖。规范只在仓库 `ai-workspace-ui/references/interaction-patterns.md` 一处维护。
- 除上表列出的调整，另在隔离项目交叉运行 `PIDONE_MAIN_SKILL_ACTIONS_PREVIEW=1 pnpm test:e2e tests/browser/main-skill-actions.spec.ts --grep 'disconnected response|partial commit|unverified decision' --workers=1`（3/3）与 `PIDONE_NAME_SUGGESTION_PREVIEW=1 pnpm test:e2e tests/browser/chat-session-suggestion.spec.ts --workers=1`（3/3）。保持提案、文件、通知、项目资料及设置原有行为的首轮混跑为 27/30；暴露的两类定位问题单独复核，不把这次混跑列作通过。
- `settings-language` 原先对未加载的「添加模型」读一次数量。现等真实设置 GET，按已配置／首次设置两条路径检查草稿、语言和原始诊断；独跑 2/2、接在项目间复用模型的用例后 3/3。Chat 的输入错误、消息历史错误与独立 MCP 读取警告各在其区域断言，不能用页面首个错误代替。标题检查改为真实键盘焦点、唯一可见浮签与完整名称；定向 15/15，另测历史读取重试 1/1。`workbench-updates` 在基线也会因当前 Main 的两条审批 GET 未列入而失败；仅允许这个 Main 读取 `skill-actions` 和 `mcp-actions`，详情扇出仍被禁止。冷启动及重连身份用例修正后 1/1。

## 对齐阅读器后的交叉复验

`main` 在审计后加入资料阅读器。仅将任务分支从 `8ef6486` 快进至 `9fdda65` 后保留本任务差异，两语验证指南保留双方段落。改前记录仍是原始 `8ef6486`，不把期间合入的阅读器功能归为本任务新增。以下命令均在隔离项目上执行，`--workers=1` 避免同一服务内重置夹具时互相干扰。Node 24.20.0、pnpm 10.29.2，临时 HOME、短 TMPDIR、独立 XDG 和 PI 配置，浏览器仅连接受控本机服务。命令中的花括号是 Bash 展开。

```sh
pnpm build
pnpm test:e2e tests/browser/trash.spec.ts --workers=1 --grep 'settings recycle bin keeps drafts and layout'
pnpm test:e2e tests/browser/{execution-presets,trash}.spec.ts --workers=1 --grep 'reuse across projects|settings recycle bin keeps drafts and layout'
PIDONE_MAIN_MCP_ACTIONS_PREVIEW=1 pnpm test:e2e tests/browser/{project-navigation,language-settings,settings-language,logs-settings,task-export,branding,active-workers,evolution,main-mcp-actions,execution-presets,settings-scope-journey,workbench,z-chat}.spec.ts --workers=1 --grep 'reading position, delayed|stale responses|cached results cannot|narrow search returns|first Escape|preserves a draft|reports blocked storage|without losing a model draft|existing model failure|logs empty|checked across|blocks brand navigation|reduced motion and responsive|background history refresh|history failure leaves|lost responses re-read|declining the second|reuse across projects|running version from both|notification recovery|sound working when|task tags keep|question drafts survive|goal confirm preserves|proposal creation locks'
pnpm test:e2e tests/browser/{task-details-reader,z-chat}.spec.ts --workers=1 --grep 'Task materials read|proposal reading|English 390px preview|conversation header keeps|minimum-width Task sidebar|the chosen prototype'
```

- 回收站的跨设置草稿场景等待可见的首设表单或添加入口，原有草稿、布局、回焦断言在空库 1/1、接已有模型 2/2 通过。此前 27/30 的保留流程混跑在修订定位后 30/30 通过。
- 最后一组首次 9/12。1440、360 和 390px 都能退出目标全文，但从运行详情返回后再按 Escape 时，焦点留在运行详情按钮，未回到「查看全文」。不将这组首次结果算作通过。修复 `main.tsx` 退出阅读层时的焦点归属后，再执行 `pnpm typecheck`、`pnpm build` 和同一组 12 项，全部通过。关闭时仍是本次焦点才回原材料入口，入口不可用时回任务正文；不抢后来移焦。附加定向回归：

```sh
pnpm test:e2e tests/browser/task-details-reader.spec.ts --workers=1 --grep 'narrow reader returns' --repeat-each=3  # 3/3
pnpm test:e2e tests/browser/trash.spec.ts --workers=1 --grep 'detail restore|settings recycle bin keeps|a late TaskLead chat|deleting the current task'  # 4/4
pnpm test:e2e tests/browser/chat-new-main.spec.ts --workers=1 --grep 'split Chat keeps its reading'  # 1/1
```

- 独立执行 `pnpm exec vitest run tests/i18n.test.ts tests/trash-api.test.ts tests/model-settings.test.ts tests/model-list.test.ts tests/mcp-grants.test.ts tests/mcp-library-api.test.ts tests/workbench-ui-state.test.ts`：7 文件、48 项通过。`pnpm exec openspec validate unify-ui-interactions-ba576a --strict` 与 `git diff --check` 通过。
- [改前 39 张](before/README.md)和[回焦修正后 45 张](after/README.md)为独立运行的同条件样本。复核 45 个操作编号均有处置，核对了原基线 61 个文件、来源清单 598 个文件、实际加载的 JS/CSS、测量和图文链接。静态采集的临时脚本并非仓库测试入口；不依赖这些脚本可按下列常驻测试复现关键行为。对照图记录的是任务来源，归档候选和合入后是否通过以各自受管检查、构建及浏览器记录为准。

## 复现关键反馈

在隔离检出中按 `docs/validation.md` 的「工作台交互回归」配置临时环境并先构建。每条命令独立启动回环服务；在项目根目录用 Bash 执行：

```sh
pnpm test:e2e tests/browser/{task-identifiers,chat-session-copy}.spec.ts --workers=1
pnpm test:e2e tests/browser/task-team.spec.ts --workers=1 --grep '42 executions stay compact'
pnpm test:e2e tests/browser/trash.spec.ts --workers=1 --grep 'inspects, copies|first read failure|unknown restore|lost purge'
pnpm test:e2e tests/browser/{interaction-layout,interaction-toast}.spec.ts --workers=1
pnpm test:e2e tests/browser/{agent-resources,global-model-settings,mcp-settings,model-settings,tasklead-thinking}.spec.ts --workers=1 --grep 'committed cleanup|last Skill stays|rechecks an unconfirmed|saves without testing|silent confirmations|Key-only|keeps filtered MCP|failed and stale tests|TaskLead seven levels|failed save and model availability'
pnpm test:e2e tests/browser/chat-new-main.spec.ts --workers=1 --grep 'split Chat keeps its reading|360px standalone|the header entry exposes'
for z in 125 150; do
  PIDONE_DETAIL_REAL_ZOOM=$z pnpm test:e2e tests/browser/interaction-layout.spec.ts --workers=1 --grep 'at browser zoom'
done
```

缩放不是用 CSS 代替，原生 125% 运行实际并排，150% 低于并排断点则使用独立 Chat。宽屏提示可短暂覆盖普通消息上缘，不占用消息行、不遮挡输入或相邻工具。触控仅为模拟，播报仅检查 DOM，模型／MCP 为本机夹具；没有真实外部请求、真实读屏设备、操作系统输入法或实际磁盘残留验证。
