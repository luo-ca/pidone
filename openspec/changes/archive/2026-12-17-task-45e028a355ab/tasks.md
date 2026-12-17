# Tasks

## 1. 全局设置「关于」

- [x] 1.1 从 PiDone 构建所用根清单接入版本字符串并加入共享全局分类末尾；实现使用现有 PiDone 图标、名称、简介、版本和两条官方文字链接的只读面板，补齐中英文资源。运行 `pnpm typecheck` 与 `pnpm exec vitest run tests/i18n.test.ts`。
- [x] 1.2 补齐定向 Playwright 覆盖：零项目且无模型配置的首页可读；项目入口与首页内容一致；比较实际渲染版本与构建所用 PiDone 清单，并核对外链目标、新标签页及未点击时无外部请求。覆盖桌面及 360px、简中及英文、指针及键盘、关闭回焦与草稿保留，按新增末项更新 `settings-layout`、`workbench` 的相关分类顺序和 End 断言，保留原服务日志覆盖。先执行 `pnpm build`，再以隔离 `pnpm test:e2e` 运行相关用例。
- [x] 1.3 更新 `docs/usage.md` 中的全局分类、两条到达路径和版本含义，核对文档与两种语言的实际页面一致。
