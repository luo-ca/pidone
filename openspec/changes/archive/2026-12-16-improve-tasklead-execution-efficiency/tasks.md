# Tasks

## 1. 固定基线并分离验收材料

- [x] 1.1 在修改产品前，按 [设计的三组对照](design.md) 从含编排和故障隔离的当前工作区留存 A 的隔离源码与构建。复用 `scripts/harness-comparison.ts` 核对运行包、角色包和依赖摘要，用 `tests/harness-comparison.test.ts` 验证未声明差异被拒绝，记录复建方法到 `docs/validation.md`。
- [x] 1.2 在 `scripts/harness-trial.ts` 分开传入实施 TODO 与完整验收条件，核对编排、Harness 配对和选档样本等调用方。为生成的实际工件加测试，验证清单非空、整合后行为仍在验收条件、原混合样本可单独复现。历史输入与结果保留原标识。
- [x] 1.3 扩展隔离验收入口及统计，保留原三槽和八槽对照。用 `tests/orchestration-metrics.test.ts` 的手工时间线验证三阶段、交付后请求、HTTP 重试、未知项、未交付分母和整组排除。将分组、复验命令与统计口径写入 `docs/validation.md`。
- [x] 1.4 在独立的 PiDone 固定提交副本固化一项跨服务端与工作台的真实任务，明确可观察行为、写入边界、定向测试和浏览器断言。验证初始版本确实缺少该行为，保留可重置的源提交、材料摘要和独立复验入口。

## 2. 规划、首次读回和分工

- [x] 2.1 更新 `src/harness/main/skills/openspec-propose/SKILL.md` 和默认 TaskLead 包，分开实施清单与整合后验收。在 `tests/harness.test.ts` 和 `tests/harness-runtime.test.ts` 验证包加载、已评审工件交接和旧计划修订边界。更新 `docs/harness.md` 的提案示例及 `docs/usage.md` 的 TODO 与最终完成说明。
- [x] 2.2 在 `src/server/runtime.ts` 为默认 `task_start` 提供 Worker 候选索引。用 `tests/runtime.test.ts` 与 `tests/external-skills-runtime.test.ts` 覆盖角色隔离、空选择、读取失败、启动后失效、计划消失和取消。对照自定义包与 `task_continue` 原输入，在 `docs/harness.md` 更新字段表。
- [x] 2.3 在 `src/harness/task-lead/instructions.md` 合并重复的首次取数要求，保留真实工件核对，写清连续小步骤、可并行模块、最小契约和独立验收的分工依据。用 `tests/harness.test.ts` 验证唯一指令来源，并核对 `docs/harness.md` 的依赖和复测示例与现有编排约束一致。
- [x] 2.4 在隔离项目用真实默认 Main 生成带整合后行为的提案，再让默认 TaskLead 核对混合旧清单与正常计划。对照评审内容、受理前工件、实际委派和候选提交，记录无提前勾选、无丢失验收条件、缺口才补查的实际表现，单列未达预期情况。

## 3. 工具反馈与逐步交付

- [x] 3.1 在 `src/server/worker-dispatch.ts`、`runtime.ts` 明确委派两种输入，保留顶层对象与严格校验。在 `tests/worker-dispatch.test.ts` 和 SDK 工具测试中回放混用、原 ID 修正、合法单项和无效批次，确认错误可定位、无敏感正文、无部分受理。同步 `docs/harness.md` 的参数示例。
- [x] 3.2 在 `src/server/engineering.ts` 与 `runtime.ts` 补充实际未完成项、候选版本和最新失败依据。用 `tests/engineering.test.ts`、`tests/runtime.test.ts` 覆盖自定义追踪路径、空项、截断、不可读、仅清单改变、较新失败、未整合预览与同一阻塞不重试。核对旧错误字段并更新 `docs/harness.md`。
- [x] 3.3 更新默认 TaskLead 的逐步收尾方法，按实际缺口选择检查、整合和复验时点。回放无效预览与重复整合，确认未修改证据门槛。独立构建并锁定 B，用与 A 一致的隔离材料做真实模型试跑，核对任务阶段、工具反馈和交付证据，保留 B 的源码与构建身份。

## 4. 已确定步骤的组合交付

- [x] 4.1 将现有单步操作拆出可在已持有排他权时复用的执行部分。用 `tests/runtime.test.ts`、`tests/engineering.test.ts` 回归单步操作、Worker 占用、同目标分支串行、用户未提交与已暂存内容保护、检查期间输入变化和原有阻塞恢复。
- [x] 4.2 在正常后台 TaskLead 增加 `run_delivery` 的严格整体验参与一次独占执行。用受控 SDK 验证末段参数非法时零工程副作用、成功时各阶段顺序和版本归属、缺浏览器步骤时停在预览、并发派工及第二次调用不能插入。同步 `docs/harness.md` 的参数、回执和单步使用范围。
- [x] 4.3 逐阶段注入非零退出、冲突、目标变化、预览失败、浏览器失败和未确认写入。在 `tests/runtime.test.ts` 与工程回归中核对首错即停、实际检查可查、合入后只补缺口、重启后核实调用影响、无重复合并或交付。同步 `docs/usage.md` 的失败与继续边界。
- [x] 4.4 交错组合执行与前台对话、用户回答、Main 等待、撤销、暂停、删除、目标更新、停服及 Lead 故障。用 `tests/harness-runtime.test.ts`、`tests/model-retry-sdk.test.ts` 和 Runtime 测试核对旧轮次不推进、占用释放、答案只交接一次、正常收尾与唯一通知。
- [x] 4.5 在默认 TaskLead 包说明何时提交确定步骤、何时观察页面再决定，保留进展告知与结果复核。核对构建后工具可见性、真实检查记录和逐步回退，锁定 C。将组合工具实际使用与未使用两类样本的取证方法写入 `docs/validation.md`。

## 5. 双模型对照与整体回归

- [x] 5.1 按 [设计](design.md) 使用 Terra、OpenCode DeepSeek 分别在局部修复、八模块和依赖链中轮换 A/B/C，每模型每场景至少三组。逐次核对构建、模型、档位、派工、交付与独立行为复验，保存失败、重试和未交付记录。
- [x] 5.2 对 1.4 的真实多模块任务执行相同的双模型轮换，每模型至少三组。核对跨模块行为、验收条件、真实整合版本和工作区保护，将大型样本与小型样本分列。
- [x] 5.3 在 `docs/validation.md` 历史区域记录逐组脱敏数据和配对汇总。分别核对 B 对 A、C 对 B、C 对 A 的收益、错误与不确定性，按证据确定默认包是否优先使用组合调用，同步角色方法、对应测试和说明。若改变默认行为，复验最终构建并单列结果。
- [x] 5.4 运行 `pnpm typecheck`、`pnpm test`、`pnpm build` 和 `openspec validate improve-tasklead-execution-efficiency --type change --strict --no-interactive`，对照已构建的默认包、原单步交付、Worker 编排和 Lead 故障隔离回归，记录实际结果。
