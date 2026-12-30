# Tasks

## 1. 区分任务导出入口、标题与下载动作

- [x] 1.1 在 `model-settings.tsx` 和 `settings.messages.ts` 仅为 `records` 导航使用「导出任务 / Export tasks」。核对分类顺序、图标、面板关联和挂载方式不变，原标题仍为「任务执行记录 / Task execution records」，原按钮仍为「导出 ZIP / Export ZIP」。
- [x] 1.2 更新受影响的 tab / tabpanel 定位，在 `settings-layout`、`task-export` 等用例中分别断言两语菜单文字位于选中底色内、键盘可达、切换不请求 ZIP、搜索与勾选往返保留、点击主操作下载的 ZIP 仅有勾选任务；核对原下载内容断言仍生效。
- [x] 1.3 同步 `docs/usage{,.en}.md` 和 `docs/validation{,.en}.md` 中现行的入口及步骤，逐项对照两语界面，确认未把页面名、导出物或历史证据一并改名。

## 2. 对齐 Agent 配置与角色操作

- [x] 2.1 按 A v1 调整 `AgentSettings` 及相关 CSS，清理角色总览的固定高度和冲突断点。核对原头像、页头、范围、迁移警告和项目指令入口保留，桌面三列共享四行标题，窄屏按角色纵排并逐组标明字段。
- [x] 2.2 以现有角色分配实现 Skills 总数、空态、前三项及超过三项时的独立文字展开/收起；调整 `McpRoleSetting` 的单行空态、服务器与工具计数。核对长名可查、多项可滚读，展开不写配置，授权草稿、不可用和读取错误不冒充空态或成功。
- [x] 2.3 复用现有控件、提示与弹窗，将角色选择 Skills、选择 MCP、编辑指令入口改为可区分角色的纯图标；保留项目指令文字入口。核对双语名称、悬停和键盘提示、可见焦点、逐层 Escape 与原入口或同角色回焦。
- [x] 2.4 将 TaskLead 思考强度放在角色指令下方，接入原档位控件及反馈。核对两语的项目共用和从空闲开始的新调用说明、Main 与 Worker 设置方式、Worker 项目默认说明，保存失败保留原确认值。
- [x] 2.5 扩展 `tests/browser/` 定向用例，以隔离数据在两语原 960×640 弹窗测量 Skills 8/4/2、MCP 未分配时完整预览行数、同行位置和无需滚动可见的说明下沿；覆盖独立展开/收起、空列表、长名与多服务器组合，断言后续行保持对齐及 360/390px 字段可达、正文无横溢。
- [x] 2.6 在 `agent-resources`、`mcp-role-team`、`tasklead-thinking`、`resource-scope-layout` 等原有用例中检查受影响的交互；复用已有覆盖，补足选择取消与保存重读、角色互不串改、项目指令只读、失败反馈和键盘回焦的缺口，保留原行为断言。
- [x] 2.7 同步两语使用指南的 Agent 阅读及操作方式，核对相关验证步骤、两语 README 入口和链接，仅修改受影响说明；对照实装确保原型示例、模拟流程及调试控件未进入产品。

## 3. 定向集成检查

- [x] 3.1 执行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build`，再用 `pnpm test:e2e` 运行前两组涉及的定向用例。检查 `git diff --check` 与本 change 的 OpenSpec 严格校验，记录命令、结果与未覆盖项，核对本次 Git 提交信息全英文。
