# 版本化交付验收记录

本记录针对本变更新增的流程。开发 Task 自身由启动它的旧版 PiDone 运行；该 Task 的合并、运行和完成事件不作为新交付流程的验收证据。下列定向结果来自任务工作区、Node 24.2.0、pnpm 10.29.2、系统 Git 2.52.0；不是当前整合版的最终门禁。

## 已取得的定向证据

| 范围 | 复验入口、已观察结果 | 未由此证明 |
| --- | --- | --- |
| AC02 / AC10 / AC20：确认及策略冻结 | `pnpm exec vitest run tests/delivery-confirm-api.test.ts tests/delivery-contracts.test.ts --maxWorkers=2`：12 项通过。使用隔离 Git、真实 HTTP/SQLite 和受控 SDK，覆盖旧客户端默认、无效参数、真实冲突后重试、同提案去重、保存策略及后续目标修订。 | 送审到批准、合并或合并后完成。 |
| AC03 / AC04 / AC05 / AC19：来源、文件和运行 | `pnpm exec vitest run tests/preview.test.ts tests/delivery-evidence.test.ts --maxWorkers=2`：25 项通过。实际回环应用、Chromium 行为与 PNG；读取登记材料、校验摘要、拒绝错版/跨任务/越界/更新后的字节。 | 工作台通过 Runtime 操作这些同版入口；真实模型的证据选择。 |
| AC02 / AC15 / AC20：准备实际候选 | `pnpm exec vitest run tests/delivery-engineering-prepare.test.ts tests/delivery-workspace.test.ts --maxWorkers=2`：19 项通过。真实 Git 中核对双亲、归档、候选独立性，拒绝替换/脏工作树；准备不改目标。已有 `tests/engineering.test.ts` 70 项在应用防护接线之前通过。 | 新应用路径的授权复核与恢复；应用写点变动后须重新回归。 |
| AC02 / AC10 / AC14–16 / AC20：受保护 Git 发布 | `pnpm exec vitest run tests/delivery-engineering-apply.test.ts --maxWorkers=1`：13 项通过。真实 `reference-transaction` 准备阶段撤销授权时目标不写；另在索引发布后、引用提交前撤销，恢复原索引、文件和暂存内容。检查目标前移、响应丢失、同步受阻与只补剩余步骤。此修复后 `pnpm typecheck` 通过。 | 历史版本迁移续接，以及不同进程的整条验收。 |
| AC06 / AC11–14 / AC16 / AC19–20：持久化与投影 | `pnpm exec vitest run tests/delivery-store.test.ts tests/task-elapsed-store.test.ts tests/store.test.ts tests/message-center.test.ts tests/evolution.test.ts tests/delivery-confirm-api.test.ts --maxWorkers=4`：54 项通过。磁盘 SQLite 重开、旧库兼容、回滚、决定互斥、同 SHA 分阶段门禁、待审停表、独立提醒。`tests/task-events.test.ts` 另验证迟到快照不恢复旧审核。 | 独立服务进程重启、原会话只按需运行、真实应用/同步。 |
| AC02 / AC17 / AC18：实装提案与四列看板 | `pnpm build` 后 `pnpm test:e2e tests/browser/delivery-board.spec.ts --workers=1`：3 项通过。真实创建请求冲突、键盘重试和保存；换提案与看板状态采用受控 HTTP 数据，仅验证呈现。运行目录 `test-results/b4b3869d-e732-4577-90f9-d88529b5f150/1/results/` 含英 390px／中文桌面提案及中文 390px／停靠 Chat 看板截图。接入共享壳后重新构建，串行合跑 `delivery-board.spec.ts`、`task-elapsed-layout.spec.ts`、`task-detail-reflow.spec.ts`：11/11，通过相邻详情页签、键盘返回和 360px 时长检查（`test-results/3d358aa6-21ee-4f3a-888b-faafd6b1ca77/1/`）。 | A v1 验收正文、原 TaskLead 的宽窄屏往返与通知深链；看板过列的真实 Runtime 时点。 |
| AC06 / AC12 / AC15 / AC16 / AC18：检查门槛、提醒事件和版本导航 | `pnpm exec vitest run tests/delivery-store.test.ts tests/delivery-verification.test.ts tests/delivery-review-navigation.test.ts tests/alerts.test.ts tests/i18n.test.ts --maxWorkers=4`：28 项通过。覆盖候选/正式阶段不能混用、最新失败、实例变化、登记的浏览器事实、提醒的原 Main 事件身份以及失败不跳最新版。 | 已装配共享详情上的真实系统通知点击，完整 Runtime 和 HTTP 决策。 |
| AC03 / AC10 / AC14 / AC16 / AC19：HTTP、凭据与 Monitor | `pnpm exec vitest run tests/delivery-api-boundaries.test.ts tests/delivery-confirm-api.test.ts tests/app.test.ts tests/monitor-delivery.test.ts tests/monitor-api.test.ts tests/chat.test.ts --maxWorkers=3`：40 项通过。真实 HTTP、代理、凭据重验、冻结字节和实际 Git 差异；决定竞争用真实 SQLite CAS 与受控回调。 | 真实整合并发、恢复，以及实装审核页消费。 |
| AC01 / AC05–09 / AC11 / AC13–16：Runtime 主路径 | `pnpm exec vitest run tests/runtime-delivery.test.ts --maxWorkers=1`：5 项通过。受控 SDK、真实 Git、磁盘 SQLite 重开、受管 Web 与 Chromium；覆盖自动应用、同版检查失败、问题不代批、原会话退改、并发决定、目标前移和 Git 写入已发生但结果丢失。 | 独立服务进程重启、真实模型。 |
| AC17–19：共享验收壳与事件 | `pnpm exec vitest run tests/i18n.test.ts tests/task-events.test.ts tests/delivery-review-navigation.test.ts tests/alerts.test.ts --maxWorkers=2`：39 项通过。精确版本定位、重连和失效重读、提醒和双语。 | 实装 Chromium 中的同会话请求、焦点恢复和用户决定。 |
| AC20：角色加载 | `pnpm exec vitest run tests/harness.test.ts tests/agents.test.ts --maxWorkers=2`：47 项通过；另以 `PIDONE_TEST_HARNESS_ROOT="$PWD/dist/harness" pnpm exec vitest run tests/harness.test.ts` 验证构建包，10 项通过。 | Runtime 最终工具注册仍须联调；真实模型会自主选证、恰当地理解追问与退改、停止与实际复工。 |

