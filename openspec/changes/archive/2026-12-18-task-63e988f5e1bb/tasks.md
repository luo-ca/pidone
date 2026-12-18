# Tasks

## 1. 首问与临时标题

- [x] 1.1 在 `src/server/runtime.ts` 沿用首发资格，以已校验的开头 Skill 引用范围提取正文，合并空白后取不超过 28 个字符，保留有界首问供概括。扩充 `tests/session-name-generation.test.ts`，核对多个引用、普通 `$` 文字、换行、Unicode、附件名及原名回退、无正文不发请求、原消息和 Main 输入不变。
- [x] 1.2 同步 `docs/usage.md` 与 `docs/usage.en.md` 的临时名规则，核对两语对未确认文本、无正文及手动名称的说明与测试相符。

## 2. 首次成功响应即并行命名

- [x] 2.1 在 `src/server/agents.ts`、`src/server/runtime.ts` 绑定首条消息与实际 Main 主请求，首次成功响应头到达即一次性启动独立操作，去掉收尾触发和最终助手文本门槛。用真实 SDK 和受控 HTTP 先 503 后 2xx、刷出响应头但不发正文，断言恢复前零请求、恢复后首轮未结束即可命名，工具续接、主请求重试、提问卡无最终正文、追加输入均不重复；历史、系统续接和 Task 不触发。
- [x] 2.2 更新 `src/server/session-name-generation.ts` 仅用限长的首问正文；同步 `tests/session-name-generation.test.ts` 和 `tests/browser/global-model-settings.spec.ts` 旧的 Assistant 段断言。核对原模型连接、输入排除项、无工具、无新增聊天消息、用量只归属一次，以及无效结果、超时或失败不重试。
- [x] 2.3 实现所属首轮的停止、最终失败、正常结束及服务关闭清理。受控测试覆盖发送前停止、在途取消及迟到结果、已提交不回滚、首轮正常结束后仍可完成命名、慢命名不阻塞下一轮，以及手动保存先于触发或提交时均优先。
- [x] 2.4 更新两语使用说明中的触发点、首问边界、费用及停止失败规则；对照 `task-runtime` 确认不再声称等待完整首轮或停止必然不计费。

## 3. 时序证据与集成检查

- [x] 3.1 在现有隔离回环服务和 Playwright 测试中准备真实发送、延迟主响应正文和独立命名的场景。覆盖仍忙时列表、顶栏、搜索同步更新，编辑输入与焦点不受打断，刷新保留；保留可复用的同条件改前/改后测量步骤，能分辨主请求首个成功响应头、首段正文、自动名可见与首轮结束，不能只调用测试改名接口。
- [x] 3.2 调整 `scripts/verify-session-naming.ts`，不再等空闲才观察标题；用隔离项目和真实模型记录带 Skill 前缀的中文首问、主题相关性、标题与首轮时序、HTTP 重读和单条命名用量。核对脱敏证据，同步 `docs/validation.md` 和 `docs/validation.en.md`，区分回环、浏览器和真实上游样本。
- [x] 3.3 运行 `pnpm typecheck`、`pnpm exec vitest run tests/session-name-generation.test.ts tests/session-names-api.test.ts tests/store.test.ts tests/model-retry.test.ts tests/model-retry-sdk.test.ts`、`pnpm build` 及本 change 严格校验，核对首问、存储、重试和构建集成结果。
