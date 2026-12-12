# Tasks

## 1. 保护直接接触认证信息的入口

- [x] 1.1 在配置公开视图、保存和连接测试中就地保护认证信息，移除测试对全局登记的依赖。扩充 `tests/model-api.test.ts` 和 `tests/model-settings.test.ts`，用合成值验证上游回显、冲突、取消、超时、失败保存及日志保护，核对现有错误分类和配置版本。
- [x] 1.2 在正式调用和托管 SDK 初始化的失败路径保护对应连接的凭据，覆盖抛错和流结束错误。用 `tests/model-runtime.test.ts` 与 `tests/model-retry-sdk.test.ts` 核对运行中换 Key、已排队续接、下一次空闲调用的行为以及对外错误和事件。覆盖旧版 Pi 配置和全局模型配置的同类上游错误。验证同一旧版 Pi 会话在空闲后更换 Key，后续失败反馈保护实际请求所用的凭据。
- [x] 1.3 让 `scripts/cc-profile.ts`、`verify-harness.ts`、`verify-worker-handoff.ts`、`verify-multi-project.ts` 仅用本次接入保护自己的输出。核对证据文件、控制台及失败分支，运行 `pnpm exec vitest run tests/thinking-protocols.test.ts` 验证既有接入保护。

## 2. 隔离 Eval ZIP 的内容处理

- [x] 2.1 从模型库只读取得一次导出所需的已保存配置，供本次 ZIP 的所有 Task 使用。用 `tests/task-export.test.ts` 验证冷启动、未配置、配置不可读及导出期间换 Key 的两次请求，核对无配置时不创建文件、读取失败明确反馈。
- [x] 2.2 将记录、附件名、材料路径及字节、目录原型、缺项说明和最终条目检查收在本次导出内。解压测试 ZIP 核对三份 JSON、预览、重叠匹配、受保护材料、缺项原因及附件引用，验证私有字段排除、任务归属和源数据未被改写。验证可选材料路径命中时只记缺项，其他材料和其他任务仍可导出。
- [x] 2.3 更新 `docs/usage.md` 的导出说明，结合 `tests/task-export.test.ts` 核对仅使用当时保存的 Key、短值影响、材料缺项及错误边界，区分任务 ZIP、独立原型下载与服务日志。

## 3. 清除全局登记和本地业务匹配

- [x] 3.1 移除模型配置读写、草稿、SDK 初始化和项目启动时的登记副作用及 Store 的历史结果二次替换。更新 `tests/store.test.ts`、`tests/app.test.ts` 和 `tests/model-runtime.test.ts`，验证历史 SSE 回放、执行结果、原有标记、顺序及原始记录在配置变化前后一致。
- [x] 3.2 清理 Chat、Agent、ActivityOutput 中的匹配和前缀等待。调整 `tests/agents.test.ts`、`tests/reply-activity.test.ts`、`tests/e2e-server.ts` 及 `tests/browser/reply-activity.spec.ts`，验证 Main 和 TaskLead 的分片、停止、重连和持久化保留公开原文，继续隔离私有推理与未批准的工具内容。
- [x] 3.3 清理 Worker 结果、Scope 证据和工程命令输出中的模型 Key 匹配。运行 `pnpm exec vitest run tests/worker-dispatch.test.ts tests/engineering.test.ts tests/git-execution.test.ts`，核对摘要、路径、检查输出和事件一致，保留结算顺序、权限、截断及 Git 认证诊断保护。
- [x] 3.4 清理 Main 预览、原型目录、提案快照、Change 列表及文件读取中的匹配。调整 `tests/store.test.ts`、`tests/harness-runtime.test.ts`、`tests/prototype.test.ts` 和 `tests/change-reader.test.ts`，验证合法 A/B 原型发布、修订、独立读取和材料访问，保留越界、错属、非法文件和失败修订的回归断言。
- [x] 3.5 删除剩余全局登记表、通用错误处理对它的依赖和仅服务于匹配的缓冲状态。检查 `src`、`tests`、`scripts` 已无旧登记接口引用，运行 `pnpm typecheck`。修订 `docs/usage.md` 的聊天说明，核对本地正文、历史标记和重新发布原型的行为，保留历史验收记录。

