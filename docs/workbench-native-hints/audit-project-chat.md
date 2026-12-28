# 原生悬停提示盘点：项目与 Chat

基线：`bce70a1153e6c18ba9a1f90ae7ac4ca2c06e6d6c` 的只读源码（例如 `git show bce70a1:src/web/components/project-manager.tsx`）。用户截图附件 `A-919d114ebbd9`（本机附件路径 `/home/p/.pidone/projects/P-24dc1d469797/attachments/A-919d114ebbd9`）标出顶栏项目按钮，含文件夹、名称及箭头。截图用于定位，不是原生气泡或时序证据：三部件继承一个原生 `title` 的基线证据来自该按钮源码。基线 Chat 参考在 `chat.tsx` 的 `.split-toggle` 与 `.new-main-button`、`styles.css` 的 `.tool-hint`。未检出或更改基线工作区，也未使用截图上的日常项目数据做浏览器测试。

## 18 处基线候选

下表行号固定指向 `bce70a1`，浏览器用例均在 `tests/browser/`。按钮、链接、正文及对话框保持原操作、标准语义和焦点顺序；非交互文本不增 Tab 停靠点。

| 源码位置 (`src/web/components/`) | 触发及完整信息 | 处置与核对 |
| --- | --- | --- |
| `project-manager.tsx:273` | 项目按钮内文件夹、项目名、箭头；完整路径，无路径显示名称 | 三处单一目标，加路径可访问描述；展开抑制且关闭回焦不补弹。`native-hints.spec.ts` 检查真实命中链、450ms、点按、Tab、Enter、Esc 和窄屏。 |
| `project-manager.tsx:90` | 添加项目目录浏览器路径 | 按响应显示完整路径；保留加载回退和错误行为。`multi-project.spec.ts` 的英文窄屏场景悬停并核对迟到响应不覆盖。 |
| `project-manager.tsx:117` | 首页及选择框项目行仓库路径；确认框同用 | 保留完整路径的真实文本并复用浮层；同一 `ProjectPathDetails` 派生，不做读后清理。`project-switcher.spec.ts` 检查项目行的文本、属性和实际浮层。 |
| `workspace-header.tsx:28` | Local 标识 | 新浮层显示原说明，状态可访问名称保留说明。`native-hints.spec.ts` 中英文桌面。 |
| `workspace-header.tsx:94` | 活跃 Worker 区组与计数 | 沿用 `role=group`、`aria-label` 及既有键盘入口；计数装饰继承组命中。`active-workers.spec.ts` 查计数、可访问名和断线变化。 |
| `workspace-header.tsx:96` | 活跃 Worker 装饰头像 | 单独显示当前成员名；只在紧邻 `aria-hidden` 展示包装内显式标记，保持组和隐藏面板保护。`active-workers.spec.ts` 检查与计数互斥及同一头像异步改名。 |
| `session-avatar.tsx:14` | Main / 已知 TaskLead 头像 | `data-action-hint` 显示原身份；`role=img`、本地化可访问名不变。`chat-new-main.spec.ts` 和 `workbench-updates.spec.ts` 查实际浮层和身份替换。 |
| `session-avatar.tsx:18` | 未记录身份的 TaskLead 头像 | 同样复用且保留未知身份语义；`chat-sessions-v3.spec.ts`、`workbench-updates.spec.ts` 查未知及重连后身份。 |
| `chat.tsx:991` | 会话列表标题 | 全名及本地完整更新时间；视觉提示与行按钮可访问名分开，触屏长按仍显示完整详情且不点入会话。`chat-session-actions-v5.spec.ts` 检查键盘、鼠标、长按及新旧时间。 |
| `chat.tsx:1004` | 列表时间／更多按钮 | 时间本身可悬停；进入行正文后，Main 行尾保持同一按键热区并显示“更多”或 Task 替换为原动作。原工具栏订阅、方位及点击保持，不与通用提示并发。`chat-session-actions-v5.spec.ts`、`chat-session-copy.spec.ts`。 |
| `chat.tsx:1095` | 草稿附件文件名 | 原真实文本与全名浮层。`z-chat.spec.ts` 的 Main、Task 图片弹窗场景也检查草稿文件名。 |
| `chat.tsx:1149` | 原生图片弹窗标题 | 内层 `<h2>` 的提示迁移，外层 `DialogHeader title` 插槽、`dialog` 无障碍名和图片 alt 保留。`z-chat.spec.ts` 查原生顶层浮层、焦点回归及草稿。 |
| `chat.tsx:1174` | 已发送附件及目标参考材料文件名 | 浮层绑定可聚焦的完整附件链接／按钮，原可访问名、下载、预览和新窗口不变。`z-chat.spec.ts` Main/Task 图片与文本附件。 |
| `chat.tsx:1845`（`b`） | 验收 Chat 会话全名 | 该文字本身显示并提供长名称浮层；普通 Chat 仍使用会话入口的原有合并提示。直接复用非交互 `data-action-hint` 路径。 |
| `chat.tsx:1845`（`.deck-recipient`） | 验收 Chat 收件人 | 保留真实显示文字，原信息全称走共用提示；头像、标题、收件人分别命中。 |
| `chat.tsx:2180` | Chat 关注、完成消息徽标 | 复用浮层及原双语说明，真实可见标签继续区分消息类型；已有范围卡专项状态不额外加提示。`native-hints.spec.ts` 核对关注、完成的实际命中。 |
| `chat-editor.tsx:47` | 恢复草稿引用 | 两种引用按原文恢复，不使用 `tag.title`；`z-chat.spec.ts` 查恢复后真实浮层、原内容与后续发送。 |
| `chat-editor.tsx:188` | 刚插入文件、Skill 引用 | DOM 节点只提供 `dataset.actionHint`，原 range、contentEditable、序列化及原文不变；`z-chat.spec.ts` 查插入、居中编辑和准确的 `start/end`。 |

