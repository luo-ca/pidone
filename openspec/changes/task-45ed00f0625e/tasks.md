## 1. 用量面板

- [ ] 1.1 按 A 版实现项目总量、模型占比条与百分比、数值对齐和窄屏布局，沿用连接/历史标识及展开明细。在 `tests/browser/model-usage.spec.ts` 验证降序、原始计数占比与命中率区分、零或缺失分母、中英桌面及 360px 无横向溢出（含长名称）以及键盘展开和原有状态保留。
- [ ] 1.2 区分成功后刷新和错误后重试；补齐简中/英文文案，保留加载、空记录和成功结果。用受控响应验证刷新与重试及现有状态，运行 `pnpm exec vitest run tests/i18n.test.ts`，同步 `docs/usage.md` 的总览、占比和动作说明。

## 2. 整体验收

- [ ] 2.1 运行 `pnpm typecheck`、`pnpm build`、用量及相邻的模型设置 Playwright 回归和 `openspec validate task-45ed00f0625e --type change --strict --no-interactive`。对照已选原型和原截图验收总览、展开和 360px 布局，记录受控数据下的界面证据及实际检查结果。
