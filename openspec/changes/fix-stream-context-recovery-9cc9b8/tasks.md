# Tasks

## 1. 让终止事件前断流进入已有的有限恢复

- [x] 1.1 扩展 `tests/model-retry-sdk.test.ts` 的锁定 SDK 与回环 HTTP/SSE 夹具，用合成直接断流和代理错误复现普通生成、历史段及前缀段的漏判；用请求记录、工具计数和检查点确认基线问题，不读取样本会话或真实日志。
- [x] 1.2 在 `src/server/model-stream.ts` 与 `src/server/agents.ts` 的会话流路径统一安全错误结果、监视分类与 SDK 重试判据。定向验证 Main、TaskLead、Worker 原流结束后仅失败请求串行重试；前缀首次断流后成功时历史 1 次、前缀 2 次、完整压缩 1 次，原模型与 Thinking 不变。
- [x] 1.3 覆盖残缺工具参数、已完成写入、未确认副作用、孤立 EOF、认证与额度拒绝、真实超窗、取消和重试耗尽；运行 `pnpm exec vitest run tests/model-retry.test.ts tests/model-retry-sdk.test.ts` 核对无重放、不叠加重试，503、停滞和重复检测边界不变。同步 `docs/usage{,.en}.md` 和 `docs/validation{,.en}.md` 的断流说明与复验方法，核对两语命令及路径。

## 2. 紧凑自动摘要与会话内按段去重

- [x] 2.1 用本次自动压缩信号、准备结果及请求形态限定初始、增量历史和轮次前缀的精简要求；回环检查有效指令、材料不被改写、重试不叠加、原输出预算和近期保留量不变，普通、手动及自定义路径无注入。
- [x] 2.2 为明确达到上限的自动摘要段保留会话内有界指纹；用预检查与最终请求双触发、跨多条输入和连续工具返回、只变另一段、材料或策略实质变化及不同会话验证：相同已超限段不重复发送，变化后可再次压缩，其他失败不误记。
- [x] 2.3 核对分段失败、截断、取消和成功的实际 SDK 会话记录、文件追踪、用量归属及计数：无部分检查点、无额外入账。补齐 `docs/validation.md` 与 `docs/validation.en.md` 的多轮合成材料、可核对事实清单及获授权隔离模型验证步骤；核实项目、数据、模型库隔离和脱敏输出，不复用样本许可。

## 3. 仅为被比例拦截的未发送请求安全续接

- [x] 3.1 在 `src/server/context-budget.ts` 和 Agent 发送路径区分本地比例、硬预算及真实超窗，每次按最终投影检查。用 256K/80% 的 204799→204800 及投影低而请求仍有空间、128K 仅余占位预算、关闭自动压缩、无历史和压缩后仍不足验证分支与上游次数。
- [x] 3.2 区分 SDK 自然继续和结算前一次性续接，绑定未发送步骤、完整输入、授权及副作用状态。更新 `tests/model-retry-sdk.test.ts` 旧软阈值必失败断言并保留隐私和硬预算反例；从触发点起验证双触发与仅本地拦截两例均为 1 次超限摘要、1 次成功普通生成、0 次人工继续，连续真实工具步骤各自重算。
- [x] 3.3 通过 `tests/agents.test.ts`、`tests/model-runtime.test.ts` 及适用的 SDK/Runtime 回归核对：同文不同输入、排队补充、问题回答、`task_start` 和工具结果都只取入一次；缺输入、未知失败、拒绝、耗尽、已完成回复、已受理报告不强行续接，新一轮不继承旧终态。
- [x] 3.4 验证预检查、退避和结算边界的停止、暂停、撤销、删除、目标失效和服务关闭，取消后无额外请求或迟到成功；并发任务独立，后台 Lead 最终失败才停止新开工，安全在途 Worker 只结算一次，失败任务仍须显式恢复。同步两语使用及验证指南中阈值、失败与请求次数说明，核对不再把所有摘要失败写成同一终态。

## 4. 可核对且脱敏的恢复记录

- [x] 4.1 复用回复动态、Worker 公开事件及 Task 模型活动标记实际故障类别、重试和续接，保留 `retryOf`、取消、终态及用量边界。运行 `pnpm exec vitest run tests/model-activity.test.ts tests/monitor.test.ts tests/model-usage.test.ts tests/task-export.test.ts` 及新增用例，对照回环计数、查询及导出；确认无虚构尝试、跨执行归属、敏感原文或旧记录回填。
- [x] 4.2 在原动态行和日志接入所需简中、英文资源，运行 `pnpm exec vitest run tests/i18n.test.ts`；为 `tests/browser/reply-activity.spec.ts`、`tests/browser/task-export.spec.ts` 等适用入口准备恢复、失败、停止与导出验证数据及断言。同步两语使用和验证指南，核对公开分类与字段含义。

## 5. 仅缩小默认 Main 转交通知

- [x] 5.1 在 `src/server/runtime.ts` 按实际接收 Main 的 Harness 选择 `lead_request` 内容；用 `tests/runtime.test.ts` 的合成大结果和检查输出对照忙闲投递、转告与等待两类请求，核对前后内容和大小、原问题、任务和目标版本、控制与阻塞事实及 `get_task` 按需明细。
- [x] 5.2 回归原会话待答保护、自定义 Harness、其他通知及显式恢复 `task_start` 不变，确认不扩大授权；对照 `docs/harness.md` 和 `docs/harness.en.md` 同步相关事实边界，核对其他受影响的两语入口和链接，未涉及的入口不重复扩写。

## 6. 整合前交叉检查

- [x] 6.1 在隔离实现工作区执行 `pnpm typecheck`、相关 Vitest 回归、`pnpm build`、本变更 OpenSpec 严格校验和 `git diff --check`，记录实际命令及结果；核对受控样本的请求、输入、工具、摘要、结算和导出证据相符，正式交付验证按提案另行执行。
