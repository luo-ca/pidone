# Tasks

## 1. 实施准入和策略事实

- [x] 1.1 在共享契约、Store 和 Runtime 中复用持久事件保存本版 `executionStrategy` 与 `strategyReason`，按 Task、目标版本及真实执行关联，向原 TaskLead 恢复输入提供已确认决定。扩展 `tests/store.test.ts` 和 `tests/runtime.test.ts` 验证重复提交幂等、冲突和旧版本拒绝、重开数据库可读及历史缺失不补造。
- [x] 1.2 扩展既有进展工具的策略形式并接入 Pi 调用前校验，保留普通进展、自定义包及原委派契约。用 `tests/agents.test.ts`、`tests/harness-runtime.test.ts` 的受控 SDK 响应核对同一回复先声明后执行，缺字段、策略被拒、计划不符或暂停时同批依赖动作未执行，正常路径无独立判断请求。
- [x] 1.3 让 Single 在直接实施前通过现有真实计划及版本检查，首个获准实施动作实际启动才置位开工。阻止 Single 实施委派，保留 Multi 原有准入、初始化、实际开工及调度。运行 `pnpm exec vitest run tests/runtime.test.ts tests/store.test.ts tests/task-elapsed-runtime.test.ts`，覆盖纯读取、声明后停止、无效 TODO、初始化失败、同版恢复、换版及计时不重置。
- [x] 1.4 在 `docs/harness.md` 记录声明参数、控制阶段边界、旧包及既有任务的续接方式。对照工具回执与恢复输入检查示例，不增加新的角色授权或 OpenSpec 字段。

## 2. 默认角色与统一交付

- [x] 2.1 在 TaskLead 默认包内集中策略选择段，保留计划读回、独立性与收益判断、用户明确例外、Single 连续实施和 Multi 的依赖与复核方法。同步 Main 职责描述。扩展并运行 `pnpm exec vitest run tests/harness.test.ts tests/harness-runtime.test.ts`，核对实际加载的指令、角色隔离、原生工具、旧包兼容与无重复策略 Prompt。
- [x] 2.2 贯通两种策略下的修复、暂停恢复、目标更新、事故后核对和退改。扩展 `tests/runtime-delivery.test.ts`、`tests/runtime.test.ts`，验证零 Worker 正式交付、旧证据失效、Single 定向修复、Multi 结算、控制阶段禁止实施、待审核补证与退改授权，保留 Web 及非应用的实际复验要求。
- [x] 2.3 更新 `docs/harness.md`、`docs/usage.md` 和中英文 README 中受影响的职责与开工说明。核对临时运行、用户确认及正式交付入口保持原有行为，删除与 Single 冲突的无条件委派说明，保留历史实验记录。

## 3. 看板和运行详情

- [x] 3.1 在现有监视查询与刷新路径提供本版公开策略、理由和已开工实施人数。运行 `pnpm exec vitest run tests/monitor.test.ts tests/monitor-api.test.ts tests/monitor-execution.test.ts`，核对跨目标、排队、临时验收、同名成员、历史缺失、重连与隐私边界。
- [x] 3.2 在「运行详情 → 执行与交付」展示策略与理由，沿用现有控件和主题，保留真实成员与初始页签。同步中英文固定文案及 `docs/usage.md` 的查看说明。执行 `pnpm exec vitest run tests/i18n.test.ts tests/task-elapsed-presentation.test.ts tests/evolution-layout.test.ts`，核对两条路径的归列和时长。
- [x] 3.3 补齐受控服务和浏览器用例，先 `pnpm build`，再 `pnpm test:e2e tests/browser/monitor.spec.ts tests/browser/delivery-board.spec.ts tests/browser/delivery-review.spec.ts --workers=1`，验证策略先于开工、无虚拟成员、实际人数刷新、长理由双语窄屏、焦点返回、暂停恢复和待审操作。

## 4. 三组基准与报告

