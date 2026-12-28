# 提示盘点：任务、日志与阅读器

基线 `bce70a1`；下表逐项列出 基线设计中本组 24 处静态候选（13 + 11）。`data-action-hint` 统一使用既有悬停仲裁；原本不可聚焦的内容不增加 Tab 停靠点。验证列是对应断言／核对入口，实际运行结果单列。

## 看板、演进和日志（13）

| # | 文件 / 触发位置 | 处置及保留语义 | 验证入口 |
| --- | --- | --- | --- |
| 1 | `main.tsx` `CardLog` 最新公开输出 | 保留身份、动作与最新一条公开预览；为原本仅在标题中的动作补隐读文字，不改变行高及最新记录选择。 | `task-log-records.spec.ts`（中英说明与公开消息），`workbench.spec.ts`（更新） |
| 2 | `main.tsx` `.card-phase` | 使用已呈现的全量本地化阶段；保留原文字与单行省略。 | `task-identifiers.spec.ts`（阶段文字），源码位点核对 |
| 3 | `main.tsx` `.card-review-summary` | 显示全部送审摘要；保留摘要原文及 3 行样式。 | `delivery-review.spec.ts` |
| 4 | `main.tsx` `.card-review-meta time` | 完整本地化日期时间作为提示和可访问描述；保留短时间文字及 ISO `datetime`。 | `delivery-review.spec.ts` |
| 5 | `main.tsx` `.avatar-stack` 前三名成员 | 显示姓名、模型与思考档位；每个头像为具名图片，保持原尺寸、顺序与计数分离。 | `workbench.spec.ts`（活动数据更新中仍只显示当前身份、移动到计数消失）；`task-identifiers.spec.ts`、`task-log-records.spec.ts`、`scripts/live-logs.ts`（选择器） |
| 6 | `main.tsx` `.task-reader-title` 单份资料 | 保留静态完整资料标签，使用与多份 `MaterialSwitcher` 同样的提示内容；不新增控件。 | 读取 `materialTitle` 同一标签计算路径和分支；多资料浏览器入口见 #21 |
| 7 | `task-tags.tsx` `TaskTagList` 详情标签 | 保留完整标签和视觉颜色，无新焦点。 | `task-identifiers.spec.ts`；详情标签 DOM 核对 |
| 8 | `task-tags.tsx` `TaskTags` 看板筛选按钮 | 指针/键盘显示原标签；按钮命名仍包含筛选动作及标签，保留展开和按下状态。 | `task-identifiers.spec.ts` / `workbench.spec.ts`；筛选按钮 DOM 核对 |
| 9 | `task-elapsed.tsx` `TaskElapsed` 紧凑计时 | 完整时长及暂停规则跟随每秒数据更新，不成为 live region；详情的点按／焦点说明继续独占，不并显示通用提示。 | `task-elapsed.spec.ts`（悬停时跨秒），`task-elapsed-layout.spec.ts`（专用说明互斥） |
| 10 | `task-log.tsx` 运行详情的 `.log-output` | 只在非团队预览显示提示，最多 4 行 / 400 字符。仅打开已有「执行详情」才挂载完整公开 `record.output`；不改变消息正文与团队日志现有渲染边界，也不尝试读取未公开内容。 | `task-team.spec.ts`（精确比较完整输出、长输出、团队行无提示） |
| 11 | `evolution.tsx` `EvolutionCard` 任务牌 | 指针及键盘可看全名；原按钮全名、状态、打开详情与回焦保留。内部独立提示优先。 | `evolution.spec.ts`（任务牌及警告），`task-elapsed.spec.ts`（打开同一详情并回焦） |
| 12 | `evolution.tsx` `.evolution-task-warning` | 原 `!` 保留 `aria-hidden`，以 `data-hint-visible-decoration` 允许可见装饰命中；外层按钮可访问名称保留警告。无需给警告单设焦点。 | `evolution.spec.ts`（在警告与标题间移动） |
| 13 | `evolution.tsx` `.evolution-work-key` 执行连线图例 | 保留完整提示及画布既有 `aria-describedby`；连线不代表分轨、汇回或交付。 | `evolution.spec.ts`（指针与可访问描述） |

## 文件、资料与弹层（11）

