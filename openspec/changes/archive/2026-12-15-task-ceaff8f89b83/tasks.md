# Tasks

## 1. 让原执行详情承接成员信息

- [x] 1.1 在 `src/web/components/worker-execution-detail.tsx` 和对应样式、双语资源中补齐原有压力分级和活动提示，保留完整公开分工、目标、时长、模型、用量、工具、重试、错误、公开日志和结果。将 `tests/browser/task-team.spec.ts` 的压力测试改为读取选定执行，构建后验证 59.9%、60%、84.9%、85% 及压缩后新快照缺失时的文字分级与已知容量。
- [x] 1.2 将 `tests/browser/team-observability.spec.ts` 的目标、压力、命中率断言迁到对应执行详情，配合 `worker-execution-detail.spec.ts` 检查历史缺失与可信零、长文、当前及最近活动、读取失败与空记录。用受控接口核对同名与 TaskLead 的定向请求，确认只查当前执行、不预取全监视及资料；同步 `docs/usage.md` 的成员详情路径与指标说明。

## 2. 按 A 单行弹窗 v1 精简团队页

- [x] 2.1 改造 `src/web/components/task-team.tsx`、`team-member.tsx`、`task-team.css` 中的成员行，去掉重复目标、活动与缺失提示、资源指标及占用条。用 `tests/browser/task-team.spec.ts` 的受控执行记录验证 42 条时头像、名称、已记录档位（含 off）、图文状态、箭头和可选时长在同一行；长名可查、无横向溢出、日志可见，未开工原因仍与成员分列。
- [x] 2.2 保持主体和漏斗为同级操作，复用现有执行 ID、日志筛选和回焦路径。补简中及英文提示、可访问名称与焦点样式。补成员和详情浏览器用例验证桌面悬停、键盘聚焦、触屏常显与已选常显，漏斗和下拉筛选、取消、定位、复制 ID 均不打开详情；筛选后上翻日志，再点击或按 Enter、空格查看另一同名执行，关闭或 Esc 后焦点、成员和日志位置及筛选不变。更新 `docs/usage.md` 中的列表及筛选说明。
- [x] 2.3 更新 `tests/browser/team-sse-reconnect.spec.ts` 的旧目标断言，以可见身份和状态验证断线快照及重连后的终态，保留只从轻量摘要读取的请求断言。构建后回归历史与实时换组、分页范围、活动轻跳和减少动态模式、独立滚动及回看位置，不改日志或服务端行为。

## 3. 整体验收

- [x] 3.1 在项目隔离环境运行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build`，再运行 `pnpm test:e2e tests/browser/task-team.spec.ts tests/browser/team-observability.spec.ts tests/browser/team-sse-reconnect.spec.ts tests/browser/worker-execution-detail.spec.ts tests/browser/task-detail-reflow.spec.ts tests/browser/monitor.spec.ts --workers=1`，记录结果。核对任务顶部仍默认打开 Token 用量，其余分区、任务头及抽屉宽度不变。
- [x] 3.2 用生产构建的 42 条执行场景保留桌面抽屉和 360px 窄屏的成员列表、筛选及详情截图，对照原截图和 `team-roster-dialog-v1` 核对一屏可见完整行数、状态与操作对齐及日志可读性，复核中英和现有浅深色测试样式；确认未引入原型示例或其他方案，运行 `openspec validate task-ceaff8f89b83 --type change --strict --no-interactive` 并报告结果。