- [x] 4.1 在 CLI 和运行计划中为 modules 加入显式 `--auto`，按题、轮次和组别校验顺序及样本数。扩展 `tests/harness-benchmark.test.ts` 覆盖 36 个唯一组合、循环换序、非法组合调用前失败、旧双组及旧版对照读取。
- [x] 4.2 从同一候选构造三份默认角色包，仅替换策略选择段。使用中性题面和相同的计划、种子与锁定验收器。以隔离构建及受控 SDK 测试核对三组实际基础认知、输入路径、Runtime、固定档位与摘要，确认原 Team 仍委派，旧式 Solo 不混入三组。
- [x] 4.3 分别记录正式交付、整合版本独立复验及策略核验，保存本地策略依据和请求、用量、重试、分工与重叠事实。添加受控样本验证 Auto 两条路径、强制组不符、遗漏声明、Single 尝试委派、Multi 未开工、串行双 Worker、验收器被改写及策略失败仍有独立质量结果。
- [x] 4.4 补齐三组报告、历史分组及显式导出。测试每题中位数后择快、220/210 示例、负值、分母无效、失败与缺测子集、费用不可用、Token 不完整和公开字段白名单。运行 `pnpm exec vitest run tests/harness-benchmark.test.ts tests/harness-comparison.test.ts`，核对历史结果可读取且不混算。
- [x] 4.5 在 `benchmarks/harness/README.md` 和 `docs/validation.md` 说明参数、构建来源、三组差异、串行顺序、统计口径、独立复验与公开导出限制。用 `pnpm benchmark run --help` 和受控报告核对命令与计算示例。

## 5. 整体验证与 Terra 实测

- [x] 5.1 执行 `pnpm typecheck`、`pnpm test`、`pnpm build` 及受影响的浏览器回归，核对构建后默认角色资源与源码一致。记录受控验证命令、结果及未覆盖项，和真实模型证据分开。
- [x] 5.2 锁定包含全部候选改动的 Git 提交，确认基准脚本、题面、校验器和构建来自一致版本。用 `pnpm benchmark models` 核对唯一选定的 Terra 连接，检查预检输出中的候选与各组身份，避免测到旧 HEAD 或不同连接。
- [x] 5.3 仅运行 `pnpm benchmark run --model gpt-6.1-terra --suite modules --fixed-thinking medium --repeats 3 --auto` 的同批 36 个正式样本。核实每组 12 项、每题每组三轮、默认三槽、实际档位与相同代码起点，保留全部结果和失败原因，中断或未执行如实标明，不用其他模型或历史成绩补齐。
- [x] 5.4 核对本地 `.pidone/harness-benchmark/<run-id>/run.json` 与 `report.md`，按样本核实决策与首动作共用回复、实际并发、正式交付和独立复验。复算通过率、耗时、Token、可核实费用与 Routing Regret，给出批次 ID、版本、可比覆盖范围和局限。无可信费用时标记不可用，不预设胜者，不自动发布。

## 6. 首轮实测后修正（仅受控复验）

- [x] 6.1 把策略、理由与首动作收进一次 `report_progress` 调用。更新 TaskLead、运行时和文档，用 SDK 受控回复验证直接写入及真实委派嵌套执行、重复提交不重放、失败阻断和原进展兼容。
- [x] 6.2 保留原 36 次实测，核对修正版受控验收与真实批次证据分离。运行类型检查、相关回归、构建及 OpenSpec 严格校验，不追加真实模型请求。

## 验证记录

