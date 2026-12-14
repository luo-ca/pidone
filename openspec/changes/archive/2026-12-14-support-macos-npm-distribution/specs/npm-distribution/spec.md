## MODIFIED Requirements

### Requirement: PiDone starts through npx

公开包 `@pphboy/pidone` SHALL 提供 `pidone` CLI。在 Linux x64、Windows x64、macOS Intel x64 和 macOS Apple Silicon arm64 上具备 Node.js 24、npm 及 PATH 中的 Git 2.43.0 或更新版本时，用户 SHALL 能通过 `npx @pphboy/pidone` 启动本机服务。npm 入口 SHALL 沿用现有 `serve`、`--port`、帮助和停止行为，默认监听 `127.0.0.1:4310`。PiDone MUST 在服务启动前按既有规则校验宿主 Git。

#### Scenario: Start from a directory without PiDone source files

- **WHEN** 用户在任一受支持的系统与架构组合上，从普通目录用 `npx` 首次运行 npm 发行包，且本机满足运行前提
- **THEN** npm 安装完成后 CLI 启动工作台，浏览器可打开默认本机地址，项目由用户在工作台登记
- **AND** 用户无需克隆 PiDone、运行本地构建或安装 pnpm

#### Scenario: Inspect help and choose an alternate port

- **WHEN** 用户通过 npm 入口请求帮助，或以 `serve --port` 指定有效端口
- **THEN** 帮助命令可在未登记项目时使用，启动命令在指定的本机端口提供服务

#### Scenario: System Git does not meet the prerequisite

- **WHEN** 用户通过 npm 入口启动服务时没有可用的 Git，或 Git 版本低于最低要求
- **THEN** CLI 按既有规则说明原因并以非零状态退出，服务未监听端口

#### Scenario: npm accepts the package on an unsupported system and architecture combination

- **WHEN** npm 完成安装并在支持矩阵之外的组合上调用 PiDone 入口，例如 Linux arm64 或 Windows arm64
- **THEN** PiDone MUST 报告当前操作系统和 Node.js 架构以及支持范围，并以非零状态退出
- **AND** PiDone 不初始化服务数据或监听端口

## ADDED Requirements

### Requirement: Each npm release uses one archive verified on all supported platforms

公开 npm 发行 MUST 使用同一份通过 Linux x64、Windows x64、macOS x64 和 macOS arm64 验收的归档。

#### Scenario: Qualify a candidate for npm publication

- **WHEN** 发行候选包进入 npm 发布验收
- **THEN** 四种原生环境分别使用空 npm 缓存安装同一归档并记录相同 SHA-256
- **AND** 每种环境都通过 CLI 启动和停止、网页资源加载、项目登记及重启后读取、宿主 Git 和内置 OpenSpec 的执行检查
