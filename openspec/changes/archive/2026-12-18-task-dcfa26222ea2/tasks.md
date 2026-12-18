# Tasks

## 1. 个人方案与本次选择

- [x] 1.1 在 `src/shared/` 定义两角色选择、命名方案和确认输入，复用稳定资源身份；单测覆盖默认、仅模型、完整方案、空清单、两项目专属项组合及另存不丢本次调整。
- [x] 1.2 实现独立于角色分配的用户级方案读写，用隔离数据库验证新建、重名、编辑冲突、删除、重启后跨项目重读，既有模型配置值及版本不被改动。
- [x] 1.3 接入受校验的方案接口及所需的公开候选数据；HTTP 测试验证来源、输入与归属，拒绝项目专属项、未加载外部项和无效连接，响应与保存内容不含密钥或项目资料。

## 2. 创建时保存可执行的团队

- [x] 2.1 在模型解析处支持已选连接，验证相同模型 ID 的两条连接不会混用，身份改变或不可用时报错、换 Key 后新调用可用，既有 Pi 模型仍能默认创建且不转存认证。
- [x] 2.2 在 `agent-resources.ts` 支持按明确清单校验、取资源及租用；用自管、已加载全局外部和项目外部测试验证新增未默认勾选项、空集、同名冲突、越界、内容更新及活跃保护。
- [x] 2.3 为项目任务增加可空的独立选择记录并接入 `insertConfirmedTask`；以事务失败、数据库重开和历史数据测试核对原子保存、旧任务无回填、空集与缺记录有别，普通任务更新不能覆盖已存选择。
- [x] 2.4 扩展当前新提案的确认路径，核对最终两角色配置和原有评审绑定；接口测试覆盖省略字段默认创建、明确选择、过期或重复提交、拒绝和目标变更不得夹带重选、无效项更正后可在原提案重试且人工验收选择独立。

## 3. 调用、恢复与委派

- [x] 3.1 打通 TaskLead 启动、续接、Task Chat、问题回答、验收交流和目标变更的模型及资源选择；用运行时测试核对实际模型、`$` 候选及发送校验一致，Main、无记录旧任务和已受理调用沿用原行为。
- [x] 3.2 让 `task_start`、`read_scope`、单项及批量委派和 Worker 启动按所属任务取值；定向检查实际索引、空清单、未指定时按需读取、合法 `skillIds` 仅按次传入、非法项整次拒绝且不误记使用、资源失效提示及租约释放。
- [x] 3.3 核对角色包中与任务归属有关的说明，仅修正矛盾处；同步 `docs/harness.md` 与 `docs/harness.en.md`，对照实际模型及资源加载路径，确认角色指令、原生工具、思考偏好及既有委派能力未被模板化。

## 4. 按 B · 紧凑版 v3 实现提案交接

- [x] 4.1 在 `proposal-review.tsx` 及相关组件接入按提案隔离的草稿、紧凑摘要、可搜索双角色矩阵、恢复和撤销；补齐交互用例，覆盖仅调整一个角色、切换方案、回到原阅读位置、重新打开与新提案不继承。
- [x] 4.2 接入真实方案菜单、管理、另存预览和两种保存方式；补齐跨项目复用、重名、取消删除、源方案变动、失效更换或移除、失败保留输入的工作台测试，不带入样例与模拟交接。
- [x] 4.3 接通实际创建和原有审批区，新增双语资源与纯图标操作提示；准备桌面及 360px、键盘/Escape、长名、在途防重、创建失败保留、历史只读与目标变更回归，并运行 `pnpm exec vitest run tests/i18n.test.ts`。
- [x] 4.4 同步 `docs/usage.md` 与 `docs/usage.en.md` 及直接受影响的设置说明，按实际入口核对两种方案、调整与另存、跨项目边界、资源失效、新旧任务生效差异和人工验收流程。

## 5. 交接到执行的集成检查

- [x] 5.1 在隔离数据下执行并行任务集成测试：从两份已审提案创建不同配置，修改公共分配及来源方案，暂停、重启、恢复、变更目标并再派 Worker；按任务和执行 ID 对照请求、实际资源索引及使用记录，核实不串用、不泄密，标明受控与真实调用的证据边界。
- [x] 5.2 执行 `pnpm typecheck`、相关模型、Skills、确认与运行时 Vitest、`pnpm build` 和本 change 严格校验；确认已为真实工作台准备可重复运行的定向 Playwright 用例及隔离项目，记录命令、结果和未覆盖范围。

## 实施检查记录

- Node 24.20.0、pnpm 10.29.2：`pnpm typecheck`、`pnpm build`、`openspec validate task-dcfa26222ea2 --strict`、`git diff --check` 通过。
- `pnpm exec vitest run --maxWorkers=4 tests/execution-presets.test.ts tests/execution-presets-api.test.ts tests/execution-team-runtime.test.ts tests/model-agents.test.ts tests/model-api.test.ts tests/model-settings.test.ts tests/agent-resources.test.ts tests/agent-resources-runtime.test.ts tests/external-skills-runtime.test.ts tests/delivery-confirm-api.test.ts tests/runtime.test.ts tests/runtime-delivery.test.ts tests/store.test.ts tests/i18n.test.ts`：14 个文件、223 项通过。其中并行与恢复用例使用真实 Pi SDK 和受控回环 Anthropic SSE，不是外部上游。
- `pnpm test:e2e tests/browser/execution-presets.spec.ts tests/browser/delivery-board.spec.ts tests/browser/model-settings.spec.ts tests/browser/z-chat.spec.ts --grep 'compact handoff|save both modes|a new proposal starts independently|compact proposal footer|review policy is keyboard|a replacement proposal|opens model settings from a rejected|proposal reading and return|proposal creation'`：16 项 Chromium 定向工作台检查通过，含双语桌面与 360px。未跑全量测试及其他浏览器；参见[复验入口](../../../docs/validation.md#提案交接与执行方案)。

## Workflow follow-up

- 在实施候选及整合后的正式构建分别运行工作台并用真实浏览器验收，覆盖中英文桌面及窄屏的默认交接、微调、撤销、另存、跨项目复用、纠错和创建，核对 v3 布局、焦点、审批及历史只读；提交实际入口和代表截图。
- 整合后独立复验关键测试和并行任务执行记录，区分实际运行、受控 SDK、真实 SDK 回环及适用的真实模型验收；说明实际采用的验证方式，不用原型、静态回显或 Agent 自述代替执行证据。