另复跑 `pnpm exec vitest run tests/prototype.test.ts --maxWorkers=2`：16/16，验证无关原型不进入 TaskLead 输入，且不能补足正式交付门槛。`pnpm exec vitest run tests/task-elapsed-store.test.ts tests/task-elapsed-runtime.test.ts tests/agent-execution.test.ts --maxWorkers=3`：35/35，磁盘 SQLite 关闭重开后仍停表，批准及明确退改才接续既有时长。

## A v1 实装浏览器主链

`f-browser-review`（`W-4d7bdb7e101a`）在隔离副本以 Node 24.20.0、Git 2.52.0 执行 `pnpm build && pnpm test:e2e tests/browser/delivery-review.spec.ts`，首次与复跑均通过。实装 Chromium、真实 HTTP/SSE、Git、磁盘 SQLite、候选及正式 Web 进程；仅 SDK 角色行为与浏览器 Notification 宿主受控。原 TaskLead 追问、运行和补证不授权；v1 退改保持可读，v2 独立批准；目标只在真实决定后更新，合入后独立复验才完成。截图/Markdown/CSV/测试与实际运行均在页面取件。验证 Main、消息中心及旧 Notification 回调进入绑定版本、草稿与键盘返回，1440px 简中/英文、360px 英文、390px 简中，无整页横溢。