## 动态入口及保留项

- `chat-markdown.tsx` `markdownHintComponents` 消耗 ReactMarkdown 的链接、图片标题，将文字交给共用层；如标题包含标签字样也只以文本渲染。保留默认 URL 转换和 alt、无标题不新增说明。Chat、范围和 Change/提案的链接继续使用原外链策略。设置侧使用导出组件的默认链接行为；受限验收资料和沙箱由所属模块单独核对。`native-hints.spec.ts` 用带标题链接及图片、无标题链接、原文读回、键盘提示、Scope 和 Proposal 实际渲染与关闭验证。
- `styles.css` 与 `hover-intent.ts` 移除 `.session-avatar[title]` 特判；已订阅的会话工具条保持原定位，使用 `.tool-hint` 的颜色、字体、圆角和 padding。长按 400ms 的专用交互不是指针悬停，不改为第二个悬停计时器。`data-hint-when-disabled` 现有显式入口保留；其余禁用和隐藏入口不模拟可用说明。
- 选择框原项目操作说明、首页及添加仓库操作按钮统一使用 `data-action-hint`，不再分别渲染选择框独立 portal 与首页 `::after`。加号现有 `::before` 为热区扩展而非气泡，需要保留其定位锚。外层视觉预览中嵌入的非模态 `dialog` 使用可见外层浮层，展开为原生模态时进入其顶层；`z-chat.spec.ts` 查宽屏、真实并排、窄屏及原操作。
- `DialogHeader title`、`ConfirmDialog title`、项目及会话业务字段都保留；基线 `chat.tsx:896` 是确认框命名而非 18 处候选。`ProjectDocument` 写 `document.title`，属浏览器标签名。`preview-frame.tsx` 的 iframe 名称保留，由阅读器组核查。没有在页面加载后重写 `title`，也不访问用户 iframe DOM。

## 复跑与证据

- 本地 Node 24.2.0 / pnpm 10.29.2：类型检查、构建、`git diff --check`、严格 OpenSpec change 校验通过，3 个定向 Vitest 文件 15 项通过。
- 隔离 Chromium：核心定向批次 30 项通过、1 项因 `workbench-updates` 的隔离环境开关跳过；输出 `test-results/89fcb9e3-4e13-44df-8339-2a79426bf8d5/1/results/`。另单跑项目路径/长表、首页中英文、工作台身份刷新（启用 `PIDONE_WORKBENCH_REGRESSION=1`）及真实 SSE fixture（启用 `PIDONE_WORKBENCH_BENCH=1`），各 1 项通过；未跑性能测量。本分工未发起真实模型或提交/合入后验收，验收 Chat 整体版式由交付阅读器分组验证。
- 首页旧用例的 48px / 16px / 8px 断言在独立 `git archive bce70a1` 构建、旧用例及隔离 Chromium 下同样失败，实测 56px / 20px / 0px（`workspace.css` 原有 ≥900px 样式）。对齐现行基线尺寸，并增加显示提示前后的不位移断言；未改尺寸样式。

```sh
pnpm typecheck
pnpm exec vitest run tests/hover-intent.test.ts tests/i18n.test.ts tests/native-hints-source.test.ts
pnpm build
pnpm test:e2e tests/browser/native-hints.spec.ts
PIDONE_WORKBENCH_REGRESSION=1 pnpm test:e2e tests/browser/workbench-updates.spec.ts --grep 'search and a real reconnect'
PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.ts --grep 'fixture sends real SSE'
pnpm test:e2e tests/browser/{project-switcher,multi-project,active-workers,chat-new-main,chat-session-actions-v5,chat-session-copy,chat-sessions-v3,workbench-updates,z-chat}.spec.ts \
  --grep 'long project list|directory dialog retains|English narrow directory|home ledger|worker snapshots|header entry exposes|mixed input|row dates|long names retain|search and a real reconnect|inline file and Skill|HTML preview dialog preserves selection|picker scrolls independently|first and last Main toolbars|reduced motion removes|same-name groups|320 split preserves|desktop retains picker|sent image modal preserves|inline references can be inserted'
```

`pnpm test:e2e` 分配隔离端口和输出目录；在其日志中的 `output` 路径查看 `results/native-hints-*`。项目用例保存同环境的 `chat-new-main-reference.png`、`project-path-hint.png`、桌面 `nested-avatar-hint.png` 及 `hint-measurement.json`，通过 Playwright 时钟运行真实鼠标事件、在 449/450ms 检查浮层、读取浏览器 160ms 动画及位置。截图不能代替命中验证，相关断言沿 `elementFromPoint` 检查自身和祖先的 HTML 原生标题及 SVG `title`，核对非交互浮层不改变布局或拦截真实点按。
