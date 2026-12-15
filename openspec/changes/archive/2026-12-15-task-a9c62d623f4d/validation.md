# Worker 团队观测验收记录

## 隔离基线

基线：`1736656cbf28a770182fe10e27600355bd1abb92`。从 Git 快照构建，仅复制同一份基准测试的请求计数和 DOM 变更观察代码，不改基线产品。Node 24.20.0、pnpm 10.29.2、Playwright 1.65.0 自带 Chromium、1440×1000、生产构建、正常 CPU、单 Playwright Worker。`/tmp` inode 已满；使用短路径、独立可写 `TMPDIR`，避免 `tsx` Unix socket 路径超限。没有清理用户文件。

实际执行：`pnpm build`；`PIDONE_TEAM_BENCH_BASELINE=1 pnpm test:e2e tests/browser/task-detail-benchmark.spec.ts --workers=1`，2 项通过。500 条原始公开事件约 60 万字符，3 个执行者。团队可见性计到最新日志、头部及关闭可用后两帧，不把首次异步摘要返回时间混入基线。

| 项目（ms） | 五次样本 | 中位数 |
| --- | --- | ---: |
| 任务首屏 | 82.9 / 46.4 / 46.3 / 66.9 / 64.2 | 64.2 |
| 团队可见 | 79.9 / 79.6 / 80.2 / 80.9 / 80.6 | 80.2 |

五次打开抽屉各 1 次 `/tasks/:id`，切团队无新增请求。独立突发样本中，160 条新公开事件前 2 次 `/tasks/:id`（含初始连接补读），更新期间任务路由 0 次。DOM 变更观察为成员列表 0、日志 29、抽屉其他区域 2，仅为 DOM 观测，不等同 React render 次数。基线构建已有 Zod 注解和包大小告警；不纳入本范围修复。

## 受控 SDK、保存与回归

Node 24.20.0、独立可写临时目录下运行活动、用量、Store、API、SSE 绕行与 i18n 的定向 Vitest：11 个文件，113 项通过。SDK 真实传输适配器用本地受控 HTTP 流，验证显式缓存字段、缺省零不被当作证据、与真实 SDK `responseId` / 最终用量对齐、保存后重读、工具等待和终态。该检查不连接真实模型服务。`tests/model-retry-sdk.test.ts` 中 TaskLead 前台/压缩、HTTP 503/目标更新两个既有用例均在等待后续 HTTP 时超时；使用 `1736656cb` 的独立 Git 快照及同一 Node、依赖、临时目录策略复现两项相同失败，未计为通过。

## 整合后的规格检查

变更的 `openspec validate task-a9c62d623f4d --strict` 在归档前通过。首次检查合并后的正式规格发现一项新增的工作台条文长度警告；将入口行为拆至场景，未改变需求语义。全库 strict 仍有 3 个规格中的既有长段落警告；与同一基础提交逐项比较，要求不新增或改变这些警告。非 strict 校验仍需通过。

## 最终候选回归及对照

Node 24.20.0，`pnpm typecheck` 通过，服务端与 i18n 等相关 Vitest 18 文件、319 项通过；定向 SDK 2 项通过，完整 SDK 的同基线超时见上。生产构建，独立 Chromium/端口，单 worker：团队、监视、详情、上下文、reflow、工作台和基准浏览器套件共 **73 项通过**。独立的真实 SSE 断开、保留旧值、重连后读到断线期间的终态及仅使用摘要入口的用例 **1 项通过**（`test-results/0d1e36c0-afe3-4f3c-903c-16f8afc9fc4a/1`），复用受控测试服务的连接中断机制，不模拟浏览器 EventSource 对象。包括仍挂载但不参与 Tab / 辅助技术导航的隐藏团队面板；其日志视口保留布局，修复切回时虚拟范围偏移。截图/运行输出在 `test-results/fd00e324-fbe7-4692-ae58-0843b6dd0aee/1`；命令与原始计时在 `.pidone/worker-observability/candidate-browser.log`。

同样的 warm-cache 1440×1000、500 条公开事件、生产构建、正常 CPU 测量，候选 Task 中位数 **68.2 ms**（基线 64.2 ms），Team **64.6 ms**（基线 80.2 ms）。候选 Task 样本 68.2、61.4、79.3、72.6、63.6 ms；Team 52.0、74.0、72.7、64.6、63.3 ms。每次打开 Team 增加一次 `monitor/team`，不发完整监视或资源 GET；160 条匹配日志突发期间 detail/monitor 请求为零，DOM 变更计数 roster 0、log 25、outside 5（基线 0、29、2）。这些是有限样本的 DOM 和网络观测，不是 React 渲染次数或长程性能保证。

## 受控 Web 与生产 API

`pnpm test:e2e tests/browser/worker-execution-detail.spec.ts tests/browser/team-observability.spec.ts --workers=1`：5 项通过。520px、无路由模拟的用例验证生产轻量摘要与执行详情：同名执行按 ID 键控、明确 60%/85%、可信 `0%`、长分工末行、指定公开结果、漏斗独立筛选及 Esc 回焦。另 4 项用例对执行详情 GET 注入受控返回，验证视口、双语、长分工、键盘、减少动态、旧日志位置、顶部入口和资料按需读取；独立项目的日志、任务 monitor 和资料走真实路由。深色通过测试覆盖既有语义色令牌，并断言弹窗背景及没有横向溢出；没有新增产品全局主题开关。团队和详情截图由 Playwright 随矩阵用例附带。该证据不代表真实上游的命名或目标质量。
