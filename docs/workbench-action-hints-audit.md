# 操作提示盘点与复验（历史）

本文记录 `unify-action-tooltips-328b05` 及当时的局部后续验证。表中保留的原生信息标题是历史状态，不代表当前约定或本轮验收。现行规则与可复跑入口见[统一悬停提示](validation.md#统一悬停提示)和 [Unified hover hints](validation.en.md#unified-hover-hints)。

基线 `41e85f136841a9a1aed75faf13fd5da3ad9239e5`，截图附件 `A-324095eb6f92`。截图中的铃铛、齿轮、会话记忆原来只有原生操作标题（会话记忆另有焦点兜底）；同屏「并排」「新建 Main」已有深色 `.tool-hint`，两者是对照而不是第二种提示。保留同一套 450ms 意图判断和 `.tool-hint` 外观；新入口只做定位与呈现，避开滚动裁切，压在对应的弹窗层内，并随取消即时隐藏。可见时不参与焦点、命中和布局。保持原按钮和事件，不把全局提示替代可访问的控件名称、状态或业务反馈。

| 模块 | 原差异 → 本次处置 | 已符合或保留的边界 |
| --- | --- | --- |
| 首页、项目管理、顶栏 | 首页「全局设置」齿轮、项目「设置」齿轮和项目管理共用关闭：原生标题 → 深色操作提示。 | 首页新增、当前页打开、新标签页、开始／停止、更多、清词和项目目录工具已有 `data-tooltip` / 项目切换浮层订阅；品牌回首页和工作区导航已用同一判定。项目切换器保留路径标题，当前项目名、状态及活跃角色身份仍用于信息补全。 |
| 消息面板 | 铃铛、面板关闭、来源不可用提示的关闭：原生标题 → 共用提示；来源不可用提示的关闭也接入共用按钮底色，保留原点击盒。标记已读移除独立气泡，仍说明「没有未读待处理项」。 | 红点与未读的两语可访问名称、最近消息回跳、失败重试及状态更新不变；行内容和时间不是额外操作说明，文字重试不添提示。 |
| Chat / 验收对话 | 会话记忆入口和关闭、选择和移除附件、展开／收起、普通及验收发送、错误关闭：原生标题／局部规则／缺失 → 共用提示。选择文件仍显示数量和字节限制；发送保留 Enter、Shift + Enter 说明，并保留原禁用。 | 并排、新建 Main（含快捷键）、会话列表和清词、独立行操作、停止、跳到最新已有意图控制。头像有原生身份、时间和会话名有信息补全；切到头像时不叠加祖先操作提示。附件原文件名保留在名称区，热区与移除按钮分离。普通／验收发送形状不改。 |
| 提案、Skill 和交付卡 | 迁移推迟、目标变更确认、提案资料、交付入口的原操作说明；Skill 卡确认／拒绝从即时局部伪元素迁至共用提示；验收查看成果、启动、外部运行入口、放大／阅读／下载材料从局部气泡迁出。 | Scope 操作已经订阅全局意图；策略说明已有局部但受全局判定；MCP 行动作沿用同一判定。无额外描述的文字审批操作不加重复提示；预选、在途、防重复和确认条件保持。材料标题、文件名、版本、内嵌媒体原生控件不改。 |
| 共用弹窗与设置 | `DialogCloseButton` 默认显示自身名称；`Sheet` 用 `hint` 传短说明但仍保留可访问名称，移除旧选择分支。覆盖首次引导、模型、项目、技能、MCP、运行详情、会话记忆、验收和附件的共用关闭。通知切换、恢复重试、首次加载 Skills 路径展开和导出任务清词补齐或迁移。引导页路径按钮接入共用按钮底色，保留原内边距与焦点。 | 模型库、模型列表、设置 Skills、MCP、执行方案和回收站已有全局意图规则；模型 ID、地址、上下文数值、角色说明、工具与 Skill 内容不是操作提示。开关保留长圆形，遮罩、Esc、IME、等待保护和回焦不改。 |
| 看板、Task 详情与阅读器 | 删除详情对具名按钮的宽泛局部兜底；详情打开／隐藏对话、移入回收站、资料入口、目标／验收返回，Change 目录、重试、资料及原型共用 `ReaderIcon`、`ReaderLink`、缩放入口明确使用共用提示。 | ID 复制保留现有回执与定位；运行详情入口保留现有全局订阅；标签原生标题保留完整值；内容目录、Markdown/原型标题、文件路径及截断名称保留。阅读器已展开的工具弹出菜单不叠加旧提示。 |
| 团队与日志 | 返回日志、上一条／下一条、跳到最新：原生说明 → 共用提示。 | 成员分页、筛选、执行详情有专用订阅及身份／状态文案；时间、日志详情与检索保持既有信息用途。禁用边界、筛选、读位与回焦不改。 |
| 演进、文件与记忆库 | 演进补齐放大／缩小，迁移适应画布和有原生说明的「回到最新」，后者补齐底色反馈；项目文件清词和窄屏返回目录／结果使用共用提示；移除记忆库绕过仲裁的 `:focus-visible` 气泡规则。 | 演进卡名字、执行连线含义、项目文件完整路径／名称、记忆内容均是信息；记忆库工具仍由原全局判定呈现。保留取景锚点、文件树搜索及清词回焦。 |

## 候选复验入口

使用 Node 24.20.0、pnpm 10、构建后的真实前端及隔离测试服务。为手动复验使用本地独立的临时 HOME/XDG；服务只监听 loopback、使用临时项目与受控 SDK，结束即停止。正式受管预览沿用分配的 `HOST`/`PORT`，不要携带日常模型／项目配置。构建后以 `pnpm exec tsx tests/e2e-server.ts` 启动（本机默认 `127.0.0.1:4410`，也可用空闲端口），在 `/` 检查引导关闭和全局设置，选择测试项目后点 Chat。要直接进入含历史会话的示例，在独立服务加 `PIDONE_CHAT_SCROLL_PREVIEW=1`，打开 `/__test/chat-scroll/preview`（该模式的 `/` 也会重定向到项目）。可以切换语言、独立 Chat／真实并排，逐个停留、快速扫过或 Tab 聚焦，再关闭面板检查回焦。窄屏重试 360／390px；输入附件、读项目文件并清空搜索；不需发真实模型请求。Skill 审批使用验证指南的独立 `PIDONE_MAIN_SKILL_ACTIONS_PREVIEW=1` 服务，不能和默认测试夹具混用。

复验命令见[验证指南](validation.md#工作台交互回归)和 [English validation guide](validation.en.md#workbench-interaction-checks)。保留 README 两语的原 Workbench 互动入口及锚点。截图定位：`soft-hover-actions` 模拟未读快照并输出 `global-settings-hint.png`、`project-settings-hint.png`、`message-hint.png`、`session-memory-hint.png`、`new-main-reference.png` 与 `attachment-limits-hint.png`；`soft-hover-settings` 输出设置关闭截图、淡入逐帧、减少动态效果与窄屏边缘 JSON；`soft-hover-evidence` 另输出导航、团队、滚动与几何对照。不将提示截图或测试样本当作正式合入验收。自动覆盖是隔离 Chromium（含触控模拟与 reduced motion），不是物理触屏、多浏览器、辅助技术或真实模型的全量验证。

## 候选验证记录

Node 24.20.0、pnpm 10.29.2、Git 2.52.0，工作树候选（未提交）。`pnpm typecheck`、`pnpm build`、`pnpm exec vitest run tests/hover-intent.test.ts tests/i18n.test.ts`（2 文件、10 项）、`pnpm exec openspec validate unify-action-tooltips-328b05 --strict` 和 `git diff --check` 通过。构建仅有大 chunk 警告。

下表日志位于本机 `/tmp/`，是上轮工作树版本的定向证据，并非下述复核版本或正式候选版的全量结果。浏览器部分开头记录实际 `pnpm test:e2e` 参数和独立 `test-results/<run>/1` 工件路径。重复用例（如加入全量读者回归的设置采样）不计为不同的覆盖范围。

| 日志 | 结果与范围 |
| --- | --- |
| `pidone-action-tooltip-core-final.log` | 44 通过：优先入口、消息、设置布局、Task ID、全局指针切换及普通着色面。 |
| `pidone-action-tooltip-headers-final.log` | 5 通过：额外截图和键鼠双入口检查，简中 1440／360、英文真实并排 1280／独立 390、触控 390。 |
| `pidone-action-tooltip-evidence-final.log` | 7 通过：逐帧采样、窄设置几何、桌面／并排／窄屏和团队采样。另见 `/tmp/pidone-328b05-final-evidence/`。 |
| `pidone-action-tooltip-final.log` | 23 通过：设置关闭、Main 会话行工具、Task 资料、章节、原型和阅读退回。 |
| `pidone-action-tooltip-regression-final.log` | 17 通过：验收交付／聊天、演进缩放、文件和导出清词、团队日志、通知、附件、输入法和头像。 |
| `pidone-action-tooltip-onboard-final.log` | 3 通过：引导关闭、设置保存期间关闭仍禁用、首次 Skills 加载。 |
| `pidone-action-tooltip-skill-final.log` | 9 通过：独立 Skill 夹具，指针延迟、键盘即时、选择／拒绝／冲突／续接。 |

另用独立 HOME/XDG 和真实 Chromium 打开默认服务，实际看到首次引导关闭、首页全局设置、项目铃铛和齿轮、Main Chat 会话记忆、并排和新建 Main 的唯一可见提示；退出后清理服务。设置样本 CSS 为 7px、180/140ms 和 160ms：一轮采样在进入后约 482ms 首次记录非零透明度、约 632ms 首次达到 1；减少动态样本约 466ms 即为 1、动画 0s。390×500 设置对话框内提示矩形 `[305,105,367,129.8]`、对话框 `[16,16,374,484]`（左、上、右、下），未撞分类标签、`pointer-events: none`。候选性能采样非浏览器帧率承诺。

### 局部复核（不替代集成验收）

- 隔离 Chromium 基线中，首次引导 Skill 路径按钮与消息来源提示的关闭按钮在悬停时仍为透明底色，圆角 0px、过渡 0s；演进「回到最新」悬停与默认底色相同。前两处复用共用 Button，保留原点击盒；演进补上底色，沿用原 Button 圆角与过渡。演进缩放组已用共用 Button，Change Reader 返回的实际着色面已是 7px、180/140ms，不改。
- 基线还复现了点击铃铛并移焦到面板后，在同一铃铛内移动会补弹。共用控制器保留激活前的指针目标，直到真正换目标；激活后的自动聚焦或回焦不当作 Tab。文档突变仅对仍在等待或显示且受影响的目标调用可见性检查。受控浏览器验证了同热区不补弹、转去打开设置、隐藏祖先及移除控件时清除提示。
- Node 24.20.0：`pnpm build`（独立副本）、`pnpm typecheck`、`pnpm exec vitest run tests/hover-intent.test.ts tests/i18n.test.ts`（11 项）、`git diff --check` 通过。上述局部 Chromium 样本 8 项通过，命令及独立工件路径见 `/tmp/pidone-tooltip-followup.ReKxta/followup-browser-final.log`，基线见同目录 `baseline-sample.log`、`baseline-evolution.log`、`baseline-adjacent.log`（后者的隐藏／移除用例通过；演进定位选择器随后修正，以 `baseline-evolution.log` 为准）。未重跑上轮全集，未作正式交付。
