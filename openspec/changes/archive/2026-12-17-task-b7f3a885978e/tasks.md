# Tasks

## 1. Skills 清单与全局工具

- [x] 1.1 将 Skills 默认视图换成 B v1 单清单，复用来源／范围筛选和角色写入；以 `external-skills.spec.ts`、`resource-scope-layout.spec.ts` 的实际设置窗口核对首页无项目分配、项目可勾选并与 Agent 同步，窄屏角色名称清楚，筛选无结果可恢复。
- [x] 1.2 将刷新、全局加载、导入、新建集中到清单工具栏，接入双语名称／提示和原有操作。用 `first-run-skills.spec.ts`、`settings-scope-journey.spec.ts`、`agent-resources.spec.ts` 验证全局加载的取消／保存及失效分配，新建／目录导入的真实反馈且不自动分配；更新 `docs/usage.md` 中对应入口说明。

## 2. 同窗文件视图与目录维护

- [x] 2.1 实现点名称直接打开主说明、支持文件目录及按需来源路径，返回／Esc 恢复筛选、list scroll 和焦点；补实际设置页回归，覆盖键盘、菜单或确认层优先、读取失败仍能返回、已选失效条目、桌面和 360／390px 中英文界面。更新 `docs/usage.md` 的阅读与返回说明。
- [x] 2.2 将现有自管文件读写、展开与新增／删除就地动作接入文件视图，保留草稿隔离、版本保护和共享影响提示；`agent-resources.spec.ts` 继续验证不同文件草稿、失败保留输入、删除取消与确认、树／菜单回焦、外部只读。移除仅服务于旧 Skills 预览路径的组件分支／样式，核查 Agent 页共享部分未改语义。

## 3. 候选集成检查

- [x] 3.1 执行 `pnpm typecheck`、`pnpm exec vitest run tests/i18n.test.ts`、`pnpm build` 和上述相关 Playwright 回归；在实际生产构建留证桌面、360px 和 390px 下的清单与阅读状态及中英检查，确保布局无裁切、不横溢、焦点可见。严格校验当前 change，核对规格和使用说明同步。

## Workflow follow-up

- 按 Task 交付流程，在实际交付版本的隔离应用复验「搜索 → 勾选 → 打开 Skill 和支持文件 → 返回原行」以及一个真实全局维护流程，记录入口、构建、浏览器结果及代表截图；未运行的检查不计为证据。验收使用受控数据和正常应用端点，不依赖模型或用户日常设置。