| # | 文件 / 触发位置 | 处置及保留语义 | 验证入口 |
| --- | --- | --- | --- |
| 14 | `project-files.tsx` `DirectoryEntry` 文件树 | 原文件／目录名称，全量可访问名称与 Git 忽略目录描述不变。 | `native-hints-task-readers.spec.ts`；`project-navigation.spec.ts`（忽略目录原语义／颜色） |
| 15 | `project-files.tsx` `.project-files-result` 搜索结果 | 保留完整路径提示及可访问名称；长路径换行，不影响滚动、命中、返回及回焦。 | `native-hints-task-readers.spec.ts`（360 英文单栏 / 1440 中文真并排） |
| 16 | `project-files.tsx` `.project-files-reader-head h2` | 完整选中路径，保持业务标题和原程序化聚焦；未选择时不新增提示。 | `native-hints-task-readers.spec.ts`；`project-navigation.spec.ts`（进入、返回） |
| 17 | `change-reader.tsx` `DirectoryTree` 文件按钮 | 完整路径提示及可访问描述，保留文件名、跟踪标记、选中状态与导航。 | `prototype-reader-walkthrough.spec.ts`；`change-reader-chapters.spec.ts` |
| 18 | `change-reader.tsx` `.change-reader-heading h2` | 原路径或标题提示；为只显示 basename 的模式提供完整路径描述，保留 heading 与焦点。 | `prototype-reader-walkthrough.spec.ts`（窄版从原型切换及路径） |
| 19 | `visual-preview.tsx` `PreviewChoices` 方案按钮 | 完整方案标签，原 `aria-pressed` 及切换不变；对话与独立图片工具共用该组件。 | `prototype-reader-walkthrough.spec.ts`（真并排中的方案）；`z-chat.spec.ts`（核心组） |
| 20 | `visual-preview.tsx` `.vp-preview-bar > strong` | 完整原型标题，保持原业务标题和 `dialog` 命名。 | `prototype-reader-walkthrough.spec.ts`；`z-chat.spec.ts` 原 `longTitle` 断言交核心组更新 |
| 21 | `material-switcher.tsx` `MaterialSwitcher` | 在 taskReader 模式收起时显示当前所选标签（含版本），透传到 Select 的原生触发器；无候选时不新增说明。保留选项、主题、触屏系统选择及 Esc。 | `prototype-reader-walkthrough.spec.ts`（中英 360/390、触屏初次点击及键盘） |
| 22 | `ui.tsx` `Sheet` 未提供 `heading` 的 `DialogPrimitive.Title` | 可见标题接入提示；仍是 Radix 原有 `Dialog.Title` 与对话框无障碍名称。`DialogHeader` 的 `title` 是 React 插槽，不透传 DOM。 | `task-details-reader.spec.ts` 与受影响 Sheet 的角色断言、源码核对 |
| 23 | `ui.tsx` `Sheet` 提供 `heading` 的可见 `h2` | 可见业务标题提示；原隐读 Radix 标题继续命名 Sheet，不替换业务 `h2`。 | `prototype-reader-layout.spec.ts` / `task-details-reader.spec.ts` |
| 24 | `delivery-review.tsx` 读证据弹窗 `Dialog.Title` | 完整资料名提示，同时保留同名 Heading、对话框命名及关闭回焦。 | `delivery-review.spec.ts` |

## 运行时入口和非悬停用途

- 交付验收 `MaterialDocument` 的 ReactMarkdown 继续将链接渲染为不可跳转的 `span`。只有原 Markdown 已存在的链接标题被读为纯文本提示／可访问描述，未加 `href`、HTML、图片、媒体或网络请求，无标题标签保持无提示。由 `delivery-review.spec.ts` 注入受控 Markdown 响应检查正反两侧，不修改证据文件或已保存原文。
- 浏览器命中发现 `.card-open::after` 透明命中层遮住普通卡片信息。仅将元数据、摘要、输出与成员读区提到该层上方；点击这些读区继续打开卡片并回焦原有标题按钮，不添加键盘停靠点。
- Change 阅读器的普通 Markdown 经 `chat-markdown.tsx` 的共享渲染入口处理链接和图片；由核心组覆盖。原本无提示的团队日志仍无通用提示，保留高亮和独立阅读行。
- `preview-frame.tsx` 的 `iframe title={title}` 是嵌入框架命名，不能当悬停迁移。保留 `sandbox="allow-scripts"`、原 URL / `srcDoc` 和 `no-referrer`。`visual-preview.tsx` 向 `PreviewFrame`、`PrototypeCanvas`、`ChatPrototype`、`CanvasWindow` 的 `title` 均为业务名称或框架命名。原型内用户自有属性不在盘点范围。
- `main.tsx` 的 `document.title`、`Sheet title`、`ConfirmDialog title`，`change-reader.tsx` 的 `ReaderError` 标题和模型 `title` 不落为原生悬停属性。`DialogHeader` 接收标题节点而不透传，原语义保留。`MaterialSwitcher` 接受普通选项；只在本来提供原生标题的 taskReader 模式接入提示。

