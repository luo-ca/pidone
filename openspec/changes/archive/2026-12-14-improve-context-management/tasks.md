# Tasks

## 1. 全局策略和连接窗口

- [x] 1.1 扩展 `src/shared/model-settings.ts` 与 `src/server/model-settings.ts` 的配置、输入和公开契约。用 `tests/model-settings.test.ts` 验证旧记录缺字段时得到 256000、开启、80%，自定义窗口和比例的整数边界，无效或过期写入不改变原配置。
- [x] 1.2 扩展现有模型读写和草稿测试路由，区分省略、显式窗口和恢复自动。用 `tests/model-api.test.ts`、`tests/service-models.test.ts` 验证两处入口及重启后读值一致、单改策略不切换来源或角色、关停压缩保留比例、测试不落库且 Key 不回显。
- [x] 1.3 在 `model-runtime.ts` 统一读取和注册时的窗口解析，保留原协议与输出上限。补充 `tests/model-agents.test.ts` 和 `tests/thinking-protocols.test.ts`，覆盖已知 128K、已知 1M、未知回退、同名连接独立覆盖及恢复自动，核对实际模型属性和来源。
- [x] 1.4 将生效窗口与压缩策略纳入 `agents.ts` 的调用配置及 `runtime.ts` 的复用判断。用 `tests/model-runtime.test.ts` 等验证仅改比例、仅改全局默认窗口和下调连接窗口后，进行中及排队调用不变，空闲 Main、TaskLead 和新 Worker 使用新值，原会话身份及历史保留。
- [x] 1.5 更新 `docs/usage.md` 的模型连接与生效说明，对照设置接口用例核对继承顺序、旧配置行为、作用范围和最小连接测试边界。

## 2. 本轮结果与取消语义

- [x] 2.1 用合成会话在 `tests/agents.test.ts` 复现旧的中断或成功消息在本轮截断记录移出上下文后重新成为末条助手消息。验证修复前存在误判，修复后两种情况都返回本轮失败，不带旧正文。
- [x] 2.2 在调用实际开始时建立本轮事件记录，替换历史消息兜底，沿现有结算入口处理最终结果。用受控 SDK 验证截断后恢复成功、空正文失败、工具续接、成功回复后预防性压缩失败，均只结算一次。
- [x] 2.3 核对排队输入、服务关闭和主动停止优先级。运行 `pnpm exec vitest run tests/agent-execution.test.ts tests/agents.test.ts tests/chat.test.ts tests/worker-dispatch.test.ts`，验证停止后的新输入独立完成、暂缓补充仅投递一次、TaskLead 等待和 Worker 报告收尾不回归。
- [x] 2.4 在 `docs/usage.md` 的停止生成和执行动态说明中区分已停止、失败和恢复后完成，对照上述终态用例核对示例。

## 3. 触发压缩和有限恢复

- [x] 3.1 实现共享触发位置计算及会话级 SDK 配置，分离比例触发与摘要预算。用真实 SDK 和受控上游验证 256K 下 204799 与 204800 的边界、90% 和自定义比例的取整、1M 下普通及分段摘要预算、关闭压缩和 Worker 已受理报告的行为。
- [x] 3.2 在普通生成的最终请求处核对实际预算，覆盖首轮、工具返回、补充消息和重新打开的会话。用合成的 72382 与 126027 估算分歧重放，断言 128K 下不会发出只剩 1 token 的请求，256K 下恢复正常输出预算，测试连接及摘要自身不递归触发。
- [x] 3.3 复用 SDK 原有压缩恢复，在同一输入边界去重，压缩后重新核算。扩展 `tests/model-retry-sdk.test.ts`，核对压缩成功、失败、无材料、压后仍不足和禁用时的请求次数与终态，截断参数不执行、已完成的编辑只执行一次。
- [x] 3.4 接入压缩取消和脱敏诊断，保留已确认 503 的原有等待规则。用受控上游验证压缩中停止、任务暂停或失效、迟到回调和凭据回显错误，确认无额外生成、泄密或误报成功。
- [x] 3.5 核对 Worker 公开执行记录与监视边界。运行 `pnpm exec vitest run tests/model-activity.test.ts tests/monitor.test.ts tests/model-usage.test.ts tests/model-retry-sdk.test.ts`，验证成功压缩只计一次、失败不计成功、旧快照不回填、恢复不重复计费记录。
- [x] 3.6 在 `docs/validation.md` 记录合成会话的回放条件、请求计数和证据边界，核对命令可在隔离目录复验且不依赖用户会话或凭据。

