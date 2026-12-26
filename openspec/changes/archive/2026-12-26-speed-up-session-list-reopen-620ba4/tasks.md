# Tasks

## 1. 建立可比的重开测量

- [x] 1.1 复用隔离工作台样例和现有 Playwright 入口，准备短、长列表实点测量。用改前生产构建试跑，核实 10/124 个 Main、100 个 Task、当前 15 条消息，逐轮分别得到重开、收起、首次悬停与触屏展开的样本，不能以空栏或仅入口展开作为可用终点。
- [x] 1.2 在 `docs/validation.md` 和 `docs/validation.en.md` 对应段落同步复跑步骤、改前版本选择、隔离条件与指标口径，核对命令能产生同步耗时、绘制机会和 ≥50 ms 长任务记录，正常与 4 倍降速分开，保留历史基准的原含义。

## 2. 减少普通行重建并保持操作可达

- [x] 2.1 在 `chat.tsx` 复用单行展开归属，仅为展开的普通行创建操作按钮，同时把 `returnToAction` 改为确认原行、恢复展开后再定位发起按钮。更新依赖隐藏按钮存在的断言，定向验证默认不占位、Main 四项与 Task 两项、混合输入至多一行、触屏点时间不误操作及 Tab / Shift+Tab 跨行回退。
- [x] 2.2 用现有会话操作用例补齐按需挂载的回归：取消改名、自动命名候选和删除确认分别回到原按钮，结果移除才回搜索，主动移焦不抢回；核对复制的勾、播报和失败重试，生成期间收起再展开仍防重，删除确认、拒删与成功后的邻行或空列表回焦不变。
- [x] 2.3 在 `SessionPicker` 内按语言复用长短时间格式化器，保留行记忆化与可访问文本。用相同时间值对照 `zh-CN` / `en` 的短时间、完整时间、提示和可访问名称，检查切换语言后更新，行尾布局和图标热区不变。
- [x] 2.4 适配 `workbench-updates-benchmark.spec.ts` 的行日期工作量探针，在非计时轮通过独立正对照证明能观测真实格式化，运行 `PIDONE_WORKBENCH_BENCH=1 pnpm test:e2e tests/browser/workbench-updates-benchmark.spec.ts -g 'workbench structural probes' --workers=1` 验证无关输入或后台更新不引起全列表重算；必要的探针说明同步两语验证指南。

## 3. 整合前交叉检查

- [x] 3.1 运行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build`，构建后用 `pnpm test:e2e` 定向跑 `chat-sessions-v3`、`chat-session-{actions-v5,copy,rename,suggestion,delete}` 及适用的阅读和草稿回归。核实较旧 Main/Task 行可见、搜索排序、宽屏留栏、并排与窄屏返回及切换，草稿、引用、待发附件和流式回复保持。
- [x] 3.2 同机对照改前与实现版的独立生产构建，按设计预热并重复实点。列出环境、逐轮数据、中位数与波动，确认长列表重开到可操作有可复测改善、短列表与收起无明显退化，且未将等待转移到首次悬停或点按；核对 `git diff --check` 及当前 change 严格校验结果。