实装证据：`/home/p/.pidone/runtime-tmp/delivery-browser.XOHACY/test-results/a01c35aa-e192-4204-b8a6-c83d48f30952/1/results/delivery-review-a-real-Web-b74d8-ion-bound-workbench-actions/`（隔离 Task `T-1fce28d924b9`，9 张截图，含合入未完成及完成两态）。未以系统通知回调替代原生系统托盘验证。录屏与对照复跑（`W-02f6ad5dd2b1`）Chromium 1/1：真实录制计数器并冻结 14,644 字节 WebM，实际播放推进时间，完成后 v1 的字节不变；v2 对照通过安全 HTTP 取两份不同候选的冻结文档并核对字节和渲染文本。录屏及截图保存在 `/home/p/.pidone/runtime-tmp/delivery-media.m8ShqI/test-results/06bb3612-696d-4295-bd61-4da1e179914b/1/results/delivery-review-a-real-Web-b74d8-ion-bound-workbench-actions/`。

合入后失败分支（`W-88454ce23c92`）Chromium 1/1：人工批准后真实 Git 指向原候选；同 SHA 的候选检查退出 0、独立正式检查退出 1，精确区分「已合并但复验未通过」和完成；保持进行中且无再次批准或正式入口。证据 `test-results/7efd07a5-d949-40c6-983d-9a1c06cb00a8/1/results/delivery-review-a-failed-p-9183a-y-in-progress-not-completed/T-10e9f9419bb0-post-merge-failure.json`。

## 真实上游模型：自动与人工路径

修复验收脚本的卡片定位后，`pnpm exec tsx scripts/verify-delivery-review.ts --scenario=auto --minutes-per-scenario=20` 通过。隔离项目中，真实 Main 给出评审提案，用户按默认自动模式创建；真实 TaskLead 与 Worker 完成开发、选择证据并无人值守交付，全程未进入待审核。目标 reflog 只有一次推进，正式提交 `3557e68a55efc424cc9931ce9a88cba721a84dd5` 为实际候选；来源 `check-e5578ba0d7b8`，候选 `check-6b7b31afb045` / `browser-0839f59fc18e`，合入后 `check-fca58408d9bc` / `browser-534a1f3cab64`。最终从工作台打开正式成果，实际计数 `0 → 1 → 0`。脱敏记录与截图：`.pidone/delivery-review-acceptance/run-tDPgoo/auto/{evidence.json,formal-app.png}`。该场景不替代重启、并发故障、原生系统通知、窄屏或人工路径验收。

`pnpm exec tsx scripts/verify-delivery-review.ts --scenario=human --minutes-per-scenario=30` 最终通过（`.pidone/delivery-review-acceptance/run-GF9D5C/human/`）。真实 Main 送评审，真实原 TaskLead 自主选择材料；v1 待审无自主调用、停表并保留同一会话。项目 Runtime 重建后原候选可查看，按需启动新实例，在实装工作台打开并验证 `0 → 1 → 0`。普通追问不复工、不授权；同一候选证据由 3 条追加为 4 条。验收页明确退改后原 Task 重送 v2；旧版可读不可批准。v2 在待审页独立试用，当且仅当该版显式批准后，目标 reflog 一次推进至 `1936aa4cad6136933ef2e5ed9c926767ecb72d5f`。候选 `check-7c36c4c76587` / `browser-346d5d5ca358`，正式复验 `check-3fcb0bb802ee` / `browser-1580da42f887`；完成后从工作台打开正式成果并实际试用。保留脱敏 `evidence.json` 及 `candidate-v1.png`、`candidate-revised.png`、`formal-app.png`。没有将本场的 Runtime 重建等同于独立服务进程重启。

## 正式候选仍须补证

### 重启、并发与升级兼容记录

