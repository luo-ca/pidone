# Tasks

## 1. TaskLead 的委派与动态分工

- [x] 1.1 调整 `src/harness/task-lead/instructions.md` 的策略选择段和相邻说明。新目标沿用 `multi` 和一次首动作委派，优先一人连续完成强相关工作，独立工作按需并行。更新 `tests/harness.test.ts` 中旧默认策略断言，检查 SDK 首次请求实际加载新指导、兼容 Single 说明和完整工具。
- [x] 1.2 在同一角色包写清已有续接时机下增减分工、继续、协助、恢复和改派的判断。用 `tests/harness-runtime.test.ts` 的受控调用验证一项调查后按新事实追加独立分工、仅余一个缺口时缩回一项，保持目标版本和策略不变。复用现有依赖、写入与停写结算检查。
- [x] 1.3 同步 `README.md`、`README.zh-CN.md`、`docs/usage.md` 和 `docs/harness.md` 的当前行为说明。核对默认委派、旧目标续接与 MULTI 标签含义。调整 `tests/harness-benchmark.test.ts` 中对生产默认值的旧断言，运行 `pnpm exec vitest run tests/harness-benchmark.test.ts -t "changes only the choice in the default TaskLead package"`，确认原强制对照只替换选择段。

## 2. Worker 交接与 TaskLead 复核

- [x] 2.1 更新 `src/harness/worker/instructions.md` 和 `docs/harness.md` 的交接指导与简短示例。涵盖已完成工作、关键决策、修改范围、验证结果与证据、未解决问题和后续上下文，范围不足时写入前主动交回。用 `tests/harness.test.ts` 验证指令加载，核对结构化结果仍只有 `status` 与 `summary`，普通单项沿用文本。
- [x] 2.2 优化 TaskLead 对结算状态、摘要、直接前置与实际差异的使用，按缺口补查和复测。用 `tests/harness-runtime.test.ts` 覆盖受阻后交接已排除原因、有效产物与剩余责任，核对已结束的分工以新 ID 接替，未成功项不解锁依赖。同步 `docs/harness.md` 的复核示例，明确摘要截断、输入变化、独立验收和正式复验的处理。

## 3. 本地回归

- [x] 3.1 执行 `pnpm exec vitest run tests/harness.test.ts tests/harness-runtime.test.ts tests/worker-dispatch.test.ts`，再运行 `pnpm exec vitest run tests/runtime.test.ts -t "bounded continuation|visible task evidence|current write reviews|holds a revoked WorkItem|admits Single once"`。记录结果，核对交接、唤醒、撤销停写与兼容行为。
- [x] 3.2 运行 `pnpm typecheck` 和 `openspec validate introduce-supervised-solo-execution --type change --strict --no-interactive`，核对变更仅涉及两份角色指导、必要测试、文档和本变更工件。说明本地受控结果的证据边界，不运行大规模模型 Benchmark。

## 验证记录

2026-12-17，Node 24.2.0、pnpm 10.29.2。本机 `/tmp` 的 inode 耗尽导致首次回归无法创建临时目录，改用 `/var/tmp` 下的隔离目录重跑。新增用例已改用项目 ES2023 配置支持的 Promise 写法。

- 1.3 的策略包隔离测试通过 1 项。3.1 的三个测试文件通过 108 项，Runtime 定向回归通过 12 项。受控调用覆盖同版一人调查、两人并行、一人接替，受阻摘要和成功前置分别传递。
- 3.2 的类型检查、OpenSpec 严格校验及 `git diff --check` 通过。维护指南中的委派参数与受阻报告通过现有契约校验。
- 以上验证指令加载和受控执行流程。未运行真实模型或大规模 Benchmark，无法据此推断自主决策质量、零干预交付率或效率收益。