- 受控检查使用 Node 24、pnpm 10.29.2、Git 2.52.0 和隔离临时目录。Node 24.2.0 下 `pnpm test --maxWorkers=5` 的 93 个文件全部通过，1,070 项通过、1 项跳过。补充计划工件修订和非法枚举覆盖后，`pnpm exec vitest run tests/agents.test.ts tests/runtime.test.ts -t 'admits Single|pairs a strategy'` 七项通过。`pnpm typecheck`、`pnpm build` 和 `diff -rq src/harness dist/harness` 通过。
- 基准受控检查 `pnpm exec vitest run tests/harness-benchmark.test.ts tests/harness-comparison.test.ts --maxWorkers 4 --reporter=verbose` 通过 43 项，含 T09 的两条策略和缺失声明时仍独立复验的样本。
- 构建后以 Node 24.20.0 运行 3.3 的浏览器命令，19 项通过。24.2.0 的浏览器启动遇到 `Unexpected module status 3`。24.20.0 全量测试有两个 SDK 模拟时钟用例等待超时，在未改动基线 `1d547fb` 可独立复现，两项均在 24.2.0 通过。受控结果不用于推断真实模型效率。

### Terra 首轮实测

候选 `52da9f870367fad301754577f6a170b16b4579a9`，本地批次 `20261216T024914Z-abb5d6c8`，按 5.3 命令执行，Node 24.20.0。逐次核对固定模型与档位、起点、角色包和 Runtime 摘要、受保护的校验器、实际整合版本、事件、模型响应中工具调用顺序以及完整 Token 覆盖。下表展示 12 个样本各自的原始合计，仅供诊断。

| 组 | 正式交付 | 独立复验 | 同回复 | 合计秒 | Token | SDK 尝试 / 重试 | 实施 Worker / 有重叠的样本 |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| Auto | 12/12 | 12/12 | 0/12 | 1591.2 | 3,259,661 | 160 / 1 | 0 / 0 |
| Solo | 12/12 | 12/12 | 0/12 | 1618.2 | 3,190,228 | 158 / 1 | 0 / 0 |
| Team | 12/12 | 12/12 | 0/12 | 2535.9 | 5,112,327 | 320 / 4 | 23 / 4 |

Auto 全选 Single。36 次均单独发出策略调用，下一回复才调用 bash（17）、write（7）或 delegate_worker（12）。三组均为 `unpaired_action`，命令退出码 1，综合通过 0/36。可比覆盖 0/4，正式节省率及 Routing Regret 不可计算，实际费用不可用。报告保留在本机批次目录，不发布。后续单次工具调用修正未经真实模型复测。

下表按每题三轮列出原始耗时中位数（秒），用于定位行为差异。并发峰值列按轮次排列。

| 任务 | Auto | Solo | Team | Team 峰值 |
| --- | ---: | ---: | ---: | --- |
| T09 | 120.9 | 141.9 | 186.4 | 1 / 1 / 1 |
| T10 | 132.8 | 136.6 | 256.0 | 1 / 1 / 1 |
| T11 | 111.8 | 139.9 | 154.1 | 1 / 2 / 2 |
| T12 | 151.3 | 140.0 | 243.0 | 3 / 1 / 3 |

每组均使用同一连接、同一档位和三槽配置。Team 中 4 个样本有实际重叠，不能用委派数替代真实并发。Auto 未选择 Multi，这批结果不足以验证真实模型能否识别值得并行的工作。

### 单次工具调用修正的受控复验

- Node 24.2.0 下 `pnpm test --maxWorkers=5` 通过 93 个文件，1,077 项通过、1 项跳过。`pnpm exec vitest run tests/agents.test.ts -t 'binds strategy|at the Worker gate'` 通过 16 项。以本地模拟的 OpenAI 兼容与 Anthropic 响应驱动真实 Pi SDK，验证一次调用直接写入、委派回执、原委派入口、缺失或错配动作、计划校验失败和并列调用阻断。
- `pnpm typecheck`、`pnpm build`、`diff -rq src/harness dist/harness` 和 OpenSpec 严格校验通过。构建后使用 Node 24.20.0 执行 3.3 的浏览器命令，19 项全部通过。
- 保留原始批次和评分结果。修正后没有调用真实模型，无法据此报告新的耗时、费用、路由准确性或提速。