- 独立进程（`W-cf10dc2f0fb7`）：`PIDONE_TEST_DELIVERY_TRACE=1 pnpm exec vitest run tests/delivery-restart-race.test.ts --reporter=verbose --disableConsoleIntercept` 1/1。三次启动复用同一磁盘 SQLite，两个待审任务不后台唤醒、停表、保留原会话和静态材料；一个任务按需运行实际 CLI 并原版补证 2→3 条。第三个自动任务将目标从 `375a81e9` 推到 `d5ded313`，原 alpha 候选 `36da8a26` 被拒；重送 v2 再退改为 v3。批准/退改返回 202/409，模拟响应丢失后再次提交被拒。v3 写目标至 `d9fe860a` 后故障只卡源码同步；重启只补同步和验证、无重复目标事务。`check-171ec765875d`（detached 候选）与 `check-278debc21a1d`（同步后正式任务分支）是同 SHA 的两次独立 CLI 检查。受控 SDK、正常服务退出，未验证实际 SIGKILL 窗口。
- 旧版续接（`W-45e68d7fe168`）：`pnpm exec vitest run tests/delivery-legacy-recovery.test.ts tests/runtime-delivery.test.ts tests/delivery-store.test.ts tests/delivery-engineering-apply.test.ts tests/delivery-restart-race.test.ts` 32/32。只在明确继续后，根据真实 Git 核查旧合入、补同步及独立正式复验；无候选、无历史审批、无第二次目标更新。覆盖错误历史、目标已前移、索引锁、重启、旧检查不充数和新静态证据复读。受控 SDK、磁盘 SQLite、Git 和实装 Chromium。

## AC01–20 对照

| 条件 | 主要可复查依据 |
| --- | --- |
| AC01 | 真实模型自动路径、`runtime-delivery`：默认策略，未进入待审核，一次 Git 应用，独立正式复验后完成。 |
| AC02 | `delivery-confirm-api`、`delivery-board`、真实人工浏览器：创建策略与失败重试；送审、试用、补证前后目标不变。 |
| AC03 | `delivery-evidence`、`delivery-verification`、`delivery-api-boundaries`：非空、绑定与完整性，受管 HTTP 读件。 |
| AC04 | 实装浏览器：截图、文档、CSV、命令、测试、实际应用、真实 WebM 播放和双版本对照。 |
| AC05 | 实装浏览器停启候选；进程重启后实际 CLI，原 Lead 与临时 Worker。真实模型同一原会话重启新实例并更新工作台证据。 |
| AC06 | `runtime-delivery`、`delivery-verification`：同版追加、最新失败与真实复测；受控浏览器和独立进程检查同版。 |
| AC07 | `runtime-delivery`、`delivery-store`、实装浏览器：追问与已读均不授权；真实模型追问仍待审、未改变 Git 目标。 |
| AC08 | `runtime-delivery` 原会话明确退改；实装浏览器退改，观察原 Task 和原会话。 |
| AC09 | 实装浏览器与独立进程：新候选、新版本、新提醒，旧版证据与意见只读。 |
| AC10 | `delivery-confirm-api`、`delivery-api-boundaries`、`delivery-engineering-apply`：策略不变、决定凭据与锁内复核，旧工具不能批准。 |
| AC11 | `task-elapsed-*`、独立进程与真实模型人工送审：停表、无空闲执行、按需记录。 |
| AC12 | `delivery-store`、独立进程：两条独立提醒与第三项自动交付；处理时未激活另一项。 |
| AC13 | 独立服务进程及同进程 Runtime 重建；持久状态、历史、暂停和删除由 Store/Runtime 分项验收。 |
| AC14 | 真实 HTTP、SQLite 与 Git：竞态、重复、过期和丢响应不重复合入。 |
| AC15 | `delivery-engineering-{prepare,apply}` 与跨进程目标漂移：严格绑定候选，授权失效后再准备。 |
| AC16 | `delivery-restart-race`、独立正式复验、实装失败页与旧版续接：只补缺项，失败不报完成。 |
| AC17 | `delivery-board`、`task-elapsed-layout`、实装浏览器、真实模型自动任务；DTO 布局测试不用于替代生命周期。 |
| AC18 | A v1 双语桌面和窄屏、实装回焦和草稿、Main 与消息入口、受控 Notification 回调（非系统托盘）。 |
| AC19 | 实装 v1 历史与冻结录屏/对照，`delivery-evidence` 与重启后静态读件；失效操作不回落到新版。 |
| AC20 | 旧版真 Git 续接，工程保护、独立进程、分阶段 Web/非应用验证、双语和 Harness；最终门禁见下。 |

