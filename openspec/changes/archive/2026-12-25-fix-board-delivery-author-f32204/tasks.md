# Tasks

## 1. 修正已完成卡片的预览来源

- [x] 1.1 在 `tests/task-events.test.ts` 等现有预览测试中按截图事件顺序构造正式结果、TaskLead 成功提交、空收尾和 Main 转发，先复现误显示。补充历史同名成员、缺少或不匹配的提交依据以及转发前后到达的真实停止事件，断言身份种子、摘要开头、提交时间与后续事件顺序。
- [x] 1.2 在 `src/web/logs.ts` 的卡片预览中核实当次公开提交，排除完成转发及空收尾对可读行的覆盖，保留真实后续事件。运行 `pnpm exec vitest run tests/task-events.test.ts tests/workbench-task-reads.test.ts`，验证两种预览末行一致、未知身份不冒认、团队合并和普通流式预览未变。
- [x] 1.3 在 `src/web/main.tsx` 传入同任务结果和所需标识，校准预览刷新依赖并复用原 `CardLog`。运行 `pnpm typecheck`，确认未引入独立请求或原型控件。同步 `docs/usage.md` 与 `docs/usage.en.md` 的看板说明，核对两语 README 对应入口、链接与实际行为，运行 `git diff --check`。
- [x] 1.4 沿用 `tests/e2e-server.ts` 和 `tests/browser/task-log-records.spec.ts` 的隔离测试方式补充简中、英文用例。执行 `pnpm build` 后运行 `pnpm test:e2e tests/browser/task-log-records.spec.ts --workers=1`，核对实时提交、转发、刷新及历史打开、后续停止，确认卡片仍为单行、成员与进度不变、点击仍进入同一详情，团队日志和会话原消息未改。