## 4. 跨入口验收

- [x] 4.1 在同一受控服务用合成值覆盖两个项目的并发操作。项目 A 测试单字符 Key 并取消或失败，项目 B 输出 `Main / Task / Chat`、发布交互原型并导出任务。核对草稿未影响任何入口，保存后的匹配仅作用于 Eval 副本，导出后原会话可继续正常发布。运行 `pnpm test`。
- [x] 4.2 运行 `pnpm build` 后通过 `pnpm test:e2e` 运行 `tests/browser/reply-activity.spec.ts`、`tests/browser/task-export.spec.ts` 和 `tests/browser/z-chat.spec.ts` 中适用的预览用例，核对刷新、A/B 切换、原型操作及下载。记录实际命令和结果，注明受控服务的验证范围。

## 验收记录

2026-12-12 在 Linux、Node.js 24.2.0、pnpm 10.29.2 下使用独立的临时目录运行。模型回显、换 Key、并发项目和交互原型使用合成输入、本地 HTTP 服务及受控 SDK 验证。浏览器检查使用受控 PiDone 服务和 Chromium，覆盖分片、刷新、A/B 交互、独立预览和 ZIP 下载。线上 Astra 会话及在用的 4313 实例未参与验收。

- `pnpm typecheck` 通过。
- `pnpm test --maxWorkers=4` 通过 68 个文件、711 个测试。
- `pnpm build` 成功，Vite 提示 Zod 注释和大块体积警告。
- 以下浏览器命令通过 10 个用例。

```sh
pnpm test:e2e tests/browser/reply-activity.spec.ts tests/browser/task-export.spec.ts tests/browser/z-chat.spec.ts \
  --grep 'split words stay|Main activity follows|503 uses the same|narrow TaskLead failure|downloads only the tasks|Main previews hand off|a single picture opens|chosen prototype|ordinary task details|expanded history leaves offscreen'
```

### 核验问题复测

两项核验发现均在隔离环境复现并修复。模型用例覆盖旧版 Pi 与全局配置的 SDK 初始化、请求抛错和本机 HTTP 401 回显。旧版凭据不可用时只显示通用诊断。导出用例在同一 ZIP 内核对命中路径的截图与附件、正常截图和第二个 Task，确认缺项说明已脱敏，必要条目命中时仍拒绝导出。

- `pnpm typecheck`、`pnpm build` 和 `openspec validate scope-content-redaction-to-eval-export --strict` 通过。
- `pnpm test --maxWorkers=4` 通过 68 个文件、716 个测试。
- 受控 Chromium 检查通过 11 项。

```sh
pnpm test:e2e tests/browser/reply-activity.spec.ts tests/browser/task-export.spec.ts tests/browser/model-settings.spec.ts tests/browser/z-chat.spec.ts \
  --grep 'split words stay|Main activity follows|503 uses the same|narrow TaskLead failure|downloads only the tasks|Main previews hand off|chosen prototype|assigns only Worker|keeps failed and stale tests|retains fields on save failure|distinguishes a confirmed connection'
```

### Legacy 会话换 Key 复测

在隔离环境使用合成 Key 和本机 HTTP 服务，复用同一个 Main Actor。分别在下一条消息前、同一轮工具续接前替换 Key，第二次请求发出后再换一次，随后返回 401。系统消息和公开事件均保护了第二次请求实际使用的值。另核对 Anthropic 和 OpenAI 兼容接口、SDK 初始化失败、已排队输入和重试终态。

- `pnpm typecheck`、`pnpm build` 和 `git diff --check` 通过。
- `pnpm test --maxWorkers=4` 通过 68 个文件、719 个测试。
- 复跑上一节的受控 Chromium 命令，11 个用例全部通过。