## 4. 设置与聊天反馈

- [x] 4.1 在全局模型页增加上下文设置区域，复用现有控件和提交反馈。在 `tests/browser/global-model-settings.spec.ts` 和 `tests/browser/settings-scope-journey.spec.ts` 覆盖窗口仅 128K、256K、512K、1M、自定义，比例仅 80%、90%、自定义，关闭隐藏并保留比例，跨项目重读一致。
- [x] 4.2 在连接表单提供自动及独立窗口，展示模型库有效值、来源与基于生效窗口的压缩位置预览。扩展 `tests/browser/model-settings.spec.ts` 核对首次四项即可保存、自定义校验、恢复自动、取消、草稿保留、冲突和测试不保存，以及桌面和窄屏键盘操作。
- [x] 4.3 扩展共享回复动态、服务端事件和 `reply-activity.tsx`。用 `tests/browser/reply-activity.spec.ts` 验证 Main 与 TaskLead 在原行显示压缩、续接及真实终态，压缩时仍可停止，刷新后部分正文和失败原因保留，私有摘要不进入页面或公开事件。
- [x] 4.4 补齐简中与英文资源，运行 `pnpm exec vitest run tests/i18n.test.ts`。更新 `docs/usage.md` 设置与聊天操作，先执行 `pnpm build`，再运行 `pnpm test:e2e tests/browser/global-model-settings.spec.ts tests/browser/settings-scope-journey.spec.ts tests/browser/model-settings.spec.ts tests/browser/reply-activity.spec.ts` 核对文案、预览、焦点和布局。

## 5. 联合验收

- [x] 5.1 运行 `pnpm typecheck`、`pnpm test`、`pnpm build` 和 `openspec validate improve-context-management --strict`，确认配置、真实 SDK 接线、角色生命周期和构建均通过。
- [x] 5.2 按 `docs/validation.md` 使用独立项目、数据目录和隔离的用户级模型库，以真实模型在可控窗口下跨越阈值并续接。核对同会话继续工作、已有操作没有重复、可主动停止并再发消息。分别报告受控与真实模型结果，不把预算测算或最小连通测试当成长窗口能力证明。

## 6. 核验问题修复

- [x] 6.1 C1 限制连续无进展的截断恢复。用三角色 SDK 回环测试核对普通生成和摘要次数、工具不重放、有效进展后可再次恢复及下一轮独立结算。
- [x] 6.2 W1 将 TaskLead 预压缩纳入实际所属回复。用真实 SDK 验证压缩动态、期间主动停止、继续发送及排队输入不重复启动。
- [x] 6.3 W2 修正旧 Pi 配置不可读时的上下文保存边界。用隔离服务验证失败不改值和版本，恢复后同一版本可保存，过期写入仍被拒绝。
- [x] 6.4 W1 修复 Main 在切换排队输入时把未恢复的截断误记为完成。用真实 Runtime 和回环上游验证前后回复的状态、正文、归属、恢复上限和排队输入只投递一次。
- [x] 6.5 W2 项目级上下文保存与全局入口保持一致。验证旧 Pi 配置读取失败时两处均拒绝写入，版本和值不变，恢复后原版本可提交，项目只读查询仍能返回角色就绪情况。
- [x] 6.6 W1 修复 Main 截断后的恢复请求无正文报错时，排队输入覆盖前一条失败记录的问题。核对两条回复的归属、脱敏原因、工具事件隔离及正常工具续接行为。
- [x] 6.7 W1 修复 Main 在首次工具截断续接或已有部分正文的 SDK 重试期间取入排队消息时提前报失败的问题。用真实 SDK 回环验证恢复成功只结算一次，原正文、消息归属、停止和恢复耗尽的失败记录均正确。