## 定向验证

在隔离回环项目、受控数据、Node 24.20.0 的 Chromium 验证，不调用外部模型。`pnpm typecheck`、`flock /tmp/pidone-d00e8f-build.lock pnpm build`、`git diff --check` 通过；`pnpm exec vitest run tests/native-hints-source.test.ts tests/hover-intent.test.ts tests/i18n.test.ts` 为 15/15。默认 Node 24.2.0 的首次 Playwright 在加载服务时报告已知 `Unexpected module status 3`，切换 Node 24.20.0 后进入实际浏览器验收。

复跑入口（每行单独执行；路径相对仓库根）：

```sh
pnpm test:e2e tests/browser/task-elapsed.spec.ts tests/browser/workbench.spec.ts tests/browser/task-log-records.spec.ts tests/browser/delivery-review.spec.ts -g 'preparing tasks tick|live logs follow actual updates|cards keep one line|English labels cover|a real Web delivery'
pnpm test:e2e tests/browser/task-details-reader.spec.ts tests/browser/native-hints-task-readers.spec.ts -g 'narrow reader returns|full project path hint'
pnpm test:e2e tests/browser/task-elapsed-layout.spec.ts -g 'desktop keeps|360px keeps|taps show'
pnpm test:e2e tests/browser/evolution.spec.ts tests/browser/prototype-reader-layout.spec.ts tests/browser/task-team.spec.ts -g 'shared tree reads|opens the exact running prototype|run details keeps|team rows hover softly'
PIDONE_PROTOTYPE_READER_PREVIEW=1 pnpm test:e2e tests/browser/prototype-reader-walkthrough.spec.ts -g 'seeded task long title|new Main message card'
```

- 看板、计时、日志卡片、受限交付阅读组合 6/6；长文件路径／Sheet 回焦 3/3；专用计时和触屏 3/3。看板透明标题层引发的早期定向失败在修复后复测通过；单独再验证点击计时读区仍能打开任务并回焦。
- 演进图、原型双层框架名称与沙箱、运行日志独立展开及超长输出通过。团队行无重复提示、原日志内容／选择／滚动保留，独立专测 1/1。其余定向执行涉及 Change 章节、真实 Git 忽略目录、双语任务标识、长阅读路径和原日志锚点，相关通过结果为 19 项（同批曾有 2 项早期看板失败，见上，后续已通过）。
- 原型预览种子套件必须单跑：普通 `prototype-reader-layout` 用例会清理同一进程中的预置资料。故混跑的窄屏项曾因夹具被提前删除而超时；隔离的 `prototype-reader-walkthrough` 验证 360/390 触控键盘切换及真并排弹层。加入展开后重新悬停的断言曾捕获一份多余提示；共享控制器修复 `select:open` 后，同一专项 2/2 通过，覆盖展开时不提示、Escape 只收下拉并保留焦点、空格重开及关闭后不补弹。
- 产物分别见 `test-results/a95b942d-11be-4d3e-ac62-beafad9b807e/1/results`（看板和验收）、`test-results/f570fcd6-4b68-485b-abbf-80093ef7694c/1/results`（演进、双层框架和日志）、`test-results/74a933ab-b9c7-4a56-8b3a-064c6299ceef/1/results`（原型触屏和真并排截图）。这些是定向工作区证据，不替代正式合入前后的全局检查。

`scripts/live-logs.ts` 仅更新定位，不运行真实上游验收。
