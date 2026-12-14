# Proposal

## Why

已发布的 PiDone npm 包在 Mac 上返回 `EBADPLATFORM`。Apple Silicon 和 Intel 已用同一份 macOS 候选包通过安装、启动、网页、数据持久化和 Agent 工具验收，具备纳入正式发行的依据。[macOS 验收](https://github.com/pphboy/pidone/actions/runs/49256947179)

## What Changes

- 通过同一个 `npx @pphboy/pidone` 入口支持 Windows x64、Linux x64、macOS Intel x64 和 macOS Apple Silicon arm64。运行前提是 Node.js 24、npm 和 PATH 中的 Git 2.43.0 或更新版本。
- npm 入口按操作系统与 Node.js 架构组合判定支持范围，并在启动服务前说明未支持的组合。
- 让四种环境用空 npm 缓存验收同一份发行包，覆盖现有启动、持久化和 Agent 工具路径。
- 中英文 README 和验证指南明确 npm 支持矩阵及 GitHub 原生归档的适用平台。

## Capabilities

### New Capabilities

### Modified Capabilities

- `npm-distribution` 增加已验证的两种 macOS 架构，明确 npm 入口对平台组合的处理。

## Impact

本次交付范围为 npm 启动入口、发行清单、包验收和文档。受影响的代码集中在 npm 打包与验收脚本及对应的 GitHub Actions 任务。macOS 原生归档、DMG 和签名属于独立交付项。