### 最终验证与历史失败
- `scripts/verify-delivery-review.ts --dry-run --scenario=both` 已核对环境隔离（不调用模型）；实际使用步骤见 [验证指南](../../../docs/validation.md#交付证据与人工验收)。真实上游首次自动路径已实际完成，观察到 `source`、`candidate`（测试与行为）、`integrated`（测试与行为）五条正式检查；验收驱动随后因卡片选择器匹配两个元素而退出，未取得浏览器正式入口证据，暂不计整条通过。首次人工路径同样实际进入待审核并生成独立提醒，但在打开候选验收时触发同一选择器错误，未进入决定环节。首跑记录 `.pidone/delivery-review-acceptance/run-Z0QURU/`；修正定位后自动全链通过；人工重跑 `.pidone/delivery-review-acceptance/run-5cZGQf/` 验证了送审、待审停止、同 Runtime 重开和原材料静态可读。恢复后真实 Lead 启动并确认页面可达，但只在聊天贴链接，没有对新实例执行浏览器行为或提交同版运行证据；工作台没有报在线，试用等待超时。补充 Harness 明确新实例需用实际行为结果更新同版入口后，第三次实测 `.pidone/delivery-review-acceptance/run-NP7SPg/` 在 Main 写提案时上游响应流中断，没有到达 Task 创建。随后重试 `.pidone/delivery-review-acceptance/run-GF9D5C/` 已通过，见上方独立取证；保留此前失败而不覆盖。
- 工程故障回归续接（`W-e44fec108a73`）：完整 `pnpm exec vitest run tests/engineering.test.ts` 71/71，真实 Git 的索引锁、本地碰撞、取消和同步重试不重复推目标。中途 `pnpm test --maxWorkers=4 --reporter=dot` 为 952 通过、1 跳过、5 失败；均是已定位的重复成功唤醒或阻塞重试回归（`tests/runtime.test.ts`），不是最终门禁。修正后 `pnpm exec vitest run tests/runtime.test.ts tests/harness-runtime.test.ts tests/runtime-delivery.test.ts --maxWorkers=3` 146/146（`W-be345a729807`）。Node 24.20.0 全量并发一轮 960 通过、1 跳过、2 失败，均是未改动的 `model-retry-sdk.test.ts` 定时用例；回到仓库 Node 24.2.0 串行该文件 68/68，再跑全量。串行实装相邻浏览器初跑 70/75，新增主链及正式失败分支均过，五项旧夹具适配四列、三页签后定向 5/5（`W-d6e68a91acfa`），再跑完整相邻 Chromium 75/75：`test-results/88b44ac5-8f76-47f3-a8b0-c4f4e8418db1/1/`。Task 会话命名（14/14，`W-6a84803257ab`）及 TaskLead 补充材料（19/19，`W-95c33bedf390`）已各自修正排队夹具误触发自动调度，保留真实会话断言。正式来源检查 `check-65a4ae229e00`：91 个文件 961 项通过、2 项跳过，类型检查、构建、构建包 Harness 与双语测试 15/15，严格 OpenSpec 通过。实际归档和整合完成后再独立验证；本记录中的定向结果不替代正式门禁。
