# Tasks

## 1. npm 包与启动入口

- [x] 1.1 实现 npm 专用入口，按支持矩阵检查实际系统和 Node.js 架构，通过后在同一进程加载现有 CLI。加入定向回归，覆盖四种允许组合以及 Linux arm64、Windows arm64 的拒绝，验证拒绝时可读取平台诊断、退出值非零且服务未初始化。
- [x] 1.2 在 npm 打包中使用对应的 `os`、`cpu` 和 `pidone` bin 声明并收录入口文件。运行 `pnpm package:npm`，检查 tarball 中的 bin、许可证、锁定依赖和工作台资源，并在 Linux x64 用空缓存运行包的帮助命令。
- [x] 1.3 更新中英文 README，明确四种 npm 支持组合、统一启动命令、Node.js 与系统 Git 前提，以及现有原生归档的适用平台。检查两种语言的矩阵和命令一致。

## 2. 包验收与 CI

- [x] 2.1 更新 `scripts/verify-package.mjs` 的发行清单校验并从已安装包的 bin 验证 CLI。给受控 SDK 验收会话固定名称。用 Linux x64 的候选包跑现有 npm 成品验收，确认项目持久化、宿主 Git、OpenSpec 及其缺失诊断均通过。
- [x] 2.2 扩展现有 `npm-install` 矩阵加入 Intel Mac 和 Apple Silicon Mac，校验每个 runner 的实际系统和 Node.js 架构。核对各任务下载同一个 `pidone-npm` artifact，并在验证指南中记录矩阵、命令和 SHA-256 验收口径。

## 3. 端到端发布验收

- [x] 3.1 运行 `pnpm typecheck` 和与启动入口相关的定向检查。用四种原生 runner 验收同一份待发布 tarball，记录工作流和相同的 SHA-256，确认四个任务均通过后标记此项。

## 验收记录

- 本地 `pnpm typecheck` 和 `pnpm exec vitest run tests/npm-cli.test.ts tests/git-cli.test.ts` 通过，共 13 项测试。Linux x64 的 `pnpm package:npm`、空缓存帮助命令及完整 npm 成品验收通过。
- 验收分支提交 `58e5621fca93c619eff38833d591a9557f08f706` 的四个 npm 安装任务均通过，覆盖 Linux x64、Windows x64、macOS Intel x64 和 macOS Apple Silicon arm64。[GitHub Actions 运行记录](https://github.com/pphboy/pidone/actions/runs/49261751489)
- 四个任务与下载的 `pidone-npm` 归档记录相同的 SHA-256 `c1619b9df022dc9dc5a42640cc613b59b60e85b4b7e5fe9e5470dfbf8d3afac4`。

## Workflow follow-up

- 获得发布授权后，将已验收的同一归档作为新版本发布，再检查公开 registry 的 `latest` 和默认 `npx @pphboy/pidone` 启动命令。
