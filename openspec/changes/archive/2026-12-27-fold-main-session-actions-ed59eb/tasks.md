# Tasks

## 1. Main 入口、工具条与列表交互

- [x] 1.1 在 `SessionPicker` 与 `useSessionRowInteraction` 中区分露出入口和展开工具条，按所属行处理鼠标、键盘、触屏与混合输入。核对默认时间、悬停仅 `⋯`、触屏一步打开、同一时间仅一行、点击标题直达和 Task 两个入口不变。
- [x] 1.2 以现有时间槽为锚点按 A v2 实现纯图标竖排四行、删除上方细线及下/上/侧向定位。对照局部样式与几何断言，确认长标题可用宽度、桌面 40px 行高、侧栏宽度和相邻行位置保持，浮层不被滚动区裁切。
- [x] 1.3 接入简中/英文可访问名称、提示、键盘焦点与展开状态；核对 Enter/空格进入、上下键移动、正反 Tab、再点入口、外点、滚动、Esc 只收起并回焦的对应路径，运行 `pnpm exec vitest run tests/i18n.test.ts`。
- [x] 1.4 更新 `tests/browser/chat-session-actions-v5.spec.ts` 等受影响用例及长列表重开检查，覆盖独立桌面、320px 并排、触控、矮视口首尾避让、实际按钮命中、跨行移入浮层、搜索与草稿保持。同步双语使用及验证指南的打开方式和首次可操作判定，对照用例不再把 Main 悬停算作四项展开。

## 2. 四项操作与原行状态

- [x] 2.1 接回复制及反馈，更新 `chat-session-copy.spec.ts`；核对真实剪贴板完整 `S-…`、仅本按钮成功勾与播报、失败原位重试入口及收起重开后反馈不串行。
- [x] 2.2 接回重命名、自动命名与候选编辑，更新 `chat-session-rename.spec.ts`、`chat-session-suggestion.spec.ts` 及受影响的命名时序用例；保留组字保护、确认才保存、取消回焦、在途防重、失败和迟到回执断言。
- [x] 2.3 接回原行删除确认，更新 `chat-session-delete.spec.ts` 与 `scripts/verify-main-session-restart.ts` 的操作路径；核对仅 ✓ 提交、取消回 `⋯`、拒删、删除成功邻近标题/空结果回焦和后续 Tab 顺序，保留原重启检查内容。
- [x] 2.4 同步 `docs/usage.md`、`docs/usage.en.md` 的四项操作步骤和焦点去向，核对 `docs/validation.md` 与英文版的现行命令、夹具和入口；检查两语 README 是否受影响，仅同步受影响摘要，保留历史证据并检查链接。

## 3. 联合检查

- [x] 3.1 运行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts tests/main-session-delete.test.ts tests/session-name-suggestion.test.ts`、`pnpm build`、本 change 严格校验和 `git diff --check`；记录实际结果并确认未引入原型演示内容或更改服务端契约。
